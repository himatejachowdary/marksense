import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Every email goes to a stand-in for Brevo here. "Real" people are made with addresses outside the demo.
let t, admin, teacher, dep, course, alpha, beta, fake;
const mails = [],
  PW = 'a long own secret';
const to = (m) => (m.messageVersions ? m.messageVersions.flatMap((v) => v.to) : m.to).map((x) => x.email);
const wait = async (find, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 40))) {
    const m = mails.findLast(find);
    if (m) return m;
  }
  return null;
};
const got = (who, subject, ms) => wait((m) => to(m).includes(who) && subject.test(m.subject), ms);
const quiet = () => new Promise((r) => setTimeout(r, 400));
const link = (m) => m.textContent.match(/set-password#([\w-]+)/)[1];
const login = async (email, password, extra) => {
  const s = await t.as();
  const r = await s.post('/auth/login', { email, password, consent: true, ...extra });
  return Object.assign(s, { r });
};

before(async () => {
  fake = await new Promise((r) => {
    const s = http
      .createServer(async (req, res) => {
        let raw = '';
        for await (const c of req) raw += c;
        mails.push(JSON.parse(raw));
        res.statusCode = 201;
        res.end('{}');
      })
      .listen(0, () => r(s));
  });
  Object.assign(process.env, {
    WEB_ORIGIN: 'https://site.example',
    BREVO_API_KEY: 'k',
    MAIL_FROM: 'owner@example.com',
    ADMIN_EMAIL: 'boss@college.example.com',
    ADMIN_PASSWORD: 'first-password-1',
    BREVO_TEST_URL: `http://localhost:${fake.address().port}/`,
  });
  t = await (await import('./helpers.js')).boot();
});
after(async () => {
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  fake.closeAllConnections();
  fake.close();
  await t.stop();
});

test('an admin confirms every sign-in with an emailed code; an invented admin address uses the sender mailbox', async () => {
  const first = await login('boss@college.example.com', 'first-password-1');
  assert.equal(first.r.status, 428);
  assert.equal(first.r.data.need, 'code');
  const m = await got('owner@example.com', /is your Marksense code/);
  assert.match(m.htmlContent, /<h1/);
  admin = await login('boss@college.example.com', 'first-password-1', { code: m.subject.slice(0, 6) });
  assert.equal(admin.r.status, 200);
  assert.equal(
    (await admin.post('/me/password', { current: 'first-password-1', next: PW, consent: true })).status,
    200,
  );
  assert.ok(await got('owner@example.com', /password was changed/));
  const s = (await admin.get('/me/security')).data;
  assert.equal(s.by_rule, true);
  assert.equal(s.mailbox, 'owner@example.com');
  assert.equal(
    (await login('admin@marksense.test', 'Marksense#2026')).r.status,
    200,
    'public demo admins need no code',
  );
});
test('an invitation link sets a password once, and names the classes', async () => {
  dep = await t.one("select id from departments where code='DS'");
  course = await t.one("select id, title from courses where code='DS301'");
  alpha = await t.one("select id from sections where name='Alpha' and year=3 and department_id=$1", [dep.id]);
  beta = await t.one("select id from sections where name='Beta' and year=3 and department_id=$1", [dep.id]);
  const r = await admin.post('/admin/users', {
    name: 'Kiran',
    email: 'kiran@example.com',
    role: 'student',
    roll_no: '24DS950',
    department_id: dep.id,
    section_id: alpha.id,
  });
  assert.equal(r.data.invited, true, r.raw);
  const m = await got('kiran@example.com', /account is ready/);
  assert.match(m.textContent, /Database Systems \(DS301\), section Alpha/);
  assert.match(m.textContent, /https:\/\/site\.example\/set-password#/);
  const s = await t.as(),
    token = link(m);
  assert.equal(
    (await s.post('/auth/set-password', { token, password: PW })).status,
    428,
    'the privacy notice comes first',
  );
  assert.equal(
    (await s.post('/auth/set-password', { token, password: PW, consent: true })).data.email,
    'kiran@example.com',
  );
  assert.equal(
    (await s.post('/auth/set-password', { token, password: 'another secret 2', consent: true })).status,
    410,
  );
  assert.equal((await login('kiran@example.com', PW)).r.status, 200);
});
test('forgot password: same answer for all, link to our own site only, old sessions end', async () => {
  const old = await login('kiran@example.com', PW),
    n = mails.length;
  const ask = (email) =>
    fetch(`${t.base}/auth/forgot`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-host': 'evil.example' },
      body: JSON.stringify({ email }),
    }).then((r) => r.text());
  assert.equal(await ask('nobody@example.com'), await ask('student@marksense.test'));
  await quiet();
  assert.equal(mails.length, n, 'nothing for strangers and demo people');
  await ask('kiran@example.com');
  const m = await got('kiran@example.com', /Choose a new password/);
  assert.doesNotMatch(m.textContent, /evil/);
  await ask('kiran@example.com');
  await quiet();
  assert.equal(mails.length, n + 1, 'one email a minute');
  assert.equal((await old.post('/auth/set-password', { token: link(m), password: `${PW} 2` })).status, 200);
  assert.equal((await old.get('/auth/me')).status, 401);
  assert.equal((await login('kiran@example.com', PW)).r.status, 401);
  assert.equal((await login('kiran@example.com', `${PW} 2`)).r.status, 200);
  await t.many(
    `
      update users
      set reset_hash='x', reset_until=now() - interval '1 second'
      where email='kiran@example.com'
      returning id
    `,
  );
});
test('added to a class: each student and instructor hears it once, demo people never', async () => {
  const r = await admin.post('/admin/users', {
    name: 'Leela',
    email: 'leela@example.com',
    role: 'instructor',
    department_id: dep.id,
    password: 'handed over 77',
  });
  assert.equal(r.status, 201, r.raw);
  assert.doesNotMatch((await got('leela@example.com', /account is ready/)).textContent, /handed over/);
  await admin.put(`/admin/sections/${beta.id}/subjects/${course.id}`, { instructor_id: r.data.id });
  assert.match((await got('leela@example.com', /You now teach/)).textContent, /section Beta/);
  const kiran = await t.one(
    "update users set invited_at=now() - interval '1 day' where email='kiran@example.com' returning id",
  );
  assert.equal((await admin.patch(`/admin/users/${kiran.id}`, { section_id: beta.id })).status, 200);
  assert.match((await got('kiran@example.com', /You were added/)).textContent, /section Beta, with Leela/);
  await quiet();
  const n = mails.length;
  await admin.put(`/admin/sections/${beta.id}/subjects/${course.id}`, { instructor_id: r.data.id });
  await quiet();
  assert.equal(mails.length, n, 'nothing new, no email');
  assert.ok(!mails.flatMap(to).some((x) => x.endsWith('.test')));
  teacher = await login('leela@example.com', 'handed over 77');
  await teacher.post('/me/password', { current: 'handed over 77', next: PW, consent: true });
});
test('course emails go to the right section, and can be turned off', async () => {
  const batch = (await t.one('select id from batches where section_id=$1 and course_id=$2', [beta.id, course.id])).id;
  const say = (body) => teacher.post(`/courses/${course.id}/announcements`, { body, batch_ids: [batch] });
  assert.equal((await say('Room 9 <b>today</b>')).status, 201);
  const m = await got('kiran@example.com', /a message from Leela/);
  assert.match(m.htmlContent, /&lt;b&gt;/);
  const kiran = await login('kiran@example.com', `${PW} 2`);
  await kiran.post('/me/mail', { on: false });
  const n = mails.length;
  await say('Second');
  await quiet();
  assert.equal(mails.length, n);
  await kiran.post('/me/mail', { on: true });
});
test('changed marks: with a reason, live for the student, and reversible', async () => {
  const arvind = await t.as('instructor'),
    p = await t.one(
      `
        select t.id, t.score, t.max_score, t.student_id, u.email
        from attempts t
        join users u on u.id=t.student_id
        join assessment_state s on s.id=t.assessment_id
        where s.released and t.counts and t.submitted_at is not null and not t.voided
          and t.score < t.max_score and u.email like '%marksense.test' and sees_seat($1, s.course_id, u.id)
        order by t.id
        limit 1
      `,
      [arvind.me.id],
    );
  const student = await t.as(p.email.split('@')[0]),
    stop = new AbortController();
  let heard = '';
  const line = await fetch(`${t.base}/live`, { headers: { cookie: student.cookie() }, signal: stop.signal });
  (async () => {
    for await (const x of line.body) heard += Buffer.from(x);
  })().catch(() => {});
  assert.equal((await arvind.post(`/papers/${p.id}/marks`, { score: p.max_score })).status, 400, 'a reason is needed');
  assert.equal((await arvind.post(`/papers/${p.id}/marks`, { score: p.max_score + 1, note: 'too many' })).status, 400);
  assert.equal((await student.post(`/papers/${p.id}/marks`, { score: 1, note: 'please' })).status, 403);
  assert.equal(
    (await arvind.post(`/papers/${p.id}/marks`, { score: p.max_score, note: 'Question 2 was unclear' })).status,
    200,
  );
  await quiet();
  assert.match(heard, /your marks were changed/);
  const r = (await student.get(`/attempts/${p.id}/result`)).data;
  assert.equal(r.score, p.max_score);
  assert.equal(r.pct, 100);
  assert.equal(r.score_was, p.score);
  assert.match(r.marks_note, /unclear/);
  await arvind.post(`/papers/${p.id}/marks`, { score: p.score });
  assert.equal((await student.get(`/attempts/${p.id}/result`)).data.score_was, null);
  stop.abort();
});
test('switching an account off reaches the open page at once', async () => {
  const k = await t.one("select id from users where email='kiran@example.com'"),
    s = await login('kiran@example.com', `${PW} 2`),
    stop = new AbortController();
  let heard = '';
  const line = await fetch(`${t.base}/live`, { headers: { cookie: s.cookie() }, signal: stop.signal });
  (async () => {
    for await (const x of line.body) heard += Buffer.from(x);
  })().catch(() => {});
  assert.equal((await admin.patch(`/admin/users/${k.id}`, { active: false })).status, 200);
  await new Promise((r) => setTimeout(r, 1400));
  assert.match(heard, /"kind":"ended"/);
  const me = await s.get('/auth/me');
  assert.equal(me.status, 401);
  assert.equal(me.data.need, 'inactive');
  assert.ok(await got('kiran@example.com', /switched off/));
  await admin.patch(`/admin/users/${k.id}`, { active: true });
  assert.ok(await got('kiran@example.com', /active again/));
  stop.abort();
});
