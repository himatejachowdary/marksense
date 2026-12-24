import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id, text } from '../http.js';
import { aiLabel, aiReady, wakeAi } from '../ai.js';
import { CHANGES, KIND_NAMES, LEVELS, changeWithAi, generateQuestions, readPaper, solveQuestions } from '../drafts.js';
import { readPicture, readUpload, upload } from '../upload.js';

const r = Router();
const staff = allow('admin', 'instructor');
const DAILY_AI_LIMIT = Number(process.env.AI_DAILY_LIMIT || 100); // protects the free AI quota

/**
 * kind single: `correct` is the right option. multi: `key` lists the right options. number: `key` is { value,
 * within }.
 */
export const QuestionIn = z
  .object({
    topic_id: z.number().int().optional(),
    topic: z.string().trim().max(100).optional(),
    text: text(2000),
    kind: z.enum(['single', 'multi', 'number']).default('single'),
    options: z
      .array(text(400))
      .max(6)
      .default([])
      .refine((o) => new Set(o.map((x) => x.toLowerCase())).size === o.length, 'must all be different'),
    correct: z.number().int().nullable().default(null),
    explanation: z.string().trim().max(1500).default(''),
    key: z
      .union([
        z.array(z.number().int().min(0).max(5)).max(6),
        z.object({ value: z.number(), within: z.number().min(0).default(0) }),
      ])
      .nullable()
      .default(null),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    pool: z.enum(['exam', 'practice']).default('exam'),
  })
  .superRefine((q, ctx) => {
    const n = q.options.length,
      no = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (q.kind === 'number') {
      if (!q.key || Array.isArray(q.key)) no('key', 'Write the right number.');
      return;
    }
    if (n < (q.kind === 'multi' ? 3 : 2))
      return no('options', `needs at least ${q.kind === 'multi' ? 'three' : 'two'} options`);
    if (q.kind === 'single' && !(Number.isInteger(q.correct) && q.correct >= 0 && q.correct < n))
      no('correct', 'Mark the right answer.');
    if (q.kind === 'multi' && !(Array.isArray(q.key) && new Set(q.key).size >= 1 && q.key.every((i) => i < n)))
      no('key', 'Mark the right answers.');
  })
  .transform((q) =>
    q.kind === 'single'
      ? { ...q, key: null }
      : q.kind === 'multi'
        ? { ...q, correct: null, key: [...new Set(q.key)].sort((a, b) => a - b) }
        : { ...q, correct: null, options: [] },
  );
export const addQuestion = (courseId, topicId, b, userId, c) =>
  one(
    `
      insert into questions (
        course_id,topic_id,text,kind,options,correct,key,explanation,difficulty,pool,created_by
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      returning id
    `,
    [
      courseId,
      topicId,
      b.text,
      b.kind,
      JSON.stringify(b.options),
      b.correct,
      b.key && JSON.stringify(b.key),
      b.explanation,
      b.difficulty,
      b.pool,
      userId,
    ],
    c,
  );
export const changeQuestion = (qid, topicId, b, c) =>
  one(
    `
      update questions
      set topic_id=$2,text=$3,kind=$4,options=$5,correct=$6,key=$7,explanation=$8,difficulty=$9,pool=$10
      where id=$1
      returning id
    `,
    [
      qid,
      topicId,
      b.text,
      b.kind,
      JSON.stringify(b.options),
      b.correct,
      b.key && JSON.stringify(b.key),
      b.explanation,
      b.difficulty,
      b.pool,
    ],
    c,
  );
/** The topic of a question: one of the course, or a new name, which becomes a topic of the course. */
export async function topicIn(courseId, { topic_id, topic }, c) {
  if (topic_id)
    return (
      (await one('select id, name from topics where id=$1 and course_id=$2', [topic_id, courseId], c)) ??
      fail(400, 'Choose a topic from this course.')
    );
  if (!topic) fail(400, 'Choose a topic, or write a new one.');
  return (
    (await one(
      'select id, name from topics where course_id=$1 and lower(name)=lower($2) order by id limit 1',
      [courseId, topic],
      c,
    )) ?? one('insert into topics (course_id,name) values ($1,$2) returning id, name', [courseId, topic], c)
  );
}
/**
 * Each request to the AI counts against the limit of the day. Demo accounts are shared, so there every visitor
 * has a limit instead (app.js).
 */
export async function countAi(req, action, what) {
  const used = req.user.shared
    ? { n: 0 }
    : await one(
        `
          select count(*)::int as n
          from activity
          where user_id=$1 and action in ('ai.generate','ai.help')
            and created_at > now() - interval '24 hours'
        `,
        [req.user.id],
      );
  if (used.n >= DAILY_AI_LIMIT)
    fail(
      429,
      `You have used all ${DAILY_AI_LIMIT} AI requests for today. Try again tomorrow, or write questions by hand.`,
    );
  await log(req.user.id, action, what);
}
/** What the course has to read, for the days when no AI answers: the notes of these topics first, then the others. */
export const notesOf = async (courseId, topics) =>
  (
    await many(
      `
        select m.body
        from materials m
        left join topics t on t.id=m.topic_id
        where m.course_id=$1 and m.body is not null
        order by (lower(t.name) = any($2::text[])) desc nulls last, m.id
        limit 12
      `,
      [courseId, topics.map((t) => t.toLowerCase())],
    )
  )
    .map((m) => m.body)
    .join('\n');
/** Counts the request and finds the text the AI should work from: a material, an uploaded file or pasted text. */
export async function aiSource(req, c, b, what) {
  let material = null,
    sourceText;
  if (req.file) sourceText = (await readUpload(req.file)).body;
  else if (b.source_text) sourceText = b.source_text;
  else if (b.material_id) {
    material =
      (await one('select id, title, body from materials where id=$1 and course_id=$2', [b.material_id, c.id])) ??
      fail(400, 'Choose a material from this course.');
    sourceText = material.body ?? '';
  }
  if (sourceText !== undefined && sourceText.trim().length < 200)
    fail(400, 'There is too little readable text to work from. Scanned PDFs and links cannot be used.');
  await countAi(req, 'ai.generate', `${c.code}: ${what}`);
  return { material, sourceText };
}
/** Form fields arrive as text when a file is sent along. */
const number = z.coerce.number().int();
const fromForm = (schema) =>
  z.preprocess((v) => {
    try {
      return typeof v === 'string' ? JSON.parse(v) : v;
    } catch {
      return null;
    }
  }, schema);
export const AiIn = {
  topic_id: number.optional(),
  topic: z.string().trim().max(100).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  material_id: number.nullable().optional(),
  source_text: z.string().trim().max(200_000).optional(),
};

async function questionFor(user, qid) {
  const q = await one('select * from questions where id=$1', [id(qid)]);
  if (!q) fail(404, 'Question not found');
  await courseFor(user, q.course_id, { write: true });
  return q;
}
/** Marks already given must stay explainable, so questions freeze once an assessment is published. */
export async function assertNotFrozen(q, c) {
  if (
    await one(
      `
        select 1
        from assessment_questions aq
        join assessments a on a.id=aq.assessment_id
        where aq.question_id=$1 and a.status='published'
      `,
      [q.id],
      c,
    )
  )
    fail(409, 'This question is in a published assessment, so it can no longer be changed.');
}

r.get('/courses/:id/questions', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  const f = check(
    z.object({
      search: z.string().trim().max(100).default(''),
      topic: z.string().default(''),
      difficulty: z.string().default(''),
      status: z.string().default(''),
      pool: z.string().default(''),
    }),
    req.query,
  );
  const rows = await many(
    `
      select q.*, t.name as topic, m.title as material,
        (select count(*)::int from assessment_questions aq where aq.question_id=q.id) as used_in,
        exists (
          select 1
          from assessment_questions aq
          join assessments a on a.id=aq.assessment_id
          where aq.question_id=q.id and a.status='published'
        ) as frozen
      from questions q
      join topics t on t.id=q.topic_id
      left join materials m on m.id=q.material_id
      where q.course_id=$1 and ($2='' or q.text ilike '%'||$2||'%') and ($3='' or q.topic_id::text=$3)
        and ($4='' or q.difficulty=$4) and ($5='' or q.status=$5) and ($6='' or q.pool=$6)
      order by (q.status='pending') desc, q.id desc
    `,
    [c.id, f.search, f.topic, f.difficulty, f.status, f.pool],
  );
  wakeAi();
  res.json({ questions: rows, ai: { ready: aiReady(), label: aiLabel() } });
});

r.post('/courses/:id/questions', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(QuestionIn, req.body);
  const t = await topicIn(c.id, b);
  const q = await addQuestion(c.id, t.id, b, req.user.id);
  res.status(201).json({ ...q, topic_id: t.id, topic: t.name });
});

r.post('/courses/:id/questions/generate', staff, upload.single('file'), async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      ...AiIn,
      difficulty: z.enum([...LEVELS, 'mixed']),
      count: number.min(1).max(100, 'Ask for at most 100 questions at a time.'),
      pool: z.enum(['exam', 'practice']).default('exam'),
      wish: z.string().trim().max(500).default(''),
      topics: fromForm(z.array(text(100)).min(1).max(12)).optional(),
      kinds: fromForm(z.array(z.enum(KIND_NAMES)).min(1).max(4)).default(['single']),
      avoid: fromForm(z.array(z.string().max(2000)).max(150)).default([]),
    }),
    req.body,
  );
  const topics = b.topics
    ? [...new Map(b.topics.map((t) => [t.toLowerCase(), t])).values()]
    : [b.topic_id || !b.topic ? (await topicIn(c.id, b)).name : b.topic];
  const { material, sourceText } = await aiSource(req, c, b, `${b.count} ${b.difficulty} on ${topics.join(', ')}`);
  const existing = [
    ...b.avoid,
    ...(
      await many(
        `
          select q.text
          from questions q
          join topics t on t.id=q.topic_id
          where q.course_id=$1 and lower(t.name) = any($2::text[])
          order by q.id desc
        `,
        [c.id, topics.map((t) => t.toLowerCase())],
      )
    ).map((q) => q.text),
  ];
  // Asked with "Accept: application/x-ndjson", the answer is one JSON object a line: each part as soon as it is
  // written, then the sum.
  const lines = /ndjson/.test(req.get('accept') ?? ''),
    rows = [],
    at = new Map();
  let turn = Promise.resolve(),
    closed = false;
  res.on('close', () => {
    closed = true;
  });
  const say = (x) => {
    if (!res.headersSent)
      res.status(201).set({
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
    if (!closed) res.write(`${JSON.stringify(x)}\n`);
  };
  const keep = async (drafts, generator) => {
    // A new topic is made only when a question for it has come back.
    for (const d of drafts) if (!at.has(d.topic)) at.set(d.topic, await topicIn(c.id, { topic: d.topic }));
    const made = await many(
      `
        insert into questions (
          course_id,topic_id,difficulty,pool,created_by,material_id,generator,source,status,text,kind,
            options,correct,key,explanation,source_quote,quote_verified
        )
        select $1,d.topic_id,d.difficulty,$2,$3,$4,$5,'ai','pending', d.question, d.kind, d.options,
          d.correct, nullif(d.key, 'null'::jsonb), d.explanation, d.source_quote, d.quote_verified
        from jsonb_to_recordset($6::jsonb) as d(
          topic_id int, difficulty text, question text, kind text, options jsonb, correct int, key jsonb,
            explanation text, source_quote text, quote_verified boolean
        )
        returning *
      `,
      [
        c.id,
        b.pool,
        req.user.id,
        material?.id ?? null,
        generator,
        JSON.stringify(drafts.map((d) => ({ ...d, topic_id: at.get(d.topic).id }))),
      ],
    );
    const name = new Map([...at.values()].map((t) => [t.id, t.name])),
      part = made.map((q) => ({ ...q, topic: name.get(q.topic_id), material: material?.title ?? null }));
    rows.push(...part);
    if (lines) say({ questions: part, generator, requested: b.count });
  };
  try {
    const { generator } = await generateQuestions({
      course: c.title,
      topics,
      level: b.difficulty,
      kinds: b.kinds,
      count: b.count,
      wish: b.wish,
      sourceText,
      notes: await notesOf(c.id, topics),
      existing,
      part: (drafts, by) => (turn = turn.then(() => keep(drafts, by))),
      gone: () => lines && closed,
    });
    const sum = { created: rows.length, requested: b.count, generator };
    if (!lines) return res.status(201).json({ ...sum, questions: rows });
    say({ done: true, ...sum });
  } catch (e) {
    if (!res.headersSent) throw e;
    console.error('AI questions stopped:', e.message);
    say({ error: 'Something went wrong, so not all questions were written. The ones you see are kept.' });
  }
  res.end();
});

/** Everything below needs a real AI. Nothing is stored: the answer goes to the page of the teacher, who decides. */
const withAi = async (req) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  if (!aiReady()) fail(503, 'No AI key is set yet. The main admin sets one under System.');
  return { c, count: (what) => countAi(req, 'ai.help', `${c.code}: ${what}`) };
};
r.post('/courses/:id/ai/check', staff, async (req, res) => {
  const { c, count } = await withAi(req),
    { questions } = check(
      z.object({
        questions: z
          .array(QuestionIn.and(z.object({ source_quote: z.string().max(600).nullish() })))
          .min(1)
          .max(100),
      }),
      req.body,
    );
  await count(`solved ${questions.length} questions`);
  res.json({ results: await solveQuestions({ course: c.title, questions }) });
});
r.post('/courses/:id/ai/change', staff, async (req, res) => {
  const { c, count } = await withAi(req),
    b = check(
      z.object({
        question: QuestionIn.nullable().default(null),
        how: z.enum(CHANGES),
        wish: z.string().trim().max(500).default(''),
        topic: z.string().trim().max(100).default(''),
      }),
      req.body,
    );
  if (b.how === 'wish' ? !b.wish : !b.question)
    fail(400, b.how === 'wish' ? 'Say what you want.' : 'Write the question first.');
  if (b.how === 'options' && (b.question.kind === 'number' || b.question.options.length < 3))
    fail(400, 'This kind of question has no other options.');
  await count('one question');
  res.json(await changeWithAi({ course: c.title, topic: b.topic, question: b.question, how: b.how, wish: b.wish }));
});
r.post('/courses/:id/ai/read', staff, upload.single('file'), async (req, res) => {
  const { c, count } = await withAi(req),
    { text: typed } = check(z.object({ text: z.string().trim().max(120_000).default('') }), req.body);
  const image = req.file ? readPicture(req.file) : null;
  if (!image && typed.length < 20) fail(400, 'Paste some questions or choose a photo first.');
  await count(image ? 'read a photo of a paper' : 'read a pasted paper');
  res.json(await readPaper({ course: c.title, text: typed, image }));
});

r.patch('/questions/:id', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  await assertNotFrozen(q);
  const b = check(QuestionIn, req.body),
    t = await topicIn(q.course_id, b);
  if (b.pool === 'practice' && (await one('select 1 from assessment_questions where question_id=$1', [q.id])))
    fail(409, 'Remove this question from its draft assessment before moving it to practice.');
  await changeQuestion(q.id, t.id, b);
  res.json({ ok: true });
});

r.post('/questions/:id/review', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  const { decision } = check(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body);
  if (decision === 'rejected' && (await one('select 1 from assessment_questions where question_id=$1', [q.id])))
    fail(409, 'This question is used in an assessment. Remove it there first.');
  await one('update questions set status=$2, reviewed_by=$3, reviewed_at=now() where id=$1 returning id', [
    q.id,
    decision,
    req.user.id,
  ]);
  await log(req.user.id, `question.${decision}`, q.text.slice(0, 120));
  res.json({ ok: true });
});
/** Several drafts at once, so that a paper of twenty questions needs one click and one request. */
r.post('/courses/:id/questions/approve', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const { ids } = check(z.object({ ids: z.array(z.number().int()).min(1).max(100) }), req.body);
  const done = await many(
    `
      update questions
      set status='approved', reviewed_by=$3, reviewed_at=now()
      where course_id=$1 and status='pending' and id = any($2::int[])
      returning id
    `,
    [c.id, ids, req.user.id],
  );
  if (done.length) await log(req.user.id, 'question.approved', `${c.code}: ${done.length} questions`);
  res.json({ ids: done.map((q) => q.id) });
});
r.delete('/questions/:id', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  if (await one('select 1 from assessment_questions where question_id=$1', [q.id]))
    fail(409, 'This question is used in an assessment, so it cannot be deleted.');
  await one('delete from questions where id=$1 returning id', [q.id]);
  res.json({ ok: true });
});
export default r;
