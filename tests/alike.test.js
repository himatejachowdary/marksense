import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot } from './helpers.js';
import { compareTexts } from '../server/likeness.js';
import { pdf } from './pdf.js';

// Written work that two students handed in with the same content, and the AI key on the System page.
let t, admin, hod, teacher, sanjay, arvind, student, divya, keerthi, course, batches, work;
const LONG =
  'A table is in third normal form when every column depends on the key, on the whole key, and on nothing but the key. In the library example the name of the author depends on the book and not on the loan, so it moves to a table of its own, and the loan keeps only the number of the book and the number of the member.';
const OWN =
  'I split members from loans first, because one member borrows many books. Then I looked for facts that were stored twice. The publisher address appeared next to each book, so I gave publishers their own table and pointed to it. After that no fact had to be changed in two places.';
before(async () => {
  t = await boot();
  [admin, hod, teacher, sanjay, arvind, student, divya, keerthi] = await Promise.all(
    ['admin', 'hod.ds', 'instructor', 'sanjay', 'arvind', 'student', 'divya', 'keerthi'].map((x) => t.as(x)),
  );
  course = await t.one("select id from courses where code='DS301'");
  batches = await t.many('select id, name from batches where course_id=$1 order by name', [course.id]);
  await admin.post(`/courses/${course.id}/assignments`, {
    title: 'Explain third normal form',
    due_at: new Date(Date.now() + 864e5).toISOString(),
    batch_ids: batches.map((b) => b.id),
    questions: [
      {
        text: 'Explain third normal form with an example from a library with books, members and loans.',
        marks: 10,
        guide: '',
      },
    ],
  });
  work = Object.fromEntries(
    (
      await t.many(
        `
          select a.id, b.name
          from assignments a
          join batches b on b.id=a.batch_id
          where a.title='Explain third normal form'
        `,
      )
    ).map((x) => [x.name, x.id]),
  );
});
after(() => t.stop());
const hand = (who, section, answer, x = {}) => {
  const f = new FormData();
  f.set('answers', JSON.stringify([answer]));
  for (const [k, v] of Object.entries(x)) f.set(k, ...[v].flat());
  return who.post(`/assignments/${work[section]}/submit`, f);
};
const found = async (who) =>
  (await who.get('/checks')).data.work.filter((m) => m.title === 'Explain third normal form');

test('likeness: copies are found when moved around or added to, honest texts are not', () => {
  const [a, b] = [LONG.slice(0, 118), LONG.slice(119)];
  assert.equal(compareTexts(LONG, LONG), 100);
  assert.ok(compareTexts(LONG, `${b} ${a}`) >= 90, 'other order');
  assert.ok(compareTexts(LONG, `${OWN} ${LONG} ${OWN}`) >= 95, 'more text around it');
  assert.ok(compareTexts(LONG, LONG.toUpperCase().replaceAll(',', '\n')) >= 95, 'other punctuation');
  assert.ok(
    compareTexts(LONG, LONG.replace('author', 'writer').replace('member', 'reader')) >= 70,
    'two words changed',
  );
  assert.equal(compareTexts(LONG, OWN), 0);
  assert.equal(
    compareTexts('It is the primary key.', 'It is the primary key.'),
    0,
    'a short right answer proves nothing',
  );
  assert.equal(compareTexts(`${LONG} yes`, `${LONG} no`, LONG), 0, 'words of the question do not count');
});
test('the teacher, the head and the main admin hear about it at once; other teachers and students do not', async () => {
  const ears = [];
  for (const who of [teacher, hod, admin, arvind, divya]) {
    const stop = new AbortController(),
      r = await fetch(`${t.base}/live`, { headers: { cookie: who.cookie() }, signal: stop.signal }),
      e = { text: '', stop: () => stop.abort() };
    (async () => {
      try {
        for await (const c of r.body) e.text += Buffer.from(c);
      } catch {
        /* closed */
      }
    })();
    ears.push(e);
  }
  assert.equal((await hand(student, 'Alpha', LONG)).status, 201);
  assert.deepEqual(await found(teacher), []);
  const copy = await hand(divya, 'Alpha', `Here is my answer. ${LONG}`);
  assert.equal(copy.status, 201);
  assert.doesNotMatch(copy.raw, /alike|copied/i, 'the student is not told');
  for (
    let i = 0;
    i < 60 && !ears.slice(0, 3).every((e) => /handed in the same answers as Ishaan Verma/.test(e.text));
    i++
  )
    await new Promise((r) => setTimeout(r, 25));
  for (const e of ears.slice(0, 3))
    assert.match(e.text, /Divya Krishnan handed in the same answers as Ishaan Verma, \d+% alike/);
  for (const e of ears.slice(3)) assert.doesNotMatch(e.text, /the same answers/);
  for (const e of ears) e.stop();
  for (const who of [teacher, hod, admin]) {
    assert.equal((await found(who)).length, 1);
    assert.ok(
      (await who.get('/me/notifications')).data.list.some(
        (n) => n.kind === 'flag' && /same answers/.test(n.text) && n.to.startsWith('/checks?match='),
      ),
    );
  }
  assert.deepEqual(await found(arvind), []);
  assert.equal((await student.get('/checks')).status, 403);
  assert.equal((await teacher.get(`/assignments/${work.Alpha}`)).data.matches.length, 1);
  assert.ok(!('matches' in (await student.get(`/assignments/${work.Alpha}`)).data));
});
test('side by side: the same words are marked, and the decision stays with a person', async () => {
  const [m] = await found(teacher),
    both = (await teacher.get(`/work-matches/${m.id}`)).data,
    words = (s) =>
      s.parts[0].pieces
        .filter((p) => p.same)
        .map((p) => p.t)
        .join(' ');
  assert.match(words(both.a), /third normal form when every column/);
  assert.ok(both.b.parts[0].pieces.some((p) => !p.same && /Here is my answer/.test(p.t)));
  assert.equal((await arvind.get(`/work-matches/${m.id}`)).status, 404);
  assert.equal((await student.get(`/work-matches/${m.id}`)).status, 403);
  assert.equal(
    (await teacher.post(`/work-matches/${m.id}/decide`, { decision: 'copied', note: 'Both agreed.' })).status,
    200,
  );
  assert.deepEqual(
    (await found(hod)).map((x) => [x.decision, x.note, x.decided_by]),
    [['copied', 'Both agreed.', 'Meera Nair']],
  );
  assert.ok(
    !(await teacher.get('/me/notifications')).data.list.some((n) => n.to === `/checks?match=${m.id}`),
    'decided, so no longer waiting',
  );
});
test('another section with the same work is compared too, but its text stays private', async () => {
  assert.equal((await hand(keerthi, 'Gamma', LONG)).status, 201);
  const m = (await found(sanjay)).find((x) => x.a.roll_no === '24DS101' || x.b.roll_no === '24DS101'),
    both = (await sanjay.get(`/work-matches/${m.id}`)).data;
  const [mine, theirs] = both.a.mine ? [both.a, both.b] : [both.b, both.a];
  assert.equal(mine.name, 'Keerthi Varma');
  assert.equal(theirs.section, 'Alpha');
  assert.equal(theirs.parts, null);
  assert.ok(mine.parts[0].pieces.some((p) => p.same));
});
test('a new version is judged afresh; the same file and the same link count as well', async () => {
  await hand(divya, 'Alpha', OWN);
  const names = (await found(teacher)).flatMap((m) => [m.a.name, m.b.name]);
  assert.ok(!names.includes('Divya Krishnan'));
  const file = pdf('tiny');
  await hand(divya, 'Alpha', 'See my file', { file: [file, 'mine.pdf'] });
  await hand(student, 'Alpha', 'Look at the file', { file: [file, 'other-name.pdf'] });
  assert.deepEqual(
    (await found(teacher))
      .filter((m) => m.a.name === 'Ishaan Verma' || m.b.name === 'Ishaan Verma')
      .map((m) => [m.why, m.pct]),
    [['file', 100]],
  );
  await hand(divya, 'Alpha', 'My code', { link: 'https://github.com/x/library/' });
  await hand(student, 'Alpha', 'My repository', { link: 'http://www.github.com/x/library' });
  assert.deepEqual(
    (await found(teacher)).filter((m) => [m.a.name, m.b.name].includes('Divya Krishnan')).map((m) => m.why),
    ['link'],
  );
});
test('two different PDF files with the same writing are found as well', async () => {
  await hand(divya, 'Alpha', 'Attached', { file: [pdf(LONG), 'divya.pdf'] });
  await hand(student, 'Alpha', 'Done', { file: [pdf(`${LONG} End.`), 'ishaan.pdf'] });
  const [m] = (await found(teacher)).filter((x) => [x.a.name, x.b.name].includes('Divya Krishnan'));
  assert.equal(m?.why, 'text');
  assert.ok(m.pct >= 50, `${m.pct}%`);
});
test('the AI key: tried out, stored encrypted, never shown, and not for the demo', async () => {
  let says = 401;
  const asked = [],
    ai = http.createServer((q, s) => {
      asked.push(q.headers.authorization);
      s.writeHead(says, { 'content-type': 'application/json' });
      s.end(JSON.stringify({ choices: [{ message: { content: 'ready' } }] }));
    });
  await new Promise((r) => ai.listen(0, r));
  const kept = { ...process.env };
  for (const k of ['AI_API_KEY', 'GEMINI_API_KEY']) delete process.env[k];
  process.env.AI_BASE_URL = `http://localhost:${ai.address().port}`;
  process.env.AI_MODEL = 'small';
  const { aiReady } = await import('../server/ai.js'),
    key = 'made-up_1234567890.abcd',
    send = (who) => who.put('/admin/ai-key', { key });
  assert.equal((await send(admin)).status, 403, 'the shared demo admin cannot');
  assert.equal((await send(hod)).status, 403);
  assert.equal((await send(teacher)).status, 403);
  await t.one('update users set shared=false, demo=false where id=$1 returning id', [admin.me.id]);
  assert.equal((await send(admin)).status, 400);
  assert.equal(aiReady(), false);
  says = 200;
  assert.equal((await send(admin)).data.ai, 'small');
  assert.equal(aiReady(), true);
  assert.equal(asked.at(-1), `Bearer ${key}`);
  const row = await t.one("select value, hint from settings where id='ai_key'");
  assert.ok(!row.value.includes(key));
  assert.equal(row.hint, 'abcd');
  const page = await admin.get('/admin/system');
  assert.equal(page.data.ai_key.hint, 'abcd');
  assert.doesNotMatch(page.raw, /made-up/);
  await admin.del('/admin/ai-key');
  assert.equal(aiReady(), false);
  assert.equal((await admin.get('/admin/system')).data.ai_key, null);
  for (const k of Object.keys(process.env)) if (!(k in kept)) delete process.env[k];
  Object.assign(process.env, kept);
  ai.close();
});
