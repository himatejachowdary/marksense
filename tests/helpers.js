import app from '../server/app.js';
import { init, close, one, many, tx } from '../server/db.js';
import { DEMO_PASSWORD } from '../server/seed.js';

// Each test file gets its own database with the demo data: in memory by default,
// or on a real PostgreSQL server when TEST_DATABASE_URL is set.
async function freshDatabase() {
  delete process.env.DATABASE_URL;
  delete process.env.PGLITE_DIR;
  if (!process.env.TEST_DATABASE_URL) return;
  const { default: pg } = await import('pg');
  const url = new URL(process.env.TEST_DATABASE_URL);
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const name = `marksense_test_${process.pid}_${Date.now()}`;
  await client.query(`create database ${name}`);
  await client.end();
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.href;
}
export async function boot() {
  await freshDatabase();
  await init();
  const server = await new Promise((r) => {
    const s = app.listen(0, () => r(s));
  });
  const base = `http://localhost:${server.address().port}/api`;
  const as = async (name) => {
    let cookie = '';
    const call = async (method, path, body, more) => {
      const form = body instanceof FormData;
      const res = await fetch(base + path, {
        method,
        headers: { cookie, ...(body && !form && { 'content-type': 'application/json' }), ...more },
        body: form ? body : body && JSON.stringify(body),
      });
      const set = res.headers.getSetCookie?.()[0];
      if (set) cookie = set.split(';')[0];
      const raw = await res.text();
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        data = raw;
      }
      return { status: res.status, data, raw };
    };
    const me =
      name && (await call('POST', '/auth/login', { email: `${name}@marksense.test`, password: DEMO_PASSWORD }));
    if (name && me.status !== 200) throw new Error(`login failed for ${name}: ${me.raw}`);
    return {
      get: (p) => call('GET', p),
      post: (p, b = {}, headers) => call('POST', p, b, headers),
      put: (p, b) => call('PUT', p, b),
      patch: (p, b) => call('PATCH', p, b),
      del: (p) => call('DELETE', p),
      cookie: () => cookie,
      me: me?.data,
    };
  };
  return {
    as,
    one,
    many,
    tx,
    base,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await close();
    },
  };
}
