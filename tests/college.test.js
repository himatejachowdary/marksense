import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, main, ds, aiml, meera, sanjay, arvind, ishaan, pooja, keerthi, C, S, AIML;
before(async () => {
  t = await boot();
  [main, ds, aiml, meera, sanjay, arvind, ishaan, pooja, keerthi] = await Promise.all(
    ['admin', 'hod.ds', 'hod.aiml', 'instructor', 'sanjay', 'arvind', 'student', 'pooja', 'keerthi'].map(t.as),
  );
  C = await t.one("select id from courses where code='DS301'");
  AIML = await t.one("select id from departments where code='AIML'");
  S = Object.fromEntries(
    (
      await t.many(
        'select s.id, s.name, b.id as batch from sections s join batches b on b.section_id=s.id where b.course_id=$1',
        [C.id],
      )
    ).map((s) => [s.name, s]),
  );
});
after(() => t.stop());
const soon = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const paperFor = async (who, sections, title) => {
  const qs = await t.many("select id from questions where course_id=$1 and status='approved' and pool='exam' limit 2", [
    C.id,
  ]);
  return who.post(`/courses/${C.id}/assessments`, {
    title,
    duration_min: 10,
    pass_pct: 50,
    opens_at: soon(-1),
    closes_at: soon(5),
    batch_ids: sections.map((n) => S[n].batch),
    questions: qs.map((q) => ({ id: q.id, marks: 1 })),
  });
};

test('four administrators: the main one sees every department, a head only their own', async () => {
  const all = (await main.get('/admin/departments')).data,
    own = (await ds.get('/admin/departments')).data;
  assert.equal(all.departments.length, 4);
  assert.equal(all.mains.length + all.departments.flatMap((d) => d.heads).length, 4);
  assert.deepEqual(
    own.departments.map((d) => d.code),
    ['DS'],
  );
  assert.equal(own.main, false);
  assert.equal((await ds.get(`/admin/departments/${AIML.id}`)).status, 404);
  assert.equal((await ds.get('/admin/system')).status, 403);
  const people = (await ds.get('/admin/users')).data;
  assert.ok(people.length > 25 && people.every((u) => u.department_code === 'DS'));
  assert.ok((await ds.get('/courses')).data.every((c) => c.code.startsWith('DS')));
  assert.ok((await ds.get('/reports/results')).data.rows.every((r) => r.code.startsWith('DS')));
  assert.equal(
    (await ds.get(`/admin/users?department=${AIML.id}`)).data.every((u) => u.department_code === 'DS'),
    true,
    'the filter cannot widen it',
  );
});

test('a head cannot touch people, courses or sections of another department', async () => {
  const charan = await t.one("select id, section_id from users where email='charan@marksense.test'"),
    ai = await t.one("select id from courses where code='AI301'");
  assert.equal((await ds.patch(`/admin/users/${charan.id}`, { name: 'X' })).status, 404);
  assert.equal((await ds.get(`/admin/users/${charan.id}/profile`)).status, 404);
  assert.equal((await ds.patch(`/admin/courses/${ai.id}`, { title: 'X' })).status, 404);
  assert.equal((await ds.put(`/admin/sections/${charan.section_id}/students`, { student_ids: [] })).status, 404);
  assert.equal((await ds.put(`/admin/sections/${S.Alpha.id}/students`, { student_ids: [charan.id] })).status, 400);
  assert.equal((await ds.put(`/admin/sections/${S.Alpha.id}/subjects/${ai.id}`, { instructor_id: null })).status, 404);
  assert.equal((await ds.post('/admin/departments', { school: 'S', code: 'ZZ', name: 'Z' })).status, 403);
  assert.equal(
    (await ds.post('/admin/users', { name: 'N', email: 'n@x.test', role: 'admin', password: 'longenough' })).status,
    403,
  );
  assert.equal(
    (
      await ds.post('/admin/users', {
        name: 'N',
        email: 'n@x.test',
        role: 'instructor',
        password: 'longenough',
        department_id: AIML.id,
      })
    ).status,
    403,
  );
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
  assert.equal(
    (await paperFor(sanjay, [], 'Only one section')).status,
    201,
    'with one section there is nothing to choose',
  );
});

test('one section is shared by a test for two: its teacher sees it but cannot change it', async () => {
  const { id } = (await paperFor(ds, ['Alpha', 'Gamma'], 'Joint test')).data;
  const seen = (await sanjay.get(`/assessments/${id}`)).data;
  assert.equal(seen.can_edit, false);
  assert.deepEqual(
    seen.batches.map((b) => b.name),
    ['Gamma'],
  );
  assert.equal((await sanjay.post(`/assessments/${id}/publish`)).status, 403);
  assert.equal((await sanjay.get(`/assessments/${id}/results`)).data.attempts.length, 8);
});

test('the same subject in two sections stays apart for its teacher', async () => {
  const os = await t.one("select id from courses where code='DS302'");
  const { batches, students } = (await arvind.get(`/courses/${os.id}/batches`)).data;
  assert.deepEqual(
    batches.map((b) => b.name),
    ['Alpha', 'Gamma'],
  );
  assert.equal(students.length, 16);
  const gamma = (await arvind.get(`/reports/results?course=b${batches[1].id}`)).data.rows;
  assert.ok(gamma.length && gamma.every((r) => r.section === 'Gamma'));
  const other = await t.one(
    `
      select t.id
      from attempts t
      join assessments a on a.id=t.assessment_id
      join enrollments e on e.course_id=a.course_id and e.student_id=t.student_id
      join batches b on b.id=e.batch_id
      where a.course_id=$1 and b.name='Beta'
      limit 1
    `,
    [os.id],
  );
  assert.equal((await arvind.get(`/teach/attempts/${other.id}`)).status, 404);
});

test('a new teacher takes over a section at once, and moving a student moves their subjects', async () => {
  assert.equal(
    (await ds.put(`/admin/sections/${S.Beta.id}/subjects/${C.id}`, { instructor_id: sanjay.me.id })).status,
    200,
  );
  assert.deepEqual(
    (await meera.get(`/courses/${C.id}/batches`)).data.batches.map((b) => b.name),
    ['Alpha'],
  );
  assert.deepEqual(
    (await sanjay.get(`/courses/${C.id}/batches`)).data.batches.map((b) => b.name),
    ['Beta', 'Gamma'],
  );
  await ds.put(`/admin/sections/${S.Beta.id}/subjects/${C.id}`, { instructor_id: meera.me.id });
  const before = await t.one('select count(*)::int as n from attempts where student_id=$1', [pooja.me.id]);
  assert.equal((await ds.patch(`/admin/users/${pooja.me.id}`, { section_id: S.Gamma.id })).status, 200);
  const rows = await t.many(
    'select b.name from enrollments e join batches b on b.id=e.batch_id where e.student_id=$1',
    [pooja.me.id],
  );
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.name === 'Gamma'));
  assert.equal(
    (await t.one('select count(*)::int as n from attempts where student_id=$1', [pooja.me.id])).n,
    before.n,
    'marks are kept',
  );
  assert.ok((await sanjay.get(`/courses/${C.id}/batches`)).data.students.some((s) => s.id === pooja.me.id));
});

test('a department is set up from nothing: section, students, subject, teacher', async () => {
  const d = (
    await main.post('/admin/departments', { school: 'School of Medicine', code: 'med', name: 'General Medicine' })
  ).data;
  const made = (await main.get(`/admin/departments/${d.id}`)).data.sections;
  assert.deepEqual(
    made.map((x) => `${x.year} ${x.name}`),
    [1, 2, 3, 4].flatMap((y) => ['Alpha', 'Beta', 'Gamma', 'Delta', 'Sigma'].map((n) => `${y} ${n}`)),
    'four years with the same five sections',
  );
  const s = made[0];
  const c = (await main.post('/admin/courses', { code: 'MD101', title: 'Physiology', department_id: d.id })).data;
  const file =
    'name,email,role,roll_no,department,year,section\nTeacher One,one@med.test,instructor,,MED,,\nStudent Two,two@med.test,student,24MD1,MED,1st,alpha\nStudent Three,three@med.test,student,24MD2,MED,1,Omega';
  assert.deepEqual(
    (await main.post('/admin/users/import', { text: file, password: 'longenough' })).data.problems.map((p) => p.line),
    [4],
  );
  assert.equal(
    (await main.post('/admin/users/import', { text: file.split('\n').slice(0, 3).join('\n'), password: 'longenough' }))
      .data.added,
    2,
  );
  const teacher = await t.one("select id from users where email='one@med.test'");
  assert.equal((await main.put(`/admin/sections/${s.id}/subjects/${c.id}`, { instructor_id: teacher.id })).status, 200);
  assert.equal(
    (
      await t.one(
        `
          select b.instructor_id
          from enrollments e
          join users u on u.id=e.student_id
          join batches b on b.id=e.batch_id
          where u.email='two@med.test'
        `,
      )
    ).instructor_id,
    teacher.id,
  );
  assert.equal((await main.del(`/admin/departments/${d.id}`)).status, 409);
  assert.equal((await main.del(`/admin/sections/${s.id}`)).status, 409);
});
test('each year has its own subjects', async () => {
  const d = (await t.one("select id from departments where upper(code)='MED'")).id;
  const subjects = async () =>
    Object.fromEntries((await main.get(`/admin/departments/${d}`)).data.courses.map((c) => [c.code, c.year]));
  await main.post('/admin/courses', { code: 'MD201', title: 'Pathology', department_id: d, year: 2 });
  await main.post('/admin/courses', { code: 'MD900', title: 'Not placed', department_id: d });
  // MD101 was never given a year: it counts in the year of the section that takes it.
  assert.deepEqual(await subjects(), { MD101: 1, MD201: 2, MD900: null });
  const c = await t.one("select id from courses where code='MD900'");
  assert.equal((await main.patch(`/admin/courses/${c.id}`, { year: 7 })).status, 400);
  assert.equal((await main.patch(`/admin/courses/${c.id}`, { year: 3 })).status, 200);
  assert.equal((await main.patch(`/admin/courses/${c.id}`, { title: 'Surgery' })).status, 200);
  assert.equal((await subjects()).MD900, 3);
});

test('every year of a department has its own Alpha, and a list goes into the section that was opened', async () => {
  const D = await t.one("select id from departments where code='DS'"),
    open = async () => (await ds.get(`/admin/departments/${D.id}`)).data.sections,
    first = await open();
  assert.equal(first.length, 20);
  assert.deepEqual(
    first.slice(0, 5).map((x) => x.name),
    ['Alpha', 'Beta', 'Gamma', 'Delta', 'Sigma'],
  );
  const one = first.find((x) => x.year === 1 && x.name === 'Alpha'),
    third = first.find((x) => x.year === 3 && x.name === 'Alpha');
  assert.equal(one.students, 0);
  assert.ok(third.students > 5, 'students stay in the year they were in');
  const list = (text, body = {}, who = ds) =>
    who.post('/admin/users/import', { text, password: 'longenough', section_id: one.id, ...body });
  // Column names as a college writes them; no role, department or section is needed.
  const file = 'Student Name,Email ID,Roll No.\nAsha Rao,asha@year.test,26DS001\n"Bala, K",bala@year.test,26DS002';
  assert.deepEqual((await list(file, { dry_run: true })).data, {
    added: 0,
    ready: 2,
    problems: [],
    people: [
      { name: 'Asha Rao', email: 'asha@year.test', roll_no: '26DS001' },
      { name: 'Bala, K', email: 'bala@year.test', roll_no: '26DS002' },
    ],
  });
  assert.equal((await list(file, { dry_run: true, password: undefined })).status, 200, 'a check needs no password');
  assert.equal((await open()).find((x) => x.id === one.id).students, 0, 'a check adds nobody');
  assert.equal((await list(file)).data.added, 2);
  const now = await open();
  assert.equal(now.find((x) => x.id === one.id).students, 2);
  assert.equal(now.find((x) => x.id === third.id).students, third.students, 'only this section grew');
  const wrong = (
    await list(
      'name,email,roll_no,role,year,section\nA,a@year.test,1,,3,Alpha\nB,b@year.test,2,,1st,Beta\nC,c@year.test,3,instructor,,\nD,d@year.test,,,I,alpha\nE,e@year.test,5,,7,\nF,f@year.test,6,,First year,ALPHA',
    )
  ).data;
  assert.deepEqual(
    wrong.problems.map((p) => p.line),
    [2, 3, 4, 5, 6],
  );
  assert.match(wrong.problems[0].message, /DS Alpha, 1st year/);
  assert.equal((await list(file, {}, aiml)).status, 404, 'a section of another department');
  // The list of everybody needs the year, because the name alone fits four sections.
  const all = (
    await main.post('/admin/users/import', {
      password: 'longenough',
      dry_run: true,
      text: 'name,email,role,roll_no,department,year,section\nA,a@year.test,student,1,DS,,Alpha\nB,b@year.test,student,2,DS,2,Alpha',
    })
  ).data;
  assert.deepEqual(
    all.problems.map((p) => p.line),
    [2],
  );
  assert.match(all.problems[0].message, /year/);
  // What is downloaded can be uploaded again.
  const csv = (await ds.get(`/admin/sections/${one.id}/students?format=csv`)).raw.replace(/^\uFEFF/, '');
  assert.deepEqual(csv.split('\r\n'), [
    'name,email,roll_no',
    'Asha Rao,asha@year.test,26DS001',
    '"Bala, K",bala@year.test,26DS002',
  ]);
  assert.equal(
    (await ds.get('/admin/users?role=student&section=' + one.id)).data.every(
      (u) => u.year === 1 && u.section === 'Alpha',
    ),
    true,
  );
});

test('one subject taught to Alpha of two years stays apart, and names are used once in a year', async () => {
  const D = await t.one("select id from departments where code='DS'"),
    all = (await ds.get(`/admin/departments/${D.id}`)).data.sections,
    at = (y, n) => all.find((x) => x.year === y && x.name === n);
  assert.equal(
    (await ds.put(`/admin/sections/${at(1, 'Alpha').id}/subjects/${C.id}`, { instructor_id: sanjay.me.id })).status,
    200,
  );
  assert.deepEqual(
    (await t.many('select name from batches where course_id=$1 order by name', [C.id])).map((x) => x.name),
    ['Alpha', 'Alpha, 1st year', 'Beta', 'Gamma'],
  );
  const add = (body) => ds.post(`/admin/departments/${D.id}/sections`, body);
  assert.equal((await add({ name: 'alpha', year: 1 })).status, 409);
  assert.equal((await add({ name: 'Omega', year: 1 })).status, 201);
  assert.equal((await ds.patch(`/admin/sections/${at(1, 'Alpha').id}`, { name: 'BETA' })).status, 409);
  assert.equal((await ds.patch(`/admin/sections/${at(1, 'Alpha').id}`, { name: 'Lambda' })).status, 200);
  assert.ok(await t.one("select 1 as x from batches where course_id=$1 and name='Lambda'", [C.id]));
  assert.equal((await ds.patch(`/admin/sections/${at(1, 'Alpha').id}`, { name: 'Alpha' })).status, 200);
  assert.equal((await ds.del(`/admin/sections/${at(1, 'Alpha').id}/subjects/${C.id}`)).status, 200);
  // A section that was deleted stays away, and an empty department can go with its sections.
  const { usualSections } = await import('../server/years.js'),
    db = await import('../server/db.js');
  assert.equal((await ds.del(`/admin/sections/${at(4, 'Sigma').id}`)).status, 200);
  await db.tx(usualSections);
  assert.equal((await t.many('select id from sections where department_id=$1 and year=4', [D.id])).length, 4);
  const d = (await main.post('/admin/departments', { school: 'S', code: 'tmp', name: 'Made by mistake' })).data;
  assert.equal((await main.del(`/admin/departments/${d.id}`)).status, 200);
  assert.equal((await t.many('select 1 from sections where department_id=$1', [d.id])).length, 0);
});

test('an admin can teach: the classes stay when an instructor becomes the head, and a head can be given one', async () => {
  const DS = await t.one("select id from departments where code='DS'"),
    who = async (e) => t.one('select * from users where email=$1', [`${e}@marksense.test`]);
  // The demo accounts are shared, so this main admin and this instructor are made for the test.
  await t.many(
    `
      update users
      set shared=false
      where email in ('admin@marksense.test','hod.ds@marksense.test','sanjay@marksense.test')
      returning id
    `,
  );
  const teacher = await who('sanjay'),
    head = await who('hod.ds');
  const his = await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [
    teacher.id,
  ]);
  assert.ok(his.length);
  assert.equal(
    (await main.patch(`/admin/users/${teacher.id}`, { role: 'student', roll_no: 'X1' })).status,
    409,
    'a teacher with classes cannot become a student',
  );
  assert.equal(
    (await ds.patch(`/admin/users/${teacher.id}`, { role: 'admin' })).status,
    403,
    'a head cannot make admins',
  );
  assert.equal(
    (await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: AIML.id })).status,
    409,
    'not in a department where they have no class',
  );
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: DS.id })).status, 200);
  assert.deepEqual(
    await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [teacher.id]),
    his,
  );
  const page = (await sanjay.get('/admin/overview')).data;
  assert.equal(page.teaching.length, his.length);
  assert.ok(page.teaching.every((c) => c.students > 0));
  assert.deepEqual((await ds.get('/admin/overview')).data.teaching, [], 'only what they teach themselves');
  assert.equal(
    (await ds.patch(`/admin/users/${teacher.id}`, { active: false })).status,
    403,
    'one head cannot switch off another',
  );
  // They are still found as a teacher, with their own classes only.
  assert.ok((await main.get('/admin/users?role=instructor')).data.find((u) => u.id === teacher.id).teaches);
  const line =
    (await main.get(`/reports/instructors?search=${encodeURIComponent(teacher.name)}`)).data.rows ??
    (await main.get(`/reports/instructors?search=${encodeURIComponent(teacher.name)}`)).data;
  const seats = await t.one(
    'select count(*)::int as n from enrollments e join batches b on b.id=e.batch_id where b.instructor_id=$1',
    [teacher.id],
  );
  assert.equal(line[0].seats, seats.n);
  // A head can take a class too, and gives it back.
  assert.ok(
    (await ds.get(`/admin/departments/${DS.id}`)).data.faculty.some((f) => f.id === head.id && f.role === 'admin'),
  );
  assert.equal(
    (await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, { instructor_id: head.id }))
      .status,
    200,
  );
  assert.equal((await ds.get('/admin/overview')).data.teaching.length, 1);
  assert.equal(
    (await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, { instructor_id: teacher.id }))
      .status,
    200,
  );
  assert.equal(
    (
      await ds.put(`/admin/sections/${his[0].section_id}/subjects/${his[0].course_id}`, {
        instructor_id: (await who('student')).id,
      })
    ).status,
    400,
  );
  // Back to instructor, and to a main admin and back: nothing is lost on the way.
  assert.equal((await main.patch(`/admin/users/${teacher.id}`, { role: 'admin', department_id: null })).status, 200);
  assert.equal(
    (await main.patch(`/admin/users/${teacher.id}`, { role: 'instructor', department_id: DS.id })).status,
    200,
  );
  assert.deepEqual(
    await t.many('select course_id, section_id from batches where instructor_id=$1 order by id', [teacher.id]),
    his,
  );
});

test('somebody who joins late has missed nothing yet', async () => {
  const of = async (id, name) =>
    ((d) => (d.rows ?? d).find((x) => x.id === id))((await main.get(`/reports/${name}`)).data);
  assert.ok(
    (await main.get('/reports/watch')).data.some((x) => x.missed > 0),
    'the sample students did miss some',
  );
  assert.equal(
    (
      await main.post('/admin/users', {
        name: 'Late Comer',
        email: 'late@x.test',
        role: 'student',
        roll_no: '24DS900',
        password: 'long-enough-1',
        department_id: (await t.one("select id from departments where code='DS'")).id,
        section_id: S.Alpha.id,
      })
    ).status,
    201,
  );
  const { id } = await t.one("select id from users where email='late@x.test'");
  assert.equal(await of(id, 'watch'), undefined);
  const row = await of(id, 'students');
  assert.equal(row.tests, 0);
  assert.equal(row.missed, 0);
  assert.ok((await main.get(`/admin/users/${id}/profile`)).data.courses.every((c) => c.due === 0));
});

test('a transfer moves a person and keeps the reason', async () => {
  const student = await t.one(
    "select id, section_id, department_id from users where role='student' and section_id is not null and not shared order by id limit 1",
  );
  const to = await t.one('select id from sections where department_id=$1 and id<>$2 order by id limit 1', [
    student.department_id,
    student.section_id,
  ]);
  const url = `/admin/users/${student.id}/transfer`;
  assert.equal((await main.post(url, { section_id: to.id })).status, 400, 'a reason is needed');
  assert.equal((await main.post(url, { section_id: to.id, reason: 'Asked for it' })).status, 200);
  assert.equal((await main.post(url, { section_id: to.id, reason: 'Again' })).status, 409);
  const [move] = (await main.get(`/admin/users/${student.id}/moves`)).data;
  assert.equal(move.reason, 'Asked for it');
  assert.equal((await t.one('select section_id from users where id=$1', [student.id])).section_id, to.id);
});
