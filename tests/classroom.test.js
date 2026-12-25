import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { pdf } from './pdf.js';

let app, admin, teacher, other, student, divya, beta, sanjay, course, alpha;
before(async () => {
  app = await boot();
  [admin, teacher, other, student, divya, beta, sanjay] = await Promise.all(
    ['admin', 'instructor', 'arvind', 'student', 'divya', 'pooja', 'sanjay'].map(app.as),
  );
  course = (await teacher.get('/courses')).data.find((c) => c.code === 'DS301');
});
after(() => app.stop());
const soon = (h) => new Date(Date.now() + h * 3600_000).toISOString();

test('sections: work for one section is hidden from the other', async () => {
  const { batches, students } = (await teacher.get(`/courses/${course.id}/batches`)).data;
  assert.deepEqual(
    batches.map((b) => b.name),
    ['Alpha', 'Beta'],
    'Gamma has another teacher',
  );
  assert.equal(students.length, 16);
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/assignments`, {
        title: 'For whom?',
        body: 'Do this.',
        max_marks: 10,
        due_at: soon(24),
      })
    ).status,
    400,
    'a section has to be chosen',
  );
  const a = (
    await teacher.post(`/courses/${course.id}/assignments`, {
      title: 'Alpha only',
      body: 'Do this.',
      max_marks: 10,
      due_at: soon(24),
      batch_ids: [batches[0].id],
    })
  ).data;
  assert.equal((await student.get(`/assignments/${a.id}`)).status, 200);
  for (const who of [beta, sanjay]) {
    assert.equal((await who.get(`/assignments/${a.id}`)).status, 404);
    assert.ok(!(await who.get('/assignments')).data.some((x) => x.id === a.id));
    assert.ok(!(await who.get('/me/calendar')).data.some((x) => x.type === 'due' && x.id === a.id));
  }
  assert.equal((await beta.post(`/assignments/${a.id}/submit`, { body: 'x' })).status, 404);
  assert.equal((await other.get(`/courses/${course.id}/batches`)).status, 404);
  assert.equal((await student.get(`/courses/${course.id}/batches`)).status, 403);
  alpha = [batches[0].id];
});

test('classes repeat weekly, and attendance opens shortly before the start', async () => {
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/classes`, {
        title: 'Weekly lab',
        batch_ids: alpha,
        starts_at: soon(48),
        duration_min: 60,
        weeks: 3,
        link: 'https://meet.example.com/x',
      })
    ).data.made,
    3,
  );
  const all = (await teacher.get(`/classes?course=${course.id}`)).data,
    labs = all.filter((k) => k.title === 'Weekly lab');
  assert.equal(labs.length, 3);
  assert.equal(new Date(labs[1].starts_at) - new Date(labs[0].starts_at), 7 * 864e5);
  const sheet = (await teacher.get(`/classes/${labs[0].id}/attendance`)).data;
  const marks = sheet.students.map((s, i) => ({ student_id: s.id, status: i ? 'present' : 'absent' }));
  assert.equal((await teacher.put(`/classes/${labs[0].id}/attendance`, { marks })).status, 409);
  await teacher.patch(`/classes/${labs[0].id}`, { starts_at: soon(-1) });
  assert.equal((await teacher.put(`/classes/${labs[0].id}/attendance`, { marks })).status, 200);
  assert.equal(
    (await teacher.put(`/classes/${labs[0].id}/attendance`, { marks: [{ student_id: 1, status: 'present' }] })).status,
    400,
  );
  assert.equal((await student.get('/classes')).data.find((k) => k.id === labs[0].id).mine, 'absent');
  assert.equal((await student.get('/classes')).data[0].marked, null);
  assert.equal((await teacher.del(`/classes/${labs[0].id}`)).status, 409);
  assert.equal((await teacher.del(`/classes/${labs[1].id}`)).status, 200);
  assert.equal((await student.put(`/classes/${labs[0].id}/attendance`, { marks })).status, 403);
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/classes`, {
        title: 'Bad',
        batch_ids: alpha,
        starts_at: soon(1),
        duration_min: 60,
        link: 'javascript:alert(1)',
      })
    ).status,
    400,
  );
});

test('assignments: hand in, replace, get marks, and nobody else can read the file', async () => {
  const a = (
    await teacher.post(`/courses/${course.id}/assignments`, {
      title: 'Essay',
      batch_ids: alpha,
      body: 'Do this.',
      max_marks: 10,
      due_at: soon(24),
      allow_late: false,
    })
  ).data;
  assert.equal((await student.post(`/assignments/${a.id}/submit`, {})).status, 400);
  const form = new FormData();
  form.set('body', 'First');
  const text = new FormData();
  text.set('file', new Blob(['hello']), 'answer.txt');
  assert.equal((await student.post(`/assignments/${a.id}/submit`, text)).status, 400, 'only a PDF');
  const renamed = new FormData();
  renamed.set('file', new Blob(['hello']), 'answer.pdf');
  assert.equal((await student.post(`/assignments/${a.id}/submit`, renamed)).status, 400, 'not a real PDF');
  form.set('file', pdf(), 'answer.pdf');
  assert.equal((await student.post(`/assignments/${a.id}/submit`, form)).status, 201);
  const bad = new FormData();
  bad.set('file', new Blob(['<script>']), 'x.html');
  assert.equal((await student.post(`/assignments/${a.id}/submit`, bad)).status, 400);
  const s = (await teacher.get(`/assignments/${a.id}`)).data.students.find((x) => x.roll_no === '24DS101');
  assert.equal((await student.get(`/submissions/${s.id}/file`)).raw, await pdf().text());
  assert.equal((await divya.get(`/submissions/${s.id}/file`)).status, 404);
  assert.equal((await other.get(`/submissions/${s.id}/file`)).status, 404);
  assert.ok(!('students' in (await divya.get(`/assignments/${a.id}`)).data));
  assert.equal((await teacher.post(`/submissions/${s.id}/mark`, { marks: 11 })).status, 400);
  assert.equal((await other.post(`/submissions/${s.id}/mark`, { marks: 9 })).status, 404);
  assert.equal((await teacher.post(`/submissions/${s.id}/mark`, { marks: 8.5, feedback: 'Good' })).status, 200);
  assert.equal((await student.get(`/assignments/${a.id}`)).data.mine.marks, 8.5);
  assert.equal((await student.post(`/assignments/${a.id}/submit`, { body: 'Second' })).status, 409);
  assert.ok((await student.get('/me/notifications')).data.list.some((n) => n.text === 'Your work was marked'));
  await app.one("update assignments set due_at=now() - interval '1 hour' where id=$1 returning id", [a.id]);
  assert.equal((await divya.post(`/assignments/${a.id}/submit`, { body: 'Late' })).status, 409);
});

test('polls: one vote each, totals only after voting, and no names for staff', async () => {
  const p = (
    await teacher.post(`/courses/${course.id}/polls`, {
      question: 'Ready?',
      batch_ids: alpha,
      options: ['Yes', 'No'],
      days: 2,
    })
  ).data;
  const see = async (who) => (await who.get(`/courses/${course.id}/polls`)).data.find((x) => x.id === p.id);
  assert.equal((await see(student)).counts, null);
  assert.ok((await student.get('/today')).data.polls.some((x) => x.id === p.id));
  await student.post(`/polls/${p.id}/vote`, { choice: 0 });
  await student.post(`/polls/${p.id}/vote`, { choice: 1 });
  assert.deepEqual((await see(student)).counts, [0, 1]);
  assert.equal((await student.post(`/polls/${p.id}/vote`, { choice: 2 })).status, 400);
  assert.ok(!JSON.stringify(await see(teacher)).includes('student_id'));
  await teacher.post(`/polls/${p.id}/close`);
  assert.equal((await divya.post(`/polls/${p.id}/vote`, { choice: 0 })).status, 409);
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/polls`, {
        question: 'Same?',
        batch_ids: alpha,
        options: ['A', 'a'],
        days: 2,
      })
    ).status,
    400,
  );
});

test('the deeper reports answer staff, stay inside own courses, and export', async () => {
  for (const name of ['watch', 'attendance', 'batches', 'topics']) {
    const mine = (await teacher.get(`/reports/${name}`)).data,
      all = (await admin.get(`/reports/${name}`)).data;
    assert.ok(mine.length > 0 && all.length >= mine.length, name);
    assert.match((await teacher.get(`/reports/${name}?format=csv`)).raw, /^\uFEFF?\w/);
    assert.equal((await student.get(`/reports/${name}`)).status, 403);
  }
  assert.ok((await other.get('/reports/topics')).data.every((t) => t.code === 'DS302'));
  assert.ok((await admin.get('/reports/watch')).data.every((x) => x.signs.length > 0));
  const row = (await admin.get('/reports/attendance')).data[0];
  assert.equal(row.pct, Math.round((100 * (row.present + row.late)) / (row.held - row.excused)));
  assert.equal((await teacher.get('/reports/instructors')).status, 403);
  assert.ok((await admin.get('/reports/instructors')).data.length >= 2);
});

test('the recycle bin brings a material back with its file', async () => {
  const c = (await teacher.get(`/courses/${course.id}`)).data;
  const form = new FormData();
  form.set('title', 'Handout');
  form.set('kind', 'file');
  form.set('topic_id', String(c.topics[0].id));
  form.set('file', new Blob(['read me well']), 'handout.txt');
  const m = (await teacher.post(`/courses/${course.id}/materials`, form)).data;
  await teacher.del(`/materials/${m.id}`);
  assert.equal((await student.get(`/materials/${m.id}`)).status, 404);
  assert.equal((await teacher.get('/admin/bin')).status, 403);
  const b = (await admin.get('/admin/bin')).data.find((x) => x.title === 'Handout');
  assert.equal((await admin.post(`/admin/bin/${b.id}/restore`)).status, 200);
  assert.equal((await student.get(`/materials/${m.id}/file`)).raw, 'read me well');
  assert.equal((await admin.post(`/admin/bin/${b.id}/restore`)).status, 404);
});

test('the system page is for admins and shows no secrets', async () => {
  assert.equal((await teacher.get('/admin/system')).status, 403);
  const { data, raw } = await admin.get('/admin/system');
  assert.equal(data.days.length, 14);
  assert.equal(data.ai_key, null);
  assert.doesNotMatch(raw, /postgres:|https?:|AIza|secret|password/i);
});

test('today, export and erasure cover the new records', async () => {
  assert.ok((await teacher.get('/today')).data.classes);
  const out = (await student.get('/me/export')).data;
  assert.ok(out.attendance.length && out.assignments.length && out.poll_votes.length);
  const u = await app.one("select id from users where email='divya@marksense.test'");
  await app.one('update users set deletion_requested_at=now() where id=$1 returning id', [u.id]);
  assert.equal((await admin.post(`/admin/users/${u.id}/erase`)).status, 200);
  assert.equal(
    (
      await app.one(
        `
          select (
            select count(*) from attendance where student_id=$1
          ) + (select count(*)
          from submissions
          where student_id=$1) + (select count(*)
          from poll_votes
          where student_id=$1) as n
        `,
        [u.id],
      )
    ).n == 0,
    true,
  );
});

test('the profile page and changes for many people at once', async () => {
  const u = await app.one("select id from users where email='rahul@marksense.test'"),
    a = await app.one("select id from users where email='admin@marksense.test'");
  const p = (await admin.get(`/admin/users/${u.id}/profile`)).data;
  assert.ok(p.courses.length && p.papers.length && p.study);
  assert.ok(!('password_hash' in p));
  assert.equal((await teacher.get(`/admin/users/${u.id}/profile`)).status, 403);
  const others = (await admin.get('/admin/users?role=student')).data
    .filter((x) => !x.shared)
    .slice(0, 2)
    .map((x) => x.id);
  assert.deepEqual((await admin.post('/admin/users/bulk', { ids: [...others, a.id], action: 'deactivate' })).data, {
    changed: 2,
    skipped: 1,
  });
  assert.equal((await admin.post('/admin/users/bulk', { ids: others, action: 'activate' })).data.changed, 2);
  assert.equal((await admin.post('/admin/users/bulk', { ids: others, action: 'enrol' })).status, 400);
  assert.equal((await teacher.post('/admin/users/bulk', { ids: others, action: 'activate' })).status, 403);
});
