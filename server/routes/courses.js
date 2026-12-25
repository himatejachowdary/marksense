import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { allow } from '../auth.js';
import { BatchIds, check, courseFor, fail, id, sitting, targets, text } from '../http.js';
import { askMaterial } from '../ai.js';
import { PROGRESS } from '../analytics.js';
import { publish } from '../live.js';
import { toBin } from '../bin.js';
import { readUpload, upload } from '../upload.js';
import { topicIn } from './questions.js';

const r = Router();
const staff = allow('admin', 'instructor');

r.get('/courses', async (req, res) => {
  const q = check(
    z.object({
      search: z.string().trim().max(100).default(''),
      archived: z.enum(['', 'yes']).default(''),
      brief: z.enum(['', 'yes']).default(''),
      department: z.string().max(12).default(''),
    }),
    req.query,
  );
  // `brief` is for lists to choose from: names and sections, without the counting. w.whole spares people who
  // see everything the check of every student.
  res.json(
    await many(
      `
        select c.id, c.code, c.title, c.description, c.archived, c.instructor_id, c.department_id, c.year,
          d.code as department_code, d.name as department, d.school, teachers_of($2, c.id) as instructor_name,
          w.whole,
          coalesce(
            (
              select json_agg(
                json_build_object(
                  'id', b.id, 'name', b.name, 'students',
                    (select count(*)::int from enrollments n where n.batch_id=b.id)
                )
                order by b.name, b.id
              )
              from batches b
              where b.course_id=c.id and (w.whole or sees_batch($2, c.id, b.id))
            ),
              '[]'
          ) as batches${
            q.brief
              ? ''
              : `
             ,
               (
                 select count(*)::int
                 from enrollments e
                 where e.course_id=c.id and ($1 = 'student' or w.whole or sees_seat($2, c.id, e.student_id))
               ) as students,
               (select count(*)::int from materials m where m.course_id=c.id) as materials,
               (
                 select count(*)::int
                 from assessment_state s
                 where s.course_id=c.id and s.phase='open' and (w.whole or sees_test($2, s.id))
               ) as open_assessments,
               ${PROGRESS(2, 'w.whole')} as progress,
               (
                 select round(avg(t.pct)::numeric,1)::float8
                 from attempts t
                 join assessment_state s on s.id=t.assessment_id
                 where s.course_id=c.id and t.counts and t.submitted_at is not null
                   and (w.whole or sees_seat($2, c.id, t.student_id)) and ($1 <> 'student' or s.released)
               ) as average,
               case
                 when $1 <> 'student'
                   then (select count(*)::int from questions q where q.course_id=c.id and q.status='pending')
               end as pending_questions
           `
          }
        from courses c
        left join departments d on d.id=c.department_id
        cross join lateral (select whole_course($2, c.id) as whole offset 0) w
        where $1::text is not null and sees_course($2, c.id) and ($5='' or c.department_id::text=$5)
          and c.archived = ($4='yes')
          and (
            $3='' or c.title ilike '%'||$3||'%' or c.code ilike '%'||$3||'%'
              or teachers_of($2, c.id) ilike '%'||$3||'%'
          )
        order by c.code
      `,
      [req.user.role, req.user.id, q.search, req.user.role === 'student' ? '' : q.archived, q.department],
    ),
  );
});

r.get('/courses/:id', async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  const topics = await many('select id, name from topics where course_id=$1 order by id', [c.id]);
  const materials = await many(
    `
      select m.id, m.title, m.kind, m.topic_id, t.name as topic, m.file_name, m.url, m.created_at,
        length(m.body) as text_length,
        exists (select 1 from material_views v where v.material_id=m.id and v.student_id=$2) as opened,
        coalesce(
          (select v.pct from material_views v where v.material_id=m.id and v.student_id=$2), 0
        ) as read_pct,
        (
          select count(*)::int
          from material_views v
          where v.material_id=m.id and sees_seat($2, m.course_id, v.student_id)
        ) as readers
      from materials m
      left join topics t on t.id=m.topic_id
      where m.course_id=$1
      order by m.topic_id nulls last, m.id
    `,
    [c.id, req.user.id],
  );
  if (req.user.role === 'student') materials.forEach((m) => delete m.readers);
  const { progress } = await one(`select ${PROGRESS(2)} as progress from courses c where c.id=$1`, [c.id, req.user.id]);
  res.json({ ...c, progress, topics, materials });
});

// ---- topics ----
r.post('/courses/:id/topics', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const { name } = check(z.object({ name: text(100) }), req.body);
  res
    .status(201)
    .json(await one('insert into topics (course_id,name) values ($1,$2) returning id, name', [c.id, name]));
});
async function topicFor(user, topicId) {
  const t = await one('select * from topics where id=$1', [id(topicId)]);
  if (!t) fail(404, 'Topic not found');
  await courseFor(user, t.course_id, { write: true });
  return t;
}
r.patch('/topics/:id', staff, async (req, res) => {
  const t = await topicFor(req.user, req.params.id);
  const { name } = check(z.object({ name: text(100) }), req.body);
  res.json(await one('update topics set name=$2 where id=$1 returning id, name', [t.id, name]));
});
r.delete('/topics/:id', staff, async (req, res) => {
  const t = await topicFor(req.user, req.params.id);
  if (await one('select 1 from questions where topic_id=$1', [t.id]))
    fail(409, 'This topic has questions, so it cannot be deleted.');
  await one('delete from topics where id=$1 returning id', [t.id]);
  res.json({ ok: true });
});

// ---- materials ----
r.post('/courses/:id/materials', staff, upload.single('file'), async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const b = check(
    z.object({
      title: text(200),
      kind: z.enum(['note', 'file', 'link']),
      topic_id: z.coerce.number().int().positive('choose a topic').optional(),
      topic: z.string().trim().max(100).optional(),
      body: z.string().max(100_000).optional(),
      url: z.string().max(1000).optional(),
    }),
    req.body,
  );
  if (b.topic_id) await topicIn(c.id, b);
  else if (!b.topic) fail(400, 'Choose a topic, or write a new one.');
  let f = {};
  if (b.kind === 'note' && !b.body?.trim()) fail(400, 'Write something in the note.');
  if (b.kind === 'link' && !/^https?:\/\/\S+$/i.test(b.url ?? ''))
    fail(400, 'Enter a full link starting with https://');
  if (b.kind === 'file') {
    if (!req.file) fail(400, 'Choose a file to upload.');
    f = await readUpload(req.file);
  }
  const t = await topicIn(c.id, b); // a new topic is made only when everything else is right
  const m = await one(
    `
      insert into materials (course_id,topic_id,title,kind,body,url,file_name,mime,file_data)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      returning id, title
    `,
    [
      c.id,
      t.id,
      b.title,
      b.kind,
      b.kind === 'note' ? b.body : (f.body ?? null),
      b.kind === 'link' ? b.url : null,
      f.name ?? null,
      f.mime ?? null,
      f.mime ? req.file.buffer : null,
    ],
  );
  await log(req.user.id, 'material.add', `${c.code}: ${m.title}`);
  publish('material', {
    course: c.id,
    by: req.user.id,
    title: m.title,
    text: `is new in ${c.title}`,
    url: `/materials/${m.id}`,
  });
  res.status(201).json({ ...m, text_length: f.body?.trim().length });
});

async function materialFor(user, mid, write = false) {
  const m = await one(
    'select id, course_id, topic_id, title, kind, body, url, file_name, mime from materials where id=$1',
    [id(mid)],
  );
  if (!m) fail(404, 'Material not found');
  const course = await courseFor(user, m.course_id, { write });
  return { ...m, course_code: course.code, course_title: course.title };
}
r.get('/materials/:id', async (req, res) => {
  const m = await materialFor(req.user, req.params.id);
  if (req.user.role === 'student') {
    // A file or a link is read outside this page, so opening it counts in full. A note counts as far as it was
    // scrolled.
    if (
      await one(
        `
          insert into material_views (material_id, student_id, pct)
          values ($1,$2,$3)
          on conflict do nothing
          returning 1
        `,
        [m.id, req.user.id, m.kind === 'note' ? 0 : 100],
      )
    )
      await log(req.user.id, 'material.open', `${m.course_code}: ${m.title}`);
    m.read_pct = (
      await one('select pct from material_views where material_id=$1 and student_id=$2', [m.id, req.user.id])
    ).pct;
  }
  m.has_text = (m.body ?? '').trim().length >= 40;
  if (m.kind !== 'note') delete m.body;
  res.json(m);
});
r.put('/materials/:id/progress', allow('student'), async (req, res) => {
  const { pct } = check(z.object({ pct: z.number().int().min(0).max(100) }), req.body);
  const m = await materialFor(req.user, req.params.id);
  res.json(
    (await one('update material_views set pct=greatest(pct, $3) where material_id=$1 and student_id=$2 returning pct', [
      m.id,
      req.user.id,
      pct,
    ])) ?? fail(409, 'Open the material first.'),
  );
});
r.get('/materials/:id/file', async (req, res) => {
  const m = await materialFor(req.user, req.params.id);
  if (m.kind !== 'file') fail(404, 'No file here');
  const { file_data } = await one('select file_data from materials where id=$1', [m.id]);
  res.set({
    'Content-Type': `${m.mime}${m.mime.startsWith('text') ? '; charset=utf-8' : ''}`,
    'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(m.file_name)}`,
  });
  res.send(Buffer.from(file_data));
});
r.patch('/materials/:id', staff, async (req, res) => {
  const m = await materialFor(req.user, req.params.id, true);
  const b = check(z.object({ title: text(200), body: z.string().max(100_000) }).partial(), req.body);
  await one('update materials set title=$2, body=$3 where id=$1 returning id', [
    m.id,
    b.title ?? m.title,
    m.kind === 'note' ? (b.body ?? m.body) : m.body,
  ]);
  res.json({ ok: true });
});
r.delete('/materials/:id', staff, async (req, res) => {
  const m = await materialFor(req.user, req.params.id, true);
  await toBin('material', m.id, req.user.id);
  await log(req.user.id, 'material.delete', `${m.course_code}: ${m.title}`);
  res.json({ ok: true });
});
// ---- ask about a material ----
r.post('/materials/:id/ask', async (req, res) => {
  const { question } = check(z.object({ question: text(400, 3) }), req.body);
  const m = await materialFor(req.user, req.params.id);
  if (await sitting(req.user, m.course_id))
    fail(409, 'You can ask again once you have handed in the test you are sitting.');
  if ((m.body ?? '').trim().length < 40) fail(409, 'This material has no text to search.');
  const used = await one(
    `
      select count(*)::int as n
      from activity
      where user_id=$1 and action='ai.ask' and created_at > now() - interval '24 hours'
    `,
    [req.user.id],
  );
  if (used.n >= 30) fail(429, 'You can ask 30 questions a day. Try again tomorrow.');
  await log(req.user.id, 'ai.ask', `${m.course_code}: ${m.title}`); // the question itself is not stored
  res.json(await askMaterial({ title: m.title, text: m.body, question }));
});

// ---- announcements ----
r.get('/courses/:id/announcements', async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  res.json(
    await many(
      `
        select a.id, a.body, a.created_at, u.name as author, b.name as section
        from announcements a
        left join users u on u.id=a.author_id
        left join batches b on b.id=a.batch_id
        where a.course_id=$1 and sees_batch($2, a.course_id, a.batch_id)
        order by a.id desc
        limit 50
      `,
      [c.id, req.user.id],
    ),
  );
});
r.post('/courses/:id/announcements', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id, { write: true });
  const { body, batch_ids } = check(z.object({ body: text(2000), batch_ids: BatchIds }), req.body);
  const to = targets(c, batch_ids);
  const [a] = await many(
    'insert into announcements (course_id, author_id, body, batch_id) select $1,$2,$3, unnest($4::int[]) returning id',
    [c.id, req.user.id, body, to],
  );
  await log(req.user.id, 'announcement', `${c.code}: ${body.slice(0, 80)}`);
  publish('news', {
    course: c.id,
    batches: to,
    by: req.user.id,
    title: c.title,
    text: body.slice(0, 120),
    url: `/courses/${c.id}?tab=news`,
    mail: {
      subject: `${c.title}: a message from ${req.user.name}`,
      lines: [body],
      button: ['Open the course', `/courses/${c.id}?tab=news`],
    },
  });
  res.status(201).json(a);
});
r.delete('/announcements/:id', staff, async (req, res) => {
  const a = await one('select * from announcements where id=$1', [id(req.params.id)]);
  if (!a) fail(404, 'Announcement not found');
  const c = await courseFor(req.user, a.course_id, { write: true });
  if (a.batch_id ? !c.batches.some((b) => b.id === a.batch_id) : !c.whole && c.batches.length)
    fail(404, 'Announcement not found');
  await toBin('announcement', a.id, req.user.id);
  res.json({ ok: true });
});
export default r;
