import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id, text } from '../http.js';
import { aiLabel, aiReady, generateQuestions } from '../ai.js';

const r = Router();
const staff = allow('admin', 'instructor');
const DAILY_AI_LIMIT = Number(process.env.AI_DAILY_LIMIT || 40); // protects the free AI quota

export const QuestionIn = z.object({
  topic_id: z.number().int(), text: text(1000),
  options: z.array(text(400)).length(4).refine((o) => new Set(o.map((x) => x.toLowerCase())).size === 4, 'must all be different'),
  correct: z.number().int().min(0).max(3), explanation: z.string().trim().max(1500).default(''),
  difficulty: z.enum(['easy', 'medium', 'hard']), pool: z.enum(['exam', 'practice']).default('exam'),
});
const topicIn = async (courseId, topicId) =>
  (await one('select id, name from topics where id=$1 and course_id=$2', [topicId, courseId])) ?? fail(400, 'Choose a topic from this course.');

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
  await topicIn(c.id, b.topic_id);
  res.status(201).json(await one(
    `insert into questions (course_id,topic_id,text,options,correct,explanation,difficulty,pool,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [c.id, b.topic_id, b.text, JSON.stringify(b.options), b.correct, b.explanation, b.difficulty, b.pool, req.user.id]));
});

r.post('/courses/:id/questions/generate', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(z.object({ topic_id: z.number().int(), difficulty: z.enum(['easy', 'medium', 'hard']), count: z.number().int().min(1).max(10), material_id: z.number().int().nullable().default(null), pool: z.enum(['exam', 'practice']).default('exam') }), req.body);
  const topic = await topicIn(c.id, b.topic_id);
  const used = await one(`select count(*)::int as n from activity where user_id=$1 and action='ai.generate' and created_at > now() - interval '24 hours'`, [req.user.id]);
  if (used.n >= DAILY_AI_LIMIT) fail(429, `You have used all ${DAILY_AI_LIMIT} AI requests for today. Try again tomorrow, or write questions by hand.`);
  let material = null;
  if (b.material_id) {
    material = await one('select id, title, body from materials where id=$1 and course_id=$2', [b.material_id, c.id]);
    if (!material) fail(400, 'Choose a material from this course.');
    if ((material.body ?? '').trim().length < 200) fail(400, 'This material has too little readable text. Scanned PDFs and links cannot be used.');
  }
  const existing = (await many('select text from questions where topic_id=$1 order by id desc', [topic.id])).map((q) => q.text);
  await log(req.user.id, 'ai.generate', `${c.code}: ${b.count} ${b.difficulty} on ${topic.name}`);
  // With no AI service we still try the topic's own notes, so the feature never dead-ends.
  let sourceText = material?.body;
  if (!sourceText && !aiReady()) sourceText = (await many('select body from materials where topic_id=$1 and body is not null', [topic.id])).map((m) => m.body).join('\n') || undefined;
  const { drafts, generator } = await generateQuestions({ course: c.title, topic: topic.name, difficulty: b.difficulty, count: b.count, sourceText, existing });
  const rows = await many(
    `insert into questions (course_id,topic_id,difficulty,pool,created_by,material_id,generator,source,status,text,options,correct,explanation,source_quote,quote_verified)
     select $1,$2,$3,$4,$5,$6,$7,'ai','pending', d.question, d.options, d.correct_index, d.explanation, d.source_quote, d.quote_verified
     from jsonb_to_recordset($8::jsonb) as d(question text, options jsonb, correct_index int, explanation text, source_quote text, quote_verified boolean) returning id`,
    [c.id, topic.id, b.difficulty, b.pool, req.user.id, material?.id ?? null, generator, JSON.stringify(drafts)]);
  res.status(201).json({ created: rows.length, requested: b.count, generator });
});

r.patch('/questions/:id', staff, async (req, res) => {
  const q = await questionFor(req.user, req.params.id);
  await assertNotFrozen(q);
  const b = check(QuestionIn, req.body);
  await topicIn(q.course_id, b.topic_id);
  if (b.pool === 'practice' && await one('select 1 from assessment_questions where question_id=$1', [q.id])) fail(409, 'Remove this question from its draft assessment before moving it to practice.');
  await one(`update questions set topic_id=$2,text=$3,options=$4,correct=$5,explanation=$6,difficulty=$7,pool=$8 where id=$1 returning id`,
    [q.id, b.topic_id, b.text, JSON.stringify(b.options), b.correct, b.explanation, b.difficulty, b.pool]);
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
