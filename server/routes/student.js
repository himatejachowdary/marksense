import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id } from '../http.js';
import crypto from 'node:crypto';
import { finalize, recount, sweepExpired } from '../grading.js';
import { EVENTS } from '../integrity.js';
import { progress, publish } from '../live.js';
import { recommendations, releasedResults, studyDays, topicMastery } from '../analytics.js';
import { writeStudyPlan } from '../ai.js';

const r = Router();
const student = allow('student');
/** So that only the teacher of this section hears about a paper. */
const batchOfStudent = async (courseId, studentId) => [(await one('select batch_id from enrollments where course_id=$1 and student_id=$2', [courseId, studentId]))?.batch_id];
const shuffled = (a) => {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; }
  return x;
};

/**
 * A student's tests with everything a list needs. `attempt_id` is the paper that counts, `open_attempt` the one being
 * written now. A score is only filled in once the results are released.
 */
export const studentTests = (studentId, courseId = null) => many(
  `select x.*, case when x.open_attempt is null and x.phase='open' then greatest(0, x.allowed - x.used) else 0 end as tries_left from (
     select s.id, s.title, s.phase, (s.duration_min * (100 + u.extra_time_pct) / 100)::int as duration_min, s.pass_pct, s.negative_pct, s.opens_at, s.closes_at, s.question_count, s.total_marks, s.released, s.guard,
       c.id as course_id, c.code, c.title as course,
       s.max_attempts + coalesce((select extra from extra_attempts e where e.assessment_id=s.id and e.student_id=u.id), 0) as allowed,
       (select count(*)::int from attempts t where t.assessment_id=s.id and t.student_id=u.id) as used,
       (select t.id from attempts t where t.assessment_id=s.id and t.student_id=u.id and t.submitted_at is null) as open_attempt,
       m.id as attempt_id, m.submitted_at, coalesce(m.voided, false) as voided,
       case when s.released and not m.voided then m.pct end as pct, case when s.released and not m.voided then m.passed end as passed
     from users u join enrollments en on en.student_id=u.id join courses c on c.id=en.course_id and not c.archived join assessment_state s on s.course_id=c.id and s.status='published' and test_for(s.id, en.batch_id)
     left join lateral (select * from attempts t where t.assessment_id=s.id and t.student_id=u.id order by t.counts desc, t.id desc limit 1) m on true
     where u.id=$1 and ($2::int is null or c.id=$2::int)) x order by x.closes_at desc`, [studentId, courseId]);

r.get('/me/tests', student, async (req, res) => {
  await sweepExpired();
  res.json(await studentTests(req.user.id));
});
/** What was set for this student and not begun yet. The website shows each of these once, as a popup. */
r.get('/me/new', student, async (req, res) => {
  const tests = (await studentTests(req.user.id)).filter((a) => a.phase !== 'closed' && !a.used && a.allowed > 0);
  const work = await many(`select a.id, a.title, a.max_marks, a.due_at, jsonb_array_length(a.questions) as question_count, c.code, c.title as course from assignments a join courses c on c.id=a.course_id
    where not c.archived and a.due_at > now() and sees_course($1, c.id) and sees_batch($1, a.course_id, a.batch_id) and not exists (select 1 from submissions s where s.assignment_id=a.id and s.student_id=$1) order by a.due_at`, [req.user.id]);
  res.json([...tests.reverse().map((a) => ({ ...a, kind: 'test', key: `test-${a.id}-${a.phase}` })), ...work.map((a) => ({ ...a, kind: 'work', key: `work-${a.id}` }))]);
});
r.get('/me/dashboard', student, async (req, res) => {
  await sweepExpired();
  const tests = await studentTests(req.user.id);
  const todo = tests.filter((a) => a.phase !== 'closed' && (a.open_attempt || !a.used)).map((a) => ({ ...a, attempt_id: a.open_attempt }))
    .sort((a, b) => !a.open_attempt - !b.open_attempt || (a.phase > b.phase) - (a.phase < b.phase) || a.closes_at - b.closes_at);
  const waiting = tests.filter((a) => a.submitted_at && !a.released && !a.voided && !a.open_attempt);
  const mastery = await topicMastery(req.user.id, { releasedOnly: true });
  res.json({ review_due: (await reviewQueue(req.user.id)).length, study: await studyDays(req.user.id), todo, waiting, mastery, results: await releasedResults(req.user.id), recommendations: await recommendations(req.user.id, mastery) });
});

// ---- sitting an assessment ----
r.post('/assessments/:id/start', student, async (req, res) => {
  const a = await one("select * from assessment_state where id=$1 and status='published'", [id(req.params.id)]);
  if (!a) fail(404, 'Assessment not found');
  await courseFor(req.user, a.course_id);
  if (!(await one('select 1 where sees_test($1,$2)', [req.user.id, a.id]))) fail(404, 'Assessment not found');
  const mine = () => one('select id from attempts where assessment_id=$1 and student_id=$2 and submitted_at is null', [a.id, req.user.id]);
  const existing = await mine();
  if (existing) return res.json({ attempt_id: existing.id });
  const sat = await many('select id from attempts where assessment_id=$1 and student_id=$2', [a.id, req.user.id]);
  const extra = await one('select extra from extra_attempts where assessment_id=$1 and student_id=$2', [a.id, req.user.id]);
  const allowed = a.max_attempts + (extra?.extra ?? 0);
  if (sat.length >= allowed) fail(409, allowed === 1 ? 'You have already submitted this assessment.' : `You have used all ${allowed} attempts.`);
  if (a.phase !== 'open') fail(409, a.phase === 'scheduled' ? 'This assessment has not opened yet.' : 'This assessment is closed.');

  const qs = await many('select question_id from assessment_questions where assessment_id=$1 order by position', [a.id]);
  const mix = a.shuffle ? shuffled : (x) => x;
  const layout = mix(qs).map((q) => ({ q: q.question_id, o: mix([0, 1, 2, 3]) }));
  const attempt = await tx(async (c) => {
    // The deadline is fixed here, by the database clock. Refreshing the page cannot move it.
    const t = await one(
      `insert into attempts (assessment_id, student_id, layout, attempt_no, counts, deadline_at)
       select id, $2, $3, $4, false, least(now() + duration_min * interval '1 minute' * (100 + (select extra_time_pct from users where id=$2)) / 100, closes_at) from assessments where id=$1 and closes_at > now()
       on conflict do nothing returning id`, [a.id, req.user.id, JSON.stringify(layout), sat.length + 1], c);
    if (t) await c.query('insert into answers (attempt_id, question_id) select $1, question_id from assessment_questions where assessment_id=$2', [t.id, a.id]);
    if (t) await recount(c, a.id, req.user.id);
    return t;
  });
  const row = attempt ?? await mine(); // a double click made two requests: both get the same attempt
  if (!row) fail(409, 'This assessment is closed.');
  if (attempt) {
    await log(req.user.id, 'attempt.start', a.title);
    publish('paper', { course: a.course_id, batches: await batchOfStudent(a.course_id, req.user.id), to: 'staff', title: req.user.name, text: `started ${a.title}` });
  }
  res.status(201).json({ attempt_id: row.id });
});

async function attemptFor(user, attemptId) {
  const t = await one(
    `select t.*, now() as server_now, t.deadline_at <= now() as expired, s.title, s.instructions, s.guard, s.max_attempts, s.pass_pct, s.negative_pct, s.released, s.course_id, c.code, c.title as course
     from attempts t join assessment_state s on s.id=t.assessment_id join courses c on c.id=s.course_id
     where t.id=$1 and t.student_id=$2`, [id(attemptId), user.id]);
  return t ?? fail(404, 'Attempt not found');
}
r.get('/attempts/:id', student, async (req, res) => {
  const t = await attemptFor(req.user, req.params.id);
  if (t.submitted_at) return res.json({ id: t.id, submitted: true });
  if (t.expired) { await finalize(t.id, { auto: true }); return res.json({ id: t.id, submitted: true }); }
  // The same paper opened in a second browser is not forbidden (a laptop can die), but the instructor gets to know.
  const mark = crypto.createHash('sha256').update(`${req.get('x-device') ?? ''}`.slice(0, 80)).digest('hex').slice(0, 16);
  if (req.get('x-device')) {
    if (!t.device) await one('update attempts set device=$2 where id=$1 returning id', [t.id, mark]);
    else if (t.device !== mark) { await one("insert into attempt_events (attempt_id, kind) values ($1,'device') returning id", [t.id]); await one('update attempts set device=$2 where id=$1 returning id', [t.id, mark]); progress(t.assessment_id, t.course_id); }
  }
  // Only text and options are selected. The correct option never leaves the server here.
  const qs = await many(
    `select q.id, q.text, q.options, aq.marks, an.chosen, an.flagged from answers an join questions q on q.id=an.question_id
     join assessment_questions aq on aq.question_id=q.id and aq.assessment_id=$2 where an.attempt_id=$1`, [t.id, t.assessment_id]);
  const by = new Map(qs.map((q) => [q.id, q]));
  res.json({
    id: t.id, title: t.title, code: t.code, course: t.course, instructions: t.instructions, guard: t.guard, attempt_no: t.attempt_no, pass_pct: t.pass_pct, negative_pct: t.negative_pct,
    started_at: t.started_at, deadline_at: t.deadline_at, server_now: t.server_now,
    questions: t.layout.map(({ q, o }) => { const x = by.get(q); return { id: q, text: x.text, marks: x.marks, chosen: x.chosen, flagged: x.flagged, options: o.map((k) => ({ key: k, text: x.options[k] })) }; }),
  });
});
r.put('/attempts/:id/answers/:qid', student, async (req, res) => {
  const b = check(z.object({ chosen: z.number().int().min(0).max(3).nullable(), flagged: z.boolean() }), req.body);
  // Ownership, deadline and "not yet submitted" are all checked inside one statement,
  // and FOR UPDATE makes a save wait for a submission in progress.
  const ok = await tx(async (c) => {
    const t = await one('select t.id, t.assessment_id, a.course_id from attempts t join assessments a on a.id=t.assessment_id where t.id=$1 and t.student_id=$2 and t.submitted_at is null and t.deadline_at > now() for update of t', [id(req.params.id), req.user.id], c);
    return t && one('update answers set chosen=$3, flagged=$4 where attempt_id=$1 and question_id=$2 returning question_id', [t.id, id(req.params.qid), b.chosen, b.flagged], c) && t;
  });
  if (!ok) fail(409, 'Time is up or this paper is already submitted, so the answer was not saved.');
  progress(ok.assessment_id, ok.course_id);
  res.json({ ok: true });
});
/** Asked every few seconds during a test, so extra minutes from the instructor arrive without a refresh. */
r.get('/attempts/:id/clock', student, async (req, res) => {
  const t = await one('select deadline_at, submitted_at is not null as submitted from attempts where id=$1 and student_id=$2', [id(req.params.id), req.user.id]);
  res.json(t ?? fail(404, 'Attempt not found'));
});
/** What the test page noticed. "left" is sent when the student goes away, and again with the seconds on return. */
r.post('/attempts/:id/events', student, async (req, res) => {
  const b = check(z.object({ kind: z.enum(EVENTS), seconds: z.number().int().min(0).max(36_000).optional() }), req.body);
  const t = await one(`select t.id, t.assessment_id, a.course_id, (select count(*)::int from attempt_events e where e.attempt_id=t.id) as n from attempts t join assessments a on a.id=t.assessment_id
    where t.id=$1 and t.student_id=$2 and t.submitted_at is null`, [id(req.params.id), req.user.id]);
  if (t && t.n < 300) {
    if (b.kind === 'left' && b.seconds === undefined) await one('update attempts set focus_losses=focus_losses+1 where id=$1 returning id', [t.id]);
    else await one('insert into attempt_events (attempt_id, kind, seconds) values ($1,$2,$3) returning id', [t.id, b.kind, b.seconds ?? null]);
    progress(t.assessment_id, t.course_id);
  }
  res.json({ ok: true });
});
r.post('/attempts/:id/submit', student, async (req, res) => {
  const t = await attemptFor(req.user, req.params.id);
  if (!(await finalize(t.id, { auto: t.expired }))) fail(409, 'This assessment was already submitted. Your first submission stands.');
  await log(req.user.id, 'attempt.submit', `${t.code}: ${t.title}`);
  publish('paper', { course: t.course_id, batches: await batchOfStudent(t.course_id, req.user.id), to: 'staff', title: req.user.name, text: `handed in ${t.title}` });
  res.json({ ok: true });
});
r.get('/attempts/:id/result', student, async (req, res) => {
  const t = await attemptFor(req.user, req.params.id);
  await courseFor(req.user, t.course_id);
  if (!t.submitted_at) fail(409, 'This attempt is still in progress.');
  const certificate = t.released && t.passed && !t.voided ? (await one('select code from certificates where attempt_id=$1', [t.id]))?.code ?? null : null;
  const reported = t.released ? (await many('select question_id from question_reports where student_id=$1', [req.user.id])).map((x) => x.question_id) : [];
  const head = { certificate, reported, id: t.id, title: t.title, code: t.code, course: t.course, submitted_at: t.submitted_at, auto_submitted: t.auto_submitted, released: t.released && !t.voided, voided: t.voided, review_note: t.voided ? t.review_note : null, ...(t.released && !t.voided && { score_was: t.score_was, marks_note: t.marks_note }), attempt_no: t.attempt_no, counts: t.counts };
  head.tries = await many('select id, attempt_no, counts, voided, submitted_at, case when $3 and not voided then pct end as pct from attempts where assessment_id=$1 and student_id=$2 and submitted_at is not null order by attempt_no', [t.assessment_id, req.user.id, t.released]);
  if (!t.released) for (const x of head.tries) delete x.pct;
  if (!head.released) return res.json(head);
  res.json({ ...head, ...(await resultDetail(t)) });
});
export async function resultDetail(t) {
  const qs = await many(
    `select q.id, q.text, q.options, q.correct, q.explanation, tp.id as topic_id, tp.name as topic, aq.marks, an.chosen, an.is_correct, an.marks_awarded
     from answers an join questions q on q.id=an.question_id join topics tp on tp.id=q.topic_id
     join assessment_questions aq on aq.question_id=q.id and aq.assessment_id=$2 where an.attempt_id=$1`, [t.id, t.assessment_id]);
  const by = new Map(qs.map((q) => [q.id, q]));
  const topics = await many(
    `select tp.id as topic_id, tp.name as topic, sum(case when an.is_correct then aq.marks else 0 end)::int as earned, sum(aq.marks)::int as marks,
       round(100.0*sum(case when an.is_correct then aq.marks else 0 end)/sum(aq.marks),1)::float8 as pct
     from answers an join questions q on q.id=an.question_id join topics tp on tp.id=q.topic_id join assessment_questions aq on aq.question_id=q.id and aq.assessment_id=$2
     where an.attempt_id=$1 group by tp.id order by pct`, [t.id, t.assessment_id]);
  return { score: t.score, max_score: t.max_score, pct: t.pct, passed: t.passed, pass_pct: t.pass_pct, topics,
    questions: t.layout.map(({ q, o }) => ({ ...by.get(q), order: o })) };
}

// ---- practice and study plans ----
async function ownTopic(user, topicId) {
  const t = await one('select t.id, t.name, t.course_id, c.title as course, c.code from topics t join courses c on c.id=t.course_id where t.id=$1', [id(topicId)]);
  if (!t) fail(404, 'Topic not found');
  await courseFor(user, t.course_id);
  return t;
}
r.get('/practice/:topicId', student, async (req, res) => {
  const t = await ownTopic(req.user, req.params.topicId);
  const questions = await many(
    `select q.id, q.text, q.options, q.difficulty,
       (select p.is_correct from practice_answers p where p.question_id=q.id and p.student_id=$2 order by p.id desc limit 1) as last_result
     from questions q where q.topic_id=$1 and q.status='approved' and q.pool='practice'
     order by (select max(p.id) from practice_answers p where p.question_id=q.id and p.student_id=$2) nulls first, q.id limit 10`, [t.id, req.user.id]);
  res.json({ topic: t, questions });
});
r.post('/practice/questions/:id', student, async (req, res) => {
  const { chosen } = check(z.object({ chosen: z.number().int().min(0).max(3) }), req.body);
  const q = await one("select * from questions where id=$1 and status='approved' and pool='practice'", [id(req.params.id)]);
  if (!q) fail(404, 'Question not found');
  await courseFor(req.user, q.course_id);
  await one('insert into practice_answers (student_id, question_id, chosen, is_correct) values ($1,$2,$3,$4) returning id', [req.user.id, q.id, chosen, chosen === q.correct]);
  res.json({ correct: q.correct, explanation: q.explanation });
});
r.post('/topics/:id/plan', student, async (req, res) => {
  const t = await ownTopic(req.user, req.params.id);
  const m = (await topicMastery(req.user.id, { releasedOnly: true })).find((x) => x.topic_id === t.id);
  if (!m) fail(409, 'You have no released results in this topic yet.');
  const used = await one(`select count(*)::int as n from activity where user_id=$1 and action='ai.plan' and created_at > now() - interval '24 hours'`, [req.user.id]);
  if (used.n >= 10) fail(429, 'You can ask for 10 study plans a day. Try again tomorrow.');
  await log(req.user.id, 'ai.plan', `${t.code}: ${t.name}`);
  const missed = (await many(
    `select q.text, q.options, q.correct from answers an join attempts at on at.id=an.attempt_id join assessment_state s on s.id=at.assessment_id
     join questions q on q.id=an.question_id where at.student_id=$1 and s.released and q.topic_id=$2 and not an.is_correct order by at.submitted_at desc limit 6`, [req.user.id, t.id]))
    .map((q) => ({ text: q.text, answer: q.options[q.correct] }));
  const materials = await many('select title from materials where topic_id=$1', [t.id]);
  const plan = await writeStudyPlan({ course: t.course, topic: t.name, pct: m.pct, missed, materials });
  res.json(await one(
    `insert into study_plans (student_id,topic_id,body,generator) values ($1,$2,$3,$4)
     on conflict (student_id,topic_id) do update set body=excluded.body, generator=excluded.generator, created_at=now() returning *`, [req.user.id, t.id, plan.body, plan.generator]));
});
/** Daily review: every practice question returns after a growing gap, and at once after a mistake. */
const GAPS = [0, 1, 3, 7, 14, 30]; // days until the next look, by number of right answers in a row
export async function reviewQueue(studentId) {
  const rows = await many(
    `select q.id, q.text, q.options, q.difficulty, t.name as topic, c.code,
       (select json_agg(p.is_correct order by p.id desc) from practice_answers p where p.question_id=q.id and p.student_id=$1) as history,
       (select max(p.created_at) from practice_answers p where p.question_id=q.id and p.student_id=$1) as last_seen
     from questions q join topics t on t.id=q.topic_id join courses c on c.id=q.course_id join enrollments e on e.course_id=c.id and e.student_id=$1
     where q.status='approved' and q.pool='practice' and not c.archived order by q.id`, [studentId]);
  const due = rows.map(({ history, last_seen, ...q }) => {
    if (!history) return { ...q, due: 0, fresh: true };
    const wrong = history.indexOf(false);
    const run = wrong === -1 ? history.length : wrong;
    return { ...q, due: new Date(last_seen).getTime() + GAPS[Math.min(run, 5)] * 864e5, fresh: false };
  }).filter((q) => q.due <= Date.now());
  due.sort((a, b) => a.fresh - b.fresh || a.due - b.due); // repeats before new ones
  return due.map(({ due: _d, ...q }) => q);
}
r.get('/me/review', student, async (req, res) => {
  const due = await reviewQueue(req.user.id);
  res.json({ total: due.length, questions: due.slice(0, 10) });
});
export default r;
