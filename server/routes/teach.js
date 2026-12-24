import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id } from '../http.js';
import { ANSWERED, keyText, readKey } from '../answers.js';
import { sweepExpired } from '../grading.js';
import { parseTable, toCsv } from '../csv.js';
import { publish } from '../live.js';
import { assessmentFor, seatFor } from './assessments.js';
import { QuestionIn, topicIn } from './questions.js';
import { parsePaper } from '../paper.js';

// Tools around a test: watching it live, giving extra time, copying it, moving questions in and out.
const r = Router();
const staff = allow('admin', 'instructor');

r.get('/assessments/:id/live', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id, {});
  delete a.course;
  await sweepExpired();
  const people = await many(
    `
      select u.id, u.name, u.roll_no,
        (
          select b.name
          from enrollments e
          join batches b on b.id=e.batch_id
          where e.course_id=$2 and e.student_id=u.id
        ) as section,
        u.extra_time_pct, t.id as attempt_id, t.started_at, t.deadline_at, t.submitted_at, t.auto_submitted,
        t.focus_losses, t.attempt_no,
        (
          select json_agg(json_build_object('kind', y.kind, 'n', y.n))
          from (select kind, count(*)::int as n from attempt_events e where e.attempt_id=t.id group by kind) y
        ) as events,
        (select count(*)::int from answers x where x.attempt_id=t.id and ${ANSWERED('x')}) as answered,
        (select count(*)::int from answers x where x.attempt_id=t.id and x.flagged) as flagged
      from users u
      left join lateral (
        select * from attempts x where x.student_id=u.id and x.assessment_id=$1 order by x.id desc limit 1
      ) t on true
      where (
        t.id is not null
          or (
            u.active
              and u.id in (
                select e.student_id from enrollments e where e.course_id=$2 and test_for($1, e.batch_id)
              )
          )
      )
        and u.role='student' and sees_seat($3, $2, u.id)
      order by (t.id is not null and t.submitted_at is null) desc, t.deadline_at, u.roll_no
    `,
    [a.id, a.course_id, req.user.id],
  );
  const { now } = await one('select now() as now');
  res.json({ assessment: a, people, server_now: now });
});
r.post('/attempts/:id/extend', staff, async (req, res) => {
  const { minutes } = check(z.object({ minutes: z.number().int().min(1).max(120) }), req.body);
  const t = await one(
    `
      select t.*, a.course_id, a.closes_at, a.title, u.name
      from attempts t
      join assessments a on a.id=t.assessment_id
      join users u on u.id=t.student_id
      where t.id=$1
    `,
    [id(req.params.id)],
  );
  if (!t) fail(404, 'Attempt not found');
  await courseFor(req.user, t.course_id, { write: true });
  await seatFor(req.user, t.course_id, t.student_id);
  if (+t.deadline_at >= +t.closes_at) fail(409, 'The test itself closes at that moment. Move the closing time first.');
  // One statement, so time cannot be added to a paper that is being handed in.
  const row = await one(
    `
      update attempts
      set deadline_at = least(
        deadline_at + $2 * interval '1 minute',
          (select a.closes_at from assessments a where a.id = attempts.assessment_id)
      )
      where id=$1 and submitted_at is null and deadline_at > now()
      returning deadline_at
    `,
    [t.id, minutes],
  );
  if (!row) fail(409, 'This paper is already submitted.');
  await log(req.user.id, 'attempt.extend', `${minutes} min for ${t.name}, ${t.title}`);
  publish('clock', { to: { user: t.student_id } });
  res.json(row);
});
r.post('/assessments/:id/closing', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  const { closes_at } = check(z.object({ closes_at: z.coerce.date() }), req.body);
  if (!['open', 'scheduled'].includes(a.phase)) fail(409, 'Only a test that has not closed yet can be extended.');
  if (closes_at <= new Date(a.closes_at)) fail(400, 'Choose a time later than the current closing time.');
  (await one('update assessments set closes_at=$2 where id=$1 and closes_at > now() returning id', [
    a.id,
    closes_at,
  ])) ?? fail(409, 'This test has just closed.');
  await log(req.user.id, 'assessment.extend', `${a.course_code}: ${a.title}`);
  res.json({ ok: true });
});
r.post('/assessments/:id/copy', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  const copy = await tx(async (c) => {
    const n = await one(
      `
        insert into assessments (
          course_id,title,instructions,duration_min,pass_pct,negative_pct,shuffle,release_mode,max_attempts,
            guard,partial,draw,one_way,calculator,opens_at,closes_at
        )
        select course_id, left('Copy of ' || title, 200), instructions, duration_min, pass_pct, negative_pct,
          shuffle, release_mode, max_attempts, guard, partial, draw, one_way, calculator,
          now() + interval '1 day', now() + interval '8 days'
        from assessments
        where id=$1
        returning id
      `,
      [a.id],
      c,
    );
    await c.query(
      `
        insert into assessment_questions (assessment_id, question_id, position, marks)
        select $2, question_id, position, marks
        from assessment_questions
        where assessment_id=$1
      `,
      [a.id, n.id],
    );
    await c.query('insert into assessment_batches select $2, batch_id from assessment_batches where assessment_id=$1', [
      a.id,
      n.id,
    ]);
    return n;
  });
  res.status(201).json(copy);
});

// ---- the question bank as a spreadsheet ----
// e and f came later, so they stand last
const COLS = ['topic', 'question', 'a', 'b', 'c', 'd', 'answer', 'explanation', 'difficulty', 'use', 'e', 'f'];
r.get('/courses/:id/questions.csv', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  const rows = await many(
    `
      select q.*, t.name as topic
      from questions q
      join topics t on t.id=q.topic_id
      where q.course_id=$1 and q.status='approved'
      order by t.id, q.id
    `,
    [c.id],
  );
  res
    .set('Content-Disposition', `attachment; filename="${c.code.replace(/[^\w-]/g, '')}-questions.csv"`)
    .type('text/csv')
    .send(
      toCsv([
        COLS,
        ...rows.map((q) => [
          q.topic,
          q.text,
          ...[0, 1, 2, 3].map((i) => q.options[i] ?? ''),
          keyText(q),
          q.explanation,
          q.difficulty,
          q.pool === 'practice' ? 'practice' : 'test',
          q.options[4] ?? '',
          q.options[5] ?? '',
        ]),
      ]),
    );
});
r.post('/courses/:id/questions/import', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      text: z.string().min(1, 'Paste at least one question.').max(300_000),
      dry_run: z.boolean().default(false),
      for_paper: z.boolean().default(false),
      topic: z.string().trim().max(100).default(''),
      difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
      pool: z.enum(['exam', 'practice']).default('exam'),
    }),
    req.body,
  );
  // Either rows from a spreadsheet with column names, or a question paper as people type it.
  const { text, dry_run } = b,
    table = parseTable(text);
  let rows = table.rows;
  if (table.names.length > 2 && table.names.includes('question')) {
    for (const n of ['question', 'a', 'b', 'answer'])
      if (!table.names.includes(n)) fail(400, `The first row must name the columns. "${n}" is missing.`);
    if (!rows.length) fail(400, 'There are no rows under the column names.');
  } else {
    rows = parsePaper(text).map((q) => ({ ...q, question: q.text }));
    if (!rows.length) fail(400, 'No question was found in this text.');
  }
  if (rows.length > 300) fail(400, 'Import at most 300 questions at a time.');
  const topics = await many('select id, name from topics where course_id=$1', [c.id]);
  const bank = new Map(
      (
        await many(
          `
            select id, lower(text) as t, (status='approved' and pool='exam') as ready
            from questions
            where course_id=$1
            order by id
          `,
          [c.id],
        )
      ).map((x) => [x.t, x]),
    ),
    seen = new Set();
  const problems = [],
    good = [];
  for (const row of rows) {
    const bad = (message) => problems.push({ line: row.line, message });
    const name = (row.topic || b.topic).slice(0, 100);
    if (!name) {
      bad('choose a topic for the questions that do not name one');
      continue;
    }
    let topic = topics.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (!topic) topics.push((topic = { id: undefined, name }));
    const p = QuestionIn.safeParse({
      topic_id: topic.id,
      topic: topic.name,
      text: row.question,
      ...readKey(
        row.answer,
        row.options ??
          'abcdef'
            .split('')
            .map((k) => row[k])
            .filter((x) => x?.trim()),
      ),
      explanation: row.explanation ?? '',
      difficulty: (row.difficulty || b.difficulty).toLowerCase(),
      pool: row.use ? (/^practice$/i.test(row.use) ? 'practice' : 'exam') : b.pool,
    });
    if (!p.success) {
      const i = p.error.issues[0];
      bad(
        ['correct', 'key'].includes(i.path[0])
          ? 'the answer is missing or not one of the options. Add a line such as "Answer: B", "Answer: A, C" or "Answer: 3.5"'
          : `${i.path[0]}: ${i.message}`,
      );
      continue;
    }
    const key = p.data.text.toLowerCase(),
      known = bank.get(key);
    if (seen.has(key)) {
      bad('this question is in the text twice');
      continue;
    }
    if (known && !b.for_paper) {
      bad('this question is already in the bank');
      continue;
    }
    seen.add(key);
    good.push({ ...p.data, ...(known?.ready && { id: known.id }) }); // a paper takes the question that is there
  }
  const made = topics.filter((x) => !x.id && good.some((q) => q.topic === x.name)).map((x) => x.name);
  if (problems.length || dry_run || b.for_paper)
    return res.json({
      added: 0,
      ready: problems.length ? 0 : good.length,
      known: good.filter((q) => q.id).length,
      problems: problems.slice(0, 50),
      new_topics: made,
      preview: good.slice(0, 300),
    });
  for (const name of made) {
    const t = await topicIn(c.id, { topic: name });
    for (const q of good) if (q.topic === name) q.topic_id = t.id;
  }
  const rowsIn = await many(
    `
      insert into questions (
        course_id,topic_id,text,kind,options,correct,key,explanation,difficulty,pool,created_by
      )
      select $1, d.topic_id, d.text, d.kind, d.options, d.correct, nullif(d.key, 'null'::jsonb),
        d.explanation, d.difficulty, d.pool, $2
      from jsonb_to_recordset($3::jsonb) as d(
        topic_id int, text text, kind text, options jsonb, correct int, key jsonb, explanation text,
          difficulty text, pool text
      )
      returning id
    `,
    [c.id, req.user.id, JSON.stringify(good)],
  );
  await log(req.user.id, 'question.import', `${c.code}: ${good.length} questions`);
  res.status(201).json({ added: good.length, ready: 0, problems: [], ids: rowsIn.map((x) => x.id) });
});

// ---- questions that students think are wrong ----
r.get('/courses/:id/question-reports', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  res.json(
    await many(
      `
        select r.id, r.note, r.created_at, u.name, q.text, q.kind, q.options, q.correct, q.key
        from question_reports r
        join questions q on q.id=r.question_id
        join users u on u.id=r.student_id
        where q.course_id=$1 and r.resolved_at is null and sees_seat($2, q.course_id, r.student_id)
        order by r.id
      `,
      [c.id, req.user.id],
    ),
  );
});
r.post('/question-reports/:id/resolve', staff, async (req, res) => {
  const x = await one(
    'select r.id, q.course_id from question_reports r join questions q on q.id=r.question_id where r.id=$1',
    [id(req.params.id)],
  );
  if (!x) fail(404, 'Report not found');
  await courseFor(req.user, x.course_id, { write: true });
  await one('update question_reports set resolved_at=now() where id=$1 returning id', [x.id]);
  res.json({ ok: true });
});
export default r;
