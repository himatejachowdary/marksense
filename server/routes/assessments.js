import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow } from '../auth.js';
import { BatchIds, check, courseFor, fail, id, targets, text } from '../http.js';
import { recount, sweepExpired } from '../grading.js';
import { ANSWERED } from '../answers.js';
import { checkPapers } from '../integrity.js';
import { publish } from '../live.js';
import { toCsv } from '../csv.js';
import { QuestionIn, addQuestion, assertNotFrozen, changeQuestion, countAi, topicIn } from './questions.js';
import { aiReady } from '../ai.js';
import { readResults } from '../drafts.js';
import { studentTests } from './student.js';

const r = Router();
const staff = allow('admin', 'instructor');

const AssessmentIn = z
  .object({
    title: text(200),
    instructions: z.string().trim().max(3000).default(''),
    duration_min: z.number().int().min(1).max(1440),
    pass_pct: z.number().int().min(1).max(100),
    negative_pct: z.number().int().min(0).max(100).default(0),
    shuffle: z.boolean().default(true),
    opens_at: z.coerce.date(),
    closes_at: z.coerce.date(),
    release_mode: z.enum(['manual', 'on_close']).default('manual'),
    max_attempts: z.number().int().min(1).max(5).default(1),
    guard: z.boolean().default(false),
    partial: z.boolean().default(false),
    draw: z.number().int().min(1).max(100).nullable().default(null),
    one_way: z.boolean().default(false),
    calculator: z.boolean().default(false),
    entry_code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4,12}$/, 'needs 4 to 12 letters or numbers')
      .nullable()
      .default(null),
    // A question from the bank has an id. With `question` it is new, or changed (then with its id too), and
    // goes to the bank first.
    questions: z
      .array(
        z
          .object({
            id: z.number().int().optional(),
            marks: z.number().int().min(1).max(20),
            question: QuestionIn.optional(),
          })
          .refine((q) => q.id || q.question, 'Choose or write a question.'),
      )
      .max(200)
      .default([]),
    batch_ids: BatchIds,
  })
  .refine((a) => a.closes_at > a.opens_at, 'The closing time must be after the opening time.');

/**
 * `batches` are the sections a test is for, as far as this person sees them; an empty list with `everyone`
 * means the whole course. Changing the test itself needs all of its sections: a teacher of Alpha must not close
 * a test that Beta is writing too.
 */
export async function assessmentFor(user, aid, opts = { write: true }) {
  const a = await one(
    `
      select s.*, sees_test($2, s.id) as seen,
        (select count(*)::int from assessment_batches x where x.assessment_id=s.id) as for_n,
        coalesce(
          (
            select json_agg(json_build_object('id', b.id, 'name', b.name) order by b.name)
            from assessment_batches x
            join batches b on b.id=x.batch_id
            where x.assessment_id=s.id and sees_batch($2, s.course_id, b.id)
          ),
            '[]'
        ) as batches
      from assessment_state s
      where s.id=$1
    `,
    [id(aid), user.id],
  );
  if (!a?.seen) fail(404, 'Assessment not found');
  const course = await courseFor(user, a.course_id, opts);
  const { seen: _s, for_n, ...rest } = a;
  const can_edit = course.whole || (for_n ? for_n === a.batches.length : !course.batches.length);
  if (opts.write && !can_edit)
    fail(403, 'This test is also for sections that you do not teach. The department admin can change it.');
  return { ...rest, everyone: !for_n, can_edit, course_code: course.code, course_title: course.title, course };
}
/** One student of a test, for actions on a single paper. Needs only the right to see that student. */
export async function seatFor(user, courseId, studentId) {
  if (!(await one('select 1 where sees_seat($1,$2,$3)', [user.id, courseId, studentId])))
    fail(404, 'Student not found in this course');
}
const when = (d) =>
  new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const audience = (a) => ({ course: a.course_id, batches: a.batches.map((b) => b.id) });
async function saveBatches(c, assessmentId, ids) {
  await c.query('delete from assessment_batches where assessment_id=$1', [assessmentId]);
  if (ids[0]) await c.query('insert into assessment_batches select $1, unnest($2::int[])', [assessmentId, ids]);
}

const LIST = `
  select s.*, c.code, c.title as course, c.department_id, d.code as department_code, d.name as department,
    (
      select count(*)::int
      from attempts t
      where t.assessment_id=s.id and t.submitted_at is not null and t.counts
        and (w.whole or sees_seat($1, s.course_id, t.student_id))
    ) as submissions,
    (
      select count(*)::int
      from enrollments e
      where e.course_id=s.course_id and test_for(s.id, e.batch_id)
        and (w.whole or sees_seat($1, s.course_id, e.student_id))
    ) as students,
    (
      select string_agg(b.name, ', ' order by b.name)
      from assessment_batches x
      join batches b on b.id=x.batch_id
      where x.assessment_id=s.id and (w.whole or sees_batch($1, s.course_id, b.id))
    ) as sections,
    (
      select round(avg(t.pct)::numeric,1)::float8
      from attempts t
      where t.assessment_id=s.id and t.submitted_at is not null and t.counts
        and (w.whole or sees_seat($1, s.course_id, t.student_id))
    ) as average
  from assessment_state s
  join courses c on c.id=s.course_id
  left join departments d on d.id=c.department_id
  cross join lateral (select whole_course($1, c.id) as whole offset 0) w
`;
/** Every assessment this teacher or admin may see, newest first, over all courses. */
r.get('/assessments', staff, async (req, res) => {
  res.json(
    await many(
      `
        ${LIST}
        where not c.archived and sees_course($1, c.id) and (w.whole or sees_test($1, s.id))
        order by s.opens_at desc, s.id desc
        limit 500
      `,
      [req.user.id],
    ),
  );
});
r.get('/courses/:id/assessments', async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  if (req.user.role === 'student') {
    await sweepExpired();
    return res.json(await studentTests(req.user.id, c.id));
  }
  res.json(
    await many(`${LIST} where s.course_id=$2 and sees_test($1, s.id) order by s.opens_at desc, s.id desc`, [
      req.user.id,
      c.id,
    ]),
  );
});

/** The rules of a test as columns, so that a new one and a changed one never differ. */
const RULES = [
  'title',
  'instructions',
  'duration_min',
  'pass_pct',
  'negative_pct',
  'shuffle',
  'opens_at',
  'closes_at',
  'release_mode',
  'max_attempts',
  'guard',
  'partial',
  'draw',
  'entry_code',
  'one_way',
  'calculator',
];
const rulesOf = (b) => RULES.map((k) => b[k]);
/** New and changed questions go to the bank, then all of them into the test. Returns their ids in order. */
async function saveQuestions(c, course, user, assessmentId, list) {
  const questions = [];
  for (const { id: known, marks, question: q } of list) {
    let qid = known;
    if (q) {
      const t = await topicIn(course.id, q, c);
      if (!known) qid = (await addQuestion(course.id, t.id, { ...q, pool: 'exam' }, user.id, c)).id;
      else {
        if (!(await one('select 1 from questions where id=$1 and course_id=$2', [known, course.id], c)))
          fail(404, 'Question not found');
        await assertNotFrozen({ id: known }, c);
        await changeQuestion(known, t.id, { ...q, pool: 'exam' }, c);
      }
    }
    questions.push({ id: qid, marks });
  }
  if (new Set(questions.map((q) => q.id)).size < questions.length)
    fail(400, 'One question is in this assessment twice.');
  await c.query('delete from assessment_questions where assessment_id=$1', [assessmentId]);
  await c.query(
    `insert into assessment_questions (assessment_id, question_id, position, marks)
    select $1, x.id, x.position, x.marks from jsonb_to_recordset($2::jsonb) as x(id int, position int, marks int)`,
    [assessmentId, JSON.stringify(questions.map((q, i) => ({ ...q, position: i + 1 })))],
  );
  return questions.map((q) => q.id);
}
r.post('/courses/:id/assessments', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(AssessmentIn, req.body),
    to = targets(c, b.batch_ids);
  const row = await tx(async (t) => {
    const a = await one(
      `
        insert into assessments (course_id, ${RULES.join(', ')})
        values ($1, ${RULES.map((_, i) => `$${i + 2}`).join(', ')})
        returning id
      `,
      [c.id, ...rulesOf(b)],
      t,
    );
    const ids = await saveQuestions(t, c, req.user, a.id, b.questions);
    await saveBatches(t, a.id, to);
    return { ...a, questions: ids };
  });
  res.status(201).json(row);
});

r.get('/assessments/:id', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id, {});
  a.choices = a.course.batches;
  delete a.course;
  a.questions = await many(
    `
      select q.id, q.text, q.kind, q.options, q.correct, q.key, q.explanation, q.source_quote,
        q.quote_verified, q.difficulty, q.topic_id, t.name as topic, aq.marks,
        exists (
          select 1
          from assessment_questions x
          join assessments y on y.id=x.assessment_id
          where x.question_id=q.id and y.status='published'
        ) as frozen
      from assessment_questions aq
      join questions q on q.id=aq.question_id
      join topics t on t.id=q.topic_id
      where aq.assessment_id=$1
      order by aq.position
    `,
    [a.id],
  );
  res.json(a);
});
r.put('/assessments/:id', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  const b = check(AssessmentIn, req.body),
    to = targets(a.course, b.batch_ids);
  const questions = await tx(async (t) => {
    const ok = await one(
      `
        update assessments
        set ${RULES.map((k, i) => `${k}=$${i + 2}`).join(', ')}
        where id=$1 and status='draft'
        returning id
      `,
      [a.id, ...rulesOf(b)],
      t,
    );
    if (!ok) fail(409, 'Published assessments cannot be edited.');
    const ids = await saveQuestions(t, a.course, req.user, a.id, b.questions);
    await saveBatches(t, a.id, to);
    return ids;
  });
  res.json({ ok: true, questions });
});
r.delete('/assessments/:id', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  if (!(await one("delete from assessments where id=$1 and status='draft' returning id", [a.id])))
    fail(409, 'Only drafts can be deleted.');
  res.json({ ok: true });
});

r.post('/assessments/:id/publish', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  if (a.status !== 'draft') fail(409, 'This assessment is already published.');
  if (!a.question_count) fail(409, 'Add at least one question before publishing.');
  if (new Date(a.closes_at) <= new Date()) fail(409, 'The closing time has already passed. Choose a later one.');
  if (
    a.question_count < a.pool_count &&
    (await one('select count(distinct marks)::int as n from assessment_questions where assessment_id=$1', [a.id])).n > 1
  )
    fail(409, 'Each student gets other questions, so all of them need the same marks.');
  const bad = await one(
    `
      select count(*)::int as n
      from assessment_questions aq
      join questions q on q.id=aq.question_id
      where aq.assessment_id=$1 and q.status <> 'approved'
    `,
    [a.id],
  );
  if (bad.n)
    fail(
      409,
      `${bad.n === 1 ? 'One question is' : `${bad.n} questions are`} not approved yet. Review before publishing.`,
    );
  await one("update assessments set status='published' where id=$1 returning id", [a.id]);
  await log(req.user.id, 'assessment.publish', `${a.course_code}: ${a.title}`);
  publish('test', {
    ...audience(a),
    by: req.user.id,
    title: a.title,
    text: new Date(a.opens_at) <= new Date() ? 'is open now' : 'has been announced',
    url: '/assessments',
    mail: {
      subject: `New assessment: ${a.title}`,
      lines: [
        `${a.course_title} (${a.course_code})`,
        `Opens ${when(a.opens_at)}\nCloses ${when(a.closes_at)}\nTime to write: ${a.duration_min} minutes, ${a.question_count} questions`,
      ],
      button: ['See my assessments', '/assessments'],
    },
  });
  res.json({ ok: true });
});

r.post('/assessments/:id/close', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  if (a.phase !== 'open') fail(409, 'Only an open assessment can be closed.');
  await tx(async (t) => {
    await t.query('update assessments set closes_at=now() where id=$1', [a.id]);
    await t.query(
      'update attempts set deadline_at=now() where assessment_id=$1 and submitted_at is null and deadline_at > now()',
      [a.id],
    );
  });
  await sweepExpired();
  await log(req.user.id, 'assessment.close', `${a.course_code}: ${a.title}`);
  publish('clock', audience(a));
  res.json({ ok: true });
});

r.post('/assessments/:id/release', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  // Releasing shows the answer key, so nobody may still be able to sit the paper.
  if (a.phase !== 'closed')
    fail(409, 'Close the assessment first. Releasing results shows students the correct answers.');
  await sweepExpired();
  await one('update assessments set released_at=coalesce(released_at, now()) where id=$1 returning id', [a.id]);
  await log(req.user.id, 'assessment.release', `${a.course_code}: ${a.title}`);
  publish('result', {
    ...audience(a),
    by: req.user.id,
    title: a.title,
    text: 'results are out',
    url: '/assessments',
    mail: {
      subject: `Results are out: ${a.title}`,
      lines: [
        `${a.course_title} (${a.course_code})`,
        'Your marks, the correct answers and the topics to work on next are on your page.',
      ],
      button: ['See my result', '/assessments'],
    },
  });
  res.json({ ok: true });
});

/** How each question worked. `mine` is the test, the person who asks, the course and one section or 0. */
async function itemsOf(mine) {
  // Item analysis. "gap" compares the stronger half of the class with the weaker half:
  // a good question is answered right more often by the stronger half.
  const items = await many(
    `
      with done as (
        select id, ntile(2) over (order by pct desc, id) as half
        from attempts
        where assessment_id=$1 and submitted_at is not null and counts and sees_seat($2, $3, student_id, $4)
      )
      select q.id, q.text, q.kind, q.options, q.correct, q.key, tp.name as topic, q.difficulty,
        count(d.id)::int as answered_by, count(*) filter (where an.is_correct)::int as right_count,
        count(*) filter (where d.id is not null and not ${ANSWERED('an')})::int as skipped,
        round(avg(an.seconds) filter (where an.seconds > 0))::int as seconds,
        coalesce(
          json_agg(
            coalesce(to_jsonb(an.chosen), an.reply)
          ) filter (where d.id is not null and ${ANSWERED('an')}),
            '[]'
        ) as given,
        round(
          100*(
            coalesce(
              avg((coalesce(an.is_correct,false))::int) filter (where d.half=1),0
            ) - coalesce(avg((coalesce(an.is_correct,false))::int) filter (where d.half=2),0)
          )
        )::int as gap
      from assessment_questions aq
      join questions q on q.id=aq.question_id
      join topics tp on tp.id=q.topic_id
      left join (answers an join done d on d.id=an.attempt_id) on an.question_id=q.id
      where aq.assessment_id=$1
      group by q.id, tp.name, aq.position
      order by aq.position
    `,
    mine,
  );
  // How often each option was chosen. For a number: the wrong numbers that came up most.
  for (const q of items) {
    const times = new Map();
    for (const x of q.given.flat()) times.set(x, (times.get(x) ?? 0) + 1);
    q.picks = q.options.map((_, i) => times.get(i) ?? 0);
    if (q.kind === 'number') q.numbers = [...times].sort((x, y) => y[1] - x[1]).slice(0, 4);
    delete q.given;
  }
  return items;
}
r.get('/assessments/:id/results', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id, {});
  delete a.course;
  const batch = Number(req.query.batch) || 0,
    mine = [a.id, req.user.id, a.course_id, batch];
  await sweepExpired();
  // One row per student: the paper that counts, or the newest one if the instructor cancelled it.
  const attempts = await many(
    `
      select u.id as student_id, u.name, u.roll_no,
        (
          select b.name
          from enrollments e
          join batches b on b.id=e.batch_id
          where e.course_id=$2 and e.student_id=u.id
        ) as section,
        t.id as attempt_id, t.started_at, t.submitted_at, t.auto_submitted, t.focus_losses, t.score,
        t.score_was, t.max_score, t.pct, t.passed, t.voided, t.review, t.review_note, t.attempt_no,
        extract(epoch from t.submitted_at - t.started_at)::int as seconds,
        (select count(*)::int from attempts x where x.assessment_id=$1 and x.student_id=u.id) as sat,
        $3 + coalesce(
          (select extra from extra_attempts e where e.assessment_id=$1 and e.student_id=u.id), 0
        ) as allowed
      from users u
      left join lateral (
        select *
        from attempts x
        where x.assessment_id=$1 and x.student_id=u.id
        order by x.counts desc, x.id desc
        limit 1
      ) t on true
      where (
        t.id is not null
          or u.id in (
            select e.student_id from enrollments e where e.course_id=$2 and test_for($1, e.batch_id)
          )
      )
        and u.role='student' and sees_seat($4, $2, u.id, $5)
      order by t.voided nulls last, t.pct desc nulls last, u.roll_no
    `,
    [a.id, a.course_id, a.max_attempts, req.user.id, batch],
  );
  const checks = await checkPapers([a.id]);
  for (const t of attempts) {
    const x = checks.get(t.attempt_id);
    t.level = x?.level ?? 0;
    t.signs = x?.signs ?? [];
  }
  const topics = await many(
    `
      select tp.id as topic_id, tp.name as topic, sum(ts.earned)::int as earned, sum(ts.marks)::int as marks,
        round(100.0*sum(ts.earned)/sum(ts.marks),1)::float8 as pct
      from topic_scores ts
      join topics tp on tp.id=ts.topic_id
      where ts.assessment_id=$1 and sees_seat($2, $3, ts.student_id, $4)
      group by tp.id
      order by tp.id
    `,
    mine,
  );
  const previous = await one(
    `
      select s.id, s.title, round(avg(t.pct)::numeric,1)::float8 as average
      from assessment_state s
      join attempts t on t.assessment_id=s.id and t.counts and t.submitted_at is not null
      where s.course_id=$1 and s.closes_at < $2 and s.id<>$3 and sees_test($4, s.id)
        and sees_seat($4, $1, t.student_id, $5)
        and exists (select 1 from attempts y where y.assessment_id=$3 and y.student_id=t.student_id)
      group by s.id, s.title, s.closes_at
      order by s.closes_at desc
      limit 1
    `,
    [a.course_id, a.closes_at, a.id, req.user.id, batch],
  );
  const items = await itemsOf(mine);
  if (req.query.format === 'csv') {
    const marks = await many(
      `
        select an.attempt_id, an.question_id, an.marks_awarded
        from answers an
        join attempts t on t.id=an.attempt_id
        where t.assessment_id=$1 and t.submitted_at is not null
      `,
      [a.id],
    );
    const by = new Map(marks.map((m) => [`${m.attempt_id}-${m.question_id}`, m.marks_awarded]));
    res.set('Content-Disposition', `attachment; filename="test-${a.id}.csv"`).type('text/csv');
    return res.send(
      toCsv([
        [
          'Roll number',
          'Name',
          'Section',
          'Score',
          'Out of',
          'Percent',
          'Passed',
          'Minutes used',
          'Attempts',
          'To check',
          ...items.map((q, i) => `Q${i + 1} ${q.topic}`),
        ],
        ...attempts.map((t) => [
          t.roll_no,
          t.name,
          t.section ?? '',
          ...(t.submitted_at && !t.voided
            ? [
                t.score,
                t.max_score,
                t.pct,
                t.passed ? 'yes' : 'no',
                Math.round(t.seconds / 6) / 10,
                t.sat,
                t.review ?? t.signs.join('; '),
                ...items.map((q) => by.get(`${t.attempt_id}-${q.id}`) ?? ''),
              ]
            : [t.voided ? 'cancelled' : 'absent']),
        ]),
      ]),
    );
  }
  res.json({ assessment: a, attempts, items, topics, previous: previous ?? null, ai: aiReady() });
});
/** The AI reads the numbers of a test, without names, and says what the class misunderstood. Nothing is stored. */
r.post('/assessments/:id/ai/notes', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id, {}),
    batch = check(z.object({ batch: z.coerce.number().int().min(0).default(0) }), req.body).batch,
    mine = [a.id, req.user.id, a.course_id, batch];
  if (!aiReady()) fail(503, 'No AI key is set yet. The main admin sets one under System.');
  const items = (await itemsOf(mine)).filter((q) => q.answered_by > 0);
  const all = await one(
    `
      select count(*)::int as n, round(avg(pct)::numeric,1)::float8 as average
      from attempts
      where assessment_id=$1 and submitted_at is not null and counts and sees_seat($2, $3, student_id, $4)
    `,
    mine,
  );
  if (all.n < 3) fail(409, 'At least three papers are needed for this.');
  await countAi(req, 'ai.help', `read the results of ${a.title}`);
  res.json(
    await readResults({ course: a.course?.title ?? '', title: a.title, students: all.n, average: all.average, items }),
  );
});

/** The instructor's decision about one paper: nothing wrong, cancel it, or take the decision back. */
r.post('/papers/:id/review', staff, async (req, res) => {
  const b = check(
    z.object({ decision: z.enum(['cleared', 'cancelled', 'none']), note: z.string().trim().max(500).default('') }),
    req.body,
  );
  const t = await one('select t.*, u.name from attempts t join users u on u.id=t.student_id where t.id=$1', [
    id(req.params.id),
  ]);
  if (!t) fail(404, 'Paper not found');
  const a = await assessmentFor(req.user, t.assessment_id, {});
  await seatFor(req.user, a.course_id, t.student_id);
  if (!t.submitted_at) fail(409, 'This student is still writing.');
  if (b.decision === 'cancelled' && b.note.length < 5) fail(400, 'Write a short reason. The student will see it.');
  await tx(async (c) => {
    await c.query(
      `
        update attempts
        set review=$2, review_note=$3, voided=$4, reviewed_by=$5, counts = counts and not $4
        where id=$1
      `,
      [t.id, b.decision === 'none' ? null : b.decision, b.note || null, b.decision === 'cancelled', req.user.id],
    );
    await recount(c, t.assessment_id, t.student_id);
  });
  await log(req.user.id, `paper.${b.decision}`, `${t.name}, ${a.title}`);
  if (b.decision === 'cancelled')
    publish('test', {
      to: { user: t.student_id },
      title: a.title,
      text: 'your paper was cancelled by the instructor',
      url: `/results/${t.id}`,
    });
  res.json({ ok: true });
});
/**
 * Changes the marks of one paper, with a reason. The student's open page shows the new marks at once if results
 * are out.
 * The answers and topic percentages stay as they were graded. Entering the first marks again takes the change back. */
r.post('/papers/:id/marks', staff, async (req, res) => {
  const t = await one('select t.*, u.name from attempts t join users u on u.id=t.student_id where t.id=$1', [
    id(req.params.id),
  ]);
  if (!t) fail(404, 'Paper not found');
  const a = await assessmentFor(req.user, t.assessment_id, {});
  await seatFor(req.user, a.course_id, t.student_id);
  if (!t.submitted_at || t.voided) fail(409, t.voided ? 'This paper is cancelled.' : 'This student is still writing.');
  const b = check(
    z.object({
      score: z.number().min(0).max(t.max_score, `can be at most ${t.max_score}`),
      note: z.string().trim().max(500).default(''),
    }),
    req.body,
  );
  const first = t.score_was ?? t.score,
    back = b.score === first;
  if (!back && b.note.length < 5) fail(400, 'Write a short reason. The student will see it.');
  await tx(async (c) => {
    await c.query(
      `
        update attempts
        set score=$2, pct=round((100*$2::float8/max_score)::numeric,1)::float8,
          passed=100*$2::float8/max_score >= $3::int, score_was=$4, marks_note=$5
        where id=$1
      `,
      [t.id, b.score, a.pass_pct, back ? null : first, back ? null : b.note],
    );
    await recount(c, t.assessment_id, t.student_id);
  });
  await log(req.user.id, 'paper.marks', `${t.name}, ${a.title}: ${t.score} to ${b.score}`);
  if (a.phase === 'released' || a.released)
    publish('result', {
      to: { user: t.student_id },
      title: a.title,
      text: 'your marks were changed',
      url: `/results/${t.id}`,
      mail: {
        subject: `Your marks were changed: ${a.title}`,
        lines: [
          `${a.course_title} (${a.course_code})`,
          'Your instructor changed the marks of your paper and wrote a reason. Both are on your result page.',
        ],
        button: ['See my result', `/results/${t.id}`],
      },
    });
  res.json({ ok: true });
});
/** One more chance for one student while the test is open. */
r.post('/assessments/:id/students/:sid/another', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id, {});
  if (a.phase !== 'open') fail(409, 'The test must be open. Move its closing time first.');
  const s = await one(
    `
      select u.id, u.name
      from users u
      join enrollments e on e.student_id=u.id and e.course_id=$2
      where u.id=$1 and test_for($3, e.batch_id) and sees_seat($4, $2, u.id)
    `,
    [id(req.params.sid), a.course_id, a.id, req.user.id],
  );
  if (!s) fail(404, 'Student not found in this course');
  await one(
    `
      insert into extra_attempts (assessment_id, student_id)
      values ($1,$2)
      on conflict (assessment_id, student_id) do update set extra=extra_attempts.extra+1
      returning extra
    `,
    [a.id, s.id],
  );
  await log(req.user.id, 'attempt.another', `${s.name}, ${a.title}`);
  publish('test', { to: { user: s.id }, title: a.title, text: 'you may sit it once more', url: '/assessments' });
  res.json({ ok: true });
});
/** Raises the number of attempts of a running test. It never goes down: somebody may already have used theirs. */
r.post('/assessments/:id/attempts', staff, async (req, res) => {
  const a = await assessmentFor(req.user, req.params.id);
  const { max_attempts } = check(z.object({ max_attempts: z.number().int().min(1).max(5) }), req.body);
  if (!['open', 'scheduled'].includes(a.phase)) fail(409, 'Only a test that has not closed yet can be changed.');
  if (max_attempts <= a.max_attempts) fail(400, `Choose more than ${a.max_attempts}.`);
  await one('update assessments set max_attempts=$2 where id=$1 returning id', [a.id, max_attempts]);
  await log(req.user.id, 'assessment.attempts', `${a.course_code}: ${a.title}, now ${max_attempts}`);
  res.json({ ok: true });
});
export default r;
