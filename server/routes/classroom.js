import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow } from '../auth.js';
import { BatchIds, check, courseFor, fail, id, targets, text } from '../http.js';
import { progress, publish } from '../live.js';
import { generateTasks } from '../ai.js';
import { lookForCopies, matchesFor, sideBySide } from '../alike.js';
import { readUpload, upload } from '../upload.js';
import { AiIn, aiSource, notesOf, topicIn } from './questions.js';

// Everything around the lesson: sections, classes with attendance, written work and polls. (The tables and
// addresses say "assignments"; people read "written work".)
const r = Router();
const staff = allow('admin', 'instructor'),
  student = allow('student');
const Search = z.object({ course: z.string().max(12).default('') });
/** Courses this person may see. $1 is the user id, $2 the role, $3 one course or ''. */
const MINE = `(not c.archived and ($3='' or c.id::text=$3) and sees_course($1, c.id) and $2::text is not null)`;
/** Something for one section is hidden from the students and teachers of the others. */
const MY_BATCH = (t) => `sees_batch($1, ${t}.course_id, ${t}.batch_id)`;
/** The students a class or an assignment is meant for. */
const EXPECTED = (t) =>
  `
    (
      select count(*)::int
      from enrollments e
      where e.course_id=${t}.course_id and (${t}.batch_id is null or e.batch_id=${t}.batch_id)
        and sees_seat($1, e.course_id, e.student_id)
    )
  `;
const args = (req) => [req.user.id, req.user.role, check(Search, req.query).course];
const Link = z
  .union([
    z.literal(''),
    z
      .string()
      .trim()
      .max(500)
      .regex(/^https?:\/\/\S+$/i, 'must be a full address that starts with https://'),
  ])
  .default('');

/** Loads a row that belongs to a course, after checking the course. */
async function owned(table, req, write) {
  const row = await one(`select * from ${table} where id=$1`, [id(req.params.id)]);
  if (!row) fail(404, 'Not found');
  const course = await courseFor(req.user, row.course_id, { write });
  if (!(await one('select 1 where sees_batch($1,$2,$3)', [req.user.id, row.course_id, row.batch_id])))
    fail(404, 'Not found');
  if (write && !row.batch_id && !course.whole && course.batches.length)
    fail(403, 'This is for the whole course. The department admin can change it.');
  return { row, course };
}

// ---- sections of a course. Admins decide them, see college.js ----
r.get('/courses/:id/batches', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  res.json({
    batches: await many(
      `
        select b.id, b.name, b.section_id, u.name as teacher,
          (select count(*)::int from enrollments e where e.batch_id=b.id) as students,
          (
            select round(avg(t.pct)::numeric,1)::float8
            from attempts t
            join assessments a on a.id=t.assessment_id
            join enrollments e on e.course_id=a.course_id and e.student_id=t.student_id
            where a.course_id=b.course_id and e.batch_id=b.id and t.counts and t.submitted_at is not null
          ) as average
        from batches b
        left join users u on u.id=b.instructor_id
        where b.course_id=$1 and sees_batch($2, b.course_id, b.id)
        order by b.name
      `,
      [c.id, req.user.id],
    ),
    students: await many(
      `
        select u.id, u.name, u.roll_no, e.batch_id
        from enrollments e
        join users u on u.id=e.student_id
        where e.course_id=$1 and sees_seat($2, $1, u.id)
        order by u.roll_no
      `,
      [c.id, req.user.id],
    ),
  });
});

// ---- classes and attendance ----
r.get('/classes', async (req, res) => {
  const list = await many(
    `
      select k.id, k.title, k.starts_at, k.duration_min, k.place, k.link, k.course_id, k.batch_id, c.code,
        c.title as course, b.name as batch,
        (select a.status from attendance a where a.session_id=k.id and a.student_id=$1) as mine,
        case when $2 <> 'student' then ${EXPECTED('k')} end as expected,
        case
          when $2 <> 'student' then (select count(*)::int from attendance a where a.session_id=k.id)
        end as marked,
        case
          when $2 <> 'student'
            then (
              select count(*)::int
              from attendance a
              where a.session_id=k.id and a.status in ('present','late')
            )
        end as came
      from class_sessions k
      join courses c on c.id=k.course_id
      left join batches b on b.id=k.batch_id
      where ${MINE} and ${MY_BATCH('k')} and k.starts_at > now() - interval '400 days'
      order by k.starts_at, k.id
    `,
    args(req),
  );
  res.json(list);
});
r.post('/courses/:id/classes', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      title: text(150),
      starts_at: z.coerce.date(),
      duration_min: z.number().int().min(10).max(480),
      batch_ids: BatchIds,
      place: z.string().trim().max(120).default(''),
      link: Link,
      weeks: z.number().int().min(1).max(20).default(1),
    }),
    req.body,
  );
  const to = targets(c, b.batch_ids);
  await tx(async (t) => {
    for (const batch of to)
      for (let w = 0; w < b.weeks; w++)
        await t.query(
          `
            insert into class_sessions (
              course_id, batch_id, title, starts_at, duration_min, place, link, created_by
            )
            values ($1,$2,$3,$4,$5,$6,$7,$8)
          `,
          [
            c.id,
            batch,
            b.title,
            new Date(+b.starts_at + w * 7 * 864e5),
            b.duration_min,
            b.place,
            b.link || null,
            req.user.id,
          ],
        );
    await log(req.user.id, 'class.create', `${c.code}: ${b.title}${b.weeks > 1 ? `, ${b.weeks} weeks` : ''}`, t);
  });
  publish('class', {
    course: c.id,
    batches: to,
    by: req.user.id,
    title: b.title,
    text: 'is a new class',
    url: '/classes',
  });
  res.status(201).json({ made: b.weeks * to.length });
});
r.patch('/classes/:id', staff, async (req, res) => {
  const { row, course } = await owned('class_sessions', req, true);
  const b = {
    ...row,
    ...check(
      z
        .object({
          title: text(150),
          starts_at: z.coerce.date(),
          duration_min: z.number().int().min(10).max(480),
          place: z.string().trim().max(120),
          link: Link.optional(),
        })
        .partial(),
      req.body,
    ),
  };
  await one(
    'update class_sessions set title=$2, starts_at=$3, duration_min=$4, place=$5, link=$6 where id=$1 returning id',
    [row.id, b.title, b.starts_at, b.duration_min, b.place, b.link || null],
  );
  await log(req.user.id, 'class.update', `${course.code}: ${b.title}`);
  res.json({ ok: true });
});
r.delete('/classes/:id', staff, async (req, res) => {
  const { row, course } = await owned('class_sessions', req, true);
  if (await one('select 1 from attendance where session_id=$1 limit 1', [row.id]))
    fail(409, 'Attendance was taken for this class, so it stays in the records.');
  await one('delete from class_sessions where id=$1 returning id', [row.id]);
  await log(req.user.id, 'class.delete', `${course.code}: ${row.title}`);
  res.json({ ok: true });
});
r.get('/classes/:id/attendance', staff, async (req, res) => {
  const { row, course } = await owned('class_sessions', req);
  res.json({
    ...row,
    code: course.code,
    course: course.title,
    batch: (await one('select name from batches where id=$1', [row.batch_id]))?.name ?? null,
    students: await many(
      `
        select u.id, u.name, u.roll_no, a.status,
          (
            select round(
              100.0*count(*) filter (where x.status in ('present','late'))/nullif(
                count(*) filter (where x.status <> 'excused'),0
              )
            )::int
            from attendance x
            join class_sessions s on s.id=x.session_id
            where x.student_id=u.id and s.course_id=$2
          ) as pct
        from users u
        left join attendance a on a.student_id=u.id and a.session_id=$1
        where a.student_id is not null
          or exists (
            select 1
            from enrollments e
            where e.student_id=u.id and e.course_id=$2 and ($3::int is null or e.batch_id=$3::int)
              and sees_seat($4, $2, u.id)
          )
        order by u.roll_no
      `,
      [row.id, row.course_id, row.batch_id, req.user.id],
    ),
  });
});
r.put('/classes/:id/attendance', staff, async (req, res) => {
  const { row, course } = await owned('class_sessions', req, true);
  if (+row.starts_at > Date.now() + 15 * 60_000)
    fail(409, 'You can take attendance from 15 minutes before the class starts.');
  const { marks } = check(
    z.object({
      marks: z
        .array(z.object({ student_id: z.number().int(), status: z.enum(['present', 'late', 'absent', 'excused']) }))
        .min(1, 'mark at least one student')
        .max(5000),
    }),
    req.body,
  );
  const known = new Set(
    (
      await many(
        `
          select student_id
          from enrollments
          where course_id=$1 and ($2::int is null or batch_id=$2::int)
          union
          select student_id
          from attendance
          where session_id=$3
        `,
        [row.course_id, row.batch_id, row.id],
      )
    ).map((x) => x.student_id),
  );
  if (marks.some((m) => !known.has(m.student_id))) fail(400, 'One of these students does not belong to this class.');
  await tx(async (t) => {
    await t.query(
      `
        insert into attendance (session_id, student_id, status, marked_by)
        select $1, x.student_id, x.status, $2
        from jsonb_to_recordset($3::jsonb) as x(student_id int, status text)
        on conflict (session_id, student_id) do update set status=excluded.status,
          marked_by=excluded.marked_by, marked_at=now()
      `,
      [row.id, req.user.id, JSON.stringify(marks)],
    );
    await log(
      req.user.id,
      'class.attendance',
      `${course.code}: ${row.title}, ${marks.filter((m) => ['present', 'late'].includes(m.status)).length} of ${marks.length} came`,
      t,
    );
  });
  res.json({ ok: true });
});

// ---- written work ----
/**
 * The questions of written work, each with its own marks. `guide` says what a full answer contains; students
 * never see it.
 */
const Tasks = z
  .array(
    z.object({ text: text(3000), marks: z.number().min(0.5).max(100), guide: z.string().trim().max(3000).default('') }),
  )
  .max(30, 'can be at most 30');
const total = (list) => list.reduce((n, q) => n + q.marks, 0);
const fits = (list) => {
  const n = total(list);
  return Number.isInteger(n) && n <= 100
    ? n
    : fail(
        400,
        n > 100
          ? `The questions have ${n} marks together. Written work can have at most 100.`
          : 'The marks of all questions together must be a whole number.',
      );
};
const Assignment = z.object({
  title: text(150),
  body: z.string().trim().max(10_000).default(''),
  questions: Tasks.default([]),
  max_marks: z.number().int().min(1).max(100).default(20),
  due_at: z.coerce.date(),
  batch_ids: BatchIds,
  topic_id: z.number().int().nullable().default(null),
  topic: z.string().trim().max(100).default(''),
  allow_late: z.boolean().default(true),
});
r.get('/assignments', async (req, res) => {
  res.json(
    await many(
      `
        select a.id, a.title, a.max_marks, a.due_at, a.allow_late, a.course_id, c.code, c.title as course,
          b.name as batch, tp.name as topic, x.submitted_at, x.marks, x.marked_at,
          case when $2 <> 'student' then ${EXPECTED('a')} end as expected,
          case
            when $2 <> 'student' then (select count(*)::int from submissions s where s.assignment_id=a.id)
          end as handed,
          case
            when $2 <> 'student'
              then (
                select count(*)::int from submissions s where s.assignment_id=a.id and s.marked_at is null
              )
          end as unmarked,
          case
            when $2 <> 'student'
              then (
                select round((100*avg(s.marks)/a.max_marks)::numeric,1)::float8
                from submissions s
                where s.assignment_id=a.id
              )
          end as average
        from assignments a
        join courses c on c.id=a.course_id
        left join batches b on b.id=a.batch_id
        left join topics tp on tp.id=a.topic_id
        left join submissions x on x.assignment_id=a.id and x.student_id=$1
        where ${MINE} and ${MY_BATCH('a')}
        order by a.due_at desc, a.id
      `,
      args(req),
    ),
  );
});
r.post('/courses/:id/assignments', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(Assignment, req.body);
  const to = targets(c, b.batch_ids);
  if (+b.due_at < Date.now()) fail(400, 'The due date must be in the future.');
  if (!b.questions.length && !b.body) fail(400, 'Add a question, or describe the task.');
  const marks = b.questions.length ? fits(b.questions) : b.max_marks;
  if (b.topic_id || b.topic) b.topic_id = (await topicIn(c.id, b)).id;
  // One piece of work per section, so that each section keeps its own work and marks.
  const made = await many(
    `
      insert into assignments (
        course_id, batch_id, topic_id, title, body, max_marks, due_at, allow_late, created_by, questions
      )
      select $1, unnest($2::int[]), $3,$4,$5,$6,$7::timestamptz,$8,$9,$10::jsonb
      returning id, batch_id
    `,
    [c.id, to, b.topic_id, b.title, b.body, marks, b.due_at, b.allow_late, req.user.id, JSON.stringify(b.questions)],
  );
  await log(req.user.id, 'work.create', `${c.code}: ${b.title}`);
  for (const a of made)
    publish('work', {
      course: c.id,
      batches: [a.batch_id],
      by: req.user.id,
      title: b.title,
      text: 'is new written work',
      url: `/assignments/${a.id}`,
      mail: {
        subject: `New written work: ${b.title}`,
        lines: [
          `${c.title} (${c.code})`,
          `Due ${b.due_at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}, ${marks} marks`,
        ],
        button: ['Open it', `/assignments/${a.id}`],
      },
    });
  res.status(201).json({ id: made[0].id, made: made.length });
});
r.get('/assignments/:id', async (req, res) => {
  const { row, course } = await owned('assignments', req);
  const out = {
    ...row,
    code: course.code,
    course: course.title,
    topic: (await one('select name from topics where id=$1', [row.topic_id]))?.name ?? null,
    batch: (await one('select name from batches where id=$1', [row.batch_id]))?.name ?? null,
  };
  if (req.user.role === 'student') out.questions = row.questions.map(({ guide: _g, ...q }) => q);
  const cols =
    's.id, s.body, s.answers, s.points, s.link, s.file_name, s.submitted_at, s.marks, s.feedback, s.marked_at, s.submitted_at > $2 as late';
  if (req.user.role === 'student')
    out.mine =
      (await one(`select ${cols} from submissions s where s.assignment_id=$1 and s.student_id=$3`, [
        row.id,
        row.due_at,
        req.user.id,
      ])) ?? null;
  else
    out.students = await many(
      `
        select u.id as student_id, u.name, u.roll_no, ${cols}
        from users u
        left join submissions s on s.student_id=u.id and s.assignment_id=$1
        where sees_seat($5, $3, u.id) and u.role='student'
          and (
            s.id is not null
              or exists (
                select 1
                from enrollments e
                where e.student_id=u.id and e.course_id=$3 and ($4::int is null or e.batch_id=$4::int)
              )
          )
        order by u.roll_no
      `,
      [row.id, row.due_at, row.course_id, row.batch_id, req.user.id],
    );
  if (req.user.role !== 'student') out.matches = await matchesFor(req.user.id, { assignment: row.id });
  res.json(out);
});
r.patch('/assignments/:id', staff, async (req, res) => {
  const { row, course } = await owned('assignments', req, true);
  const b = {
    ...row,
    ...check(
      z
        .object({
          title: text(150),
          body: z.string().trim().max(10_000),
          due_at: z.coerce.date(),
          allow_late: z.boolean(),
          questions: Tasks,
        })
        .partial(),
      req.body,
    ),
  };
  // Answers belong to the questions as they were, so those stay fixed once somebody has handed in work.
  const same =
    JSON.stringify(b.questions.map((q) => [q.text, q.marks])) ===
    JSON.stringify(row.questions.map((q) => [q.text, q.marks]));
  if (!same && (await one('select 1 from submissions where assignment_id=$1 limit 1', [row.id])))
    fail(409, 'Students have handed in work, so the questions can no longer change.');
  await one(
    `
      update assignments
      set title=$2, body=$3, due_at=$4, allow_late=$5, questions=$6, max_marks=$7
      where id=$1
      returning id
    `,
    [
      row.id,
      b.title,
      b.body,
      b.due_at,
      b.allow_late,
      JSON.stringify(b.questions),
      b.questions.length ? fits(b.questions) : row.max_marks,
    ],
  );
  await log(req.user.id, 'work.update', `${course.code}: ${b.title}`);
  res.json({ ok: true });
});
/**
 * Written questions from the AI. Nothing is stored: they go into the form, where the teacher changes and keeps
 * them.
 */
r.post('/courses/:id/assignments/draft', staff, upload.single('file'), async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      ...AiIn,
      count: z.coerce.number().int().min(1).max(15),
      marks: z.coerce.number().int().min(1).max(50).default(5),
      known: z.string().max(30_000).optional(),
    }),
    req.body,
  );
  const topic =
    b.topic ||
    (b.topic_id && (await one('select name from topics where id=$1 and course_id=$2', [b.topic_id, c.id]))?.name) ||
    '';
  const { sourceText } = await aiSource(req, c, b, `${b.count} written questions${topic && ` on ${topic}`}`);
  res.json(
    await generateTasks({
      course: c.title,
      topic,
      difficulty: b.difficulty,
      count: b.count,
      marks: b.marks,
      sourceText,
      notes: await notesOf(c.id, [topic]),
      existing: b.known ? b.known.split('\n') : [],
    }),
  );
});
r.delete('/assignments/:id', staff, async (req, res) => {
  const { row, course } = await owned('assignments', req, true);
  if (await one('select 1 from submissions where assignment_id=$1 limit 1', [row.id]))
    fail(409, 'Students have handed in work here, so it cannot be deleted.');
  await one('delete from assignments where id=$1 returning id', [row.id]);
  await log(req.user.id, 'work.delete', `${course.code}: ${row.title}`);
  res.json({ ok: true });
});
r.post('/assignments/:id/submit', student, upload.single('file'), async (req, res) => {
  const { row, course } = await owned('assignments', req);
  const b = check(
    z.object({
      body: z.string().trim().max(20_000).default(''),
      link: Link,
      answers: z.preprocess(
        (v) => {
          try {
            return typeof v === 'string' ? JSON.parse(v) : v;
          } catch {
            return null;
          }
        },
        z.array(z.string().trim().max(20_000)).max(30).default([]),
      ),
    }),
    req.body,
  );
  const answers = row.questions.map((_q, i) => b.answers[i] ?? '');
  if (!b.body && !b.link && !req.file && !answers.some(Boolean))
    fail(400, 'Write an answer, add a link or choose a file.');
  if (Date.now() > +row.due_at && !row.allow_late)
    fail(409, 'The due date has passed, and late work is not accepted here.');
  // Work is handed in as a PDF and nothing else. readUpload also looks inside, so a renamed file does not pass.
  if (req.file && !/\.pdf$/i.test(req.file.originalname)) fail(400, 'Hand in your file as a PDF.');
  const f = req.file ? await readUpload(req.file) : null;
  // A new version replaces the old one until the work is marked.
  const s = await one(
    `
      insert into submissions (
        assignment_id, student_id, body, link, file_name, mime, file_data, answers, file_text
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      on conflict (assignment_id, student_id) do update set body=excluded.body, link=excluded.link,
        file_name=excluded.file_name, mime=excluded.mime, file_data=excluded.file_data,
        answers=excluded.answers, file_text=excluded.file_text, submitted_at=now()
      where submissions.marked_at is null
      returning id, submitted_at
    `,
    [
      row.id,
      req.user.id,
      b.body,
      b.link || null,
      f?.name ?? null,
      f?.mime ?? null,
      f ? req.file.buffer : null,
      JSON.stringify(answers),
      f?.body.slice(0, 100_000) ?? '',
    ],
  );
  if (!s) fail(409, 'This work was marked already, so it cannot be changed.');
  await log(req.user.id, 'work.submit', `${course.code}: ${row.title}`);
  progress(`work${row.id}`, row.course_id);
  // the hand-in itself counts either way
  await lookForCopies(s.id).catch((e) => console.error('comparing work failed:', e.message));
  res.status(201).json(s);
});
/** Two students with the same work: both texts side by side, and what a person decided about them. */
async function matchFor(req) {
  return (await matchesFor(req.user.id)).find((m) => m.id === id(req.params.id)) ?? fail(404, 'Not found');
}
r.get('/work-matches/:id', staff, async (req, res) => res.json(await sideBySide(await matchFor(req))));
r.post('/work-matches/:id/decide', staff, async (req, res) => {
  const m = await matchFor(req),
    { decision, note } = check(
      z.object({ decision: z.enum(['fine', 'copied', 'none']), note: z.string().trim().max(500).default('') }),
      req.body,
    );
  const said = decision === 'none' ? null : decision;
  await one(
    `
      update work_matches
      set decision=$2, note=$3, decided_by=$4, decided_at=case when $2::text is null then null else now() end
      where id=$1
      returning id
    `,
    [m.id, said, said && (note || null), said && req.user.id],
  );
  await log(req.user.id, `work.match.${decision}`, `${m.a.name} and ${m.b.name}, ${m.title}`);
  res.json({ ok: true });
});
async function submissionFor(req, write) {
  const s = await one(
    `
      select s.*, a.course_id, a.title, a.max_marks, a.questions
      from submissions s
      join assignments a on a.id=s.assignment_id
      where s.id=$1
    `,
    [id(req.params.id)],
  );
  if (!s || (req.user.role === 'student' && s.student_id !== req.user.id)) fail(404, 'Not found');
  await courseFor(req.user, s.course_id, { write });
  if (!(await one('select 1 where sees_seat($1,$2,$3)', [req.user.id, s.course_id, s.student_id])))
    fail(404, 'Not found');
  return s;
}
r.get('/submissions/:id/file', async (req, res) => {
  const s = await submissionFor(req);
  if (!s.file_name) fail(404, 'No file here');
  // Always a download: a file written by a student is never shown inside this site.
  res
    .set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(s.file_name)}`,
    })
    .send(Buffer.from(s.file_data));
});
r.post('/submissions/:id/mark', staff, async (req, res) => {
  const s = await submissionFor(req, true);
  const b = check(
    z.object({
      marks: z.number().min(0).max(s.max_marks, `can be at most ${s.max_marks}`).optional(),
      points: z.array(z.number().min(0)).optional(),
      feedback: z.string().trim().max(4000).default(''),
    }),
    req.body,
  );
  if (s.questions.length && b.points) {
    if (b.points.length !== s.questions.length) fail(400, 'Give marks for every question.');
    s.questions.forEach((q, i) => {
      if (b.points[i] > q.marks) fail(400, `Question ${i + 1} can get at most ${q.marks} marks.`);
    });
    b.marks = b.points.reduce((n, x) => n + x, 0);
  } else {
    b.points = null;
    if (b.marks === undefined) fail(400, 'Write the marks.');
  }
  await one(
    'update submissions set marks=$2, feedback=$3, marked_by=$4, marked_at=now(), points=$5 where id=$1 returning id',
    [s.id, b.marks, b.feedback, req.user.id, b.points && JSON.stringify(b.points)],
  );
  await log(req.user.id, 'work.mark', s.title);
  publish('work', {
    to: { user: s.student_id },
    by: req.user.id,
    title: s.title,
    text: 'was marked',
    url: `/assignments/${s.assignment_id}`,
    mail: {
      subject: `Your work was marked: ${s.title}`,
      lines: ['The marks and the feedback of your instructor are on its page.'],
      button: ['See my marks', `/assignments/${s.assignment_id}`],
    },
  });
  res.json({ ok: true });
});

// ---- polls ----
r.get('/courses/:id/polls', async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  res.json(await polls(req.user, 'p.course_id=$3', c.id));
});
/** Students see the totals once they have voted or the poll is closed, so nobody is led by the crowd. */
async function polls(user, where, value) {
  const rows = await many(
    `
      select p.id, p.question, p.options, p.closes_at, p.closes_at <= now() as closed, p.course_id, c.code,
        c.title as course, b.name as section, v.choice as mine,
        (
          select count(*)::int
          from enrollments e
          where e.course_id=p.course_id and (p.batch_id is null or e.batch_id=p.batch_id)
        ) as students,
        coalesce(
          (
            select jsonb_object_agg(x.choice, x.n)
            from (select choice, count(*)::int as n from poll_votes where poll_id=p.id group by choice) x
          ),
            '{}'
        ) as votes
      from polls p
      join courses c on c.id=p.course_id
      left join batches b on b.id=p.batch_id
      left join poll_votes v on v.poll_id=p.id and v.student_id=$1
      where $2::text is not null and sees_batch($1, p.course_id, p.batch_id) and ${where}
      order by p.closes_at <= now(), p.id desc
      limit 50
    `,
    [user.id, user.role, value],
  );
  return rows.map(({ votes, ...p }) => {
    const counts = p.options.map((_, i) => votes[i] ?? 0);
    return {
      ...p,
      total: counts.reduce((a, b) => a + b, 0),
      counts: user.role !== 'student' || p.closed || p.mine != null ? counts : null,
    };
  });
}
r.post('/courses/:id/polls', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      question: text(300),
      options: z.array(text(120)).min(2, 'needs at least two choices').max(6),
      days: z.number().int().min(1).max(60),
      batch_ids: BatchIds,
    }),
    req.body,
  );
  if (new Set(b.options.map((x) => x.toLowerCase())).size < b.options.length) fail(400, 'Two choices are the same.');
  const to = targets(c, b.batch_ids);
  const [p] = await many(
    `
      insert into polls (course_id, question, options, closes_at, created_by, batch_id)
      select $1,$2,$3::jsonb,now() + $4 * interval '1 day',$5, unnest($6::int[])
      returning id
    `,
    [c.id, b.question, JSON.stringify(b.options), b.days, req.user.id, to],
  );
  await log(req.user.id, 'poll.create', `${c.code}: ${b.question}`);
  publish('poll', {
    course: c.id,
    batches: to,
    by: req.user.id,
    title: c.title,
    text: `asks: ${b.question}`,
    url: `/courses/${c.id}?tab=polls`,
  });
  res.status(201).json(p);
});
r.post('/polls/:id/vote', student, async (req, res) => {
  const { row } = await owned('polls', req);
  const { choice } = check(
    z.object({
      choice: z
        .number()
        .int()
        .min(0)
        .max(row.options.length - 1),
    }),
    req.body,
  );
  if (+row.closes_at <= Date.now()) fail(409, 'This poll is closed.');
  await one(
    `
      insert into poll_votes (poll_id, student_id, choice)
      values ($1,$2,$3)
      on conflict (poll_id, student_id) do update set choice=excluded.choice
      returning choice
    `,
    [row.id, req.user.id, choice],
  );
  progress(`poll${row.id}`, row.course_id);
  res.json({ ok: true });
});
r.post('/polls/:id/close', staff, async (req, res) => {
  const { row } = await owned('polls', req, true);
  await one('update polls set closes_at=least(closes_at, now()) where id=$1 returning id', [row.id]);
  res.json({ ok: true });
});
r.delete('/polls/:id', staff, async (req, res) => {
  const { row, course } = await owned('polls', req, true);
  await one('delete from polls where id=$1 returning id', [row.id]);
  await log(req.user.id, 'poll.delete', `${course.code}: ${row.question}`);
  res.json({ ok: true });
});

/** What the first page of a student or an instructor needs from this file. */
r.get('/today', async (req, res) => {
  const p = [req.user.id, req.user.role, ''];
  const classes = await many(
    `
      select k.id, k.title, k.starts_at, k.duration_min, k.place, k.link, c.code, b.name as batch
      from class_sessions k
      join courses c on c.id=k.course_id
      left join batches b on b.id=k.batch_id
      where ${MINE} and ${MY_BATCH('k')} and k.starts_at + k.duration_min * interval '1 minute' > now()
        and k.starts_at < now() + interval '8 days'
      order by k.starts_at
      limit 4
    `,
    p,
  );
  if (req.user.role === 'student')
    return res.json({
      classes,
      work: await many(
        `
          select a.id, a.title, a.due_at, a.max_marks, c.code
          from assignments a
          join courses c on c.id=a.course_id
          where ${MINE} and ${MY_BATCH('a')} and (a.due_at > now() or a.allow_late)
            and a.due_at > now() - interval '30 days'
            and not exists (select 1 from submissions s where s.assignment_id=a.id and s.student_id=$1)
          order by a.due_at
          limit 5
        `,
        p,
      ),
      polls: (
        await polls(
          req.user,
          `
            p.closes_at > now()
              and p.course_id in (
                select e.course_id
                from enrollments e
                join courses x on x.id=e.course_id
                where e.student_id=$3 and not x.archived
              )
          `,
          req.user.id,
        )
      )
        .filter((x) => x.mine == null)
        .slice(0, 2),
      attendance: await one(
        `
          select count(*) filter (where a.status <> 'excused')::int as held,
            count(*) filter (where a.status in ('present','late'))::int as came
          from attendance a
          join class_sessions k on k.id=a.session_id
          join courses c on c.id=k.course_id
          where a.student_id=$1 and ${MINE}
        `,
        p,
      ),
    });
  res.json({
    classes,
    unmarked: await many(
      `
        select k.id, k.title, k.starts_at, c.code, b.name as batch
        from class_sessions k
        join courses c on c.id=k.course_id
        left join batches b on b.id=k.batch_id
        where ${MINE} and ${MY_BATCH('k')} and k.starts_at < now()
          and k.starts_at > now() - interval '30 days'
          and not exists (select 1 from attendance a where a.session_id=k.id)
        order by k.starts_at desc
        limit 5
      `,
      p,
    ),
    work: await many(
      `
        select a.id, a.title, c.code, (select b.name from batches b where b.id=a.batch_id) as section,
          count(*)::int as n
        from submissions s
        join assignments a on a.id=s.assignment_id
        join courses c on c.id=a.course_id
        where s.marked_at is null and ${MINE} and sees_seat($1, a.course_id, s.student_id)
        group by a.id, c.code
        order by a.due_at
        limit 5
      `,
      p,
    ),
  });
});
export default r;
