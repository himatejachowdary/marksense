import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { codeAt, matchCode, stepNow } from '../server/twostep.js';
import { init, close } from '../server/db.js';

let t, demo, owner;
const PASS = 'own-er-secret-1';
before(async () => {
  process.env.ADMIN_EMAIL = 'Owner@Example.com';
  process.env.ADMIN_PASSWORD = 'hand-over-1';
  t = await boot();
  demo = await t.as('admin');
  owner = await t.as();
});
after(async () => {
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  await t.stop();
});
const login = (who, email, password, extra) => who.post('/auth/login', { email, password, ...extra });

test('the admin from the settings must replace the first password, and a guessable one is refused', async () => {
  const me = (await login(owner, 'owner@example.com', 'hand-over-1')).data;
  assert.equal(me.role, 'admin');
  assert.equal(me.must_change_password, true);
  assert.equal((await owner.get('/admin/users')).status, 403);
  assert.equal(
    (await owner.post('/me/password', { current: 'hand-over-1', next: 'password123', consent: true })).status,
    400,
  );
  assert.equal((await owner.post('/me/password', { current: 'hand-over-1', next: PASS, consent: true })).status, 200);
  assert.equal((await owner.get('/admin/users')).status, 200);
});
test('the public demo admin cannot see or touch real people, add admins or send emails', async () => {
  const boss = await t.one("select id from users where email='owner@example.com'");
  const real = (
    await owner.post('/admin/users', {
      name: 'Real Person',
      email: 'real@example.com',
      role: 'student',
      roll_no: 'R1',
      password: 'first-pass-22',
    })
  ).data;
  const seen = (await demo.get('/admin/users')).data.map((u) => u.email);
  assert.ok(seen.includes('student@marksense.test'));
  assert.ok(!seen.includes('real@example.com'));
  assert.ok(!seen.includes('owner@example.com'));
  for (const uid of [boss.id, real.id]) {
    assert.equal((await demo.post(`/admin/users/${uid}/reset`, { password: 'taken-over-1' })).status, 404);
    assert.equal((await demo.patch(`/admin/users/${uid}`, { active: false })).status, 404);
    assert.equal((await demo.post(`/admin/users/${uid}/erase`)).status, 404);
  }
  assert.equal(
    (await demo.post('/admin/users', { name: 'X', email: 'x@example.com', role: 'admin', password: 'first-pass-22' }))
      .status,
    403,
  );
  assert.equal(
    (await demo.post('/admin/users', { name: 'X', email: 'x@example.com', role: 'instructor' })).status,
    403,
  );
  const c = await t.one("select id from courses where code='DS301'");
  await t.many('insert into enrollments values ($1,$2) returning course_id', [c.id, real.id]);
  await demo.put(`/admin/courses/${c.id}/enrollments`, { student_ids: [] });
  assert.ok(await t.one('select 1 from enrollments where student_id=$1', [real.id]), 'a real student stays enrolled');
  const mine = (
    await demo.post('/admin/users', {
      name: 'Mine',
      email: 'mine@example.com',
      role: 'instructor',
      password: 'first-pass-22',
    })
  ).data;
  assert.equal((await demo.patch(`/admin/users/${mine.id}`, { role: 'admin' })).status, 403);
  assert.equal((await demo.patch(`/admin/users/${mine.id}`, { active: false })).status, 200);
});
test('the code generator agrees with the published test values', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890" from RFC 6238, appendix B
  assert.equal(codeAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(matchCode(secret, '12'), null);
});
test('two-step sign-in: needed after the password, single-use, with recovery codes', async () => {
  const { secret } = (await owner.post('/me/two-step/start')).data;
  const stored = await t.one("select totp_secret from users where email='owner@example.com'");
  assert.ok(!stored.totp_secret.includes(secret), 'stored encrypted');
  assert.equal((await owner.post('/me/two-step/confirm', { code: '000000' })).status, 400);
  const step = stepNow();
  const { codes } = (await owner.post('/me/two-step/confirm', { code: codeAt(secret, step) })).data;
  assert.equal(codes.length, 8);
  const x = await t.as();
  const ask = await login(x, 'owner@example.com', PASS);
  assert.equal(ask.status, 428);
  assert.equal(ask.data.need, 'code');
  assert.equal((await login(x, 'owner@example.com', 'wrong-password')).status, 401);
  assert.equal(
    (await login(x, 'owner@example.com', PASS, { code: codeAt(secret, step) })).status,
    401,
    'the code from the set-up is used up',
  );
  assert.equal((await login(x, 'owner@example.com', PASS, { code: codeAt(secret, step + 1) })).status, 200);
  assert.equal((await login(x, 'owner@example.com', PASS, { code: codes[0].toLowerCase() })).status, 200);
  assert.equal(
    (await login(x, 'owner@example.com', PASS, { code: codes[0] })).status,
    401,
    'a recovery code works once',
  );
  assert.equal((await x.post('/me/two-step/off', { code: codes[1] })).status, 200);
  assert.equal((await login(x, 'owner@example.com', PASS)).status, 200);
  const sec = (await x.get('/me/security')).data;
  assert.equal(sec.totp_on, false);
  assert.ok(sec.sign_ins.some((s) => !s.ok));
});
test('ten wrong tries close an address, known or not, but never a demo account', async () => {
  const code = async (email, n) => {
    let s;
    for (let i = 0; i < n; i++) {
      await t.many(
        `
          insert into sign_ins (email_hash, ok, device)
          values (encode(sha256($1::bytea),'hex'), false, 'test')
          returning id
        `,
        [Buffer.from(email)],
      );
    }
    s = await login(await t.as(), email, 'x');
    return s.status;
  };
  assert.equal(await code('real@example.com', 9), 401);
  assert.equal(await code('real@example.com', 1), 429);
  assert.equal(await code('nobody@example.com', 10), 429);
  assert.equal(
    (await login(await t.as(), 'real@example.com', 'first-pass-22')).status,
    429,
    'even the right password waits',
  );
  await code('student@marksense.test', 12);
  await t.as('student');
});
test('starting again changes nothing', async () => {
  const before = await t.one('select count(*)::int as n from users');
  await close().catch(() => {});
  if (process.env.DATABASE_URL) {
    await init();
    assert.deepEqual(await t.one('select count(*)::int as n from users'), before);
  } else await init();
});
test('requests sent by another website are refused', async () => {
  const { default: app } = await import('../server/app.js');
  const s = await new Promise((r) => {
    const x = app.listen(0, () => r(x));
  });
  const res = await new Promise((resolve) =>
    import('node:http').then(({ default: http }) =>
      http
        .request(
          {
            port: s.address().port,
            path: '/api/auth/logout',
            method: 'POST',
            headers: { 'sec-fetch-site': 'cross-site' },
          },
          resolve,
        )
        .end(),
    ),
  );
  assert.equal(res.statusCode, 403);
  s.closeAllConnections();
  s.close();
});
