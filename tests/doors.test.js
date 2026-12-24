import fs from 'node:fs';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Codes by email, the reCAPTCHA check, and a website that lives at another address than the API.
const WEB = 'https://site.example';
let t,
  sara,
  fake,
  score = 0.9,
  action = 'login',
  mailDown = false;
const mails = [];
before(async () => {
  fake = await new Promise((r) => {
    const s = http
      .createServer(async (req, res) => {
        let raw = '';
        for await (const c of req) raw += c;
        if (req.url === '/captcha') return res.end(JSON.stringify({ success: true, score, action }));
        if (mailDown) {
          res.statusCode = 500;
          return res.end();
        }
        mails.push({ key: req.headers['api-key'], ...JSON.parse(raw) });
        res.statusCode = 201;
        res.end('{}');
      })
      .listen(0, () => r(s));
  });
  const at = `http://localhost:${fake.address().port}`;
  Object.assign(process.env, {
    WEB_ORIGIN: WEB,
    BREVO_API_KEY: 'test-key',
    MAIL_FROM: 'college@example.com',
    BREVO_TEST_URL: `${at}/mail`,
    RECAPTCHA_TEST_URL: `${at}/captcha`,
  });
  t = await (await import('./helpers.js')).boot();
  await t.many(
    "update users set shared=false where email in ('rahul@marksense.test','sneha@marksense.test') returning id",
  );
  sara = await t.as('rahul');
});
after(async () => {
  fake.closeAllConnections();
  fake.close();
  await t.stop();
});
const code = () => mails.at(-1).textContent.match(/\d{6}/)[0];
const enter = async (extra) =>
  (await t.as()).post('/auth/login', { email: 'rahul@marksense.test', password: 'Marksense#2026', ...extra });

test('codes by email: confirmed first, then needed at each sign-in, and good for one use', async () => {
  assert.equal((await sara.post('/me/two-step/email', { email: 'phone@example.com' })).status, 200);
  assert.deepEqual(mails.at(-1).to, [{ email: 'phone@example.com' }]);
  assert.equal(mails.at(-1).key, 'test-key');
  assert.equal((await enter()).status, 200, 'not on until the code was confirmed');
  assert.equal((await sara.post('/me/two-step/email/confirm', { code: '12' })).status, 400);
  const on = await sara.post('/me/two-step/email/confirm', { code: code() });
  assert.equal(on.data.codes.length, 8);
  await t.many("update users set mail_at=now() - interval '1 minute' where email='rahul@marksense.test' returning id");
  const ask = await enter();
  assert.equal(ask.status, 428);
  assert.equal(ask.data.need, 'code');
  assert.match(ask.data.error, /p•••@example\.com/);
  const c = code(),
    n = mails.length;
  await enter();
  assert.equal(mails.length, n, 'a second click does not send a second email');
  assert.equal((await enter({ code: c })).status, 200);
  assert.equal((await enter({ code: c })).status, 401, 'used');
  assert.equal((await enter({ code: on.data.codes[0] })).status, 200, 'a recovery code helps when no email arrives');
  assert.doesNotMatch(
    JSON.stringify(await t.one("select mail_code, recovery_codes from users where email='rahul@marksense.test'")),
    new RegExp(c),
  );
});
test('an email code allows five tries, and dies after ten minutes', async () => {
  const id = (await t.one("select id from users where email='rahul@marksense.test'")).id;
  const fresh = async () => {
    await t.many('update users set mail_at=null where id=$1 returning id', [id]);
    await enter();
    return code();
  };
  const a = await fresh(),
    wrong = a === '000000' ? '111111' : '000000';
  const { check } = { check: async (x) => (await enter({ code: x })).status };
  await Promise.all([1, 2, 3, 4, 5].map(() => check(wrong)));
  assert.equal(await check(a), 401, 'the sixth try is refused even if it is right');
  await t.many('delete from sign_ins returning id');
  const b = await fresh();
  await t.many("update users set mail_at=now() - interval '11 minutes' where id=$1 returning id", [id]);
  assert.equal(await check(b), 401);
});
test('when the email cannot be sent, the person is told and a recovery code still works', async () => {
  await t.many("update users set mail_at=null where email='rahul@marksense.test' returning id");
  await t.many('delete from sign_ins returning id');
  mailDown = true;
  const r = await enter();
  mailDown = false;
  assert.equal(r.status, 503);
  assert.match(r.data.error, /recovery code/);
  assert.equal(r.data.need, 'code');
});
test('the website at the other address gets its session in a header; nobody else does', async () => {
  const login = (origin) =>
    fetch(`${t.base}/auth/login`, {
      method: 'POST',
      headers: { origin, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'student@marksense.test', password: 'Marksense#2026' }),
    });
  const r = await login(WEB),
    token = r.headers.get('x-session');
  assert.equal(r.status, 200);
  assert.ok(token);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal(r.headers.get('access-control-allow-origin'), WEB);
  const bad = await login('https://evil.example');
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('x-session'), null);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const auth = { authorization: `Bearer ${token}`, origin: WEB };
  assert.equal((await fetch(`${t.base}/auth/me`, { headers: auth })).status, 200);
  // A header that the website sends and the server does not name here is stopped by the browser: the page would
  // never open.
  const asks = await fetch(`${t.base}/auth/me`, { method: 'OPTIONS', headers: { origin: WEB } }),
    allowed = asks.headers.get('access-control-allow-headers').split(', ');
  assert.equal(asks.status, 204);
  const src = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((f) =>
        f.isDirectory()
          ? src(`${dir}/${f.name}`)
          : /\.jsx?$/.test(f.name)
            ? [fs.readFileSync(`${dir}/${f.name}`, 'utf8')]
            : [],
      );
  const sent = [
    ...new Set(
      src('client/src')
        .join('\n')
        .match(/['"]x-[a-z-]+['"]\s*:/g)
        .map((x) => x.replace(/['":\s]/g, '')),
    ),
  ];
  assert.ok(sent.includes('x-device'));
  for (const h of sent) assert.ok(allowed.includes(h), `${h} is not allowed for the website`);
  assert.equal((await fetch(`${t.base}/auth/me?ticket=${token}`)).status, 401, 'a session never works from an address');
  const ticket = async (path) =>
    (
      await (
        await fetch(`${t.base}/ticket`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json' },
          body: JSON.stringify({ path }),
        })
      ).json()
    ).ticket;
  const live = await fetch(`${t.base}/live?ticket=${await ticket('/api/live')}`, {
    headers: { origin: 'https://site.example' },
  });
  assert.equal(live.status, 200, 'the live line opens with a ticket');
  assert.match(live.headers.get('content-type'), /event-stream/);
  assert.equal(live.headers.get('access-control-allow-origin'), process.env.WEB_ORIGIN);
  await live.body.cancel();
  const one = await ticket('/api/me/export');
  assert.equal((await fetch(`${t.base}/me/export?ticket=${one}`)).status, 200);
  assert.equal((await fetch(`${t.base}/auth/me?ticket=${one}`)).status, 401, 'a ticket opens one path only');
  assert.equal(
    (await fetch(`${t.base}/me/export`, { headers: { authorization: `Bearer ${one}` } })).status,
    401,
    'and is no session',
  );
});
test('reCAPTCHA stops scripts and lets people in', async () => {
  Object.assign(process.env, { RECAPTCHA_SITE_KEY: 'site', RECAPTCHA_SECRET: 'secret' });
  try {
    const go = async (captcha) =>
      (await t.as()).post('/auth/login', { email: 'sneha@marksense.test', password: 'Marksense#2026', captcha });
    assert.equal((await go()).status, 400, 'no proof');
    assert.equal((await go('x')).status, 200);
    score = 0.1;
    assert.equal((await go('x')).status, 403);
    score = 0.9;
    action = 'forgot';
    assert.equal((await go('x')).status, 403, 'a proof made for another form');
    assert.equal((await (await t.as()).get('/auth/config')).data.captcha, 'site');
  } finally {
    delete process.env.RECAPTCHA_SITE_KEY;
    delete process.env.RECAPTCHA_SECRET;
    action = 'login';
  }
});
