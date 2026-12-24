import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, student, teacher, other, extra, course;
before(async () => {
  t = await boot();
  [student, teacher, other, extra] = await Promise.all(
    ['student', 'instructor', 'arvind', 'lakshmi'].map((n) => t.as(n)),
  );
  course = await t.one("select id from courses where code='DS301'");
});
after(() => t.stop());
const paper = () =>
  t.one("select id, closes_at from assessments where title='Database Systems: Revision Test' order by id");

test('live view, extra minutes, and a person with an exam allowance', async () => {
  const a = await paper();
  const { attempt_id } = (await student.post(`/assessments/${a.id}/start`)).data;
  const long = (await extra.post(`/assessments/${a.id}/start`)).data.attempt_id;
  const mins = async (id) =>
    Math.round(
      (await t.one('select extract(epoch from deadline_at-started_at)/60 as m from attempts where id=$1', [id])).m * 10,
    ) / 10;
  assert.equal(await mins(attempt_id), 10);
  assert.equal(await mins(long), 12.5);
  const q = (await student.get(`/attempts/${attempt_id}`)).data.questions[0];
  await student.put(`/attempts/${attempt_id}/answers/${q.id}`, { chosen: 1, flagged: true });
  const live = (await teacher.get(`/assessments/${a.id}/live`)).data.people.find((p) => p.attempt_id === attempt_id);
  assert.equal(live.answered, 1);
  assert.equal(live.flagged, 1);
  assert.equal((await student.get(`/assessments/${a.id}/live`)).status, 403);
  assert.equal((await other.post(`/attempts/${attempt_id}/extend`, { minutes: 5 })).status, 404);
  assert.equal((await teacher.post(`/attempts/${attempt_id}/extend`, { minutes: 5 })).status, 200);
  assert.equal(await mins(attempt_id), 15);
  assert.equal(
    new Date((await student.get(`/attempts/${attempt_id}/clock`)).data.deadline_at).getTime(),
    new Date((await t.one('select deadline_at from attempts where id=$1', [attempt_id])).deadline_at).getTime(),
  );
  // doubts are closed while the test runs
  assert.equal((await student.get(`/courses/${course.id}/doubts`)).status, 409);
  await student.post(`/attempts/${attempt_id}/submit`);
  assert.equal((await teacher.post(`/attempts/${attempt_id}/extend`, { minutes: 5 })).status, 409);
  assert.equal((await student.get(`/courses/${course.id}/doubts`)).status, 200);
});
test('extra minutes never pass the closing time, which can only move later', async () => {
  const a = await paper();
  const x = await t.one('select id from attempts where assessment_id=$1 and submitted_at is null', [a.id]);
  await t.many("update assessments set closes_at=now() + interval '20 minutes' where id=$1 returning id", [a.id]);
  await teacher.post(`/attempts/${x.id}/extend`, { minutes: 120 });
  assert.ok(
    await t.one(
      'select 1 from attempts t join assessments a on a.id=t.assessment_id where t.id=$1 and t.deadline_at=a.closes_at',
      [x.id],
    ),
  );
  assert.equal((await teacher.post(`/attempts/${x.id}/extend`, { minutes: 5 })).status, 409);
  assert.equal(
    (await teacher.post(`/assessments/${a.id}/closing`, { closes_at: new Date(Date.now() + 60_000) })).status,
    400,
  );
  assert.equal(
    (await teacher.post(`/assessments/${a.id}/closing`, { closes_at: new Date(Date.now() + 864e5) })).status,
    200,
  );
});
test('copying a test gives an editable draft with the same questions', async () => {
  const a = await paper();
  const { id } = (await teacher.post(`/assessments/${a.id}/copy`)).data;
  const [x, y] = [(await teacher.get(`/assessments/${a.id}`)).data, (await teacher.get(`/assessments/${id}`)).data];
  assert.equal(y.status, 'draft');
  assert.deepEqual(
    y.questions.map((q) => q.id),
    x.questions.map((q) => q.id),
  );
});
test('question bank: export, then import new rows, all or nothing', async () => {
  const csv = (await teacher.get(`/courses/${course.id}/questions.csv`)).raw;
  assert.match(csv, /topic,question,a,b,c,d,answer/);
  const again = (await teacher.post(`/courses/${course.id}/questions/import`, { text: csv })).data;
  assert.equal(again.added, 0);
  assert.match(again.problems[0].message, /already in the bank/);
  const head = 'topic,question,a,b,c,d,answer,explanation,difficulty,use\n';
  const bad = (
    await teacher.post(`/courses/${course.id}/questions/import`, {
      text: `${head}Indexing,"What, exactly?",a,b,c,d,E,,easy,`,
    })
  ).data;
  assert.match(bad.problems[0].message, /not one of the options/);
  const good = (
    await teacher.post(`/courses/${course.id}/questions/import`, {
      text: `${head}Indexing,"What, exactly?",one,two,three,four,B,,easy,practice`,
    })
  ).data;
  assert.equal(good.added, 1);
  assert.equal((await t.one("select correct, pool from questions where text='What, exactly?'")).correct, 1);
});
test('doubts: ask, reply, accept; others cannot delete or read across courses', async () => {
  const d = (await student.post(`/courses/${course.id}/doubts`, { title: 'What is a phantom read?' })).data.id;
  const rep = (await teacher.post(`/doubts/${d}/replies`, { body: 'New rows appear in a repeated query.' })).data.id;
  const divya = await t.as('divya');
  assert.equal((await divya.post(`/doubts/${d}/accept`, { reply_id: rep })).status, 403);
  assert.equal((await divya.del(`/doubts/${d}`)).status, 403);
  assert.equal((await student.post(`/doubts/${d}/accept`, { reply_id: rep })).status, 200);
  assert.equal((await other.get(`/doubts/${d}`)).status, 404);
  assert.ok((await student.get('/me/notifications')).data.list.some((n) => n.kind === 'doubt'));
});
test('private notes stay private', async () => {
  const m = await t.one('select id from materials where course_id=$1 limit 1', [course.id]);
  await student.put(`/materials/${m.id}/note`, { body: 'ask about 3NF' });
  assert.equal((await student.get(`/materials/${m.id}/note`)).data.body, 'ask about 3NF');
  assert.equal((await (await t.as('divya')).get(`/materials/${m.id}/note`)).data.body, '');
  assert.equal((await teacher.get(`/materials/${m.id}/note`)).status, 403);
});
test('goal, badges, class comparison', async () => {
  await student.put('/me/goal', { days: 6 });
  const g = (await student.get('/me/growth')).data;
  assert.equal(g.goal, 6);
  assert.ok(g.badges.find((b) => b.title === 'First pass').earned);
  assert.ok(g.compare.length > 0);
  assert.ok(!JSON.stringify(g.compare).includes('student'));
});
test('question reports and certificates only after release', async () => {
  const mine = (await student.get('/me/dashboard')).data;
  const passed = mine.results.find((r) => r.passed),
    waiting = mine.waiting[0];
  const attempt = await t.one('select t.id from attempts t where student_id=$1 and assessment_id=$2', [
    student.me.id,
    waiting.id,
  ]);
  assert.equal((await student.post(`/attempts/${attempt.id}/certificate`)).status, 409);
  const { code } = (await student.post(`/attempts/${passed.attempt_id}/certificate`)).data;
  assert.equal((await student.post(`/attempts/${passed.attempt_id}/certificate`)).data.code, code);
  const anyone = await t.as();
  assert.equal((await anyone.get(`/verify/${code}`)).data.name, 'Ishaan Verma');
  assert.equal((await anyone.get('/verify/AAAA')).status, 404);
  const q = await t.one('select question_id from answers where attempt_id=$1 limit 1', [passed.attempt_id]);
  assert.equal(
    (
      await student.post(`/attempts/${passed.attempt_id}/report`, {
        question_id: q.question_id,
        note: 'Two options look right',
      })
    ).status,
    201,
  );
  const cid = (await t.one('select course_id from questions where id=$1', [q.question_id])).course_id;
  const owner = passed.code === 'DS302' ? other : teacher;
  const [rep] = (await owner.get(`/courses/${cid}/question-reports`)).data;
  assert.equal((await owner.post(`/question-reports/${rep.id}/resolve`)).status, 200);
});
test('calendar file has dates in the standard format', async () => {
  const { raw } = await student.get('/me/calendar.ics');
  assert.match(raw, /^BEGIN:VCALENDAR\r\n/);
  assert.match(raw, /DTSTART:\d{8}T\d{6}Z/);
  assert.match(raw, /END:VCALENDAR\r\n$/);
});
