import crypto from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { many, one } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id, sitting, text } from '../http.js';
import { studyDays } from '../analytics.js';

// Doubts, private notes, goals and badges, certificates, and how a student compares with the class.
const r = Router();
const student = allow('student');

// ---- doubts: questions and answers inside a course ----
/** Nobody may read or ask here while sitting a test of the same course. */
async function doubtsCourse(user, courseId) {
  const c = await courseFor(user, courseId);
  if (await sitting(user, c.id)) fail(409, 'Doubts are closed for you until you hand in the test you are sitting.');
  return c;
}
r.get('/courses/:id/doubts', async (req, res) => {
  const c = await doubtsCourse(req.user, req.params.id);
  res.json(
    await many(
      `
        select d.id, d.title, d.created_at, d.accepted_reply is not null as solved, b.name as section,
          u.name as author, t.name as topic,
          (select count(*)::int from doubt_replies x where x.doubt_id=d.id) as replies
        from doubts d
        left join users u on u.id=d.author_id
        left join topics t on t.id=d.topic_id
        left join batches b on b.id=d.batch_id
        where d.course_id=$1 and sees_batch($2, d.course_id, d.batch_id)
        order by (d.accepted_reply is null) desc, d.id desc
        limit 200
      `,
      [c.id, req.user.id],
    ),
  );
});
r.post('/courses/:id/doubts', async (req, res) => {
  const c = await doubtsCourse(req.user, req.params.id);
  if (c.archived) fail(409, 'This course is archived.');
  const b = check(
    z.object({
      title: text(200, 5),
      body: z.string().trim().max(3000).default(''),
      topic_id: z.number().int().nullable().default(null),
    }),
    req.body,
  );
  if (b.topic_id && !(await one('select 1 from topics where id=$1 and course_id=$2', [b.topic_id, c.id])))
    fail(400, 'Choose a topic from this course.');
  const today = await one(
    "select count(*)::int as n from doubts where author_id=$1 and created_at > now() - interval '24 hours'",
    [req.user.id],
  );
  if (today.n >= 20) fail(429, 'You can ask 20 doubts a day.');
  res.status(201).json(
    await one(
      `
          insert into doubts (course_id, topic_id, author_id, title, body, batch_id)
          values ($1,$2,$3,$4,$5,(select batch_id from enrollments where course_id=$1 and student_id=$3))
          returning id
        `,
      [c.id, b.topic_id, req.user.id, b.title, b.body],
    ),
  );
});
async function doubtFor(user, did) {
  const d = await one(
    `
      select d.*, u.name as author, t.name as topic
      from doubts d
      left join users u on u.id=d.author_id
      left join topics t on t.id=d.topic_id
      where d.id=$1 and sees_batch($2, d.course_id, d.batch_id)
    `,
    [id(did), user.id],
  );
  if (!d) fail(404, 'Doubt not found');
  const c = await doubtsCourse(user, d.course_id);
  return { ...d, course: c.title, mine: d.author_id === user.id, staff: user.role !== 'student' };
}
r.get('/doubts/:id', async (req, res) => {
  const d = await doubtFor(req.user, req.params.id);
  d.replies = await many(
    `
      select x.id, x.body, x.created_at, u.name as author, coalesce(u.role <> 'student', false) as teacher,
        x.author_id = $2 as mine
      from doubt_replies x
      left join users u on u.id=x.author_id
      where x.doubt_id=$1
      order by (x.id = $3) desc nulls last, x.id
    `,
    [d.id, req.user.id, d.accepted_reply],
  );
  res.json(d);
});
r.post('/doubts/:id/replies', async (req, res) => {
  const d = await doubtFor(req.user, req.params.id);
  const { body } = check(z.object({ body: text(3000) }), req.body);
  res
    .status(201)
    .json(
      await one('insert into doubt_replies (doubt_id, author_id, body) values ($1,$2,$3) returning id', [
        d.id,
        req.user.id,
        body,
      ]),
    );
});
r.post('/doubts/:id/accept', async (req, res) => {
  const d = await doubtFor(req.user, req.params.id);
  if (!d.mine && !d.staff) fail(403, 'Only the person who asked or the instructor can mark the answer.');
  const { reply_id } = check(z.object({ reply_id: z.number().int().nullable() }), req.body);
  if (reply_id && !(await one('select 1 from doubt_replies where id=$1 and doubt_id=$2', [reply_id, d.id])))
    fail(404, 'Reply not found');
  await one('update doubts set accepted_reply=$2 where id=$1 returning id', [d.id, reply_id]);
  res.json({ ok: true });
});
r.delete('/doubts/:id', async (req, res) => {
  const d = await doubtFor(req.user, req.params.id);
  if (!d.mine && !d.staff) fail(403, 'You can delete only your own doubts.');
  await one('delete from doubts where id=$1 returning id', [d.id]);
  res.json({ ok: true });
});
r.delete('/doubt-replies/:id', async (req, res) => {
  const x = await one('select * from doubt_replies where id=$1', [id(req.params.id)]);
  if (!x) fail(404, 'Reply not found');
  const d = await doubtFor(req.user, x.doubt_id);
  if (x.author_id !== req.user.id && !d.staff) fail(403, 'You can delete only your own replies.');
  await one('delete from doubt_replies where id=$1 returning id', [x.id]);
  await one('update doubts set accepted_reply=null where id=$1 and accepted_reply=$2 returning id', [d.id, x.id]);
  res.json({ ok: true });
});

// ---- a student's private notes next to a material ----
const materialIn = async (user, mid) => {
  const m =
    (await one('select id, course_id from materials where id=$1', [id(mid)])) ?? fail(404, 'Material not found');
  await courseFor(user, m.course_id);
  return m;
};
r.get('/materials/:id/note', student, async (req, res) => {
  const m = await materialIn(req.user, req.params.id);
  res.json(
    (await one('select body, updated_at from material_notes where material_id=$1 and student_id=$2', [
      m.id,
      req.user.id,
    ])) ?? { body: '', updated_at: null },
  );
});
r.put('/materials/:id/note', student, async (req, res) => {
  const m = await materialIn(req.user, req.params.id);
  const { body } = check(z.object({ body: z.string().max(10_000) }), req.body);
  await one(
    `
      insert into material_notes (material_id, student_id, body)
      values ($1,$2,$3)
      on conflict (material_id, student_id) do update set body=excluded.body, updated_at=now()
      returning material_id
    `,
    [m.id, req.user.id, body],
  );
  res.json({ ok: true });
});

// ---- weekly goal, badges, comparison ----
r.put('/me/goal', student, async (req, res) => {
  const { days } = check(z.object({ days: z.number().int().min(1).max(7) }), req.body);
  await one('update users set weekly_goal=$2 where id=$1 returning id', [req.user.id, days]);
  res.json({ ok: true });
});
const longestRun = (days) => {
  let best = 0,
    run = 0,
    last = 0;
  for (const { day } of days) {
    const n = Date.parse(day) / 864e5;
    run = n === last + 1 ? run + 1 : 1;
    last = n;
    best = Math.max(best, run);
  }
  return best;
};
r.get('/me/growth', student, async (req, res) => {
  const me = req.user.id;
  const study = await studyDays(me);
  const { weekly_goal } = await one('select weekly_goal from users where id=$1', [me]);
  const monday = new Date(Date.parse(study.today));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const n = await one(
    `
      select (select count(*)::int from practice_answers where student_id=$1 and is_correct) as solved,
        (
          select count(*)::int
          from attempts t
          join assessment_state s on s.id=t.assessment_id
          where t.student_id=$1 and s.released and t.counts and t.passed
        ) as passed,
        (
          select count(*)::int
          from attempts t
          join assessment_state s on s.id=t.assessment_id
          where t.student_id=$1 and s.released and t.counts and t.pct = 100
        ) as perfect,
        (select count(*)::int from material_views where student_id=$1) as opened,
        (
          select count(*)::int
          from doubt_replies x
          join doubts d on d.accepted_reply=x.id
          where x.author_id=$1 and d.author_id is distinct from $1
        ) as helped
    `,
    [me],
  );
  const badge = (title, how, have, need) => ({ title, how, have: Math.min(have, need), need, earned: have >= need });
  const badges = [
    badge('First pass', 'Pass a test', n.passed, 1),
    badge('Full marks', 'Score 100% in a test', n.perfect, 1),
    badge('Five passed', 'Pass five tests', n.passed, 5),
    badge('Week in a row', 'Study seven days running', longestRun(study.days), 7),
    badge('Hundred right', 'Answer 100 practice questions correctly', n.solved, 100),
    badge('Well read', 'Open ten materials', n.opened, 10),
    badge('Good neighbour', 'Have your answer to a doubt accepted', n.helped, 1),
  ];
  // Averages of small groups could reveal one person's marks, so a topic needs five classmates.
  const compare = await many(
    `
      with mine as (
        select topic_id, round(100.0*sum(earned)/sum(marks))::int as pct
        from topic_scores
        where student_id=$1 and released
        group by topic_id
      ),
        others as (
          select topic_id, round(100.0*sum(earned)/sum(marks))::int as pct
          from topic_scores
          where student_id<>$1 and released
          group by topic_id
          having count(distinct student_id) >= 5
        )
      select t.name as topic, c.code, mine.pct as mine, others.pct as class
      from mine
      join others
      using (topic_id)
      join topics t on t.id=mine.topic_id
      join courses c on c.id=t.course_id
      where not c.archived and exists (select 1 from enrollments e where e.course_id=c.id and e.student_id=$1)
      order by c.code, t.id
    `,
    [me],
  );
  res.json({
    goal: weekly_goal,
    this_week: study.days.filter((d) => d.day >= monday.toISOString().slice(0, 10)).length,
    badges,
    compare,
  });
});

// ---- report a question, certificates ----
const releasedAttempt = async (user, aid) => {
  const t = await one(
    `
      select t.*, s.released, s.course_id
      from attempts t
      join assessment_state s on s.id=t.assessment_id
      where t.id=$1 and t.student_id=$2 and not t.voided
    `,
    [id(aid), user.id],
  );
  if (!t) fail(404, 'Attempt not found');
  if (!t.submitted_at || !t.released) fail(409, 'This is possible once the results are released.');
  return t;
};
r.post('/attempts/:id/report', student, async (req, res) => {
  const t = await releasedAttempt(req.user, req.params.id);
  const b = check(z.object({ question_id: z.number().int(), note: text(500, 5) }), req.body);
  if (!(await one('select 1 from answers where attempt_id=$1 and question_id=$2', [t.id, b.question_id])))
    fail(404, 'Question not found');
  await one(
    `
      insert into question_reports (question_id, student_id, note)
      values ($1,$2,$3)
      on conflict (question_id, student_id) do update set note=excluded.note, resolved_at=null,
        created_at=now()
      returning id
    `,
    [b.question_id, req.user.id, b.note],
  );
  res.status(201).json({ ok: true });
});
r.post('/attempts/:id/certificate', student, async (req, res) => {
  const t = await releasedAttempt(req.user, req.params.id);
  if (!t.passed) fail(409, 'Certificates are for passed tests.');
  const code = crypto.randomBytes(8).toString('hex').toUpperCase().match(/.{4}/g).join('-');
  const row = await one(
    `
      insert into certificates (code, attempt_id)
      values ($1,$2)
      on conflict (attempt_id) do update set attempt_id=excluded.attempt_id
      returning code
    `,
    [code, t.id],
  );
  res.status(201).json(row);
});

/** Public: anyone holding the code can check a certificate. Codes are random and cannot be listed. */
export const open = Router();
const checkLimit = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many checks. Wait a minute.' },
});
open.get('/verify/:code', checkLimit, async (req, res) => {
  const c = await one(
    `
      select k.code, k.created_at, u.name, a.title, c.code as course_code, c.title as course,
        teachers_of(t.student_id, c.id) as instructor, t.pct, t.submitted_at
      from certificates k
      join attempts t on t.id=k.attempt_id
      join users u on u.id=t.student_id
      join assessments a on a.id=t.assessment_id
      join courses c on c.id=a.course_id
      where k.code=$1 and t.passed and not t.voided
    `,
    [String(req.params.code).toUpperCase().slice(0, 40)],
  );
  res.json(c ?? fail(404, 'No certificate has this code.'));
});
export default r;
