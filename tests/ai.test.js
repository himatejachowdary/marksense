import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot } from './helpers.js';
import { jsonIn, listIn } from '../server/ai.js';
import { parseDrafts, piecesFor, share, toDraft, writePaper } from '../server/drafts.js';
import { parsePaper } from '../server/paper.js';
import { readKey } from '../server/answers.js';

let t,
  teacher,
  student,
  course,
  fake,
  asked = [],
  answer;
const ai = (path, body) => teacher.post(`/courses/${course.id}/ai/${path}`, body);
before(async () => {
  t = await boot();
  [teacher, student] = [await t.as('instructor'), await t.as('student')];
  course = await t.one("select * from courses where code='DS301'");
  fake = http.createServer((q, s) => {
    let b = '';
    q.on('data', (c) => {
      b += c;
    });
    q.on('end', () => {
      const body = JSON.parse(b);
      asked.push({ ...body, key: q.headers.authorization });
      const a = answer(body);
      s.writeHead(a.status ?? 200, { 'content-type': 'application/json' });
      s.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }] }));
    });
  });
  await new Promise((r) => fake.listen(0, r));
  Object.assign(process.env, {
    AI_BASE_URL: `http://localhost:${fake.address().port}`,
    AI_API_KEY: 'the-key',
    AI_MODEL: 'fake-model',
  });
});
after(() => {
  fake.close();
  return t.stop();
});
const one = {
  text: 'Which key identifies a row?',
  kind: 'single',
  options: ['Foreign key', 'Primary key', 'Index', 'View'],
  correct: 1,
  difficulty: 'easy',
  explanation: 'It is unique.',
};

test('each kind of question is checked and brought into shape', () => {
  const q = { question: 'A question that is long enough?', options: ['w', 'x', 'y', 'z'] };
  const several = toDraft({ ...q, kind: 'multi', correct: [0, 2] });
  assert.equal(several.kind, 'multi');
  assert.deepEqual(several.key.map((i) => several.options[i]).sort(), ['w', 'y']);
  assert.deepEqual(
    [toDraft({ ...q, kind: 'truefalse', options: ['False', 'True'], correct: [1] })].map((d) => [d.options, d.correct]),
    [[['True', 'False'], 0]],
  );
  assert.deepEqual(toDraft({ ...q, kind: 'number', options: [], value: '3.5', within: 0.1 }).key, {
    value: 3.5,
    within: 0.1,
  });
  const one = toDraft({ ...q, kind: 'multiple_choice', correct: 3 });
  assert.deepEqual([one.kind, one.options[one.correct]], ['single', 'z']);
  for (const bad of [
    { ...q, correct: [0, 1, 2, 3] },
    { ...q, correct: [4] },
    { ...q, correct: [] },
    { ...q, options: ['w', 'W', 'y'], correct: [0] },
    { ...q, kind: 'number', options: [], value: null },
    { question: 'short' },
  ])
    assert.equal(toDraft(bad), null);
});
test('topics share a paper evenly, and a long paper is split over requests', () => {
  const parts = share(20, ['a', 'b', 'c']);
  assert.deepEqual(
    [parts.map((p) => p.length), share(10, ['a']).map((p) => p.length), share(100, ['a']).map((p) => p.length)],
    [[4, 4, 4, 4, 4], [3, 2, 3, 2], Array(10).fill(10)],
  );
  const all = parts.flat();
  assert.deepEqual(
    ['a', 'b', 'c'].map((x) => all.filter((y) => y === x).length),
    [7, 7, 6],
  );
  assert.deepEqual(share(2, ['a', 'b', 'c']).flat().length, 2);
});
test('a whole paper: several topics, mixed levels and kinds, and nothing that is already on it', async () => {
  let n = 0;
  asked = [];
  answer = (b) => ({
    questions: [...b.messages[1].content.matchAll(/^- (.+): (\d+)$/gm)].flatMap(([, topic, k]) =>
      Array.from({ length: Number(k) }, () => ({
        kind: n++ % 2 ? 'number' : 'single',
        question: `Question ${n} about ${topic}?`,
        options: n % 2 ? ['a', 'b', 'c', 'd'] : [],
        correct: [0],
        value: n,
        topic,
        difficulty: 'hard',
        explanation: 'why',
      })),
    ),
  });
  const r = await teacher.post(`/courses/${course.id}/questions/generate`, {
    topics: ['Transactions', 'Locks and latches'],
    kinds: ['single', 'number'],
    difficulty: 'mixed',
    count: 16,
    wish: 'Use a bank as the example',
    avoid: ['Question 1 about Transactions?'],
  });
  assert.equal(r.status, 201, r.raw);
  assert.equal(asked.length, 5, 'four parts, and once more for what was missing');
  assert.equal(r.data.created, 16, 'the one on the paper is replaced');
  assert.ok(!r.data.questions.some((q) => q.text === 'Question 1 about Transactions?'));
  assert.match(asked[4].messages[1].content, /^- .+: 1$/m);
  assert.ok(asked.every((a) => a.messages[1].content.includes('Use a bank as the example')));
  assert.deepEqual([...new Set(r.data.questions.map((q) => q.topic))].sort(), ['Locks and latches', 'Transactions']);
  assert.ok(
    r.data.questions.some((q) => q.kind === 'number' && q.key.value > 0) &&
      r.data.questions.every((q) => q.status === 'pending' && q.difficulty === 'hard'),
  );
  assert.equal(
    (
      await t.one(
        "select count(*)::int as n from questions where generator='fake-model' and kind='single' and key is not null",
      )
    ).n,
    0,
  );
  const ids = r.data.questions.map((q) => q.id),
    ok = await teacher.post(`/courses/${course.id}/questions/approve`, { ids });
  assert.deepEqual(
    [
      ok.data.ids.length,
      (await teacher.post(`/courses/${course.id}/questions/approve`, { ids })).data.ids.length,
      (await student.post(`/courses/${course.id}/questions/approve`, { ids })).status,
    ],
    [16, 0, 403],
  );
  assert.ok(await t.one("select 1 from topics where name='Locks and latches' and course_id=$1", [course.id]));
});
test('the first questions arrive while the rest is still being written', async () => {
  let n = 0;
  answer = (b) => ({
    questions: [...b.messages[1].content.matchAll(/^- (.+): (\d+)$/gm)].flatMap(([, topic, k]) =>
      Array.from({ length: Number(k) }, () => ({
        kind: 'single',
        question: `Live question ${(n += 1)} of ${topic}?`,
        options: ['a', 'b', 'c', 'd'],
        correct: [0],
        topic,
        explanation: 'why',
      })),
    ),
  });
  const body = { topics: ['Transactions'], difficulty: 'easy', count: 30 },
    r = await teacher.post(`/courses/${course.id}/questions/generate`, body, { accept: 'application/x-ndjson' });
  const lines = r.raw
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l)),
    last = lines.pop();
  assert.equal(r.status, 201);
  assert.ok(lines.length >= 7, `${lines.length} parts`);
  assert.deepEqual([last.done, last.created, last.requested], [true, 30, 30]);
  assert.equal(new Set(lines.flatMap((l) => l.questions.map((q) => q.id))).size, 30);
  assert.ok(lines[0].questions.every((q) => q.topic === 'Transactions' && q.status === 'pending'));
  assert.equal(
    (
      await teacher.post(
        `/courses/${course.id}/questions/generate`,
        { ...body, count: 101 },
        { accept: 'application/x-ndjson' },
      )
    ).status,
    400,
  );
});
test('a model that is busy for a moment is asked once more', async () => {
  let n = 0;
  answer = () => (++n === 1 ? { status: 503 } : { answers: [{ n: 1, correct: [1], problem: '' }] });
  const r = await ai('check', { questions: [one] });
  assert.equal(r.status, 200, r.raw);
  assert.equal(n, 2);
  assert.equal(r.data.results[0].agrees, true);
});
test('a model that hangs does not hold up anybody: the next one is asked too, and the first answer counts', async () => {
  const { chat } = await import('../server/ai.js'),
    kept = { ...process.env },
    seen = [],
    dropped = Promise.withResolvers();
  const s = http.createServer((q, r) => {
    let b = '';
    q.on('data', (c) => {
      b += c;
    });
    q.on('end', () => {
      const { model } = JSON.parse(b);
      seen.push(model);
      if (model === 'hangs') r.on('close', dropped.resolve);
      else r.end(JSON.stringify({ choices: [{ message: { content: 'hello' } }] }));
    });
  });
  await new Promise((r) => s.listen(0, r));
  try {
    Object.assign(process.env, { AI_BASE_URL: `http://localhost:${s.address().port}`, AI_MODEL: 'hangs,quick' });
    const r = await chat([{ role: 'user', content: 'x' }], { soon: 60 });
    assert.deepEqual([r.text, r.model, seen], ['hello', 'quick', ['hangs', 'quick']]);
    await dropped.promise; // nobody waits for the first one any more
  } finally {
    Object.assign(process.env, kept);
    s.closeAllConnections();
    s.close();
  }
});
test('each part of a long manual gets the pages that speak of its topic', () => {
  const page = (w, k) => `${w} number ${k}. `.repeat(200),
    book = Array.from({ length: 40 }, (_, k) => page(k === 31 ? 'Deadlock' : k < 20 ? 'Index' : 'Backup', k)).join('');
  const part = piecesFor(book, ['Deadlocks']);
  assert.ok(part.length < 40_000 && part.includes('Deadlock number 31'));
  assert.notEqual(piecesFor(book, ['Index'], 0, 3), piecesFor(book, ['Index'], 1, 3));
  assert.equal(piecesFor('short', ['x']), 'short');
  assert.notEqual(piecesFor(book, ['Zebra'], 0, 2), piecesFor(book, ['Zebra'], 1, 2));
});
test('no AI: the notes of the course are used, and an empty course gets a plain message', async () => {
  answer = () => ({ status: 503 });
  const r = await teacher.post(`/courses/${course.id}/questions/generate`, {
    topics: ['Transactions'],
    difficulty: 'mixed',
    count: 2,
  });
  assert.deepEqual([r.status, r.data.generator], [201, 'offline drafter']);
  const empty = await t.one("insert into courses (code, title, instructor_id) values ('AI1','Empty',$1) returning id", [
    teacher.me.id,
  ]);
  const no = await teacher.post(`/courses/${empty.id}/questions/generate`, {
    topic: 'New',
    difficulty: 'easy',
    count: 2,
  });
  assert.equal(no.status, 503);
  assert.match(no.data.error, /question bank/);
  assert.equal(
    await t.one('select 1 from topics where course_id=$1', [empty.id]),
    undefined,
    'no topic without a question',
  );
});
test('the AI solves questions without being told the key', async () => {
  asked = [];
  answer = () => ({
    answers: [
      { n: 1, correct: [1], problem: '' },
      { n: 2, correct: [0], problem: 'Two options are right.' },
      { n: 3, correct: [], value: 24.0000001, problem: '' },
    ],
  });
  const r = await ai('check', {
    questions: [
      one,
      { ...one, text: 'Which commands change rows?', kind: 'multi', correct: null, key: [0, 2] },
      { text: 'What is 4 × 6?', kind: 'number', key: { value: 24, within: 0 }, difficulty: 'easy' },
      { ...one, text: 'Never answered?' },
    ],
  });
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual(
    r.data.results.map((x) => x && x.agrees),
    [true, false, true, null],
  );
  assert.deepEqual([r.data.results[1].says, r.data.results[1].problem], ['A. Foreign key', 'Two options are right.']);
  assert.doesNotMatch(
    asked[0].messages[1].content,
    /unique|Right answer|answer: B/i,
    'neither the key nor the explanation is given away',
  );
  assert.equal((await student.post(`/courses/${course.id}/ai/check`, { questions: [one] })).status, 403);
});
test('one question is changed as asked, and better wrong options never touch the right one', async () => {
  answer = () => ({
    question: {
      kind: 'single',
      question: 'Which key finds one row?',
      options: ['Primary key', 'Sort key', 'Cache', 'Trigger', 'Cursor'],
      correct: [1],
      explanation: 'new',
    },
  });
  const o = (await ai('change', { question: one, how: 'options' })).data.question;
  assert.deepEqual(
    [o.text, o.options[o.correct], o.options.length, o.explanation],
    [one.text, 'Primary key', 4, 'It is unique.'],
  );
  assert.ok(!o.options.includes('Index'));
  const e = (await ai('change', { question: one, how: 'explain' })).data.question;
  assert.deepEqual([e.text, e.correct, e.explanation], [one.text, 1, 'new']);
  const w = (await ai('change', { question: null, how: 'wish', wish: 'about keys' })).data.question;
  assert.deepEqual([w.text, w.options[w.correct]], ['Which key finds one row?', 'Sort key']);
  assert.equal((await ai('change', { question: one, how: 'wish' })).status, 400);
  assert.equal((await ai('change', { question: null, how: 'harder' })).status, 400);
});
test('a paper is read from a photo and comes back as text that can be checked', async () => {
  asked = [];
  answer = () => ({
    questions: [
      {
        kind: 'single',
        question: 'What does this print?\n\n```python\nfor i in range(2):\n    print(i)\n```',
        options: ['0 1', '1 2', '0 1 2'],
        correct: [0],
        answered: true,
      },
      {
        kind: 'number',
        question: 'How many rows has the join?',
        value: 24,
        answered: false,
        explanation: 'Four times six.',
      },
      { question: 'Draw it' },
    ],
  });
  const f = new FormData();
  f.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])]), 'paper.jpg');
  const r = await ai('read', f);
  assert.equal(r.status, 200, r.raw);
  assert.deepEqual([r.data.found, r.data.left_out, r.data.solved], [2, 1, [2]]);
  assert.match(asked[0].messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  const [a, b] = parsePaper(r.data.text);
  assert.ok(a.text.includes('for i in range(2):\n    print(i)\n```'), 'code keeps its shape');
  assert.deepEqual([a.options, a.answer, b.answer], [['0 1', '1 2', '0 1 2'], 'A', '24']);
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/questions/import`, {
        text: r.data.text,
        difficulty: 'easy',
        pool: 'exam',
        topic: 'Transactions',
        dry_run: true,
      })
    ).data.ready,
    2,
  );
  const [known] = await t.many(
    "select id, text from questions where course_id=$1 and status='approved' and pool='exam' and kind='single' limit 1",
    [course.id],
  );
  const paper = {
    text: `1. ${known.text}\nA) x\nB) y\nAnswer: A\n\n2. Something quite new?\nA) x\nB) y\nAnswer: B`,
    difficulty: 'easy',
    topic: 'Transactions',
    for_paper: true,
  };
  const taken = (await teacher.post(`/courses/${course.id}/questions/import`, paper)).data;
  assert.deepEqual(
    [taken.added, taken.ready, taken.known, taken.preview[0].id, taken.preview[1].id],
    [0, 2, 1, known.id, undefined],
    'a paper takes the question of the bank',
  );
  const no = new FormData();
  no.append('file', new Blob(['<svg/>']), 'x.jpg');
  assert.equal((await ai('read', no)).status, 400);

  // The model may send the list without the object around it, which once lost every question.
  const q = { question: 'Which key identifies a row?', options: ['Foreign key', 'Primary key', 'Index', 'View'] };
  const list = [{ ...q, kind: 'single', correct: [1] }];
  for (const reply of [list, [{ questions: list }], { questions: list }]) {
    answer = () => reply;
    const r = await ai('read', { text: 'Which key identifies a row? Primary key.' });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.data.found, 1);
    assert.equal(parseDrafts(JSON.stringify(reply), {}).length, 1);
  }
  answer = () => [{ n: 1, correct: [1], problem: '' }];
  assert.equal((await ai('check', { questions: [one] })).data.results[0].agrees, true);
  assert.deepEqual(jsonIn('Here is [1] object: {"a":[2]}'), { a: [2] });
  assert.deepEqual(listIn('```json\n[{"a":1},{"a":2}]\n```', 'questions'), [{ a: 1 }, { a: 2 }]);
});
test('text written for a paper is read back as the same questions', () => {
  const list = [
    {
      text: 'Look at this:\n1. first\n2. second\na) third\n\nWhich is right?',
      kind: 'multi',
      options: ['one', 'two\nlines', 'three'],
      key: [0, 2],
      correct: null,
      explanation: 'Because\nof that.',
    },
    { text: 'What is 7 / 2?', kind: 'number', options: [], key: { value: 3.5, within: 0.1 }, explanation: '' },
  ];
  const back = parsePaper(writePaper(list));
  assert.equal(back.length, 2);
  assert.deepEqual(back[0].options, ['one', 'two lines', 'three']);
  assert.deepEqual(readKey(back[0].answer, back[0].options).key, [0, 2]);
  assert.deepEqual(readKey(back[1].answer, []).key, { value: 3.5, within: 0.1 });
});
test('the results of a test are read without names', async () => {
  asked = [];
  answer = () => ({
    misunderstood: [{ idea: 'Locks are mixed up', seen: 'Question 1', teach: 'Draw them' }],
    unclear: [
      { n: 1, why: 'Two readings' },
      { n: 99, why: 'no such question' },
    ],
    next: 'Go on.',
  });
  const a = await t.one(
    `
      select a.id
      from assessments a
      join attempts t on t.assessment_id=a.id and t.counts and t.submitted_at is not null
      where a.course_id=$1
      group by a.id
      having count(*) > 5
      order by a.id
      limit 1
    `,
    [course.id],
  );
  const r = await teacher.post(`/assessments/${a.id}/ai/notes`, {});
  assert.equal(r.status, 200, r.raw);
  assert.equal(r.data.misunderstood.length, 1);
  assert.deepEqual(
    r.data.unclear.map((x) => x.n),
    [1],
  );
  assert.ok(r.data.unclear[0].text);
  for (const { name } of await t.many("select name from users where role='student'"))
    assert.ok(!asked[0].messages[1].content.includes(name));
  assert.equal((await student.post(`/assessments/${a.id}/ai/notes`, {})).status, 403);
});
test('the demo server gets answers through the main server, never the key', async () => {
  const call = (pass, body) =>
    fetch(`${t.base}/relay/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(pass && { authorization: `Bearer ${pass}` }) },
      body: JSON.stringify(body),
    });
  const hello = { messages: [{ role: 'user', content: 'hello' }], response_format: { type: 'json_object' } };
  assert.equal((await call('x', hello)).status, 404, 'closed until a password is set');
  process.env.RELAY_PASS = 'between-servers';
  asked = [];
  answer = () => ({ ok: 1 });
  try {
    for (const no of [null, 'x', 'between-server', 'between-servers2'])
      assert.equal((await call(no, hello)).status, 401);
    assert.equal(asked.length, 0);
    const r = await call('between-servers', hello),
      text = await r.text();
    assert.equal(r.status, 200, text);
    assert.deepEqual([JSON.parse(text).model, asked[0].key], ['fake-model', 'Bearer the-key']);
    assert.doesNotMatch(text, /the-key/);
    assert.equal(
      (
        await call('between-servers', {
          messages: [
            { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }] },
          ],
        })
      ).status,
      400,
      'only pictures that come along',
    );
    answer = () => ({ status: 500 });
    assert.equal((await call('between-servers', hello)).status, 502);
  } finally {
    delete process.env.RELAY_PASS;
  }
});
