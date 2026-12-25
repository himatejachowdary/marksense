import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import app from '../server/app.js';
import { parsePaper } from '../server/paper.js';
import { boot } from './helpers.js';

let t, student, teacher, admin, stranger;
before(async () => {
  t = await boot();
  [student, teacher, admin, stranger] = await Promise.all([t.as('student'), t.as('instructor'), t.as('admin'), t.as()]);
});
after(() => t.stop());

/** Every address of the API, read from the app itself, so a new one cannot be forgotten here. */
function routes() {
  const found = [],
    walk = (stack) => {
      for (const l of stack) {
        if (l.route) for (const m of Object.keys(l.route.methods)) found.push([m, l.route.path]);
        else if (l.handle.stack) walk(l.handle.stack);
      }
    };
  walk(app.router.stack);
  // The relay for the demo knows no people, only a pass of its own: ai.test.js tries that.
  return found
    .filter(([, p]) => !p.includes('*') && !p.startsWith('/relay/'))
    .map(([m, p]) => ({
      method: m === 'delete' ? 'del' : m,
      path: p.replace(/^\/api/, ''),
      at: p.replace(/^\/api/, '').replace(/:\w+/g, '2000000000'),
    }));
}
const OPEN = ['/health', '/verify/:code'],
  ALSO_OPEN = /^\/auth\/(?!me$)/;
// What a student may call at all. Each of these checks by itself whose data is asked for: see the next tests.
const STUDENT =
  `get /timetable, get /feedback, put /feedback/:course, get /report-card/:id, get /live/line, post /ticket, get /auth/me, post /me/password, get /me/security, post /me/two-step/start, post /me/two-step/confirm, post /me/two-step/email, post /me/two-step/email/confirm, post /me/mail,
post /me/two-step/send, post /me/two-step/off, post /me/sign-out-others, get /courses, get /courses/:id, get /materials/:id, put /materials/:id/progress, get /materials/:id/file, post /materials/:id/ask, get /courses/:id/announcements,
get /courses/:id/assessments, get /me/tests, get /me/new, get /me/dashboard, post /assessments/:id/start, get /attempts/:id, post /attempts/:id/next, put /attempts/:id/answers/:qid, get /attempts/:id/clock, post /attempts/:id/events,
post /attempts/:id/submit, get /attempts/:id/result, get /practice/:topicId, post /practice/questions/:id, post /topics/:id/plan, get /me/review, get /search, get /me/notifications, post /me/notifications/seen, post /me/notifications/clear, get /me/calendar,
get /me/calendar.ics, get /me/export, get /me/account, post /me/deletion, get /courses/:id/doubts, post /courses/:id/doubts, get /doubts/:id, post /doubts/:id/replies, post /doubts/:id/accept, del /doubts/:id, del /doubt-replies/:id,
get /materials/:id/note, put /materials/:id/note, put /me/goal, get /me/growth, post /attempts/:id/report, post /attempts/:id/certificate, get /classes, get /assignments, get /assignments/:id, post /assignments/:id/submit,
get /submissions/:id/file, get /courses/:id/polls, post /polls/:id/vote, get /today`.split(/,\s*/);
const name = (r) => `${r.method} ${r.path}`;

test('without a sign-in every address is closed, except the few that must be open', async () => {
  const list = routes();
  assert.ok(list.length > 120, `${list.length} routes`);
  for (const r of list)
    if (!OPEN.includes(r.path) && !ALSO_OPEN.test(r.path))
      assert.equal((await stranger[r.method](r.at, {})).status, 401, name(r));
});
test('a student is refused at every address for staff, an instructor at every address for admins', async () => {
  const list = routes().filter((r) => r.path !== '/live' && !OPEN.includes(r.path) && !ALSO_OPEN.test(r.path));
  const reached = [];
  for (const r of list) {
    const { status } = await student[r.method](r.at, {});
    assert.ok(status < 500, `${name(r)} ${status}`);
    if (status !== 403) reached.push(name(r));
  }
  assert.deepEqual(
    reached.filter((x) => !STUDENT.includes(x)),
    [],
    'a new address is open to students. Is that right? Then add it to the list',
  );
  for (const r of list)
    if (r.path.startsWith('/admin')) assert.equal((await teacher[r.method](r.at, {})).status, 403, name(r));
});

test('a student gets nothing of other students, other sections or other courses, whatever number is put into the address', async () => {
  const me = student.me.id,
    not = `not exists (select 1 from enrollments e where e.course_id=x.course_id and e.student_id=${me})`;
  const pick = async (sql) => (await t.one(sql))?.id,
    topic = await pick(`select id from topics x where ${not} limit 1`);
  const theirs = {
    '/report-card/:id': await pick(`select id from users where role='student' and id<>${me} limit 1`),
    '/feedback/:course': await pick(`select course_id as id from topics x where ${not} limit 1`),
    '/courses/:id': await pick(`select course_id as id from topics x where ${not} limit 1`),
    '/materials/:id': await pick(`select id from materials x where ${not} limit 1`),
    '/topics/:id': topic,
    '/practice/:topicId': topic,
    '/practice/questions/:id': await pick(`select id from questions x where pool='practice' and ${not} limit 1`),
    '/assessments/:id': await pick(
      `select id from assessments x where status='published' and ${not} order by closes_at desc limit 1`,
    ),
    '/attempts/:id': await pick(
      `select id from attempts where student_id<>${me} and submitted_at is not null order by id limit 1`,
    ),
    '/submissions/:id': await pick(`select id from submissions where student_id<>${me} limit 1`),
    '/doubts/:id': await pick(`select id from doubts x where ${not} limit 1`),
    '/doubt-replies/:id': await pick(
      `select r.id from doubt_replies r join doubts x on x.id=r.doubt_id where ${not} limit 1`,
    ),
    '/polls/:id': await pick(`select id from polls x where ${not} limit 1`),
    '/assignments/:id': await pick(
      `
        select a.id
        from assignments a
        join enrollments e on e.course_id=a.course_id and e.student_id=${me}
        where a.batch_id is distinct from e.batch_id and a.batch_id is not null
        limit 1
      `,
    ),
  };
  const body = {
    body: 'Hello there',
    title: 'Hello there',
    question: 'What is this?',
    pct: 50,
    choice: 0,
    chosen: 0,
    reply_id: null,
    question_id: 1,
    note: 'Something',
    kind: 'left',
    from: 1,
    flagged: false,
    answers: '["x"]',
  };
  // These two answer the same for a stranger's paper as for one that is over: nothing happens, see the check at
  // the end.
  const quiet = { 'put /attempts/:id/answers/:qid': 409, 'post /attempts/:id/events': 200 };
  const paper = () =>
      t.one(
        `
          select a.*,
            (select json_agg(x order by x.question_id) from answers x where x.attempt_id=a.id) as answers,
            (select count(*)::int from attempt_events e where e.attempt_id=a.id) as events
          from attempts a
          where a.id=$1
        `,
        [theirs['/attempts/:id']],
      ),
    before = await paper();
  let tried = 0;
  for (const r of routes().filter((x) => STUDENT.includes(name(x)) && x.path.includes(':'))) {
    const start = Object.keys(theirs)
      .filter((k) => r.path.startsWith(k))
      .sort((x, y) => y.length - x.length)[0];
    assert.ok(theirs[start], `an example for ${r.path}`);
    const { status, raw } = await student[r.method](
      r.path.replace(start, start.replace(/:\w+/, theirs[start])).replace(/:\w+/g, '1'),
      body,
    );
    assert.ok([403, 404, quiet[name(r)]].includes(status), `${name(r)} answered ${status} ${raw.slice(0, 80)}`);
    tried += 1;
  }
  assert.ok(tried > 25);
  assert.deepEqual(await paper(), before);
});
test('no answer of the API carries passwords, secrets or codes', async () => {
  const c = await t.one("select id from courses where code='DS301'"),
    a = await t.one('select a.id from assessments a where a.course_id=$1 and entry_code is not null limit 1', [c.id]);
  const ids = {
    '/courses/:id': c.id,
    '/assessments/:id': a.id,
    '/admin/courses/:id': c.id,
    '/admin/users/:id': student.me.id,
  };
  for (const [who, more] of [
    [student, /"entry_code"|"guide"/],
    [teacher, /$^/],
    [admin, /$^/],
  ])
    for (const r of routes().filter((x) => x.method === 'get' && x.path !== '/live')) {
      const start = Object.keys(ids).find((k) => r.path.startsWith(k)),
        { raw } = await who.get(
          start ? r.path.replace(start, start.replace(':id', ids[start])).replace(/:\w+/g, '1') : r.at,
        );
      assert.doesNotMatch(
        raw,
        /password_hash|totp_secret|token_version|recovery_codes|mail_code|reset_hash|firebase_uid|email_hash|\$2[aby]\$10/,
        name(r),
      );
      assert.doesNotMatch(raw, more, name(r));
    }
});
test('signing out ends the session itself, also for somebody who copied it, and leaves the other devices alone', async () => {
  const phone = await t.as('divya'),
    laptop = await t.as('divya'),
    copy = phone.cookie(),
    at = (h) => fetch(`${t.base}/auth/me`, { headers: h }).then((r) => r.status),
    token = copy.split('=')[1];
  assert.equal(await at({ cookie: copy }), 200);
  assert.equal(await at({ authorization: `Bearer ${token}` }), 200);
  await phone.post('/auth/logout');
  assert.equal(await at({ cookie: copy }), 401);
  assert.equal(await at({ authorization: `Bearer ${token}` }), 401);
  assert.equal((await laptop.get('/auth/me')).status, 200);
  // A ticket for one file is not a session, and a token without a signature is nothing.
  const { ticket } = (await laptop.post('/ticket', { path: '/api/me/export' })).data,
    none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${token.split('.')[1]}.`;
  assert.equal(await at({ authorization: `Bearer ${ticket}` }), 401);
  assert.equal(await at({ authorization: `Bearer ${none}` }), 401);
  assert.equal((await fetch(`${t.base}/me/export?ticket=${ticket}`)).status, 200);
  assert.equal((await fetch(`${t.base}/me/account?ticket=${ticket}`)).status, 401);
  assert.equal((await stranger.post('/auth/logout')).status, 200);
});
test('whoever is sitting a test cannot ask the AI about the material of that course', async () => {
  const x = await t.one(
    `
      select s.id, s.course_id,
        (
          select m.id from materials m where m.course_id=s.course_id and length(m.body) > 60 limit 1
        ) as material
      from assessment_state s
      join enrollments e on e.course_id=s.course_id and e.student_id=$1
      where s.phase='open' and s.entry_code is null and test_for(s.id, e.batch_id)
        and not exists (select 1 from attempts y where y.assessment_id=s.id and y.student_id=$1)
      limit 1
    `,
    [student.me.id],
  );
  const ask = async () => (await student.post(`/materials/${x.material}/ask`, { question: 'What is a key?' })).status;
  assert.equal(await ask(), 200);
  const { attempt_id } = (await student.post(`/assessments/${x.id}/start`)).data;
  assert.equal(await ask(), 409);
  await student.post(`/attempts/${attempt_id}/submit`);
  assert.equal(await ask(), 200);
});
test('texts made to be slow, uploads made to be large and somebody who never stops clicking do not hold up the server', async () => {
  const from = performance.now();
  for (const bad of [
    `Q${' '.repeat(300_000)}x`,
    `1${' '.repeat(99_000)}.${' '.repeat(99_000)}x`,
    `Answer${' '.repeat(300_000)}`,
    `Answers: ${'1a '.repeat(99_000)}!`,
    `Answer: ${'a,'.repeat(99_000)}!`,
    `a) ${'* '.repeat(99_000)}x`,
    `Answer: ${'1'.repeat(300_000)}x`,
    'a) '.repeat(99_000),
  ])
    parsePaper(`1. One?\na) x\nb) y\n${bad}\n${bad}`);
  assert.ok(performance.now() - from < 3000, `${Math.round(performance.now() - from)} ms`);
  const form = new FormData();
  for (let i = 0; i < 60; i++) form.append(`f${i}`, 'x');
  const c = await t.one("select id from courses where code='DS301'");
  assert.equal((await teacher.post(`/courses/${c.id}/materials`, form)).status, 400);
  // Twenty at a time: the limit counts for a minute, which a busy computer could need for 260 clicks one after
  // the other.
  let last = [];
  for (let i = 0; i < 13 && !last.includes(429); i++)
    last = (await Promise.all(Array.from({ length: 20 }, () => teacher.post('/me/notifications/seen')))).map(
      (r) => r.status,
    );
  assert.ok(last.includes(429));
  assert.equal((await admin.post('/me/notifications/seen')).status, 200, 'nobody else has to wait');
});

test('a teacher of another course and the admin of another department reach nothing of a course, at any address', async () => {
  const C = await t.one("select id, department_id from courses where code='DS301'"),
    one = async (sql, p = [C.id]) => (await t.one(sql, p))?.id;
  const pupil = await one('select student_id as id from enrollments where course_id=$1 limit 1');
  const ids = async () => ({
    '/courses/:id/students/:sid': `/courses/${C.id}/students/${pupil}`,
    '/courses/:id': `/courses/${C.id}`,
    '/materials/:id': `/materials/${await one('select id from materials where course_id=$1 limit 1')}`,
    '/topics/:id': `/topics/${await one('select id from topics where course_id=$1 limit 1')}`,
    '/questions/:id': `/questions/${await one('select id from questions where course_id=$1 limit 1')}`,
    '/assessments/:id/students/:sid': `/assessments/${await one(`
      select id from assessments where course_id=$1 and status='published' limit 1
    `)}/students/${pupil}`,
    '/assessments/:id': `/assessments/${await one(`
      select id from assessments where course_id=$1 and status='published' limit 1
    `)}`,
    '/attempts/:id': `/attempts/${await one(`
      select t.id from attempts t join assessments a on a.id=t.assessment_id where a.course_id=$1 limit 1
    `)}`,
    '/papers/:id': `/papers/${await one(`
      select t.id
      from attempts t
      join assessments a on a.id=t.assessment_id
      where a.course_id=$1 and t.submitted_at is not null
      limit 1
    `)}`,
    '/teach/attempts/:id': `/teach/attempts/${await one(`
      select t.id
      from attempts t
      join assessments a on a.id=t.assessment_id
      where a.course_id=$1 and t.submitted_at is not null
      limit 1
    `)}`,
    '/submissions/:id': `/submissions/${await one(`
      select s.id from submissions s join assignments a on a.id=s.assignment_id where a.course_id=$1 limit 1
    `)}`,
    '/assignments/:id': `/assignments/${await one('select id from assignments where course_id=$1 limit 1')}`,
    '/classes/:id': `/classes/${await one('select id from class_sessions where course_id=$1 limit 1')}`,
    '/polls/:id': `/polls/${await one('select id from polls where course_id=$1 limit 1')}`,
    '/doubts/:id': `/doubts/${await one('select id from doubts where course_id=$1 limit 1')}`,
    '/doubt-replies/:id': `/doubt-replies/${await one(`
      select r.id from doubt_replies r join doubts d on d.id=r.doubt_id where d.course_id=$1 limit 1
    `)}`,
    '/announcements/:id': `/announcements/${await one('select id from announcements where course_id=$1 limit 1')}`,
    '/work-matches/:id': `/work-matches/${await one(`
      select m.id
      from work_matches m
      join submissions s on s.id=m.a
      join assignments a on a.id=s.assignment_id
      where a.course_id=$1
      limit 1
    `)}`,
    '/practice/:topicId': '/practice/1',
    '/practice/questions/:id': '/practice/questions/1',
    '/question-reports/:id': `/question-reports/${await one(`
      select r.id from question_reports r join questions q on q.id=r.question_id where q.course_id=$1 limit 1
    `)}`,
    '/admin/departments/:id': `/admin/departments/${C.department_id}`,
    '/admin/sections/:id/subjects/:course': `/admin/sections/${await one(
      `
      select id from sections where department_id=$1 limit 1
    `,
      [C.department_id],
    )}/subjects/${C.id}`,
    '/admin/sections/:id': `/admin/sections/${await one(
      `
      select id from sections where department_id=$1 limit 1
    `,
      [C.department_id],
    )}`,
    '/admin/courses/:id': `/admin/courses/${C.id}`,
    '/admin/timetable/:section': `/admin/timetable/${await one(
      'select id from sections where department_id=$1 limit 1',
      [C.department_id],
    )}`,
    '/report-card/:id': `/report-card/${pupil}`,
    '/feedback/:course': `/feedback/${C.id}`,
    '/admin/users/:id': `/admin/users/${pupil}`,
    '/admin/bin/:id': '/admin/bin/1',
  });
  const body = {
    title: 'Taken over',
    name: 'Taken',
    text: 'Taken',
    body: 'Taken over',
    note: 'Taken over',
    decision: 'none',
    minutes: 5,
    max_attempts: 5,
    score: 1,
    marks: 1,
    points: [],
    closes_at: '2027-05-01T10:00:00Z',
    status: 'present',
    student_ids: [],
    instructor_id: null,
    course_ids: [],
    reply_id: null,
    pct: 1,
    password: 'Long-enough-9',
    active: false,
    code: 'ZZ9',
    school: 'x',
    question: 'Taken over?',
    options: ['a', 'b'],
    correct: 0,
    difficulty: 'easy',
    topic: 'T',
    days: 2,
    count: 2,
    batch_ids: [],
    duration_min: 30,
    pass_pct: 40,
    opens_at: '2027-01-01T10:00:00Z',
    starts_at: '2027-01-01T10:00:00Z',
    due_at: '2027-01-01T10:00:00Z',
    kind: 'note',
    dry_run: true,
    extra_time_pct: 0,
  };
  for (const who of ['arvind', 'hod.aiml']) {
    const x = await t.as(who),
      map = await ids();
    let tried = 0;
    for (const r of routes().filter((y) => y.path.includes(':') && y.path !== '/verify/:code')) {
      const k = Object.keys(map)
        .filter((y) => r.path.startsWith(y))
        .sort((y, z) => z.length - y.length)[0];
      assert.ok(k, `an example for ${r.path}`);
      if (map[k].includes('undefined')) continue;
      const { status, raw } = await x[r.method](r.path.replace(k, map[k]), body);
      tried += 1;
      if (r.path !== '/admin/bin/:id')
        // emptying what is not there is no mistake
        assert.ok([403, 404].includes(status), `${who}: ${name(r)} answered ${status} ${raw.slice(0, 80)}`);
    }
    assert.ok(tried > 95, `${tried} addresses`);
  }
});
