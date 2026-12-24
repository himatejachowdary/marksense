import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { SCHEMA, UPGRADE } from '../server/schema.js';
import { DEMO_PASSWORD, datesToToday, moveDates, seedDemo } from '../server/seed.js';

test('sample data made weeks ago is moved to today, every date by the same whole days', async () => {
  const lite = new PGlite();
  await lite.exec(SCHEMA);
  await lite.exec(UPGRADE);
  await lite.transaction((c) => seedDemo(c));
  const look = async () =>
    (
      await lite.query(`
        select (
          select json_agg(x order by id)
          from (select id, opens_at, closes_at, released_at, created_at from assessments) x
        ) as tests,
          (select json_agg(x order by id) from (select id, starts_at from class_sessions) x) as classes,
          (
            select json_agg(x order by id)
            from (select id, started_at, submitted_at, deadline_at from attempts) x
          ) as attempts,
          (select max(created_at) from activity) as log
      `)
    ).rows[0];
  const fresh = await look();
  await datesToToday(lite);
  assert.deepEqual(await look(), fresh, 'made today: nothing moves');
  await moveDates(lite, -23);
  assert.notDeepEqual(await look(), fresh);
  await datesToToday(lite);
  assert.deepEqual(await look(), fresh);
  await lite.close();
});

test(
  'DEMO=on: a public server with the sample college, that stores nothing and refuses a real database',
  { timeout: 90_000 },
  async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'marksense-demo-')),
      at = (f) => path.resolve('server', f),
      port = 4600 + (process.pid % 300);
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      JWT_SECRET: 'x'.repeat(40),
      DEMO: 'on',
      WEB_ORIGIN: 'https://demo.example',
      FIRESTORE: '',
      DATABASE_URL: '',
      PGLITE_DIR: '',
      SEED_DEMO: '',
      PORT: String(port),
    };
    const made = spawnSync(process.execPath, [at('blank.js')], { cwd, env, encoding: 'utf8' });
    assert.match(made.stdout, /Sample database prepared/, made.stderr);
    const run = (more = {}) => spawn(process.execPath, [at('index.js')], { cwd, env: { ...env, ...more } });
    const mixed = run({ DATABASE_URL: 'postgres://nobody@localhost/none', PORT: String(port + 1) });
    let said = '';
    mixed.stderr.on('data', (d) => {
      said += d;
    });
    const server = run();
    const base = `http://localhost:${port}/api`;
    try {
      let health;
      for (let i = 0; i < 120 && !health; i++) {
        health = await fetch(`${base}/health`).then(
          (r) => r.ok && r.json(),
          () => null,
        );
        if (!health) await new Promise((r) => setTimeout(r, 250));
      }
      assert.equal(health.data, 'sample');
      for (const [who, role] of [
        ['admin', 'admin'],
        ['hod.ds', 'admin'],
        ['instructor', 'instructor'],
        ['student', 'student'],
      ]) {
        const r = await fetch(`${base}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: 'https://demo.example' },
          body: JSON.stringify({ email: `${who}@marksense.test`, password: DEMO_PASSWORD }),
        });
        assert.equal(r.status, 200, who);
        assert.equal((await r.json()).role, role);
        assert.ok(r.headers.get('x-session'));
      }
      assert.deepEqual(fs.readdirSync(path.join(cwd, '.data')), ['sample.tar.gz'], 'no database folder');
      for (let i = 0; i < 40 && !said; i++) await new Promise((r) => setTimeout(r, 250));
      assert.match(said, /server of its own/);
    } finally {
      for (const p of [server, mixed]) {
        p.kill();
        await new Promise((r) => ((p.exitCode ?? p.signalCode) !== null ? r() : p.once('exit', r)));
      }
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  },
);
