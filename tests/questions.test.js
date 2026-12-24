import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { recommendations } from '../server/analytics.js';
import { boot } from './helpers.js';
import { parseDrafts } from '../server/drafts.js';

let t, teacher, student, course, topic, material, fake, reply;
before(async () => {
  t = await boot();
  [teacher, student] = [await t.as('instructor'), await t.as('student')];
  course = await t.one("select * from courses where code='DS301'");
  topic = await t.one("select * from topics where course_id=$1 and name='Transactions'", [course.id]);
  material = await t.one('select * from materials where topic_id=$1', [topic.id]);
  fake = http.createServer((_q, s) => {
    s.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    s.end(JSON.stringify({ choices: [{ message: { content: reply.content } }] }));
  });
  await new Promise((r) => fake.listen(0, r));
  Object.assign(process.env, {
    AI_BASE_URL: `http://localhost:${fake.address().port}`,
    AI_API_KEY: 'x',
    AI_MODEL: 'fake-model',
  });
});
after(() => {
  fake.close();
  return t.stop();
});

const times = () => ({ opens_at: new Date(Date.now() - 6e4), closes_at: new Date(Date.now() + 36e5) });
const draftOf = (n, quote) => ({
  question: `Generated question number ${n}?`,
  options: ['a', 'b', 'c', 'd'],
  correct_index: 1,
  explanation: 'because',
  source_quote: quote,
});

const sectionsOf = async () =>
  (await t.many('select id from batches where course_id=$1 and instructor_id=$2', [course.id, teacher.me.id])).map(
    (b) => b.id,
  );
test('AI questions wait for approval and cannot enter an assessment before it', async () => {
  reply = {
    content: JSON.stringify({
      questions: [
        draftOf(1, 'A dirty read is a read of data written by a transaction that has not committed yet.'),
        draftOf(2, 'This sentence is invented.'),
      ],
    }),
  };
  const g = await teacher.post(`/courses/${course.id}/questions/generate`, {
    topic_id: topic.id,
    difficulty: 'easy',
    count: 2,
    material_id: material.id,
  });
  assert.equal(g.status, 201);
  assert.equal(g.data.generator, 'fake-model');
  const rows = await t.many("select * from questions where generator='fake-model' order by text");
  assert.deepEqual(
    rows.map((r) => r.status),
    ['pending', 'pending'],
  );
  assert.deepEqual(
    rows.map((r) => r.quote_verified),
    [true, false],
    'invented quotes are caught',
  );
  assert.equal(rows[0].options[rows[0].correct], 'b', 'the answer survives option shuffling');

  const body = {
    title: 'T',
    duration_min: 5,
    pass_pct: 50,
    ...times(),
    batch_ids: await sectionsOf(),
    questions: [{ id: rows[0].id, marks: 1 }],
  };
  assert.equal((await teacher.post(`/courses/${course.id}/assessments`, body)).status, 409);
  assert.equal((await t.one("select count(*)::int as n from assessments where title='T'")).n, 0, 'nothing half-saved');
  await teacher.post(`/questions/${rows[0].id}/review`, { decision: 'approved' });
  const a = await teacher.post(`/courses/${course.id}/assessments`, body);
  assert.equal(a.status, 201);
  assert.equal((await teacher.post(`/assessments/${a.data.id}/publish`)).status, 200);
  assert.equal((await teacher.put(`/assessments/${a.data.id}`, body)).status, 409, 'published papers are frozen');
  assert.equal(
    (
      await teacher.patch(`/questions/${rows[0].id}`, {
        topic_id: topic.id,
        text: 'changed',
        options: ['1', '2', '3', '4'],
        correct: 0,
        difficulty: 'easy',
      })
    ).status,
    409,
  );
});
test('when the AI service fails, the offline drafter steps in and says so', async () => {
  reply = { status: 429, content: '' };
  const g = await teacher.post(`/courses/${course.id}/questions/generate`, {
    topic_id: topic.id,
    difficulty: 'easy',
    count: 3,
    material_id: material.id,
  });
  assert.equal(g.status, 201);
  assert.equal(g.data.generator, 'offline drafter');
  assert.equal(g.data.created, 3);
});
test('unusable or repeated model output is dropped', () => {
  const raw =
    '```json\n' +
    JSON.stringify({
      questions: [
        draftOf(1),
        { ...draftOf(2), options: ['a', 'a', 'b', 'c'] },
        { ...draftOf(3), correct_index: 7 },
        draftOf(4),
      ],
    }) +
    '\n```';
  const out = parseDrafts(raw, { existing: ['generated question number 4'], count: 10 });
  assert.deepEqual(
    out.map((d) => d.question),
    ['Generated question number 1?'],
  );
});
test('49.9% brings a recommendation, 50% does not', async () => {
  const [low, edge] = (await student.get('/me/dashboard')).data.mastery;
  const found = await recommendations(0, [
    { ...low, pct: 49.9 },
    { ...edge, pct: 50 },
  ]);
  assert.deepEqual(
    found.map((r) => r.topic_id),
    [low.topic_id],
  );
});

test('every topic under 50% brings recommendations, counted from released records', async () => {
  const d = (await student.get('/me/dashboard')).data;
  const weak = d.mastery
    .filter((m) => m.pct < 50)
    .map((m) => m.topic_id)
    .sort();
  assert.ok(weak.length > 0);
  assert.deepEqual(d.recommendations.map((r) => r.topic_id).sort(), weak);
  for (const r of d.recommendations) {
    assert.ok(r.materials.length > 0);
    assert.ok(r.practice.total > 0);
  }
  // recompute one topic by hand, straight from the answers
  const m = d.mastery[0];
  const raw = await t.many(
    `
      select an.chosen, q.correct, aq.marks
      from answers an
      join attempts at on at.id=an.attempt_id
      join assessments a on a.id=at.assessment_id
      join questions q on q.id=an.question_id
      join assessment_questions aq on aq.assessment_id=a.id and aq.question_id=q.id
      where at.student_id=$1 and q.topic_id=$2 and a.released_at is not null
    `,
    [student.me.id, m.topic_id],
  );
  const earned = raw.reduce((s, x) => s + (x.chosen === x.correct ? x.marks : 0), 0);
  assert.equal(m.pct, Math.round((1000 * earned) / raw.reduce((s, x) => s + x.marks, 0)) / 10);
});
test('practice, study plans, reports and dashboards work', async () => {
  const p = await student.get(`/practice/${topic.id}`);
  assert.equal(p.data.questions.length, 2);
  assert.doesNotMatch(p.raw, /"correct"/);
  assert.equal(
    typeof (await student.post(`/practice/questions/${p.data.questions[0].id}`, { chosen: 0 })).data.correct,
    'number',
  );
  const plan = await student.post(`/topics/${topic.id}/plan`);
  assert.equal(plan.data.generator, 'standard plan');
  const rep = await teacher.get('/reports/results?outcome=fail');
  assert.ok(rep.data.rows.length && rep.data.rows.every((r) => !r.passed));
  assert.match((await teacher.get(`/reports/results?format=csv&course=${course.id}`)).raw, /Roll number,Name/);
  assert.equal((await teacher.get('/teach/dashboard')).status, 200);
  assert.equal((await (await t.as('admin')).get('/admin/overview')).status, 200);
  assert.equal((await teacher.get(`/courses/${course.id}/students/${student.me.id}`)).status, 200);
});
