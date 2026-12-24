import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { boot } from './helpers.js';
import { parsePaper } from '../server/paper.js';
import { readKey } from '../server/answers.js';

let t,
  admin,
  teacher,
  arvind,
  student,
  course,
  alpha,
  fake,
  asked = [],
  answer = () => ({ status: 500 });
const soon = (h) => new Date(Date.now() + h * 36e5).toISOString();
const good = {
  text: 'Which join keeps every row of the left table?',
  options: ['Inner', 'Left outer', 'Cross', 'Self'],
  correct: 1,
  difficulty: 'easy',
};
before(async () => {
  t = await boot();
  [admin, teacher, arvind, student] = [
    await t.as('admin'),
    await t.as('instructor'),
    await t.as('arvind'),
    await t.as('student'),
  ];
  course = await t.one("select * from courses where code='DS301'");
  alpha = await t.one("select id from batches where course_id=$1 and name='Alpha'", [course.id]);
  fake = http.createServer((q, s) => {
    let b = '';
    q.on('data', (c) => {
      b += c;
    });
    q.on('end', () => {
      const body = JSON.parse(b);
      asked.push(body);
      const a = answer(body);
      s.writeHead(a.status ?? 200, { 'content-type': 'application/json' });
      s.end(JSON.stringify({ choices: [{ message: { content: a.content } }] }));
    });
  });
  await new Promise((r) => fake.listen(0, r));
});
after(() => {
  fake.close();
  return t.stop();
});
const connect = (models) => {
  asked = [];
  Object.assign(process.env, {
    AI_BASE_URL: `http://localhost:${fake.address().port}`,
    AI_API_KEY: 'x',
    AI_MODEL: models,
  });
};

test('a question paper is read as teachers type it', () => {
  const [a, b, c, d, e] = parsePaper(`Topic: Keys
1. Which key identifies a row?
Choose the best one.
A) Primary key   B) Foreign key   C) Index   D) View
Answer: A
Explanation: It is unique
and never empty.

Q2) What is 1.5 NF?
(a) nothing
(b) a joke *
(c) a form
   that nobody uses
(d) Answer a question
Level: hard

Topic: Joins
Which join keeps the left rows?
a. Inner
b. Left outer (correct)
c. Cross
d. Self

3. The last one?
A. w
B. x
C. y
D. z
4. Too short?
A. x
B. y
Answers: 3-D, 4. A`);
  assert.deepEqual(
    [a.text, a.options, a.answer, a.explanation, a.topic],
    [
      'Which key identifies a row?\nChoose the best one.',
      ['Primary key', 'Foreign key', 'Index', 'View'],
      'A',
      'It is unique and never empty.',
      'Keys',
    ],
  );
  assert.deepEqual(
    [b.text, b.options, b.answer, b.difficulty],
    ['What is 1.5 NF?', ['nothing', 'a joke', 'a form that nobody uses', 'Answer a question'], 'b', 'hard'],
  );
  assert.deepEqual(
    [c.text, c.options[1], c.answer, c.topic],
    ['Which join keeps the left rows?', 'Left outer', 'b', 'Joins'],
  );
  assert.equal(d.answer, 'D');
  assert.equal(e.options.length, 2);
  const [f, g, h] = parsePaper(
    '1. Which are keys?\nA) Primary\nB) View\nC) Foreign\nAnswers: A and C\n\n2. How many rows?\nAnswer: 3.5 ± 0.5\nExplanation: Count them.\n\n3. True?\nA) True\nB) False\nAnswer: A',
  );
  assert.deepEqual(
    [f.answer, g.answer, g.options, g.explanation, h.options.length],
    ['A and C', '3.5 ± 0.5', [], 'Count them.', 2],
  );
  assert.deepEqual(
    [
      readKey(f.answer, f.options).key,
      readKey(g.answer, []).key,
      readKey('b', ['x', 'y']).correct,
      readKey('E', ['x', 'y']).correct,
    ],
    [[0, 2], { value: 3.5, within: 0.5 }, 1, 4],
  );
});
test('a pasted paper is checked first, makes its new topics, and goes straight into a test', async () => {
  const paper =
    'Topic: Views\n1. What is a view?\nA) A stored query\nB) A key\nC) An index\nD) A lock\nAnswer: A\n\n2. No answer here?\nA) a\nB) b\nC) c\nD) d';
  const path = `/courses/${course.id}/questions/import`;
  const bad = (await teacher.post(path, { text: paper, dry_run: true })).data;
  assert.equal(bad.ready, 0);
  assert.equal(bad.problems[0].line, 9);
  assert.match(bad.problems[0].message, /Answer: B/);
  const text = paper.split('\n\n')[0],
    dry = (await teacher.post(path, { text, dry_run: true })).data;
  assert.deepEqual([dry.ready, dry.new_topics, dry.preview[0].text], [1, ['Views'], 'What is a view?']);
  assert.equal(
    await t.one("select 1 from topics where course_id=$1 and name='Views'", [course.id]),
    undefined,
    'checking changes nothing',
  );
  const { ids, added } = (await teacher.post(path, { text })).data;
  assert.equal(added, 1);
  assert.equal((await teacher.post(path, { text })).data.added, 0, 'not twice');
  assert.equal((await teacher.post(path, { text: 'just a sentence' })).data.problems.length, 1);
  assert.equal((await student.post(path, { text })).status, 403);
  assert.equal((await arvind.post(path, { text })).status, 404);
  const made = await teacher.post(`/courses/${course.id}/assessments`, {
    title: 'From paper',
    duration_min: 5,
    pass_pct: 40,
    opens_at: soon(1),
    closes_at: soon(2),
    batch_ids: [alpha.id],
    questions: [{ id: ids[0], marks: 1 }],
  });
  assert.equal((await teacher.post(`/assessments/${made.data.id}/publish`)).status, 200);
});
test('a course without topics takes its first question and its first note', async () => {
  const dept = await t.one("select id from departments where code='DS'");
  const c = (await admin.post('/admin/courses', { code: 'NEW101', title: 'Brand new', department_id: dept.id })).data;
  const q = await admin.post(`/courses/${c.id}/questions`, { ...good, topic: ' Unit 1 ' });
  assert.equal(q.status, 201);
  assert.equal(q.data.topic, 'Unit 1');
  assert.equal(
    (await admin.post(`/courses/${c.id}/questions`, { ...good, text: 'Second one here?', topic: 'unit 1' })).data
      .topic_id,
    q.data.topic_id,
    'the same name is the same topic',
  );
  assert.equal((await admin.post(`/courses/${c.id}/questions`, good)).status, 400);
  assert.equal(
    (await admin.post(`/courses/${c.id}/materials`, { title: 'Note', kind: 'note', body: 'x', topic: 'Unit 2' }))
      .status,
    201,
  );
  assert.equal(
    (await admin.post(`/courses/${c.id}/materials`, { title: 'Note', kind: 'note', body: '', topic: 'Unit 3' })).status,
    400,
  );
  assert.deepEqual(
    (await t.many('select name from topics where course_id=$1 order by id', [c.id])).map((x) => x.name),
    ['Unit 1', 'Unit 2'],
  );
});
test('an assignment has questions with marks; only teachers see the guide; the sum counts', async () => {
  const questions = [
    { text: 'Explain a primary key.', marks: 5, guide: 'SECRET GUIDE' },
    { text: 'Write a left join.', marks: 7.5 },
    { text: 'When does an inner join lose rows?', marks: 2.5 },
  ];
  const send = (x) =>
    teacher.post(`/courses/${course.id}/assignments`, {
      title: 'Written work',
      due_at: soon(24),
      batch_ids: [alpha.id],
      ...x,
    });
  assert.match(
    (
      await send({
        questions: [
          { text: 'Too much', marks: 60 },
          { text: 'Really', marks: 60 },
        ],
      })
    ).data.error,
    /at most 100/,
  );
  assert.equal((await send({ questions: [{ text: 'Half', marks: 1.5 }] })).status, 400);
  const { id } = (await send({ questions })).data,
    path = `/assignments/${id}`;
  const seen = await student.get(path);
  assert.equal(seen.data.max_marks, 15);
  assert.equal(seen.data.questions.length, 3);
  assert.doesNotMatch(seen.raw, /guide/i);
  assert.equal(
    (await teacher.patch(path, { questions: questions.slice(0, 2).map((q, i) => ({ ...q, marks: i + 4 })) })).status,
    200,
  );
  assert.equal((await student.get(path)).data.max_marks, 9);
  assert.equal((await teacher.patch(path, { questions })).status, 200);
  assert.equal((await student.post(`${path}/submit`, { answers: ['', '', ''] })).status, 400);
  const form = new FormData();
  form.set('answers', JSON.stringify(['It names a row.', 'SELECT 1']));
  assert.equal((await student.post(`${path}/submit`, form)).status, 201);
  assert.equal(
    (await teacher.patch(path, { questions: questions.slice(0, 1) })).status,
    409,
    'answers belong to these questions',
  );
  assert.equal((await teacher.patch(path, { title: 'Written work, part 1' })).status, 200);
  const s = (await teacher.get(path)).data.students.find((x) => x.id);
  assert.deepEqual(s.answers, ['It names a row.', 'SELECT 1', '']);
  assert.equal((await teacher.post(`/submissions/${s.id}/mark`, { points: [6, 1, 0] })).status, 400);
  assert.equal((await teacher.post(`/submissions/${s.id}/mark`, { points: [5, 1] })).status, 400);
  assert.equal(
    (await teacher.post(`/submissions/${s.id}/mark`, { points: [4.5, 7, 0], feedback: 'Good' })).status,
    200,
  );
  const mine = (await student.get(path)).data.mine;
  assert.deepEqual([mine.marks, mine.points], [11.5, [4.5, 7, 0]]);
  assert.deepEqual((await student.get('/me/export')).data.assignments.at(-1).answers, [
    'It names a row.',
    'SELECT 1',
    '',
  ]);
});
test('AI writes assignment questions from an uploaded manual, and a busy model hands over to the next', async () => {
  connect('big-model, small-model');
  answer = (b) =>
    b.model === 'big-model'
      ? { status: 429 }
      : {
          content: JSON.stringify({
            questions: [
              { question: 'Compare two kinds of locks.', marks: 5, guide: 'Shared, exclusive' },
              { question: 'x', marks: 5 },
            ],
          }),
        };
  const manual = 'A shared lock lets many readers in. '.repeat(20),
    form = new FormData();
  for (const [k, v] of Object.entries({ topic: 'Locks', difficulty: 'hard', count: '3', marks: '5' })) form.set(k, v);
  form.set('file', new Blob([manual], { type: 'text/plain' }), 'manual.txt');
  const r = await teacher.post(`/courses/${course.id}/assignments/draft`, form);
  assert.deepEqual(
    [r.status, r.data.generator, r.data.questions.length, r.data.questions[0].guide],
    [200, 'small-model', 1, 'Shared, exclusive'],
  );
  assert.ok(asked[0].messages[1].content.includes('A shared lock lets many readers in.'));
  assert.equal(await t.one("select 1 from topics where name='Locks'"), undefined, 'a draft stores nothing');
  assert.equal(
    (await student.post(`/courses/${course.id}/assignments/draft`, { difficulty: 'easy', count: 1 })).status,
    403,
  );
});
test('AI test questions work from pasted text, come back for review, and a refused JSON mode is no obstacle', async () => {
  connect('one-model');
  const fact = 'A deadlock is a state in which two transactions wait for each other.';
  answer = (b) =>
    b.response_format
      ? { status: 400 }
      : {
          content: JSON.stringify({
            questions: [
              {
                question: 'What is a deadlock?',
                options: ['Two waits', 'A lock', 'A key', 'A view'],
                correct_index: 0,
                explanation: 'They wait.',
                source_quote: fact,
              },
            ],
          }),
        };
  const r = await teacher.post(`/courses/${course.id}/questions/generate`, {
    topic: 'Transactions',
    difficulty: 'easy',
    count: 1,
    source_text: `${fact} `.repeat(6),
  });
  assert.equal(r.status, 201);
  assert.equal(asked.length, 2);
  assert.deepEqual(
    [r.data.questions[0].status, r.data.questions[0].quote_verified, r.data.questions[0].topic],
    ['pending', true, 'Transactions'],
  );
  assert.equal(
    (
      await teacher.post(`/courses/${course.id}/questions/generate`, {
        topic: 'Transactions',
        difficulty: 'easy',
        count: 2,
        source_text: 'short',
      })
    ).status,
    400,
  );
});
test('a Gemini key alone is enough', async () => {
  const { aiLabel, aiReady } = await import('../server/ai.js'),
    kept = { ...process.env };
  for (const k of ['AI_BASE_URL', 'AI_API_KEY', 'AI_MODEL', 'GEMINI_API_KEY']) delete process.env[k];
  assert.equal(aiReady(), false);
  process.env.GEMINI_API_KEY = 'x';
  assert.equal(aiReady(), true);
  assert.match(aiLabel(), /^gemini-/);
  process.env.AI_MODEL = 'other';
  assert.equal(aiLabel(), 'other');
  delete process.env.GEMINI_API_KEY;
  Object.assign(process.env, kept);
});
test('what the admin changes reaches every open page at once, and a new teacher is told', async () => {
  const listen = async (who) => {
    const stop = new AbortController(),
      r = await fetch(`${t.base}/live`, { headers: { cookie: who.cookie() }, signal: stop.signal });
    let text = '';
    (async () => {
      try {
        for await (const c of r.body) text += Buffer.from(c).toString();
      } catch {
        /* closed */
      }
    })();
    return { read: () => text, stop: () => stop.abort() };
  };
  const until = async (ear, re) => {
    for (let i = 0; i < 60 && !re.test(ear.read()); i++) await new Promise((r) => setTimeout(r, 25));
    assert.match(ear.read(), re);
  };
  const [a, b, c] = [await listen(student), await listen(teacher), await listen(arvind)];
  const dept = await t.one("select id from departments where code='DS'");
  const section = (await admin.post(`/admin/departments/${dept.id}/sections`, { name: 'Omega', year: 2 })).data;
  for (const ear of [a, b, c]) await until(ear, /"kind":"college"/);
  const py = await t.one("select id from courses where code='DS210'");
  assert.equal(
    (await admin.put(`/admin/sections/${section.id}/subjects/${py.id}`, { instructor_id: arvind.me.id })).status,
    200,
  );
  await until(c, /"kind":"you","title":"Python Programming","text":"you teach this now"/);
  assert.doesNotMatch(b.read(), /you teach this now/);
  assert.equal((await admin.post(`/courses/${course.id}/announcements`, { body: 'Hello from the admin' })).status, 201);
  await until(b, /Hello from the admin/);
  for (const ear of [a, b, c]) ear.stop();
});
