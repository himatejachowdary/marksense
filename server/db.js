import fs from 'node:fs';
import bcrypt from 'bcryptjs';
import { SCHEMA, UPGRADE } from './schema.js';
import * as store from './store.js';
import { publicConfig } from './google.js';
import { DEMO_PASSWORD, removeOldDemo, seedDemo } from './seed.js';

// Online, all data is kept in Cloud Firestore and worked on in memory: see store.js.
// With DATABASE_URL a normal PostgreSQL server is used through `pg` instead.
// Without DATABASE_URL we run PGlite, which is PostgreSQL compiled to WebAssembly,
// so the project starts on any laptop with no database to install.
let driver;

async function connect() {
  const url = process.env.DATABASE_URL;
  if (store.storeOn()) return inMemory();
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
    pool.on('error', (e) => console.error('idle database client failed:', e.message));
    return {
      query: (sql, params) => pool.query(sql, params),
      exec: (client, sql) => client.query(sql),
      end: () => pool.end(),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await fn(client);
          await client.query('commit');
          return out;
        } catch (e) {
          await client.query('rollback').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
    };
  }
  if (process.env.NODE_ENV === 'production') throw new Error('Set FIRESTORE=on or DATABASE_URL in production');
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(process.env.PGLITE_DIR || undefined);
  return {
    query: (sql, params) => lite.query(sql, params),
    exec: (client, sql) => client.exec(sql),
    end: () => lite.close(),
    tx: (fn) => lite.transaction(fn),
  };
}

export const BLANK = '.data/blank.tar.gz', SMALL = ['-c', 'shared_buffers=16MB']; // see blank.js
/** PostgreSQL in memory, with Firestore behind it. */
async function inMemory() {
  await publicConfig();
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite({ startParams: [...PGlite.defaultStartParams, ...SMALL], ...(fs.existsSync(BLANK) && { loadDataDir: new Blob([fs.readFileSync(BLANK)]) }) });
  const changes = /\b(insert|update|delete)\b/i;
  return {
    lite,
    query: async (sql, params) => { const r = await lite.query(sql, params); if (changes.test(sql)) store.later(); return r; },
    exec: (client, sql) => client.exec(sql),
    end: async () => { await store.stop(); await lite.close(); },
    tx: async (fn) => { const r = await lite.transaction(fn); store.later(); return r; },
  };
}

let ready;
/** The project was called Rollbook at first. Demo accounts made then get the address and password shown on the sign-in page now. */
async function newName(c) {
  const { rows } = await c.query("select password_hash from users where shared and email like '%@rollbook.test' limit 1");
  if (!rows.length) return;
  // Every seeded person has the same stored password. Anyone added later keeps their own.
  await c.query("update users set email = replace(email, '@rollbook.test', '@marksense.test'), password_hash = case when password_hash = $1 then $2 else password_hash end where demo and email like '%@rollbook.test'", [rows[0].password_hash, await bcrypt.hash(DEMO_PASSWORD, 10)]);
}

/** Your own admin, from the settings and never from the code. The password must be replaced at the first sign-in. */
async function firstAdmin(c) {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase(), password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;
  if ((await c.query('select 1 from users where email=$1', [email])).rows.length) return;
  await c.query("insert into users (name, email, role, password_hash, must_change_password) values ($1,$2,'admin',$3,true)", [process.env.ADMIN_NAME || 'Administrator', email, bcrypt.hashSync(password, 10)]);
}

/** Connects once, and on an empty database creates the tables and demo data. */
export function init() {
  ready ??= (async () => {
    driver = await connect();
    let found = false;
    if (driver.lite) {
      await driver.lite.exec(SCHEMA); await driver.lite.exec(UPGRADE);
      found = await store.load(driver.lite);
      await store.watch(driver.lite, !found);
    }
    await driver.tx(async (c) => {
      // Two cold serverless instances may start together; the lock lets only one build the tables.
      await c.query('select pg_advisory_xact_lock(727001)');
      const { rows } = await c.query("select to_regclass('public.users') as t");
      if (!rows[0].t) await driver.exec(c, SCHEMA);
      await driver.exec(c, UPGRADE);
      await newName(c);
      if (process.env.SEED_DEMO !== 'false' && ((driver.lite ? !found : !rows[0].t) || await removeOldDemo(c))) await seedDemo(c);
      await firstAdmin(c);
    });
    if (driver.lite) {
      store.use(driver.lite); await store.save();
      if (store.state().error) throw new Error(store.state().error);
    }
  })().catch((e) => { ready = undefined; driver?.end().catch(() => {}); throw e; });
  return ready;
}

export async function close() { await driver?.end(); driver = ready = undefined; }
export const tx = (fn) => driver.tx(fn);
/** all rows */
export const many = async (sql, params, c = driver) => (await c.query(sql, params)).rows;
/** first row or undefined */
export const one = async (sql, params, c = driver) => (await c.query(sql, params)).rows[0];

export const log = (userId, action, detail = '', c = driver) =>
  c.query('insert into activity (user_id, action, detail) values ($1,$2,$3)', [userId, action, detail]);
