import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, admin, teacher, arvind, student;
before(async () => {
  t = await boot();
  [admin, teacher, arvind, student] = [
    await t.as('admin'),
    await t.as('instructor'),
    await t.as('arvind'),
    await t.as('student'),
  ];
});
after(() => t.stop());

test('sign-in rejects bad passwords and anonymous calls', async () => {
  const anon = await t.as();
  assert.equal((await anon.get('/courses')).status, 401);
  assert.equal((await anon.post('/auth/login', { email: 'admin@marksense.test', password: 'nope' })).status, 401);
});
test('students reach only the courses they are enrolled in', async () => {
  const { course_id, student_id, email } = await t.one(
    `
      select c.id as course_id, u.id as student_id, u.email
      from courses c, users u
      where c.code='DS302' and u.role='student'
        and not exists (select 1 from enrollments e where e.course_id=c.id and e.student_id=u.id)
      limit 1
    `,
  );
  const outsider = await t.as(email.split('@')[0]);
  assert.equal(outsider.me.id, student_id);
  assert.ok(!(await outsider.get('/courses')).data.some((c) => c.id === course_id));
  const m = await t.one('select id, topic_id from materials where course_id=$1', [course_id]);
  const a = await t.one("select id from assessment_state where course_id=$1 and phase='open'", [course_id]);
  for (const p of [
    `/courses/${course_id}`,
    `/courses/${course_id}/assessments`,
    `/materials/${m.id}`,
    `/practice/${m.topic_id}`,
  ])
    assert.equal((await outsider.get(p)).status, 404, p);
  assert.equal((await outsider.post(`/assessments/${a.id}/start`)).status, 404);
});
test("roles cannot use each other's tools", async () => {
  const c = await t.one("select id from courses where code='DS301'");
  assert.equal((await student.get('/admin/users')).status, 403);
  assert.equal((await teacher.get('/admin/users')).status, 403);
  assert.equal((await student.get(`/courses/${c.id}/questions`)).status, 403);
  assert.equal((await arvind.get(`/courses/${c.id}/questions`)).status, 404);
  const other = await t.one('select id from attempts where student_id<>$1', [student.me.id]);
  assert.equal((await student.get(`/attempts/${other.id}/result`)).status, 404);
  assert.equal((await student.get(`/teach/attempts/${other.id}`)).status, 403);
});
test('deactivating an account ends its session at once', async () => {
  const joel = await t.as('joel');
  assert.equal((await admin.patch(`/admin/users/${joel.me.id}`, { active: false })).status, 200);
  assert.equal((await joel.get('/courses')).status, 401);
  assert.equal((await admin.patch(`/admin/users/${admin.me.id}`, { active: false })).status, 409);
});
test('admin manages people, courses and enrolment', async () => {
  const u = await admin.post('/admin/users', {
    name: 'New Student',
    email: 'new@marksense.test',
    role: 'student',
    roll_no: '24CS900',
    password: 'longenough',
  });
  assert.equal(u.status, 201);
  assert.equal(
    (
      await admin.post('/admin/users', {
        name: 'Twin',
        email: 'new@marksense.test',
        role: 'student',
        roll_no: '24CS901',
        password: 'longenough',
      })
    ).status,
    409,
  );
  const c = await admin.post('/admin/courses', { code: 'cs999', title: 'Trial', instructor_id: teacher.me.id });
  assert.equal(c.data.code, 'CS999');
  assert.equal((await admin.put(`/admin/courses/${c.data.id}/enrollments`, { student_ids: [u.data.id] })).status, 200);
  assert.equal((await teacher.get(`/courses/${c.data.id}/register`)).data.students.length, 1);
});
test('uploads are checked by content and downloadable', async () => {
  const c = await t.one("select id from courses where code='DS301'");
  const tp = await t.one('select id from topics where course_id=$1', [c.id]);
  const send = (name, body) => {
    const f = new FormData();
    f.set('title', name);
    f.set('kind', 'file');
    f.set('topic_id', tp.id);
    f.set('file', new Blob([body]), name);
    return teacher.post(`/courses/${c.id}/materials`, f);
  };
  assert.equal((await send('x.exe', 'MZ')).status, 400);
  assert.equal((await send('x.pdf', 'not a pdf')).status, 400);
  const ok = await send('notes.txt', 'hello class');
  assert.equal(ok.status, 201);
  assert.equal((await student.get(`/materials/${ok.data.id}/file`)).data, 'hello class');
});
