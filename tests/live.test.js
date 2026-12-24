import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

let t, student, rahul, sneha, teacher, admin, os, db, arvind;
const put = async (who, aid, pick) => {
  const paper = (await who.get(`/attempts/${aid}`)).data;
  for (const q of paper.questions) {
    const { correct } = await t.one('select correct from questions where id=$1', [q.id]);
    await who.put(`/attempts/${aid}/answers/${q.id}`, { chosen: pick(correct, q), flagged: false });
  }
};
const state = (code) =>
  t.one("select s.* from assessment_state s join courses c on c.id=s.course_id where c.code=$1 and s.phase='open'", [
    code,
  ]);
before(async () => {
  t = await boot();
  [student, rahul, sneha, teacher, admin] = [
    await t.as('student'),
    await t.as('rahul'),
    await t.as('sneha'),
    await t.as('instructor'),
    await t.as('admin'),
  ];
  arvind = await t.as('arvind');
  [os, db] = [await state('DS302'), await state('DS301')];
});
after(() => t.stop());
const sit = async (who, a, pick) => {
  const aid = (await who.post(`/assessments/${a.id}/start`)).data.attempt_id;
  await put(who, aid, pick);
  assert.equal((await who.post(`/attempts/${aid}/submit`)).status, 200);
  return aid;
};

test('a test can allow several attempts, and the best one counts', async () => {
  assert.equal(os.max_attempts, 3);
  const good = await sit(student, os, (c) => c),
    bad = await sit(student, os, (c) => (c + 1) % 4);
  assert.notEqual(good, bad);
  assert.deepEqual(
    (
      await t.many('select id, counts, attempt_no from attempts where assessment_id=$1 and student_id=$2 order by id', [
        os.id,
        student.me.id,
      ])
    ).map((x) => [x.id, x.counts, x.attempt_no]),
    [
      [good, true, 1],
      [bad, false, 2],
    ],
  );
  const row = (await arvind.get(`/assessments/${os.id}/results`)).data.attempts.filter(
    (x) => x.student_id === student.me.id,
  );
  assert.equal(row.length, 1);
  assert.equal(row[0].pct, 100);
  assert.equal(row[0].sat, 2);
  const again = await Promise.all([1, 2, 3].map(() => student.post(`/assessments/${os.id}/start`)));
  assert.equal(new Set(again.map((x) => x.data.attempt_id)).size, 1, 'three clicks open one paper');
  await student.post(`/attempts/${again[0].data.attempt_id}/submit`);
  const fourth = await student.post(`/assessments/${os.id}/start`);
  assert.equal(fourth.status, 409);
  assert.match(fourth.data.error, /all 3 attempts/);
  const mine = (await student.get('/me/tests')).data.find((x) => x.id === os.id);
  assert.equal(mine.used, 3);
  assert.equal(mine.tries_left, 0);
  assert.equal(mine.attempt_id, good);
  assert.equal(mine.pct, null, 'no score before release');
  assert.doesNotMatch((await student.get(`/attempts/${good}/result`)).raw, /"pct":\d/);
});
test('an instructor can give one student another attempt, others cannot use it', async () => {
  await sit(rahul, db, (c) => (c + 1) % 4);
  assert.equal((await rahul.post(`/assessments/${db.id}/start`)).status, 409);
  assert.equal((await rahul.post(`/assessments/${db.id}/students/${rahul.me.id}/another`)).status, 403);
  assert.equal(
    (await arvind.post(`/assessments/${db.id}/students/${rahul.me.id}/another`)).status,
    404,
    'not his course',
  );
  assert.equal((await teacher.post(`/assessments/${db.id}/students/${rahul.me.id}/another`)).status, 200);
  assert.equal((await rahul.post(`/assessments/${db.id}/start`)).status, 201);
  await sit(sneha, db, (c) => (c + 1) % 4);
  assert.equal((await sneha.post(`/assessments/${db.id}/start`)).status, 409);
  assert.equal((await teacher.post(`/assessments/${db.id}/attempts`, { max_attempts: 1 })).status, 400);
});
test('signs of cheating are collected, and only a person decides', async () => {
  const rows = (await teacher.get(`/assessments/${db.id}/results`)).data.attempts;
  const a = rows.find((x) => x.student_id === sneha.me.id);
  assert.ok(
    a.signs.some((s) => /Same 4 wrong answers as Rahul/.test(s)),
    a.signs.join(),
  );
  assert.equal(a.level, 2);
  assert.equal(a.voided, false);
  assert.equal((await sneha.post(`/papers/${a.attempt_id}/review`, { decision: 'cleared' })).status, 403);
  assert.equal(
    (await teacher.post(`/papers/${a.attempt_id}/review`, { decision: 'cancelled' })).status,
    400,
    'needs a reason',
  );
  assert.equal(
    (
      await teacher.post(`/papers/${a.attempt_id}/review`, {
        decision: 'cancelled',
        note: 'Same answers as a neighbour',
      })
    ).status,
    200,
  );
  const seen = (await sneha.get(`/attempts/${a.attempt_id}/result`)).data;
  assert.equal(seen.voided, true);
  assert.equal(seen.review_note, 'Same answers as a neighbour');
  assert.equal(seen.pct, undefined);
  assert.equal(
    (
      await t.one('select count(*)::int as n from topic_scores where assessment_id=$1 and student_id=$2', [
        db.id,
        sneha.me.id,
      ])
    ).n,
    0,
    'a cancelled paper is in no statistic',
  );
  assert.ok((await sneha.get('/me/notifications')).data.list.some((n) => n.kind === 'flag'));
  assert.equal((await teacher.post(`/papers/${a.attempt_id}/review`, { decision: 'none' })).status, 200);
  assert.equal((await t.one('select counts from attempts where id=$1', [a.attempt_id])).counts, true);
});
test('the test page reports leaving, copying and a second browser', async () => {
  const {
    data: { attempt_id: id },
  } = await rahul.post(`/assessments/${db.id}/start`);
  assert.equal((await rahul.post(`/attempts/${id}/events`, { kind: 'left' })).status, 200);
  await rahul.post(`/attempts/${id}/events`, { kind: 'left', seconds: 75 });
  await rahul.post(`/attempts/${id}/events`, { kind: 'copy' });
  assert.equal(
    (await rahul.post(`/attempts/${id}/events`, { kind: 'device' })).status,
    400,
    'only the server may say this',
  );
  await sneha.post(`/attempts/${id}/events`, { kind: 'left' }); // somebody else's paper: ignored
  assert.equal((await t.one('select focus_losses from attempts where id=$1', [id])).focus_losses, 1);
  const live = (await teacher.get(`/assessments/${db.id}/live`)).data.people.filter((p) => p.id === rahul.me.id);
  assert.equal(live.length, 1);
  assert.equal(live[0].attempt_id, id);
  assert.deepEqual(live[0].events.map((e) => e.kind).sort(), ['copy', 'left']);
});
test('course progress grows with reading, and only for the reader', async () => {
  const of = async () => (await student.get('/courses')).data.find((c) => c.code === 'DS301').progress;
  const m = await t.one(
    `
      select m.id
      from materials m
      join courses c on c.id=m.course_id
      where c.code='DS301'
        and not exists (select 1 from material_views v where v.material_id=m.id and v.student_id=$1)
      limit 1
    `,
    [student.me.id],
  );
  const start = await of();
  assert.equal((await student.put(`/materials/${m.id}/progress`, { pct: 50 })).status, 409);
  await student.get(`/materials/${m.id}`);
  assert.equal(await of(), start, 'opening alone is not reading');
  assert.equal((await student.put(`/materials/${m.id}/progress`, { pct: 100 })).data.pct, 100);
  assert.equal((await student.put(`/materials/${m.id}/progress`, { pct: 20 })).data.pct, 100, 'never goes back');
  assert.ok((await of()) > start);
  assert.ok((await of()) <= 100);
  assert.equal((await teacher.put(`/materials/${m.id}/progress`, { pct: 20 })).status, 403);
});
test("reports by test and by student keep to the instructor's own courses", async () => {
  const all = (await admin.get('/reports/tests')).data,
    his = (await arvind.get('/reports/tests')).data;
  assert.ok(all.length > his.length);
  assert.deepEqual([...new Set(his.map((x) => x.code))], ['DS302']);
  const unit = all.find(
    (x) => x.title === 'Database Systems: Unit Test 1' && x.code === 'DS301' && x.sections === 'Alpha, Beta',
  );
  const check = await t.one(
    `
      select round(avg(pct)::numeric,1)::float8 as a, max(pct) as h, count(*)::int as n
      from attempts
      where assessment_id=$1 and counts
    `,
    [unit.id],
  );
  assert.deepEqual([unit.average, unit.highest, unit.sat], [check.a, check.h, check.n]);
  assert.match((await arvind.get('/reports/tests?format=csv')).raw, /Pass rate/);
  assert.equal((await student.get('/reports/tests')).status, 403);
  assert.equal((await student.get('/reports/students')).status, 403);
  const me = (await admin.get('/reports/students')).data.find((x) => x.id === student.me.id);
  assert.equal(me.streak, (await student.get('/me/dashboard')).data.study.streak);
  assert.equal(me.fortnight.length, 14);
  assert.match((await teacher.get(`/assessments/${unit.id}/results?format=csv`)).raw, /Minutes used/);
  assert.equal((await arvind.get(`/assessments/${unit.id}/results?format=csv`)).status, 404);
});
test('the activity log is for admins, and the public demo admin sees demo people only', async () => {
  assert.equal((await teacher.get('/admin/activity')).status, 403);
  await t.many(
    "insert into users (name,email,role) values ('Real Person','real@college.example','student') returning id",
  );
  await t.many(
    `
      insert into activity (user_id, action, detail)
      select id, 'attempt.submit', 'secret thing'
      from users
      where email='real@college.example'
      returning id
    `,
  );
  assert.doesNotMatch((await admin.get('/admin/activity')).raw, /Real Person|secret thing/);
  const papers = (await admin.get('/admin/activity?area=tests&role=student')).data.list;
  assert.ok(
    papers.length && papers.every((a) => a.role === 'student' && /^(attempt|assessment|paper)\./.test(a.action)),
  );
  const o = (await admin.get('/admin/overview')).data;
  assert.equal(o.days.length, 14);
  assert.ok(o.health.length && o.today.active > 0);
});
test('a released result reaches the student at once, without a refresh and without any mark in the message', async () => {
  const base = t.base,
    listen = async (who) => {
      const stop = new AbortController();
      const r = await fetch(`${base}/live`, { headers: { cookie: who.cookie() }, signal: stop.signal });
      let text = '';
      (async () => {
        try {
          for await (const c of r.body) text += Buffer.from(c);
        } catch {
          /* closed below */
        }
      })();
      return { r, read: () => text, stop: () => stop.abort() };
    };
  assert.equal((await fetch(`${base}/live`)).status, 401);
  const a = await listen(student),
    b = await listen(arvind);
  assert.match(a.r.headers.get('content-type'), /event-stream/);
  await teacher.post(`/assessments/${db.id}/close`);
  await teacher.post(`/assessments/${db.id}/release`);
  for (let i = 0; i < 40 && !/"kind":"result"/.test(a.read()); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(a.read(), /"kind":"result","title":"Database Systems: Revision Test"/);
  assert.doesNotMatch(a.read(), /pct|score/);
  assert.doesNotMatch(b.read(), /Database Systems/, 'an instructor of another course hears nothing');
  a.stop();
  b.stop();
});
