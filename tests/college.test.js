import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, main, ds, aiml, meera, sanjay, arvind, ishaan, pooja, keerthi, C, S, AIML;
before(async () => {
  t = await boot();
  [main, ds, aiml, meera, sanjay, arvind, ishaan, pooja, keerthi] = await Promise.all(['admin', 'hod.ds', 'hod.aiml', 'instructor', 'sanjay', 'arvind', 'student', 'pooja', 'keerthi'].map(t.as));
  C = await t.one("select id from courses where code='DS301'");
  AIML = await t.one("select id from departments where code='AIML'");
  S = Object.fromEntries((await t.many("select s.id, s.name, b.id as batch from sections s join batches b on b.section_id=s.id where b.course_id=$1", [C.id])).map((s) => [s.name, s]));
});
after(() => t.stop());
const soon = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const paperFor = async (who, sections, title) => {
  const qs = await t.many("select id from questions where course_id=$1 and status='approved' and pool='exam' limit 2", [C.id]);
  return who.post(`/courses/${C.id}/assessments`, { title, duration_min: 10, pass_pct: 50, opens_at: soon(-1), closes_at: soon(5), batch_ids: sections.map((n) => S[n].batch), questions: qs.map((q) => ({ id: q.id, marks: 1 })) });
};

test('four administrators: the main one sees every department, a head only their own', async () => {
  const all = (await main.get('/admin/departments')).data, own = (await ds.get('/admin/departments')).data;
  assert.equal(all.departments.length, 4); assert.equal(all.mains.length + all.departments.flatMap((d) => d.heads).length, 4);
  assert.deepEqual(own.departments.map((d) => d.code), ['DS']); assert.equal(own.main, false);
  assert.equal((await ds.get(`/admin/departments/${AIML.id}`)).status, 404);
  assert.equal((await ds.get('/admin/system')).status, 403);
  const people = (await ds.get('/admin/users')).data;
  assert.ok(people.length > 25 && people.every((u) => u.department_code === 'DS'));
  assert.ok((await ds.get('/courses')).data.every((c) => c.code.startsWith('DS')));
  assert.ok((await ds.get('/reports/results')).data.rows.every((r) => r.code.startsWith('DS')));
  assert.equal((await ds.get(`/admin/users?department=${AIML.id}`)).data.every((u) => u.department_code === 'DS'), true, 'the filter cannot widen it');
});

test('a head cannot touch people, courses or sections of another department', async () => {
  const charan = await t.one("select id, section_id from users where email='charan@marksense.test'"), ai = await t.one("select id from courses where code='AI301'");
  assert.equal((await ds.patch(`/admin/users/${charan.id}`, { name: 'X' })).status, 404);
  assert.equal((await ds.get(`/admin/users/${charan.id}/profile`)).status, 404);
  assert.equal((await ds.patch(`/admin/courses/${ai.id}`, { title: 'X' })).status, 404);
  assert.equal((await ds.put(`/admin/sections/${charan.section_id}/students`, { student_ids: [] })).status, 404);
  assert.equal((await ds.put(`/admin/sections/${S.Alpha.id}/students`, { student_ids: [charan.id] })).status, 400);
  assert.equal((await ds.put(`/admin/sections/${S.Alpha.id}/subjects/${ai.id}`, { instructor_id: null })).status, 404);
  assert.equal((await ds.post('/admin/departments', { school: 'S', code: 'ZZ', name: 'Z' })).status, 403);
  assert.equal((await ds.post('/admin/users', { name: 'N', email: 'n@x.test', role: 'admin', password: 'longenough' })).status, 403);
  assert.equal((await ds.post('/admin/users', { name: 'N', email: 'n@x.test', role: 'instructor', password: 'longenough', department_id: AIML.id })).status, 403);
  assert.equal((await meera.get('/admin/departments')).status, 403);
});

test('a test for one section reaches all of its students and nobody else', async () => {
  const { id } = (await paperFor(meera, ['Alpha'], 'Alpha quiz')).data;
  assert.equal((await meera.post(`/assessments/${id}/publish`)).status, 200);
  const has = async (who) => (await who.get('/me/tests')).raw.includes('Alpha quiz');
  assert.deepEqual([await has(ishaan), await has(pooja), await has(keerthi)], [true, false, false]);
  assert.equal((await pooja.post(`/assessments/${id}/start`)).status, 404);
  assert.equal((await meera.get(`/assessments/${id}/results`)).data.attempts.length, 8);
  assert.equal((await sanjay.get(`/assessments/${id}`)).status, 404);
  assert.equal((await ds.get(`/assessments/${id}`)).status, 200);
  assert.equal((await aiml.get(`/assessments/${id}`)).status, 404);
  assert.equal((await paperFor(meera, ['Gamma'], 'Not mine')).status, 400);
  assert.equal((await paperFor(sanjay, [], 'Only one section')).status, 201, 'with one section there is nothing to choose');
});

test('one section is shared by a test for two: its teacher sees it but cannot change it', async () => {
  const { id } = (await paperFor(ds, ['Alpha', 'Gamma'], 'Joint test')).data;
  const seen = (await sanjay.get(`/assessments/${id}`)).data;
  assert.equal(seen.can_edit, false); assert.deepEqual(seen.batches.map((b) => b.name), ['Gamma']);
  assert.equal((await sanjay.post(`/assessments/${id}/publish`)).status, 403);
  assert.equal((await sanjay.get(`/assessments/${id}/results`)).data.attempts.length, 8);
});

test('the same subject in two sections stays apart for its teacher', async () => {
  const os = await t.one("select id from courses where code='DS302'");
  const { batches, students } = (await arvind.get(`/courses/${os.id}/batches`)).data;
  assert.deepEqual(batches.map((b) => b.name), ['Alpha', 'Gamma']); assert.equal(students.length, 16);
  const gamma = (await arvind.get(`/reports/results?course=b${batches[1].id}`)).data.rows;
  assert.ok(gamma.length && gamma.every((r) => r.section === 'Gamma'));
  const other = await t.one("select t.id from attempts t join assessments a on a.id=t.assessment_id join enrollments e on e.course_id=a.course_id and e.student_id=t.student_id join batches b on b.id=e.batch_id where a.course_id=$1 and b.name='Beta' limit 1", [os.id]);
  assert.equal((await arvind.get(`/teach/attempts/${other.id}`)).status, 404);
});

test('a new teacher takes over a section at once, and moving a student moves their subjects', async () => {
  assert.equal((await ds.put(`/admin/sections/${S.Beta.id}/subjects/${C.id}`, { instructor_id: sanjay.me.id })).status, 200);
  assert.deepEqual((await meera.get(`/courses/${C.id}/batches`)).data.batches.map((b) => b.name), ['Alpha']);
  assert.deepEqual((await sanjay.get(`/courses/${C.id}/batches`)).data.batches.map((b) => b.name), ['Beta', 'Gamma']);
  await ds.put(`/admin/sections/${S.Beta.id}/subjects/${C.id}`, { instructor_id: meera.me.id });
  const before = await t.one('select count(*)::int as n from attempts where student_id=$1', [pooja.me.id]);
  assert.equal((await ds.patch(`/admin/users/${pooja.me.id}`, { section_id: S.Gamma.id })).status, 200);
  const rows = await t.many('select b.name from enrollments e join batches b on b.id=e.batch_id where e.student_id=$1', [pooja.me.id]);
  assert.equal(rows.length, 3); assert.ok(rows.every((r) => r.name === 'Gamma'));
  assert.equal((await t.one('select count(*)::int as n from attempts where student_id=$1', [pooja.me.id])).n, before.n, 'marks are kept');
  assert.ok((await sanjay.get(`/courses/${C.id}/batches`)).data.students.some((s) => s.id === pooja.me.id));
});

test('a department is set up from nothing: section, students, subject, teacher', async () => {
  const d = (await main.post('/admin/departments', { school: 'School of Medicine', code: 'med', name: 'General Medicine' })).data;
  const s = (await main.post(`/admin/departments/${d.id}/sections`, { name: 'Alpha', year: 1 })).data;
  const c = (await main.post('/admin/courses', { code: 'MD101', title: 'Physiology', department_id: d.id })).data;
  const file = 'name,email,role,roll_no,department,section\nTeacher One,one@med.test,instructor,,MED,\nStudent Two,two@med.test,student,24MD1,MED,alpha\nStudent Three,three@med.test,student,24MD2,MED,Omega';
  assert.deepEqual((await main.post('/admin/users/import', { text: file, password: 'longenough' })).data.problems.map((p) => p.line), [4]);
  assert.equal((await main.post('/admin/users/import', { text: file.split('\n').slice(0, 3).join('\n'), password: 'longenough' })).data.added, 2);
  const teacher = await t.one("select id from users where email='one@med.test'");
  assert.equal((await main.put(`/admin/sections/${s.id}/subjects/${c.id}`, { instructor_id: teacher.id })).status, 200);
  assert.equal((await t.one("select b.instructor_id from enrollments e join users u on u.id=e.student_id join batches b on b.id=e.batch_id where u.email='two@med.test'")).instructor_id, teacher.id);
  assert.equal((await main.del(`/admin/departments/${d.id}`)).status, 409);
  assert.equal((await main.del(`/admin/sections/${s.id}`)).status, 409);
});

test('an admin can teach: the classes stay when an instructor becomes the head, and a head can be given one', async () => {
  const DS = await t.one("select id from departments where code='DS'"), who = async (e) => t.one('select * from users where email=$1', [`${e}@marksense.test`]);
  // The demo accounts are shared, so this main admin and this instructor are made for the test.
  await t.many("update users set shared=false where email in ('admin@marksense.test','hod.ds@marksense.test','sanjay@marksense.test') returning id");
  const teacher = await who('sanjay'), head = await who('hod.ds');
  const his = await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [teacher.id]);
  assert.ok(his.length);
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'student', roll_no: 'X1' })).status, 409, 'a teacher with classes cannot become a student');
  assert.equal((await ds.patch(`/admin/users/${teacher.id}`, { role: 'admin' })).status, 403, 'a head cannot make admins');
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: AIML.id })).status, 409, 'not in a department where they have no class');
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: DS.id })).status, 200);
  assert.deepEqual(await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [teacher.id]), his);
  const page = (await sanjay.get('/admin/overview')).data;
  assert.equal(page.teaching.length, his.length); assert.ok(page.teaching.every((c) => c.students > 0));
  assert.deepEqual((await ds.get('/admin/overview')).data.teaching, [], 'only what they teach themselves');
  assert.equal((await ds.patch(`/admin/users/${teacher.id}`, { active: false })).status, 403, 'one head cannot switch off another');
  // They are still found as a teacher, with their own classes only.
  assert.ok((await main.get('/admin/users?role=instructor')).data.find((u) => u.id === teacher.id).teaches);
  const line = (await main.get(`/reports/instructors?search=${encodeURIComponent(teacher.name)}`)).data.rows ?? (await main.get(`/reports/instructors?search=${encodeURIComponent(teacher.name)}`)).data;
  const seats = await t.one('select count(*)::int as n from enrollments e join batches b on b.id=e.batch_id where b.instructor_id=$1', [teacher.id]);
  assert.equal(line[0].seats, seats.n);
  // A head can take a class too, and gives it back.
  assert.ok((await ds.get(`/admin/departments/${DS.id}`)).data.faculty.some((f) => f.id === head.id && f.role === 'admin'));
  assert.equal((await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, { instructor_id: head.id })).status, 200);
  assert.equal((await ds.get('/admin/overview')).data.teaching.length, 1);
  assert.equal((await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, { instructor_id: teacher.id })).status, 200);
  assert.equal((await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, { instructor_id: (await who('student')).id })).status, 400);
  // Back to instructor, and to a main admin and back: nothing is lost on the way.
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: null })).status, 200);
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'instructor', department_id: DS.id })).status, 200);
  assert.deepEqual(await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [teacher.id]), his);
});

test('somebody who joins late has missed nothing yet', async () => {
  const of = async (id, name) => ((d) => (d.rows ?? d).find((x) => x.id === id))((await main.get(`/reports/${name}`)).data);
  assert.ok((await main.get('/reports/watch')).data.some((x) => x.missed > 0), 'the sample students did miss some');
  assert.equal((await main.post('/admin/users', { name: 'Late Comer', email: 'late@x.test', role: 'student', roll_no: '24DS900', password: 'long-enough-1', department_id: (await t.one("select id from departments where code='DS'")).id, section_id: S.Alpha.id })).status, 201);
  const { id } = await t.one("select id from users where email='late@x.test'");
  assert.equal(await of(id, 'watch'), undefined);
  const row = await of(id, 'students');
  assert.equal(row.tests, 0); assert.equal(row.missed, 0);
  assert.ok((await main.get(`/admin/users/${id}/profile`)).data.courses.every((c) => c.due === 0));
});
