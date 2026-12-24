import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, student, divya, teacher, open;
before(async () => {
  t = await boot();
  [student, divya, teacher] = [await t.as('student'), await t.as('divya'), await t.as('instructor')];
  open = await t.one(
    "select s.* from assessment_state s join courses c on c.id=s.course_id where c.code='DS301' and s.phase='open'",
  );
});
after(() => t.stop());

test('timer is fixed on the server and survives a refresh', async () => {
  const a = await student.post(`/assessments/${open.id}/start`);
  assert.equal(a.status, 201);
  const first = await student.get(`/attempts/${a.data.attempt_id}`);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await student.post(`/assessments/${open.id}/start`)).data.attempt_id, a.data.attempt_id);
  const again = await student.get(`/attempts/${a.data.attempt_id}`);
  assert.equal(again.data.deadline_at, first.data.deadline_at);
  assert.ok(new Date(again.data.server_now) > new Date(first.data.server_now));
  assert.deepEqual(
    again.data.questions.map((q) => q.id),
    first.data.questions.map((q) => q.id),
    'question order stays the same',
  );
});

test('correct answers and scores stay hidden until release', async () => {
  const { attempt_id } = (await student.post(`/assessments/${open.id}/start`)).data;
  const paper = await student.get(`/attempts/${attempt_id}`);
  assert.doesNotMatch(paper.raw, /"correct"|explanation|is_correct/);
  for (const q of paper.data.questions) {
    const { correct } = await t.one('select correct from questions where id=$1', [q.id]);
    assert.equal(
      (await student.put(`/attempts/${attempt_id}/answers/${q.id}`, { chosen: correct, flagged: false })).status,
      200,
    );
  }
  assert.equal((await student.post(`/attempts/${attempt_id}/submit`)).status, 200);
  const result = await student.get(`/attempts/${attempt_id}/result`);
  assert.equal(result.data.released, false);
  assert.doesNotMatch(result.raw, /"correct"|"score"|"pct"|explanation/);
  assert.doesNotMatch(
    (await student.get(`/courses/${open.course_id}/assessments`)).raw,
    new RegExp(`"attempt_id":${attempt_id}[^}]*"pct":\\d`),
  );
  // staff see it straight away, and it is graded right
  const row = (await teacher.get(`/assessments/${open.id}/results`)).data.attempts.find(
    (x) => x.attempt_id === attempt_id,
  );
  assert.equal(row.pct, 100);
  assert.equal(row.passed, true);
});

test('a second submission, a second attempt and late answers are refused', async () => {
  const mine = await t.one('select id from attempts where assessment_id=$1 and student_id=$2', [
    open.id,
    student.me.id,
  ]);
  assert.equal((await student.post(`/attempts/${mine.id}/submit`)).status, 409);
  assert.equal((await student.post(`/assessments/${open.id}/start`)).status, 409);
  const { question_id } = await t.one('select question_id from answers where attempt_id=$1', [mine.id]);
  assert.equal(
    (await student.put(`/attempts/${mine.id}/answers/${question_id}`, { chosen: 1, flagged: false })).status,
    409,
  );
});

test('simultaneous starts and submits produce exactly one attempt and one submission', async () => {
  const starts = await Promise.all([1, 2, 3, 4].map(() => divya.post(`/assessments/${open.id}/start`)));
  assert.equal(new Set(starts.map((s) => s.data.attempt_id)).size, 1);
  const aid = starts[0].data.attempt_id;
  const subs = await Promise.all([1, 2, 3, 4].map(() => divya.post(`/attempts/${aid}/submit`)));
  assert.deepEqual(subs.map((s) => s.status).sort(), [200, 409, 409, 409]);
});

test('an attempt whose time ran out is submitted automatically, with saved answers and negative marks', async () => {
  const rahul = await t.as('rahul');
  const aid = (await rahul.post(`/assessments/${open.id}/start`)).data.attempt_id;
  const paper = (await rahul.get(`/attempts/${aid}`)).data;
  let expected = 0;
  for (const [i, q] of paper.questions.entries()) {
    const { correct } = await t.one('select correct from questions where id=$1', [q.id]);
    if (i === 0) {
      await rahul.put(`/attempts/${aid}/answers/${q.id}`, { chosen: correct, flagged: false });
      expected += q.marks;
    }
    if (i === 1) {
      await rahul.put(`/attempts/${aid}/answers/${q.id}`, { chosen: (correct + 1) % 4, flagged: false });
      expected -= q.marks * 0.25;
    }
  }
  await t.many("update attempts set deadline_at = now() - interval '1 second' where id=$1 returning id", [aid]);
  assert.equal(
    (await rahul.put(`/attempts/${aid}/answers/${paper.questions[2].id}`, { chosen: 0, flagged: false })).status,
    409,
  );
  assert.equal((await rahul.get(`/attempts/${aid}`)).data.submitted, true);
  const row = await t.one('select score, auto_submitted from attempts where id=$1', [aid]);
  assert.equal(row.score, expected);
  assert.equal(row.auto_submitted, true);
});

test('results can be released only after closing, and then answers appear', async () => {
  assert.equal((await teacher.post(`/assessments/${open.id}/release`)).status, 409);
  const sneha = await t.as('sneha');
  const running = (await sneha.post(`/assessments/${open.id}/start`)).data.attempt_id;
  assert.equal((await teacher.post(`/assessments/${open.id}/close`)).status, 200);
  assert.ok(
    (await t.one('select submitted_at from attempts where id=$1', [running])).submitted_at,
    'running attempts are collected',
  );
  assert.equal((await teacher.post(`/assessments/${open.id}/release`)).status, 200);
  const mine = await t.one('select id from attempts where assessment_id=$1 and student_id=$2', [
    open.id,
    student.me.id,
  ]);
  const r = await student.get(`/attempts/${mine.id}/result`);
  assert.equal(r.data.pct, 100);
  assert.equal(typeof r.data.questions[0].correct, 'number');
});
