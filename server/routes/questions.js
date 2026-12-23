import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id, text } from '../http.js';
import { aiLabel, aiReady, generateQuestions } from '../ai.js';
import { readUpload, upload } from '../upload.js';

const r = Router();
const staff = allow('admin', 'instructor');
const DAILY_AI_LIMIT = Number(process.env.AI_DAILY_LIMIT || 40); // protects the free AI quota

export const QuestionIn = z.object({
  topic_id: z.number().int().optional(), topic: z.string().trim().max(100).optional(), text: text(1000),
  options: z.array(text(400)).length(4).refine((o) => new Set(o.map((x) => x.toLowerCase())).size === 4, 'must all be different'),
  correct: z.number().int().min(0).max(3), explanation: z.string().trim().max(1500).default(''),
  difficulty: z.enum(['easy', 'medium', 'hard']), pool: z.enum(['exam', 'practice']).default('exam'),
});
/** The topic of a question: one of the course, or a new name, which becomes a topic of the course. */
export async function topicIn(courseId, { topic_id, topic }, c) {
  if (topic_id) return (await one('select id, name from topics where id=$1 and course_id=$2', [topic_id, courseId], c)) ?? fail(400, 'Choose a topic from this course.');
  if (!topic) fail(400, 'Choose a topic, or write a new one.');
  return (await one('select id, name from topics where course_id=$1 and lower(name)=lower($2) order by id limit 1', [courseId, topic], c)) ?? one('insert into topics (course_id,name) values ($1,$2) returning id, name', [courseId, topic], c);
}
/** Counts one request against the daily limit and finds the text the AI should work from: a material, an uploaded file or pasted text. */
export async function aiSource(req, c, b, what) {
  const used = await one(`select count(*)::int as n from activity where user_id=$1 and action='ai.generate' and created_at > now() - interval '24 hours'`, [req.user.id]);
  if (used.n >= DAILY_AI_LIMIT) fail(429, `You have used all ${DAILY_AI_LIMIT} AI requests for today. Try again tomorrow, or write questions by hand.`);
  let material = null, sourceText;
  if (req.file) sourceText = (await readUpload(req.file)).body;
  else if (b.source_text) sourceText = b.source_text;
  else if (b.material_id) {
    material = await one('select id, title, body from materials where id=$1 and course_id=$2', [b.material_id, c.id]) ?? fail(400, 'Choose a material from this course.');
    sourceText = material.body ?? '';
  }
  if (sourceText !== undefined && sourceText.trim().length < 200) fail(400, 'There is too little readable text to work from. Scanned PDFs and links cannot be used.');
  await log(req.user.id, 'ai.generate', `${c.code}: ${what}`);
  return { material, sourceText };
}
/** Form fields arrive as text when a file is sent along. */
const number = z.coerce.number().int();
export const AiIn = { topic_id: number.optional(), topic: z.string().trim().max(100).optional(), difficulty: z.enum(['easy', 'medium', 'hard']), material_id: number.nullable().optional(), source_text: z.string().trim().max(200_000).optional() };

async function questionFor(user, qid) {
  const q = await one('select * from questions where id=$1', [id(qid)]);
  if (!q) fail(404, 'Question not found');
  await courseFor(user, q.course_id, { write: true });
  return q;
}
/** Marks already given must stay explainable, so questions freeze once an assessment is published. */
async function assertNotFrozen(q) {
  if (await one(`select 1 from assessment_questions aq join assessments a on a.id=aq.assessment_id where aq.question_id=$1 and a.status='published'`, [q.id]))
    fail(409, 'This question is in a published assessment, so it can no longer be changed.');
}

r.get('/courses/:id/questions', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  const f = check(z.object({ search: z.string().trim().max(100).default(''), topic: z.string().default(''), difficulty: z.string().default(''), status: z.string().default(''), pool: z.string().default('') }), req.query);
  const rows = await many(
    `select q.*, t.name as topic, m.title as material,
       (select count(*)::int from assessment_questions aq where aq.question_id=q.id) as used_in,
       exists (select 1 from assessment_questions aq join assessments a on a.id=aq.assessment_id where aq.question_id=q.id and a.status='published') as frozen
     from questions q join topics t on t.id=q.topic_id left join materials m on m.id=q.material_id
     where q.course_id=$1 and ($2='' or q.text ilike '%'||$2||'%') and ($3='' or q.topic_id::text=$3)
       and ($4='' or q.difficulty=$4) and ($5='' or q.status=$5) and ($6='' or q.pool=$6)
     order by (q.status='pending') desc, q.id desc`, [c.id, f.search, f.topic, f.difficulty, f.status, f.pool]);
  res.json({ questions: rows, ai: { ready: aiReady(), label: aiLabel() } });
});

r.post('/courses/:id/questions', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(QuestionIn, req.body);
  const t = await topicIn(c.id, b);
  const q = await one(
    `insert into questions (course_id,topic_id,text,options,correct,explanation,difficulty,pool,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [c.id, t.id, b.text, JSON.stringify(b.options), b.correct, b.explanation, b.difficulty, b.pool, req.user.id]);
  res.status(201).json({ ...q, topic_id: t.id, topic: t.name });
});

r.post('/courses/:id/questions/generate', staff, upload.single('file'), async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(z.object({ ...AiIn, count: number.min(1).max(20), pool: z.enum(['exam', 'practice']).default('exam') }), req.body);
  const topic = await topicIn(c.id, b);
  const { material, sourceText: given } = await aiSource(req, c, b, `${b.count} ${b.difficulty} on ${topic.name}`);
  const existing = (await many('select text from questions where topic_id=$1 order by id desc', [topic.id])).map((q) => q.text);
  // With no AI service we still try the topic's own notes, so the feature never dead-ends.
  let sourceText = given;
  if (!sourceText && !aiReady()) sourceText = (await many('select body from materials where topic_id=$1 and body is not null', [topic.id])).map((m) => m.body).join('\n') || undefined;
  const { drafts, generator } = await generateQuestions({ course: c.title, topic: topic.name, difficulty: b.difficulty, count: b.count, sourceText, existing });
  const rows = await many(
    `insert into questions (course_id,topic_id,difficulty,pool,created_by,material_id,generator,source,status,text,options,correct,explanation,source_quote,quote_verified)
     select $1,$2,$3,$4,$5,$6,$7,'ai','pending', d.question, d.options, d.correct_index, d.explanation, d.source_quote, d.quote_verified
     from jsonb_to_recordset($8::jsonb) as d(question text, options jsonb, correct_index int, explanation text, source_quote text, quote_verified boolean) returning *`,
    [c.id, topic.id, b.difficulty, b.pool, req.user.id, material?.id ?? null, generator, JSON.stringify(drafts)]);
  res.status(201).json({ created: rows.length, requested: b.count, generator, questions: rows.map((q) => ({ ...q, topic: topic.name, material: material?.title ?? null })) });
});

r.patch('/questions/:id', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  await assertNotFrozen(q);
  const b = check(QuestionIn, req.body), t = await topicIn(q.course_id, b);
  if (b.pool === 'practice' && await one('select 1 from assessment_questions where question_id=$1', [q.id])) fail(409, 'Remove this question from its draft assessment before moving it to practice.');
  await one(`update questions set topic_id=$2,text=$3,options=$4,correct=$5,explanation=$6,difficulty=$7,pool=$8 where id=$1 returning id`,
    [q.id, t.id, b.text, JSON.stringify(b.options), b.correct, b.explanation, b.difficulty, b.pool]);
  res.json({ ok: true });
});

r.post('/questions/:id/review', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  const { decision } = check(z.object({ decision: z.enum(['approved', 'rejected']) }), req.body);
  if (decision === 'rejected' && await one('select 1 from assessment_questions where question_id=$1', [q.id])) fail(409, 'This question is used in an assessment. Remove it there first.');
  await one('update questions set status=$2, reviewed_by=$3, reviewed_at=now() where id=$1 returning id', [q.id, decision, req.user.id]);
  await log(req.user.id, `question.${decision}`, q.text.slice(0, 120));
  res.json({ ok: true });
});
r.delete('/questions/:id', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  if (await one('select 1 from assessment_questions where question_id=$1', [q.id])) fail(409, 'This question is used in an assessment, so it cannot be deleted.');
  await one('delete from questions where id=$1 returning id', [q.id]);
  res.json({ ok: true });
});
export default r;
