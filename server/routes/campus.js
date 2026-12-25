import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { allow } from '../auth.js';
import { check, fail, id, text } from '../http.js';
import { releasedResults, topicMastery, WEAK_BELOW } from '../analytics.js';
import { sectionFor } from './college.js';

// Around the classroom: the weekly timetable, what students think of a course, and a one-page progress report.
const r = Router();
const admin = allow('admin'),
  student = allow('student');

// ---- timetable ----
const SLOTS = `
  select t.id, t.section_id, t.day, t.period, t.room, c.id as course_id, c.code, c.title,
    section_name(t.section_id) as section, u.name as teacher
  from timetable t
  join courses c on c.id=t.course_id
  join batches b on b.course_id=t.course_id and b.section_id=t.section_id
  left join users u on u.id=b.instructor_id
`;
r.get('/timetable', async (req, res) => {
  const me = req.user;
  if (me.role === 'student')
    return res.json({
      slots: await many(`${SLOTS} where t.section_id=(select section_id from users where id=$1)`, [me.id]),
    });
  if (me.role === 'instructor') return res.json({ slots: await many(`${SLOTS} where b.instructor_id=$1`, [me.id]) });
  const sections = await many(
    `
      select s.id, d.name as department, section_name(s.id) as name
      from sections s
      join departments d on d.id=s.department_id
      where ($1::int is null or s.department_id=$1) and exists (select 1 from batches b where b.section_id=s.id)
      order by d.name, s.year, section_order(s.name)
    `,
    [me.department_id],
  );
  const wanted = Number(req.query.section) || sections[0]?.id;
  if (!wanted) return res.json({ sections, slots: [], subjects: [] });
  const s = await sectionFor(me, wanted);
  res.json({
    sections,
    section: s.id,
    slots: await many(`${SLOTS} where t.section_id=$1`, [s.id]),
    subjects: await many(
      `
        select c.id, c.code, c.title, u.name as teacher
        from batches b
        join courses c on c.id=b.course_id
        left join users u on u.id=b.instructor_id
        where b.section_id=$1 and not c.archived
        order by c.code
      `,
      [s.id],
    ),
  });
});

const Slot = z.object({
  day: z.number().int().min(1).max(6),
  period: z.number().int().min(1).max(7),
  course_id: z.number().int().nullable(),
  room: z.string().trim().max(40).default(''),
});
r.put('/admin/timetable/:section', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.section),
    b = check(Slot, req.body);
  if (!b.course_id) {
    await one('delete from timetable where section_id=$1 and day=$2 and period=$3 returning id', [
      s.id,
      b.day,
      b.period,
    ]);
    return res.json({ ok: true });
  }
  const seat =
    (await one('select * from batches where section_id=$1 and course_id=$2', [s.id, b.course_id])) ??
    fail(400, 'This section does not take that subject.');
  // Nobody can stand in two rooms at once.
  const clash =
    seat.instructor_id &&
    (await one(`${SLOTS} where b.instructor_id=$1 and t.day=$2 and t.period=$3 and t.section_id<>$4 limit 1`, [
      seat.instructor_id,
      b.day,
      b.period,
      s.id,
    ]));
  if (clash) fail(409, `${clash.teacher} already teaches ${clash.code} to ${clash.section} in that hour.`);
  await one(
    `
      insert into timetable (section_id, day, period, course_id, room)
      values ($1,$2,$3,$4,$5)
      on conflict (section_id, day, period) do update set course_id=excluded.course_id, room=excluded.room
      returning id
    `,
    [s.id, b.day, b.period, b.course_id, b.room],
  );
  res.json({ ok: true });
});

// ---- course feedback ----
const ENOUGH = 3; // with fewer answers, a comment would point at its writer
r.get('/feedback', async (req, res) => {
  if (req.user.role === 'student')
    return res.json(
      await many(
        `
          select c.id, c.code, c.title, teachers_of($1, c.id) as teacher, f.rating, f.comment
          from enrollments e
          join courses c on c.id=e.course_id
          left join feedback f on f.course_id=c.id and f.student_id=$1
          where e.student_id=$1 and not c.archived
          order by c.code
        `,
        [req.user.id],
      ),
    );
  res.json(
    await many(
      `
        select c.id, c.code, c.title, teachers_of($1, c.id) as teacher, count(f.id)::int as answers,
          case when count(f.id) >= $2 then round(avg(f.rating),1)::float8 end as rating,
          case when count(f.id) >= $2 then
            coalesce(json_agg(f.comment order by f.comment) filter (where f.comment <> ''), '[]')
          else '[]' end as comments
        from courses c
        left join feedback f on f.course_id=c.id
        where sees_course($1, c.id) and not c.archived
        group by c.id
        order by c.code
      `,
      [req.user.id, ENOUGH],
    ),
  );
});
r.put('/feedback/:course', student, async (req, res) => {
  const course = id(req.params.course);
  if (!(await one('select 1 from enrollments where course_id=$1 and student_id=$2', [course, req.user.id])))
    fail(404, 'Course not found');
  const b = check(z.object({ rating: z.number().int().min(1).max(5), comment: text(500).or(z.literal('')) }), req.body);
  await one(
    `
      insert into feedback (course_id, student_id, rating, comment)
      values ($1,$2,$3,$4)
      on conflict (course_id, student_id) do update set rating=excluded.rating, comment=excluded.comment
      returning id
    `,
    [course, req.user.id, b.rating, b.comment],
  );
  res.json({ ok: true });
});

// ---- progress report ----
/** For the student and for an admin of their department. Released results only: it may be shown to parents. */
r.get('/report-card/:id', allow('admin', 'student'), async (req, res) => {
  const wanted = req.params.id === 'me' ? req.user.id : id(req.params.id);
  if (req.user.role === 'student' && wanted !== req.user.id) fail(404, 'Not found');
  const u =
    (await one(
      `
        select u.id, u.name, u.roll_no, d.name as department, section_name(u.section_id) as section
        from users u
        left join departments d on d.id=u.department_id
        where u.id=$1 and u.role='student' and (u.id=$2 or sees_person($2, u.id))
      `,
      [wanted, req.user.id],
    )) ?? fail(404, 'Not found');
  const attendance = await many(
    `
      select c.code, c.title,
        count(*) filter (where x.status in ('present','late'))::int as came,
        count(*) filter (where x.status <> 'excused')::int as held
      from attendance x
      join class_sessions s on s.id=x.session_id
      join courses c on c.id=s.course_id
      where x.student_id=$1 and not c.archived
      group by c.id
      order by c.code
    `,
    [u.id],
  );
  const weak = (await topicMastery(u.id, { releasedOnly: true })).filter((m) => m.pct < WEAK_BELOW);
  if (req.user.id !== u.id) await log(req.user.id, 'report.open', `Progress report of ${u.name}`);
  res.json({ ...u, results: await releasedResults(u.id), attendance, weak });
});

export default r;
