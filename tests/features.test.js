import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { findPassage } from '../server/ai.js';

let t, student, teacher, admin, outsider;
before(async () => {
  t = await boot();
  [student, teacher, admin, outsider] = [
    await t.as('student'),
    await t.as('instructor'),
    await t.as('admin'),
    await t.as('rahul'),
  ];
});
after(() => t.stop());

test("search finds things, but only in one's own courses", async () => {
  const hits = (await student.get('/search?q=index')).data;
  assert.ok(hits.some((h) => h.kind === 'Material' && h.title.startsWith('Indexing')));
  assert.ok(!hits.some((h) => h.kind === 'Student'));
  assert.ok((await teacher.get('/search?q=divya')).data.some((h) => h.kind === 'Student'));
  assert.equal((await teacher.get('/search?q=Operating')).data.length, 0, "not this instructor's course");
  const { rows } = {
    rows: await t.many(
      `
        select u.email
        from users u
        where role='student'
          and not exists (
            select 1
            from enrollments e
            join courses c on c.id=e.course_id
            where c.code='DS302' and e.student_id=u.id
          )
        limit 1
      `,
    ),
  };
  const out = await t.as(rows[0].email.split('@')[0]);
  assert.equal((await out.get('/search?q=Scheduling')).data.length, 0);
});
test('notifications: released results appear, unreleased ones do not, reading clears them', async () => {
  const n = (await student.get('/me/notifications')).data;
  assert.ok(n.unread > 0);
  assert.ok(n.list.some((x) => x.kind === 'result'));
  assert.ok(!n.list.some((x) => x.kind === 'result' && x.title === 'Operating Systems: Unit Test 2'));
  await student.post('/me/notifications/seen');
  assert.equal((await student.get('/me/notifications')).data.unread, 0);
  await student.post('/me/notifications/clear');
  const cleared = (await student.get('/me/notifications')).data;
  assert.equal(cleared.unread, 0);
  assert.equal(cleared.list.length, 0);
  assert.equal((await teacher.get('/me/notifications')).status, 200);
  assert.equal((await admin.get('/me/notifications')).status, 200);
});
test('daily review: a right answer waits a day, a wrong one returns at once', async () => {
  const q = await t.one(
    `
      select q.id, q.correct
      from questions q
      join enrollments e on e.course_id=q.course_id
      where e.student_id=$1 and pool='practice'
      order by q.id
      limit 1
    `,
    [outsider.me.id],
  );
  await t.many('delete from practice_answers where student_id=$1 returning id', [outsider.me.id]);
  const before_ = (await outsider.get('/me/review')).data;
  assert.doesNotMatch(JSON.stringify(before_), /"correct"/);
  await outsider.post(`/practice/questions/${q.id}`, { chosen: q.correct });
  assert.equal((await outsider.get('/me/review')).data.total, before_.total - 1);
  await t.many(
    "update practice_answers set created_at = now() - interval '25 hours' where student_id=$1 returning id",
    [outsider.me.id],
  );
  assert.equal((await outsider.get('/me/review')).data.total, before_.total);
  await outsider.post(`/practice/questions/${q.id}`, { chosen: (q.correct + 1) % 4 });
  assert.equal((await outsider.get('/me/review')).data.questions[0].id, q.id);
});
test('streak counts days with real study', async () => {
  const s = (await student.get('/me/dashboard')).data.study;
  assert.ok(s.streak >= 3, `streak is ${s.streak}`);
});
test('announcements: staff write, enrolled students read', async () => {
  const c = await t.one("select id from courses where code='DS301'");
  assert.equal((await student.post(`/courses/${c.id}/announcements`, { body: 'x' })).status, 403);
  const a = await teacher.post(`/courses/${c.id}/announcements`, {
    body: 'Lab is moved to Friday',
    batch_ids: (
      await t.many(
        `
          select b.id
          from batches b
          join courses c on c.id=b.course_id
          where c.code='DS301' and b.name in ('Alpha','Beta')
        `,
      )
    ).map((b) => b.id),
  });
  assert.equal((await student.get(`/courses/${c.id}/announcements`)).data[0].body, 'Lab is moved to Friday');
  assert.equal((await teacher.del(`/announcements/${a.data.id}`)).status, 200);
});
test('questions about a material are answered from its text', async () => {
  const m = await t.one(
    `
      select m.id, m.body
      from materials m
      join courses c on c.id=m.course_id
      where c.code='DS301' and m.title like 'Transactions%'
    `,
  );
  const r = await student.post(`/materials/${m.id}/ask`, { question: 'What is a dirty read?' });
  assert.match(r.data.quote, /^A dirty read is/);
  assert.equal(r.data.generator, 'text search');
  assert.equal(findPassage(m.body, 'Who won the cricket world cup?'), null);
});
test('calendar, data export and deletion on request', async () => {
  assert.ok((await student.get('/me/calendar')).data.length > 3);
  const x = (await student.get('/me/export')).data;
  assert.equal(x.profile.email, 'student@marksense.test');
  assert.equal(x.tests.find((y) => y.title === 'Operating Systems: Unit Test 2').score, null);
  const id = outsider.me.id;
  assert.equal((await admin.post(`/admin/users/${admin.me.id}/erase`)).status, 409, 'never yourself');
  await outsider.post('/me/deletion', { request: true });
  assert.equal((await admin.post(`/admin/users/${id}/erase`)).status, 200);
  assert.equal((await outsider.get('/courses')).status, 401);
  const u = await t.one('select name, email, active from users where id=$1', [id]);
  assert.deepEqual(u, { name: 'Removed user', email: `removed-${id}@invalid`, active: false });
  assert.ok(
    (await t.one('select count(*)::int as n from attempts where student_id=$1', [id])).n > 0,
    'marks stay for class statistics',
  );
});
