import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot } from './helpers.js';
import { remindDue } from '../server/reminders.js';

let t, admin, student, teacher;
before(async () => {
  t = await boot();
  [admin, student, teacher] = await Promise.all(['admin', 'student', 'instructor'].map(t.as));
});
after(() => t.stop());

test('timetable: a section gets an hour, and a teacher cannot be in two rooms', async () => {
  const [a, b] = await t.many(
    `
      select b.section_id, b.course_id, b.instructor_id
      from batches b
      join (
        select course_id, instructor_id from batches group by 1,2 having count(*) > 1 limit 1
      ) two using (course_id, instructor_id)
      order by b.section_id limit 2
    `,
  );
  const hour = { day: 6, period: 7, room: 'Lab 1' };
  assert.equal((await admin.put(`/admin/timetable/${a.section_id}`, { ...hour, course_id: a.course_id })).status, 200);
  const clash = await admin.put(`/admin/timetable/${b.section_id}`, { ...hour, course_id: b.course_id });
  assert.equal(clash.status, 409, clash.raw);
  assert.ok((await teacher.get('/timetable')).data.slots.length);
  assert.ok((await student.get('/timetable')).data.slots.length);
  assert.equal((await student.put(`/admin/timetable/${a.section_id}`, { ...hour, course_id: null })).status, 403);
});

test('feedback has no names, and needs three answers before anything is shown', async () => {
  const [c] = (await student.get('/feedback')).data;
  assert.equal((await student.put(`/feedback/${c.id}`, { rating: 2, comment: 'Slower, please' })).status, 200);
  const rows = (await admin.get('/feedback')).data;
  assert.ok(!JSON.stringify(rows).includes('student_id'));
  for (const row of rows) if (row.answers < 3) assert.deepEqual([row.rating, row.comments], [null, []]);
});

test('a progress report is for the student and the admin only', async () => {
  const mine = await student.get('/report-card/me');
  assert.equal(mine.status, 200);
  assert.ok(mine.data.results.length);
  assert.equal((await admin.get(`/report-card/${mine.data.id}`)).status, 200);
  assert.equal((await teacher.get(`/report-card/${mine.data.id}`)).status, 403);
  assert.equal((await student.get(`/report-card/${admin.me.id}`)).status, 404);
});

test('one reminder email before a deadline, never a second one', async () => {
  let sent = 0;
  const post = http.createServer((q, res) => q.resume().on('end', () => (sent++, res.writeHead(201).end('{}'))));
  await new Promise((r) => post.listen(0, r));
  Object.assign(process.env, {
    BREVO_API_KEY: 'test',
    MAIL_FROM: 'college@marksense.test',
    BREVO_TEST_URL: `http://localhost:${post.address().port}`,
  });
  await t.one(
    "update users set email='pooja@college.in', demo=false, shared=false where email='pooja@marksense.test' returning id",
  );
  await t.many(
    "update assessments set closes_at=now() + interval '3 hours' where status='published' and opens_at < now() and closes_at > now()",
  );
  const first = await remindDue();
  assert.ok(first > 0);
  assert.equal(sent, first);
  assert.equal(await remindDue(), 0);
  delete process.env.BREVO_API_KEY;
  post.close();
});
