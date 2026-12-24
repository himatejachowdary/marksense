import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';

// The kinds of questions, and the rules a teacher can set for an exam.
let t, teacher, other, student, divya, course, alpha;
const soon = (h) => new Date(Date.now() + h * 36e5).toISOString();
const Q = (text, x = {}) => ({
  text,
  topic: 'Exam rules',
  difficulty: 'easy',
  kind: 'single',
  options: ['one', 'two', 'three', 'four'],
  correct: 0,
  explanation: 'Because.',
  ...x,
});
const MULTI = Q('Which are even?', {
    kind: 'multi',
    options: ['2', '3', '4', '5', '6'],
    correct: null,
    key: [4, 0, 2],
  }),
  NUMBER = Q('What is 7 / 2?', { kind: 'number', options: [], correct: null, key: { value: 3.5, within: 0.1 } });
const TRUE = Q('A key can be empty.', { options: ['True', 'False'], correct: 1 });
/** A published test. Returns its id. */
async function set(x) {
  const made = await teacher.post(`/courses/${course.id}/assessments`, {
    title: 'Exam',
    duration_min: 20,
    pass_pct: 40,
    opens_at: soon(-0.1),
    closes_at: soon(5),
    batch_ids: [alpha.id],
    ...x,
  });
  assert.equal(made.status, 201, made.raw);
  const out = await teacher.post(`/assessments/${made.data.id}/publish`);
  assert.equal(out.status, 200, out.raw);
  return made.data.id;
}
const start = async (who, id, body) => who.post(`/assessments/${id}/start`, body);
const paper = async (who, id) => (await who.get(`/attempts/${id}`)).data;
const give = (who, id, q, x) => who.put(`/attempts/${id}/answers/${q.id}`, { flagged: false, ...x });
before(async () => {
  t = await boot();
  [teacher, other, student, divya] = await Promise.all(
    ['instructor', 'arvind', 'student', 'divya'].map((x) => t.as(x)),
  );
  course = await t.one("select id from courses where code='DS301'");
  alpha = await t.one("select id from batches where course_id=$1 and name='Alpha'", [course.id]);
});
after(() => t.stop());

test('one save writes new questions of every kind, and they are marked by their own rules', async () => {
  const id = await set({
    partial: true,
    negative_pct: 50,
    questions: [Q('Pick one'), MULTI, NUMBER, TRUE].map((question, i) => ({ marks: i === 1 ? 3 : 2, question })),
  });
  assert.equal(
    (
      await t.one(
        `
          select count(*)::int as n
          from questions q
          join topics p on p.id=q.topic_id
          where p.name='Exam rules' and q.course_id=$1
        `,
        [course.id],
      )
    ).n,
    4,
    'they are in the question bank too',
  );
  const [a, b] = [(await start(student, id)).data.attempt_id, (await start(divya, id)).data.attempt_id];
  const p = await paper(student, a),
    at = (re) => p.questions.find((q) => re.test(q.text));
  assert.ok(
    !JSON.stringify(p).includes('"key":[') &&
      !JSON.stringify(p).includes('correct') &&
      !JSON.stringify(p).includes('3.5'),
    'no right answer reaches the student',
  );
  assert.deepEqual(
    at(/empty/).options.map((o) => o.text),
    ['True', 'False'],
    'true stands before false for everyone',
  );
  assert.equal((await give(student, a, at(/Pick/), { chosen: 0, seconds: 12 })).status, 200);
  assert.equal((await give(student, a, at(/even/), { reply: [0, 2] })).status, 200);
  assert.equal((await give(student, a, at(/7/), { reply: 3.45 })).status, 200);
  assert.equal((await give(student, a, at(/empty/), { chosen: 0 })).status, 200);
  for (const [q, x] of [
    [at(/empty/), { chosen: 2 }],
    [at(/7/), { reply: [1] }],
    [at(/even/), { reply: [9] }],
    [at(/Pick/), { chosen: 7 }],
  ])
    assert.equal((await give(student, a, q, x)).status, 400);
  for (const [re, x] of [
    [/even/, { reply: [0, 1, 2, 4] }],
    [/7/, { reply: 3.7 }],
    [/empty/, { chosen: 1 }],
  ])
    await give(divya, b, at(re), x);
  await student.post(`/attempts/${a}/submit`, { seconds: { [at(/7/).id]: 31 } });
  await divya.post(`/attempts/${b}/submit`);
  const score = async (x) => await t.one('select score, max_score from attempts where id=$1', [x]);
  assert.deepEqual(
    await score(a),
    { score: 2 + 2 + 2 - 1, max_score: 9 },
    'two of three right options give two of three marks',
  );
  assert.deepEqual(
    await score(b),
    { score: 0, max_score: 9 },
    'one wrong option costs marks, and a total never falls below zero',
  );
  await teacher.post(`/assessments/${id}/close`);
  await teacher.post(`/assessments/${id}/release`);
  const r = (await student.get(`/attempts/${a}/result`)).data,
    n = r.questions.find((q) => q.kind === 'number');
  assert.deepEqual([n.reply, n.key, n.seconds, n.is_correct], [3.45, { value: 3.5, within: 0.1 }, 31, true]);
  const items = (await teacher.get(`/assessments/${id}/results`)).data.items,
    even = items.find((q) => q.kind === 'multi');
  assert.deepEqual(
    [
      even.picks,
      even.answered_by,
      items
        .find((q) => q.kind === 'number')
        .numbers.map((x) => x[0])
        .sort(),
    ],
    [[2, 1, 2, 0, 1], 2, [3.45, 3.7]],
  );
  assert.match(
    (await teacher.get(`/courses/${course.id}/questions.csv`)).raw,
    /Which are even\?,2,3,4,5,"A, C, E"[^\n]*,6,/,
  );
});
test('a question that cannot be marked is refused, and then nothing at all is saved', async () => {
  const count = async () =>
    await t.one('select (select count(*)::int from questions) as q, (select count(*)::int from assessments) as a');
  const before = await count(),
    body = (q) => ({
      title: 'Broken',
      duration_min: 5,
      pass_pct: 40,
      opens_at: soon(1),
      closes_at: soon(2),
      batch_ids: [alpha.id],
      questions: [
        { marks: 1, question: Q('Fine') },
        { marks: 1, question: q },
      ],
    });
  for (const q of [
    Q('x', { correct: null }),
    Q('x', { correct: 4 }),
    Q('x', { options: ['a', 'A', 'b'] }),
    Q('x', { options: ['a'] }),
    Q('x', { kind: 'multi', key: [] }),
    Q('x', { kind: 'multi', key: [5] }),
    Q('x', { kind: 'number' }),
    Q('x', { topic: '' }),
  ])
    assert.equal((await teacher.post(`/courses/${course.id}/assessments`, body(q))).status, 400);
  assert.deepEqual(await count(), before);
});
test('a draft keeps changed questions; one that students have seen stays as it is', async () => {
  const body = (questions) => ({
    title: 'Draft',
    duration_min: 5,
    pass_pct: 40,
    opens_at: soon(1),
    closes_at: soon(2),
    batch_ids: [alpha.id],
    questions,
  });
  const a = (await teacher.post(`/courses/${course.id}/assessments`, body([{ marks: 1, question: Q('First words') }])))
      .data,
    [qid] = a.questions;
  const again = await teacher.put(
    `/assessments/${a.id}`,
    body([
      { id: qid, marks: 2, question: Q('Better words', { correct: 2 }) },
      { marks: 1, question: TRUE },
    ]),
  );
  assert.equal(again.data.questions[0], qid);
  assert.deepEqual(await t.one('select text, correct from questions where id=$1', [qid]), {
    text: 'Better words',
    correct: 2,
  });
  assert.equal(
    (
      await teacher.put(
        `/assessments/${a.id}`,
        body([
          { id: qid, marks: 1 },
          { id: qid, marks: 1 },
        ]),
      )
    ).status,
    400,
  );
  assert.equal((await other.put(`/assessments/${a.id}`, body([]))).status, 404);
  const used = await t.one(
    `
      select q.id
      from questions q
      join assessment_questions aq on aq.question_id=q.id
      join assessments s on s.id=aq.assessment_id
      where s.status='published' and q.course_id=$1
      limit 1
    `,
    [course.id],
  );
  assert.equal(
    (await teacher.put(`/assessments/${a.id}`, body([{ id: used.id, marks: 1, question: Q('Changed later') }]))).status,
    409,
  );
});
test('each student gets other questions, over all topics, and every report counts only those', async () => {
  const questions = ['Keys', 'Joins', 'Views'].flatMap((topic) =>
    [1, 2, 3, 4].map((n) => ({ marks: 2, question: Q(`${topic} number ${n}`, { topic }) })),
  );
  const uneven = await teacher.post(`/courses/${course.id}/assessments`, {
    title: 'Uneven',
    duration_min: 5,
    pass_pct: 40,
    opens_at: soon(-1),
    closes_at: soon(2),
    batch_ids: [alpha.id],
    draw: 3,
    questions: questions.map((q, i) => ({
      marks: i ? 1 : 2,
      question: { ...q.question, text: `${q.question.text} uneven` },
    })),
  });
  assert.equal((await teacher.post(`/assessments/${uneven.data.id}/publish`)).status, 409);
  const id = await set({ draw: 6, questions }),
    seen = (await student.get('/me/tests')).data.find((x) => x.id === id);
  assert.deepEqual([seen.question_count, seen.total_marks], [6, 12]);
  const papers = [];
  for (const who of [student, divya]) {
    const a = (await start(who, id)).data.attempt_id;
    papers.push([a, (await paper(who, a)).questions, who]);
  }
  for (const [, qs] of papers) {
    assert.equal(qs.length, 6);
    assert.deepEqual(
      Object.values(Object.groupBy(qs, (q) => q.text.split(' ')[0])).map((x) => x.length),
      [2, 2, 2],
    );
  }
  for (const [a, qs, who] of papers) {
    for (const q of qs.slice(0, 3)) await give(who, a, q, { chosen: 0 });
    await who.post(`/attempts/${a}/submit`);
  }
  assert.deepEqual(await t.many('select max_score, pct from attempts where assessment_id=$1', [id]), [
    { max_score: 12, pct: 50 },
    { max_score: 12, pct: 50 },
  ]);
  assert.equal((await t.one('select sum(asked)::int as n from topic_scores where assessment_id=$1', [id])).n, 12);
  const items = (await teacher.get(`/assessments/${id}/results`)).data.items;
  assert.equal(items.length, 12);
  assert.equal(
    items.reduce((n, q) => n + q.answered_by, 0),
    12,
  );
});
test('an entry code is needed to begin, is never shown to students, and cannot be guessed', async () => {
  const id = await set({ entry_code: 'lab7x', questions: [{ marks: 1, question: Q('Behind a code') }] });
  assert.equal((await teacher.get(`/assessments/${id}`)).data.entry_code, 'LAB7X');
  const mine = await student.get('/me/tests');
  assert.ok(mine.data.find((x) => x.id === id).needs_code);
  assert.doesNotMatch(
    mine.raw + (await student.get('/me/new')).raw + (await student.get('/me/dashboard')).raw,
    /LAB7X/i,
  );
  assert.equal((await start(student, id)).status, 403);
  assert.equal((await start(student, id, { code: 'nope' })).status, 403);
  const ok = await start(student, id, { code: ' lab7X ' });
  assert.equal(ok.status, 201);
  assert.equal(
    (await start(student, id)).data.attempt_id,
    ok.data.attempt_id,
    'going on with an open paper needs no code',
  );
  for (let i = 0; i < 8; i++) await start(divya, id, { code: `try${i}` });
  assert.equal((await start(divya, id, { code: 'LAB7X' })).status, 429);
});
test('without a way back only the open question is sent, and only that one can be answered', async () => {
  const id = await set({
    one_way: true,
    shuffle: false,
    calculator: true,
    questions: ['First', 'Second', 'Third'].map((x) => ({ marks: 1, question: Q(`${x} step`) })),
  });
  const a = (await start(student, id)).data.attempt_id,
    p = await paper(student, a);
  assert.deepEqual([p.total, p.place, p.calculator, p.questions.map((q) => q.text)], [3, 0, true, ['First step']]);
  assert.doesNotMatch(JSON.stringify(p), /Second/);
  await give(student, a, p.questions[0], { chosen: 0 });
  const [x, y] = await Promise.all([0, 0].map((from) => student.post(`/attempts/${a}/next`, { from })));
  assert.deepEqual([x.data.place, y.data.place], [1, 1], 'a double click is one step');
  assert.equal((await give(student, a, p.questions[0], { chosen: 1 })).status, 422);
  assert.equal((await give(student, a, x.data.questions[0], { chosen: 0 })).status, 200);
  assert.deepEqual(
    (await paper(student, a)).questions.map((q) => q.text),
    ['Second step'],
    'a refresh stays on the same question',
  );
  await student.post(`/attempts/${a}/next`, { from: 1 });
  assert.equal((await student.post(`/attempts/${a}/next`, { from: 2 })).data.place, 2, 'the last one is the last');
  await student.post(`/attempts/${a}/submit`);
  assert.equal((await t.one('select score from attempts where id=$1', [a])).score, 2);
});
test('practice takes every kind of answer', async () => {
  const add = async (q) => (await teacher.post(`/courses/${course.id}/questions`, { ...q, pool: 'practice' })).data.id;
  const [m, n] = [await add({ ...MULTI, text: 'Even, once more?' }), await add({ ...NUMBER, text: 'Half of seven?' })];
  assert.deepEqual((await student.post(`/practice/questions/${m}`, { reply: [2, 0, 4] })).data, {
    right: true,
    correct: null,
    key: [0, 2, 4],
    explanation: 'Because.',
  });
  assert.equal((await student.post(`/practice/questions/${n}`, { reply: 9 })).data.right, false);
  assert.equal((await student.post(`/practice/questions/${n}`, {})).status, 400);
  assert.ok(!('key' in (await student.get('/me/review')).data.questions[0]));
});
