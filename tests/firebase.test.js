import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot } from './helpers.js';
import { userFor } from '../server/firebase.js';

// A small stand-in for Firebase's REST interface. It remembers accounts and "sends" emails into a list.
const accounts = new Map(),
  mails = [];
let down = false,
  t,
  admin,
  fake;
const answer = {
  signUp: ({ email, password }) => {
    if (accounts.has(email)) throw 'EMAIL_EXISTS';
    accounts.set(email, { password, verified: false, uid: `uid-${accounts.size + 1}` });
    return {};
  },
  sendOobCode: ({ email, continueUrl }) => {
    mails.push({ email, continueUrl });
    return { email };
  },
  signInWithPassword: ({ email, password }) => {
    const a = accounts.get(email);
    if (!a || a.password !== password) throw 'INVALID_LOGIN_CREDENTIALS';
    return { idToken: email };
  },
  lookup: ({ idToken }) => {
    const a = accounts.get(idToken);
    return { users: [{ localId: a.uid, email: idToken, emailVerified: a.verified }] };
  },
  update: ({ idToken, password }) => {
    accounts.get(idToken).password = password;
    return {};
  },
};
/** What a person does with the email: open the link and choose a password. */
const followLink = (email, password) => Object.assign(accounts.get(email), { password, verified: true });

before(async () => {
  fake = await new Promise((r) => {
    const s = http
      .createServer(async (req, res) => {
        let raw = '';
        for await (const c of req) raw += c;
        try {
          if (down) throw 'INTERNAL_ERROR';
          res.end(JSON.stringify(answer[req.url.match(/accounts:(\w+)/)[1]](JSON.parse(raw))));
        } catch (e) {
          res.statusCode = down ? 500 : 400;
          res.end(JSON.stringify({ error: { message: String(e) } }));
        }
      })
      .listen(0, () => r(s));
  });
  process.env.FIREBASE_AUTH_EMULATOR_HOST = `localhost:${fake.address().port}`;
  process.env.FIREBASE_API_KEY = 'test';
  t = await boot();
  // Only a real admin may send emails, so this file turns the demo admin into one.
  await t.many("update users set shared=false, demo=false where email='admin@marksense.test' returning id");
  admin = await t.as('admin');
});
after(async () => {
  delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
  delete process.env.FIREBASE_API_KEY;
  fake.closeAllConnections();
  fake.close();
  await t.stop();
});

test('admin invites an instructor, who chooses a password by email, accepts the notice and gets the course', async () => {
  const course = await t.one("select id from courses where code='DS320'");
  const r = await admin.post('/admin/users', {
    name: 'Prof Rao',
    email: 'Prof@Example.com',
    role: 'instructor',
    course_ids: [course.id],
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.invited, true);
  assert.equal(mails.at(-1).email, 'prof@example.com');
  assert.match(mails.at(-1).continueUrl, /\/login$/);
  const prof = await t.as();
  const go = (extra) => prof.post('/auth/login', { email: 'prof@example.com', password: 'my own secret', ...extra });
  assert.equal((await go()).status, 401, 'no password chosen yet');
  followLink('prof@example.com', 'my own secret');
  assert.equal((await go()).status, 428, 'the privacy notice comes first');
  const me = await go({ consent: true });
  assert.equal(me.data.role, 'instructor');
  assert.equal((await prof.get('/courses')).data[0].code, 'DS320');
  assert.equal((await go()).status, 200, 'the notice is asked only once');
});
test('nobody can create an account for themselves', async () => {
  answer.signUp({ email: 'stranger@example.com', password: 'whatever1' });
  followLink('stranger@example.com', 'whatever1');
  const s = await t.as();
  const r = await s.post('/auth/login', { email: 'stranger@example.com', password: 'whatever1', consent: true });
  assert.equal(r.status, 403);
  assert.match(r.data.error, /Ask your admin/);
  assert.equal(await t.one("select 1 from users where email='stranger@example.com'"), undefined);
});
test('registering an invited address with Firebase first does not give access to the account', async () => {
  answer.signUp({ email: 'victim@example.com', password: 'thief-pass' });
  await admin.post('/admin/users', { name: 'Victim', email: 'victim@example.com', role: 'instructor' });
  const thief = await t.as();
  assert.equal(
    (await thief.post('/auth/login', { email: 'victim@example.com', password: 'thief-pass', consent: true })).status,
    403,
  );
  await assert.rejects(
    () => userFor({ uid: 'x', email: 'instructor@marksense.test', verified: true }, { consent: true }),
    { status: 403 },
    'local accounts are never taken over',
  );
});
test('forgot password answers the same for everyone and mails only real accounts', async () => {
  const s = await t.as(),
    n = mails.length;
  const known = await s.post('/auth/forgot', { email: 'prof@example.com' });
  const unknown = await s.post('/auth/forgot', { email: 'nobody@example.com' });
  assert.deepEqual(known, unknown);
  assert.deepEqual(
    mails.slice(n).map((m) => m.email),
    ['prof@example.com'],
  );
  followLink('prof@example.com', 'a new secret');
  assert.equal((await s.post('/auth/login', { email: 'prof@example.com', password: 'my own secret' })).status, 401);
  assert.equal((await s.post('/auth/login', { email: 'prof@example.com', password: 'a new secret' })).status, 200);
});
test('a signed-in person changes the password and other devices are signed out', async () => {
  const [a, b] = [await t.as(), await t.as()];
  for (const x of [a, b]) await x.post('/auth/login', { email: 'prof@example.com', password: 'a new secret' });
  assert.equal((await a.post('/me/password', { current: 'wrong', next: 'third secret' })).status, 400);
  assert.equal((await a.post('/me/password', { current: 'a new secret', next: 'third secret' })).status, 200);
  assert.equal((await a.get('/courses')).status, 200);
  assert.equal((await b.get('/courses')).status, 401);
  assert.equal(accounts.get('prof@example.com').password, 'third secret');
});
test('admin resets: by email, or with a first password that must be replaced', async () => {
  const u = await t.one("select id from users where email='prof@example.com'"),
    n = mails.length;
  assert.equal((await admin.post(`/admin/users/${u.id}/reset`)).data.emailed, true);
  assert.equal(mails.length, n + 1);
  assert.equal((await admin.post(`/admin/users/${u.id}/reset`, { password: 'first-pass-1' })).status, 200);
  const p = await t.as();
  const me = await p.post('/auth/login', { email: 'prof@example.com', password: 'first-pass-1' });
  assert.equal(me.data.must_change_password, true);
  assert.equal((await p.get('/courses')).status, 403, 'nothing works before the change');
  assert.equal((await p.post('/me/password', { current: 'first-pass-1', next: 'chosen-by-me' })).status, 200);
  assert.equal((await p.get('/courses')).status, 200);
  assert.equal((await p.post(`/admin/users/${u.id}/reset`)).status, 403, 'only admins reset');
});
test('shared demo accounts cannot be locked by a visitor', async () => {
  const s = await t.as('student');
  assert.equal((await s.post('/me/password', { current: 'Marksense#2026', next: 'locked-you-out' })).status, 409);
  assert.equal((await s.post('/me/deletion', { request: true })).status, 409);
  assert.equal((await admin.patch(`/admin/users/${s.me.id}`, { active: false })).status, 409);
  assert.equal((await admin.post(`/admin/users/${s.me.id}/reset`, { password: 'locked-you-out' })).status, 409);
});
test('a changed address needs a new invitation', async () => {
  await admin.post('/admin/users', { name: 'Mover', email: 'old@example.com', role: 'instructor' });
  followLink('old@example.com', 'secret-one');
  const m = await t.as();
  const me = (await m.post('/auth/login', { email: 'old@example.com', password: 'secret-one', consent: true })).data;
  assert.equal((await admin.patch(`/admin/users/${me.id}`, { email: 'new@example.com' })).data.invited, true);
  assert.equal(mails.at(-1).email, 'new@example.com');
  assert.equal((await m.get('/courses')).status, 401);
  assert.equal((await m.post('/auth/login', { email: 'old@example.com', password: 'secret-one' })).status, 403);
});
test('import adds a whole list or nothing', async () => {
  const head = 'Name,Email,Role,Roll no,Courses\n';
  const bad = await admin.post('/admin/users/import', {
    text: `${head}Asha,asha@example.com,student,24DS800,DS320\nBala,nonsense,student,24DS801,\nChitra,chitra@example.com,student,24DS101,CS999`,
  });
  assert.deepEqual(
    bad.data.problems.map((p) => p.line),
    [3, 4, 4],
  );
  assert.equal(bad.data.added, 0);
  assert.equal(await t.one("select 1 from users where email='asha@example.com'"), undefined);
  const good = await admin.post('/admin/users/import', {
    text: `${head}"Rao, Asha",asha@example.com,student,24DS800,DS320\nDev,dev@example.com,Instructor,,DS320`,
  });
  assert.equal(good.data.added, 2);
  const asha = await t.one(
    `
      select u.name, count(*)::int as n
      from users u
      join enrollments e on e.student_id=u.id
      where email='asha@example.com'
      group by u.id
    `,
  );
  assert.deepEqual(asha, { name: 'Rao, Asha', n: 1 });
  assert.equal(
    (await t.one("select u.name from courses c join users u on u.id=c.instructor_id where code='DS320'")).name,
    'Dev',
  );
});
test('when Firebase is down the person is still added and the admin is told', async () => {
  down = true;
  const r = await admin.post('/admin/users', { name: 'Later', email: 'later@example.com', role: 'instructor' });
  down = false;
  assert.equal(r.status, 201);
  assert.equal(r.data.invited, false);
  assert.ok(r.data.problem);
});
test('with our own mail service, a forgotten password never depends on the email of Firebase', async () => {
  const letters = [],
    brevo = await new Promise((r) => {
      const s = http
        .createServer(async (req, res) => {
          let raw = '';
          for await (const c of req) raw += c;
          letters.push(JSON.parse(raw));
          res.statusCode = 201;
          res.end('{}');
        })
        .listen(0, () => r(s));
    });
  Object.assign(process.env, {
    BREVO_API_KEY: 'k',
    MAIL_FROM: 'owner@example.net',
    BREVO_TEST_URL: `http://localhost:${brevo.address().port}/`,
  });
  try {
    answer.signUp({ email: 'owner@college-mail.com', password: 'known to firebase' });
    followLink('owner@college-mail.com', 'known to firebase');
    const [u] = await t.many(
      `
        insert into users (name,email,role,firebase_uid,consent_at)
        values ('Owner','owner@college-mail.com','instructor',$1,now())
        returning id
      `,
      [accounts.get('owner@college-mail.com').uid],
    );
    const s = await t.as(),
      n = mails.length;
    assert.equal(
      (await s.post('/auth/login', { email: 'owner@college-mail.com', password: 'known to firebase' })).status,
      200,
    );
    assert.equal((await s.post('/auth/forgot', { email: 'owner@college-mail.com' })).status, 200);
    for (let i = 0; i < 60 && !letters.length; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(
      letters[0].to.map((x) => x.email),
      ['owner@college-mail.com'],
    );
    assert.match(letters[0].subject, /new password/i);
    assert.equal(mails.length, n, 'Firebase sends nothing');
    const token = letters[0].textContent.match(/set-password#([\w-]+)/)[1],
      fresh = await t.as();
    assert.equal(
      (await fresh.post('/auth/set-password', { token, password: 'chosen after the mail', consent: true })).status,
      200,
    );
    assert.equal(
      (await fresh.post('/auth/login', { email: 'owner@college-mail.com', password: 'chosen after the mail' })).status,
      200,
    );
    assert.equal(
      (await fresh.post('/auth/login', { email: 'owner@college-mail.com', password: 'known to firebase' })).status,
      401,
      'the old password is over',
    );
    assert.ok(u.id);
  } finally {
    for (const k of ['BREVO_API_KEY', 'MAIL_FROM', 'BREVO_TEST_URL']) delete process.env[k];
    brevo.closeAllConnections();
    brevo.close();
  }
});
