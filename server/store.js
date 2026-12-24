import crypto from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { forgetToken, serverToken } from './google.js';

// Cloud Firestore keeps all data. This file is the only one that talks to it.
//
// Firestore cannot join, group or average, and the reports need exactly that. So the server reads everything
// once when it starts, into PostgreSQL running in its own memory (PGlite), and all SQL of the app runs there.
// Every change goes back to Firestore before the person gets the answer. Nothing is lost when the server stops:
// its memory is only a working copy.
//
// How a change is noticed: a trigger on each table writes down which document is out of date ("unsaved"), in the same
// transaction as the change itself. save() sends those documents and then crosses them out.

const env = process.env;
export const storeOn = () => env.FIRESTORE === 'on';
const host = () => (env.NODE_ENV !== 'production' && env.FIRESTORE_TEST_URL) || 'https://firestore.googleapis.com';
const home = () => `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
// trials keep apart from the real data
const folder = () => (env.FIRESTORE_ROOT ? `${env.FIRESTORE_ROOT.replace(/\/$/, '')}/` : '');

// One row is one document, except here: small rows that belong together share one. That saves reads, which the
// free plan counts. $ is the row.
const TOGETHER = {
  answers: '$.attempt_id',
  attempt_events: '$.attempt_id',
  assessment_questions: '$.assessment_id',
  assessment_batches: '$.assessment_id',
  extra_attempts: '$.assessment_id',
  attendance: '$.session_id',
  enrollments: '$.course_id',
  material_notes: '$.material_id',
  material_views: '$.material_id',
  poll_votes: '$.poll_id',
  study_plans: '$.student_id',
  practice_answers: "$.student_id || '-' || $.id / 500",
  activity: '$.id / 200',
  sign_ins: '$.id / 200',
};
const NAMED = { certificates: '$.code' };
const keyOf = (table, row) => `(${(TOGETHER[table] ?? NAMED[table] ?? '$.id').replaceAll('$', row)})::text`;

// ---- Firestore's way of writing values ----
const NESTED = '\u0001json:'; // Firestore has no list inside a list
function pack(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v))
    return v.some(Array.isArray)
      ? { stringValue: NESTED + JSON.stringify(v) }
      : { arrayValue: { values: v.map(pack) } };
  return { mapValue: { fields: packAll(v) } };
}
const packAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, pack(v)]));
function unpack(v) {
  if ('stringValue' in v)
    return v.stringValue.startsWith(NESTED) ? JSON.parse(v.stringValue.slice(NESTED.length)) : v.stringValue;
  if ('integerValue' in v || 'doubleValue' in v) return Number(v.integerValue ?? v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(unpack);
  if ('mapValue' in v) return unpackAll(v.mapValue.fields);
  return 'bytesValue' in v ? Buffer.from(v.bytesValue, 'base64') : null;
}
const unpackAll = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, unpack(v)]));

async function call(path, body) {
  for (let tries = 1; ; tries += 1) {
    let res, why;
    try {
      res = await fetch(`${host()}/v1/${path}`, {
        method: body ? 'POST' : 'GET',
        signal: AbortSignal.timeout(30_000),
        headers: { authorization: `Bearer ${await serverToken()}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      if (res.ok) return await res.json();
      why = (await res.json().catch(() => ({}))).error ?? {};
    } catch (e) {
      why = { status: 'UNAVAILABLE', message: e.message };
    }
    if (res?.status === 401) forgetToken();
    const worthIt = !res || res.status === 401 || res.status >= 500 || why.status === 'ABORTED';
    if (!worthIt || tries >= 4)
      throw Object.assign(
        new Error(`Firestore: ${why.status ?? res?.status} ${String(why.message ?? '').slice(0, 200)}`),
        { status: why.status },
      );
    await new Promise((r) => setTimeout(r, 300 * 2 ** tries));
  }
}
async function readAll(name) {
  const found = [];
  for (let next = ''; next !== undefined;) {
    const page = await call(
      `${home()}/${folder()}${name}?pageSize=300${next && `&pageToken=${encodeURIComponent(next)}`}`,
    );
    for (const d of page.documents ?? []) found.push([d.name.split('/').pop(), unpackAll(d.fields)]);
    next = page.nextPageToken;
  }
  return found;
}

// ---- only one server at a time ----
// During a new deployment two servers run for a moment, each with its own copy. The newer one signs the
// document "meta/server".
// Each save is accepted only if that signature is unchanged, so the older server can no longer save, and
// refuses to work on.
const me = crypto.randomUUID();
let signed,
  stale = false,
  lastError = null;
export const state = () => ({ stale, error: lastError });
const sign = (condition) => ({
  update: {
    name: `${home()}/${folder()}meta/server`,
    fields: packAll({ server: me, saved_at: new Date().toISOString() }),
  },
  ...(condition && { currentDocument: { updateTime: condition } }),
});
async function commit(writes) {
  const send = async () => {
    signed = (await call(`${home()}:commit`, { writes: [sign(signed), ...writes] })).writeResults[0].updateTime;
  };
  try {
    await send();
  } catch (e) {
    if (!['FAILED_PRECONDITION', 'NOT_FOUND'].includes(e.status)) throw e;
    // Perhaps our own last save arrived and only the answer was lost. Then the signature is still ours.
    const d = await call(`${home()}/${folder()}meta/server`);
    if (unpackAll(d.fields).server !== me) {
      stale = true;
      throw e;
    }
    signed = d.updateTime;
    await send();
  }
}

// ---- loading and saving ----
const tablesOf = async (db) =>
  (
    await db.query(
      `
        select relname as t
        from pg_class c
        join pg_namespace n on n.oid=c.relnamespace
        where c.relkind='r' and n.nspname='public' and relname <> 'unsaved'
        order by 1
      `,
    )
  ).rows.map((x) => x.t);
const LIMIT = 700_000; // a document can hold 1 MiB
const pieces = new Map(); // "materials/12" -> in how many pieces it is kept

/** Signs in as the one server and fills the empty tables. Returns false when Firestore is empty. */
export async function load(db) {
  signed = undefined;
  stale = false;
  pieces.clear();
  await commit([]);
  const tables = await tablesOf(db),
    docs = {};
  const queue = [...tables, 'pieces'];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let t; (t = queue.shift());) docs[t] = await readAll(t);
    }),
  );
  if (!docs.users.length) return false;
  const parts = new Map(docs.pieces.map(([key, d]) => [key, d.data]));
  await db.transaction(async (c) => {
    // no triggers and no order between the tables while loading
    await c.query("set local session_replication_role='replica'");
    for (const t of tables) {
      const rows = docs[t].flatMap(([key, d]) => {
        if (d.in_pieces) {
          pieces.set(`${t}/${key}`, d.in_pieces);
          d = JSON.parse(
            gunzipSync(
              Buffer.concat(Array.from({ length: d.in_pieces }, (_, i) => parts.get(`${t}~${key}~${i}`))),
            ).toString(),
          );
        }
        return TOGETHER[t] ? d.rows : [d];
      });
      docs[t] = null;
      const alike = Map.groupBy(rows, (r) => Object.keys(r).sort().join()); // a column added later keeps its default
      for (const list of alike.values())
        for (let i = 0; i < list.length; i += 500) {
          const cols = Object.keys(list[0])
            .map((k) => `"${k}"`)
            .join();
          await c.query(
            `insert into "${t}" (${cols}) select ${cols} from jsonb_populate_recordset(null::"${t}", $1::jsonb)`,
            [JSON.stringify(list.slice(i, i + 500))],
          );
        }
    }
    for (const { t, col } of (
      await c.query(
        `
          select table_name as t, column_name as col
          from information_schema.columns
          where table_schema='public' and column_default like 'nextval%' and table_name <> 'unsaved'
        `,
      )
    ).rows)
      await c.query(
        `
          select setval(
            pg_get_serial_sequence('"${t}"', '${col}'), greatest((select max("${col}") from "${t}"), 1),
              (select count(*) > 0 from "${t}")
          )
        `,
      );
  });
  return true;
}

/** From here on every change is noted. `all`: everything counts as changed, for the first save of new data. */
export async function watch(db, all) {
  await db.exec(
    `
      create sequence if not exists unsaved_seq; create table if not exists unsaved (
        tbl text, key text, n bigint not null default nextval('unsaved_seq'), primary key (tbl, key)
      );
    `,
  );
  for (const t of await tablesOf(db)) {
    const note = (row) =>
      `
        insert into unsaved (tbl, key)
        values ('${t}', ${keyOf(t, row)})
        on conflict (tbl, key) do update set n=nextval('unsaved_seq');
      `;
    await db.exec(`
      create
        or replace function note_${t}() returns trigger language plpgsql as $f$ begin if tg_op <> 'INSERT' then ${note('old')} end if; if tg_op <> 'DELETE' then ${note('new')} end if; return null; end $f$; create
        or replace trigger zz_note after insert or update
        or delete on "${t}" for each row execute function note_${t}(); ${
          all
            ? `
        insert into unsaved (tbl, key)
        select distinct '${t}', ${keyOf(t, 'x')}
        from "${t}" x
        on conflict do nothing;
      `
            : ''
        }
    `);
  }
}

let db,
  busy = null,
  again = false,
  timer;
export const use = (database) => {
  db = database;
};
async function saveSome() {
  // One transaction, so the documents of one save fit together.
  const { list, docs } = await db.transaction(async (c) => {
    const { rows } = await c.query('select tbl, key, n from unsaved order by n limit 300');
    const out = new Map();
    for (const [t, some] of Map.groupBy(rows, (r) => r.tbl)) {
      const got = (
        await c.query(
          `select ${keyOf(t, 'x')} as key, to_jsonb(x) as r from "${t}" x where ${keyOf(t, 'x')} = any($1)`,
          [some.map((s) => s.key)],
        )
      ).rows;
      const byKey = Map.groupBy(got, (g) => g.key);
      for (const { key } of some) {
        const found = byKey.get(key);
        out.set(`${t}/${key}`, found && (TOGETHER[t] ? { rows: found.map((f) => f.r) } : found[0].r));
      }
    }
    return { list: rows, docs: out };
  });
  if (!list.length) return false;
  let writes = [],
    size = 0;
  const add = async (w, n) => {
    if (size + n > 8_000_000 || writes.length > 400) {
      await commit(writes);
      writes = [];
      size = 0;
    }
    writes.push(w);
    size += n;
  };
  const name = (path) => `${home()}/${folder()}${path}`;
  for (const [path, doc] of docs) {
    const had = pieces.get(path) ?? 0,
      flat = path.replace('/', '~'),
      json = doc ? JSON.stringify(doc) : '';
    let n = 0;
    if (Buffer.byteLength(json) > LIMIT) {
      const small = gzipSync(json);
      for (; n * LIMIT < small.length; n += 1)
        await add(
          {
            update: {
              name: name(`pieces/${flat}~${n}`),
              fields: { data: { bytesValue: small.subarray(n * LIMIT, (n + 1) * LIMIT).toString('base64') } },
            },
          },
          LIMIT * 1.4,
        );
    }
    for (let i = n; i < had; i += 1) await add({ delete: name(`pieces/${flat}~${i}`) }, 200);
    await add(
      doc ? { update: { name: name(path), fields: packAll(n ? { in_pieces: n } : doc) } } : { delete: name(path) },
      n ? 200 : json.length * 2,
    );
    if (n) pieces.set(path, n);
    else pieces.delete(path);
  }
  await commit(writes);
  // Changed again meanwhile? Then the number is higher by now, and it stays on the list.
  await db.query(
    `
      delete from unsaved u
      using unnest($1::text[], $2::text[], $3::bigint[]) as s(t, k, n)
      where u.tbl=s.t and u.key=s.k and u.n=s.n
    `,
    [list.map((x) => x.tbl), list.map((x) => x.key), list.map((x) => String(x.n))],
  );
  return true;
}
/** Saves everything that changed until now. */
export function save() {
  if (!db || stale) return Promise.resolve();
  if (busy) {
    again = true;
    return busy;
  }
  clearTimeout(timer);
  timer = null;
  busy = (async () => {
    try {
      do {
        again = false;
        while (await saveSome());
      } while (again);
      lastError = null;
    } catch (e) {
      lastError = e.message;
      console.error('not saved yet:', e.message);
      if (!stale) {
        timer = setTimeout(() => {
          timer = null;
          save();
        }, 5000);
        timer.unref();
      }
    } finally {
      busy = null;
    }
  })();
  return busy;
}
/** After any statement that may have changed something. */
export const later = () => {
  if (db && !timer && !stale) {
    timer = setTimeout(() => {
      timer = null;
      save();
    }, 250);
    timer.unref();
  }
};
export async function stop() {
  await save();
  clearTimeout(timer);
  timer = db = null;
}
