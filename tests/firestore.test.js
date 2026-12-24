import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// The whole way of the data with a small stand-in for Firestore and Firebase Authentication: started empty,
// filled, changed, stopped, started again. The stand-in keeps the rules that matter here: sizes, and conditions
// on a save.
const docs = new Map(),
  accounts = new Map();
let fake,
  db,
  store,
  down = false,
  commits = 0;
const time = () =>
  `${new Date().toISOString().slice(0, -1)}${String(process.hrtime.bigint() % 1_000_000n).padStart(6, '0')}Z`;
const answer = (req, raw) => {
  const body = raw && JSON.parse(raw),
    url = new URL(req.url, 'http://x');
  const say = (status, data) => [status, data];
  if (url.pathname.includes('/accounts:')) {
    const action = url.pathname.split(':').pop(),
      a = accounts.get(body.email);
    if (action === 'signUp') {
      if (a) return say(400, { error: { message: 'EMAIL_EXISTS' } });
      accounts.set(body.email, { password: body.password, uid: `uid-${accounts.size}` });
      return say(200, { idToken: `t:${body.email}`, localId: accounts.get(body.email).uid });
    }
    if (action === 'signInWithPassword')
      return a?.password === body.password
        ? say(200, { idToken: `t:${body.email}` })
        : say(400, { error: { message: 'INVALID_LOGIN_CREDENTIALS' } });
    if (action === 'lookup') {
      const e = body.idToken.slice(2);
      return say(200, { users: [{ localId: accounts.get(e).uid, email: e, emailVerified: false }] });
    }
    if (action === 'update') {
      accounts.get(body.idToken.slice(2)).password = body.password;
      return say(200, {});
    }
    return say(200, {});
  }
  if (down) return say(500, { error: { status: 'INTERNAL' } });
  if (req.headers.authorization !== 'Bearer t:server@x.example')
    return say(403, { error: { status: 'PERMISSION_DENIED' } });
  if (url.pathname.endsWith(':commit')) {
    commits += 1;
    assert.ok(body.writes.length <= 500);
    assert.ok(raw.length < 10_485_760);
    for (const w of body.writes)
      if (w.currentDocument && docs.get(w.update.name)?.updateTime !== w.currentDocument.updateTime)
        return say(400, { error: { status: 'FAILED_PRECONDITION' } });
    return say(200, {
      writeResults: body.writes.map((w) => {
        if (w.delete) {
          docs.delete(w.delete);
          return {};
        }
        assert.ok(JSON.stringify(w.update.fields).length < 2_000_000, `${w.update.name} is too large`);
        const updateTime = time();
        docs.set(w.update.name, { ...w.update, updateTime });
        return { updateTime };
      }),
    });
  }
  const path = decodeURIComponent(url.pathname.slice(4));
  if (docs.has(path)) return say(200, docs.get(path));
  // Sorted by name, like the real one: 10 comes before 2.
  const all = [...docs.values()]
      .filter((d) => d.name.startsWith(`${path}/`))
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
    from = Number(url.searchParams.get('pageToken') ?? 0),
    to = from + 300;
  return say(200, { documents: all.slice(from, to), ...(to < all.length && { nextPageToken: String(to) }) });
};
const stands = (name) => [...docs.keys()].filter((k) => k.includes(`/documents/${name}/`)).length;
const everything = async () => {
  const out = {};
  for (const { t } of await db.many(
    `
      select relname as t
      from pg_class
      where relkind='r' and relnamespace='public'::regnamespace and relname <> 'unsaved'
      order by 1
    `,
  ))
    out[t] = await db.one(
      `select count(*)::int as n, md5(string_agg(md5(x::text), '' order by md5(x::text))) as sum from "${t}" x`,
    );
  return out;
};
before(async () => {
  fake = await new Promise((r) => {
    const s = http
      .createServer(async (req, res) => {
        let raw = '';
        for await (const c of req) raw += c;
        const [status, data] = answer(req, raw);
        res.statusCode = status;
        res.end(JSON.stringify(data));
      })
      .listen(0, () => r(s));
  });
  Object.assign(process.env, {
    FIRESTORE: 'on',
    FIREBASE_PROJECT_ID: 'x',
    FIREBASE_API_KEY: 'k',
    FIREBASE_SERVER_EMAIL: 'server@x.example',
    FIREBASE_SERVER_PASSWORD: 'secret-1',
    FIRESTORE_TEST_URL: `http://localhost:${fake.address().port}`,
    FIREBASE_AUTH_EMULATOR_HOST: `localhost:${fake.address().port}`,
  });
  db = await import('../server/db.js');
  store = await import('../server/store.js');
  await db.init();
});
after(async () => {
  down = false;
  await db.close();
  fake.closeAllConnections();
  fake.close();
});

test('the first start saves everything, and a new start brings back exactly the same', async () => {
  assert.equal(stands('users'), 72);
  assert.ok(docs.size < 2500, `${docs.size} documents`);
  const was = await everything();
  await db.close();
  await db.init();
  assert.deepEqual(await everything(), was);
  assert.ok(
    (await db.one("insert into activity (action, detail) values ('x','') returning id")).id > 1,
    'numbering goes on',
  );
});
test('changes, deletions, files and a rolled back change', async () => {
  const a = await db.one(
    `
      update users
      set name='Änne "Q" 😀', recovery_codes='{a,b}'
      where email='rahul@marksense.test'
      returning id
    `,
  );
  const file = Buffer.alloc(3_000_000, 0);
  for (let i = 0; i < file.length; i += 1) file[i] = ((i * 7919) % 251) ^ (i >> 9);
  const m = await db.one(
    `
      insert into materials (course_id, title, kind, file_name, mime, file_data)
      select id, 'Big', 'file', 'a.pdf', 'application/pdf', $1
      from courses
      limit 1
      returning id
    `,
    [file],
  );
  const gone = await db.one('delete from announcements where id=(select max(id) from announcements) returning id');
  await db
    .tx(async (c) => {
      await c.query("update courses set title='never'");
      throw new Error('stop');
    })
    .catch(() => {});
  await db.tx((c) => c.query("update attempts set layout='[[1,2],[3]]' where id=(select min(id) from attempts)"));
  await store.save();
  const n = commits;
  await store.save();
  assert.equal(commits, n, 'nothing changed, nothing sent');
  const was = await everything();
  await db.close();
  await db.init();
  assert.deepEqual(await everything(), was);
  assert.equal((await db.one('select name from users where id=$1', [a.id])).name, 'Änne "Q" \u{1F600}');
  assert.ok(file.equals(Buffer.from((await db.one('select file_data from materials where id=$1', [m.id])).file_data)));
  assert.equal(await db.one('select 1 from announcements where id=$1', [gone.id]), undefined);
  assert.ok(stands('pieces') > 0);
  await db.one('delete from materials where id=$1 returning id', [m.id]);
  await store.save();
  assert.equal(stands('pieces'), 0);
});
test('Firestore away for a while: the change is kept and saved later', async () => {
  down = true;
  await db.one("update courses set title='Later' where id=(select min(id) from courses) returning id");
  await store.save();
  assert.ok(store.state().error);
  down = false;
  await store.save();
  assert.equal(store.state().error, null);
  assert.ok([...docs.values()].some((d) => d.fields.title?.stringValue === 'Later'));
});
test('a chosen password lives with Firebase, and signing in works with it', async () => {
  const { default: app } = await import('../server/app.js'),
    crypto = await import('node:crypto');
  const s = await new Promise((r) => {
      const x = app.listen(0, () => r(x));
    }),
    base = `http://localhost:${s.address().port}/api`;
  const post = async (p, b) => {
    const r = await fetch(base + p, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b),
    });
    return [r.status, await r.json()];
  };
  await db.one(
    `
      insert into users (name, email, role, reset_hash, reset_until)
      values ('Mia','mia@example.com','student',$1, now() + interval '1 day')
      returning id
    `,
    [crypto.createHash('sha256').update('a-token-long-enough-1').digest('hex')],
  );
  assert.equal(
    (await post('/auth/set-password', { token: 'a-token-long-enough-1', password: 'my own secret', consent: true }))[0],
    200,
  );
  assert.equal(accounts.get('mia@example.com').password, 'my own secret');
  const [doc] = [...docs.values()].filter((d) => d.fields.email?.stringValue === 'mia@example.com');
  assert.equal(doc.fields.password_hash.nullValue, null);
  assert.ok(doc.fields.firebase_uid.stringValue, 'saved before the answer');
  assert.equal((await post('/auth/login', { email: 'mia@example.com', password: 'my own secret' }))[0], 200);
  assert.equal((await post('/auth/login', { email: 'mia@example.com', password: 'wrong' }))[0], 401);
  assert.equal((await (await fetch(`${base}/health`)).json()).data, 'firestore');
  s.closeAllConnections();
  s.close();
});
test('the admin made in the Firebase console: old password gone, linked once, a later reset survives a restart', async () => {
  const serve = async () => {
    const { default: app } = await import('../server/app.js');
    const s = await new Promise((r) => {
      const x = app.listen(0, () => r(x));
    });
    return {
      post: async (p, b) => {
        const r = await fetch(`http://localhost:${s.address().port}/api${p}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(b),
        });
        return [r.status, await r.json()];
      },
      stop: () => {
        s.closeAllConnections();
        s.close();
      },
    };
  };
  const email = 'boss@invented.example',
    s = await serve(),
    login = (password, consent) => s.post('/auth/login', { email, password, consent });
  try {
    Object.assign(process.env, { ADMIN_EMAIL: email, ADMIN_PASSWORD: 'random old one' });
    await db.close();
    await db.init();
    assert.equal((await login('random old one'))[0], 200);
    accounts.set(email, { password: 'chosen in console', uid: 'uid-boss' });
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_FIREBASE_UID = 'uid-boss';
    const before = await db.one('select id, token_version from users where email=$1', [email]);
    await db.close();
    await db.init();
    const u = await db.one('select * from users where email=$1', [email]);
    assert.equal(u.id, before.id);
    assert.equal(u.password_hash, null);
    assert.ok(u.token_version > before.token_version, 'old sessions end');
    assert.equal((await login('random old one'))[0], 401);
    assert.deepEqual(
      [
        (await login('chosen in console'))[1].need,
        (await login('chosen in console', true))[0],
        (await login('chosen in console'))[0],
      ],
      ['consent', 200, 200],
    );
    const mails = accounts.size;
    await s.post('/auth/forgot', { email });
    assert.equal(accounts.size, mails);
    await db.one("update users set password_hash='kept', firebase_uid=null where id=$1 returning id", [u.id]);
    await db.close();
    await db.init();
    assert.equal((await db.one('select password_hash from users where id=$1', [u.id])).password_hash, 'kept');
  } finally {
    s.stop();
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_FIREBASE_UID;
  }
});
test('taking the sample college out keeps real people and their courses', async () => {
  const one = (sql, p) => db.one(sql, p),
    boss = await one(
      "insert into users (name, email, role) values ('Real Admin','real@example.com','admin') returning id",
    );
  const dep = await one("insert into departments (school, code, name) values ('Science','PHY','Physics') returning id"),
    stays = await one("select id from departments where code='IT'");
  const mia = await one("update users set department_id=$1 where email='mia@example.com' returning id", [stays.id]);
  const own = await one(
    `
      insert into courses (code, title, department_id, instructor_id)
      values ('PHY1','Optics',$1,(select id from users where email='instructor@marksense.test'))
      returning id
    `,
    [dep.id],
  );
  await db.many('insert into enrollments (course_id, student_id) select id, $1 from courses returning course_id', [
    mia.id,
  ]);
  await one("insert into activity (user_id, action, detail) values ($1,'x','kept') returning id", [boss.id]);
  // A real instructor was given one section of a sample course and has set work there.
  const ria = await one(
    `
      insert into users (name, email, role, department_id)
      select 'Ria','ria@example.com','instructor', id
      from departments
      where code='DS'
      returning id
    `,
  );
  const net = await one("select id from courses where code='DS320'"),
    alpha = await one(
      `
        select s.id
        from sections s
        join departments d on d.id=s.department_id
        where d.code='DS' and s.name='Alpha' and s.year=3
      `,
    );
  const seat = await one(
    "insert into batches (course_id, name, section_id, instructor_id) values ($1,'Alpha',$2,$3) returning id",
    [net.id, alpha.id, ria.id],
  );
  await db.many(
    `
      insert into enrollments (course_id, student_id, batch_id)
      select $1, id, $2
      from users
      where demo and section_id=$3
      on conflict do nothing
      returning course_id
    `,
    [net.id, seat.id, alpha.id],
  );
  await one(
    `
      insert into assignments (course_id, title, body, max_marks, due_at, created_by)
      values ($1,'Kept work','Do it.',10,now() + interval '1 day',$2)
      returning id
    `,
    [net.id, ria.id],
  );
  // The admin handed two sections of a sample course, tests and classes included, from the sample teacher to
  // the real one, and added a section.
  const os = await one("select id from courses where code='DS302'");
  assert.equal(
    (
      await db.many(
        `
          update batches b
          set instructor_id=$2
          from sections s
          where s.id=b.section_id and s.name in ('Alpha','Beta') and b.course_id=$1
          returning b.id
        `,
        [os.id, ria.id],
      )
    ).length,
    2,
  );
  await one(
    `
      insert into sections (department_id, name, year)
      select id, 'ALPHA', 1
      from departments
      where code='DS'
      returning id
    `,
  );
  // The real admin made one question for another sample course, which nobody real teaches.
  const py = await one(
    `
      select k.id, t.id as topic
      from courses k
      join topics t on t.course_id=k.id and t.name='Data Types'
      where k.code='DS210'
    `,
  );
  const mine = await one(
    `
      insert into questions (course_id, topic_id, text, options, correct, difficulty, created_by)
      values ($1,$2,'My own question?','["a","b","c","d"]',1,'easy',$3)
      returning id
    `,
    [py.id, py.topic, boss.id],
  );
  process.env.SEED_DEMO = 'remove';
  try {
    await db.close();
    await db.init();
    assert.deepEqual(
      {
        ...(await one(
          `
            select (select count(*)::int from users where demo) as demo,
              (select array_agg(code order by code) from courses) as courses,
              (select array_agg(code order by code) from departments) as departments,
              (select count(*)::int from attempts) as attempts,
              (select count(*)::int from questions) as questions,
              (select count(*)::int from enrollments) as seats,
              (select count(*)::int from activity where detail='kept') as log
          `,
        )),
      },
      {
        demo: 0,
        courses: ['DS210', 'DS302', 'DS320', 'PHY1'],
        departments: ['DS', 'IT', 'PHY'],
        attempts: 0,
        questions: 1,
        seats: 4,
        log: 1,
      },
    );
    assert.equal((await one('select instructor_id from courses where id=$1', [own.id])).instructor_id, null);
    assert.deepEqual(
      await one(
        `
          select b.instructor_id, k.description,
            (select count(*)::int from assignments where course_id=k.id) as work,
            (
              select string_agg(n::text, ',' order by n)
              from (select count(*) as n from sections group by department_id) x
            ) as sections
          from batches b
          join courses k on k.id=b.course_id
          where k.id=$1
        `,
        [net.id],
      ),
      { instructor_id: ria.id, description: '', work: 1, sections: '20,20,21' },
    );
    assert.deepEqual(
      await one(
        `
          select (
            select string_agg(name, ',' order by name) from batches where course_id=$1 and instructor_id=$2
          ) as hers,
            (select count(*)::int from batches where course_id=$1) as sections,
            (select count(*)::int from assessments where course_id=$1) as papers,
            (select count(*)::int from questions where course_id=$1) as questions
        `,
        [os.id, ria.id],
      ),
      { hers: 'Alpha,Beta', sections: 2, papers: 0, questions: 0 },
    );
    assert.ok(docs.size < 120, `${docs.size} documents left`);
    assert.ok(
      ![...docs.values()].some((d) => JSON.stringify(d.fields).includes('@marksense.test')),
      'nothing left in Firestore',
    );
    assert.deepEqual(
      await one(
        `
          select (select array_agg(id) from questions) as questions,
            (select array_agg(name) from topics where course_id=$1) as topics,
            (select count(*)::int from materials) as notes, (select count(*)::int from assessments) as papers,
            (select count(*)::int from batches where course_id=$1) as sections,
            (select count(*)::int from assignments) as work,
            (
              select count(*)::int from announcements
            ) + (select count(*)::int
            from polls) + (select count(*)::int
            from doubts) + (select count(*)::int
            from class_sessions) as other
        `,
        [py.id],
      ),
      { questions: [mine.id], topics: ['Data Types'], notes: 0, papers: 0, sections: 0, work: 1, other: 0 },
    );
    const later = await one(
      "insert into courses (code, title) values ('DS301','Added later, no teacher yet') returning id",
    );
    await store.save();
    const was = await everything();
    await db.close();
    await db.init();
    assert.ok(await one('select 1 as x from courses where id=$1', [later.id]), 'a later start removes nothing');
    assert.deepEqual(await everything(), was);
  } finally {
    delete process.env.SEED_DEMO;
  }
});
test('an older server stops working as soon as a newer one has started', async () => {
  const name = [...docs.keys()].find((k) => k.endsWith('/meta/server')),
    d = docs.get(name);
  docs.set(name, { ...d, updateTime: time(), fields: { ...d.fields, server: { stringValue: 'another' } } });
  await db.one("update courses set title='Too late' where id=(select min(id) from courses) returning id");
  await store.save();
  assert.equal(store.state().stale, true);
  assert.ok(![...docs.values()].some((x) => x.fields.title?.stringValue === 'Too late'));
});
