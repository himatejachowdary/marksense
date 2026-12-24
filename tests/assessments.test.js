import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

// One list of all assessments for staff, choosing the branch, and what a student is told about.
let t, admin, hod, teacher, student, course, batches, bank;
const hours = (h) => new Date(Date.now() + h * 36e5).toISOString();
before(async () => {
  t = await boot();
  [admin, hod, teacher, student] = await Promise.all(
    ['admin', 'hod.aiml', 'instructor', 'student'].map((x) => t.as(x)),
  );
  course = await t.one("select id, department_id from courses where code='DS301'");
  batches = (await admin.get('/courses?brief=yes')).data.find((c) => c.id === course.id).batches;
  bank = (await admin.get(`/courses/${course.id}/questions?status=approved&pool=exam`)).data.questions;
});
after(() => t.stop());
const draft = (x = {}) => ({
  title: 'Branch check',
  duration_min: 15,
  pass_pct: 40,
  opens_at: hours(-0.1),
  closes_at: hours(20),
  batch_ids: batches.map((b) => b.id),
  questions: bank.slice(0, 2).map((q) => ({ id: q.id, marks: 1 })),
  ...x,
});

test('the list shows each person only what is theirs, with the branch and the numbers', async () => {
  const all = (await admin.get('/assessments')).data,
    mine = (await teacher.get('/assessments')).data,
    aiml = (await hod.get('/assessments')).data;
  assert.ok(new Set(all.map((a) => a.department_code)).size > 2, 'the main admin sees every branch');
  assert.deepEqual([...new Set(aiml.map((a) => a.department_code))], ['AIML']);
  assert.ok(mine.length && mine.length < all.length);
  assert.ok(!mine.some((a) => /Gamma/.test(a.sections)), 'Gamma has another teacher');
  const one = all.find((a) => a.phase === 'closed');
  assert.ok(one.students >= one.submissions && one.submissions > 0 && one.course && one.department);
  assert.equal((await student.get('/assessments')).status, 403);
});
test('the main admin sets an assessment for all sections of a course in a branch, and students are told once it is set', async () => {
  const keys = async (s) => (await s.get('/me/new')).data.map((x) => x.key);
  const made = await admin.post(`/courses/${course.id}/assessments`, draft());
  assert.equal(made.status, 201);
  assert.ok(!(await keys(student)).some((k) => k.startsWith(`test-${made.data.id}`)), 'a draft stays with the staff');
  assert.equal((await admin.post(`/assessments/${made.data.id}/publish`)).status, 200);
  const news = (await student.get('/me/new')).data.find((x) => x.key === `test-${made.data.id}-open`);
  assert.deepEqual([news.kind, news.question_count, news.total_marks, news.duration_min], ['test', 2, 2, 15]);
  assert.ok(!('questions' in news) && !('correct' in news), 'no answers in the message');
  assert.equal((await student.post(`/assessments/${made.data.id}/start`)).status, 201);
  assert.ok(!(await keys(student)).includes(`test-${made.data.id}-open`), 'what was begun is not new any more');
  assert.equal((await teacher.get('/me/new')).status, 403);
});
test('something for one section is news for that section only, and opening is news again', async () => {
  const beta = batches.find((b) => b.name === 'Beta'),
    of = async (who) =>
      (
        await t.one(
          'select b.name from enrollments e join batches b on b.id=e.batch_id where e.course_id=$1 and e.student_id=$2',
          [course.id, who.me.id],
        )
      ).name;
  assert.equal(await of(student), 'Alpha');
  const a = (
    await admin.post(
      `/courses/${course.id}/assessments`,
      draft({ title: 'Beta later', batch_ids: [beta.id], opens_at: hours(2) }),
    )
  ).data;
  await admin.post(`/assessments/${a.id}/publish`);
  const b = (await admin.post(`/courses/${course.id}/assessments`, draft({ title: 'All later', opens_at: hours(2) })))
    .data;
  await admin.post(`/assessments/${b.id}/publish`);
  const mine = (await student.get('/me/new')).data.map((x) => x.key);
  assert.ok(!mine.some((k) => k.startsWith(`test-${a.id}`)));
  assert.ok(mine.includes(`test-${b.id}-scheduled`));
  await t.many("update assessments set opens_at=now() - interval '1 minute' where id=$1 returning id", [b.id]);
  assert.ok((await student.get('/me/new')).data.some((x) => x.key === `test-${b.id}-open`));
});
test('written work: a topic typed by hand joins the course once, and work needs a question or a task', async () => {
  const ids = [batches[0].id],
    work = (x) =>
      teacher.post(`/courses/${course.id}/assignments`, {
        title: 'In your words',
        due_at: hours(30),
        batch_ids: ids,
        questions: [{ text: 'Why views?', marks: 5 }],
        ...x,
      });
  const a = await work({ topic: 'Views by hand' }),
    b = await work({ topic: 'views BY hand' });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(
    (
      await t.one("select count(*)::int as n from topics where course_id=$1 and lower(name)='views by hand'", [
        course.id,
      ])
    ).n,
    1,
  );
  assert.equal((await student.get(`/assignments/${a.data.id}`)).data.topic, 'Views by hand');
  assert.ok((await student.get('/me/new')).data.some((x) => x.key === `work-${a.data.id}` && x.question_count === 1));
  assert.equal((await work({ questions: [] })).status, 400);
  assert.equal((await work({ questions: [], body: 'Draw the schema.', max_marks: 10 })).status, 201);
});
test('the teacher chooses the time, from one minute to a whole day', async () => {
  for (const [duration_min, status] of [
    [1, 201],
    [47, 201],
    [400, 201],
    [1440, 201],
    [1441, 400],
    [0, 400],
  ]) {
    const r = await admin.post(
      `/courses/${course.id}/assessments`,
      draft({ title: `Time ${duration_min}`, duration_min, closes_at: hours(50) }),
    );
    assert.equal(r.status, status, `${duration_min}: ${r.raw}`);
  }
});
