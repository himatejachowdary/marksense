import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow, mainAdmin } from '../auth.js';
import { departmentOf, picked } from '../scope.js';
import { check, fail, id } from '../http.js';
import { studyOf } from '../analytics.js';
import { aiLabel, aiReady, tryKey } from '../ai.js';
import { dropKey, keepKey, keyInfo } from '../settings.js';
import { fromBin, listBin } from '../bin.js';
import { openPages, sendAway } from '../live.js';
import { toCsv } from '../csv.js';
import { fullName, placeStudents, sectionFor } from './college.js';

// Reports that look across tests, classes and assignments, and the pages only an admin has.
const r = Router();
const staff = allow('admin', 'instructor'),
  admin = allow('admin');
const Filters = z.object({
  course: z.string().max(12).default(''),
  search: z.string().trim().max(100).default(''),
  format: z.enum(['json', 'csv']).default('json'),
});
/** $1 role, $2 user, $3 course or ''. The batch chosen in the filter comes last in each query, 0 for all sections. */
const MINE = `(not c.archived and $1::text is not null and sees_course($2, c.id) and ($3='' or c.id::text=$3))`;
const CAME = (t) =>
  `round(100.0*count(*) filter (where ${t}.status in ('present','late'))/nullif(count(*) filter (where ${t}.status <> 'excused'),0))::int`;
const send = (res, f, name, head, rows, cells) =>
  f.format === 'csv'
    ? res
        .set('Content-Disposition', `attachment; filename="marksense-${name}.csv"`)
        .type('text/csv')
        .send(toCsv([head, ...rows.map(cells)]))
    : res.json(rows);
const base = async (req) => {
  const f = await picked(check(Filters, req.query));
  return [f, [req.user.role, req.user.id, f.course]];
};

export const SIGNS = { marks: 50, fall: 15, attendance: 75, missed: 2, quiet: 10 };
/**
 * Students who may be drifting away. Every reason is a plain rule on stored records, written out next to the
 * name, so a teacher can disagree with it. There is no hidden score. What closed before somebody joined is not
 * held against them.
 */
r.get('/reports/watch', staff, async (req, res) => {
  const [f, p] = await base(req);
  const rows = await many(
    `
      with mine as (select c.id from courses c where ${MINE}),
        enrollments as (
          select e.*
          from public.enrollments e
          where e.course_id in (select id from mine) and sees_seat($2, e.course_id, e.student_id, $6)
        ),
        papers as (
          select t.student_id, t.pct,
            row_number() over (partition by t.student_id order by t.submitted_at desc) as k
          from attempts t
          join assessments a on a.id=t.assessment_id
          where t.counts and t.submitted_at is not null
            and exists (
              select 1 from enrollments e where e.course_id=a.course_id and e.student_id=t.student_id
            )
        )
      select u.id, u.name, u.roll_no, section_name(u.section_id) as section,
        (select min(e.course_id) from enrollments e where e.student_id=u.id) as course_id,
        (select round(avg(pct)::numeric,1)::float8 from papers x where x.student_id=u.id) as average,
        (select pct from papers x where x.student_id=u.id and k=1) as last,
        (select round(avg(pct)::numeric,1)::float8 from papers x where x.student_id=u.id and k > 1) as before,
        (
          select ${CAME('a')}
          from attendance a
          join class_sessions s on s.id=a.session_id
          where a.student_id=u.id
            and s.course_id in (select e.course_id from enrollments e where e.student_id=u.id)
        ) as attendance,
        (
          select count(*)::int
          from assessment_state s
          join enrollments e on e.course_id=s.course_id and e.student_id=u.id and test_for(s.id, e.batch_id)
          where s.phase='closed' and s.closes_at > u.created_at and s.course_id in (select id from mine)
            and not exists (select 1 from attempts t where t.assessment_id=s.id and t.student_id=u.id)
        ) as missed,
        (
          select count(*)::int
          from assignments a
          join enrollments e on e.course_id=a.course_id and e.student_id=u.id
            and (a.batch_id is null or a.batch_id=e.batch_id)
          where a.due_at < now() and a.due_at > u.created_at and a.course_id in (select id from mine)
            and not exists (select 1 from submissions s where s.assignment_id=a.id and s.student_id=u.id)
        ) as owed,
        u.created_at > now() - make_interval(days => $7) as is_new
      from users u
      where u.role='student' and u.active and (u.demo or not $4)
        and ($5='' or u.name ilike '%'||$5||'%' or u.roll_no ilike '%'||$5||'%')
        and exists (
          select 1 from enrollments e where e.student_id=u.id and e.course_id in (select id from mine)
        )
      order by u.roll_no
      limit 2000
    `,
    [...p, req.user.shared, f.search, f.batch, SIGNS.quiet],
  );
  const study = await studyOf(rows.map((x) => x.id));
  const list = rows
    .map((x) => {
      const s = study.get(x.id),
        last = s.days.at(-1)?.day,
        quiet = last ? Math.round((Date.parse(s.today) - Date.parse(last)) / 864e5) : null;
      const signs = [
        x.average != null && x.average < SIGNS.marks && `Average ${x.average}%`,
        x.before != null &&
          x.before - x.last >= SIGNS.fall &&
          `Last test ${Math.round(x.before - x.last)} points under their usual`,
        x.attendance != null && x.attendance < SIGNS.attendance && `Attendance ${x.attendance}%`,
        x.missed >= SIGNS.missed && `Missed ${x.missed} tests`,
        x.owed > 0 && `${x.owed} ${x.owed === 1 ? 'piece' : 'pieces'} of written work not handed in`,
        quiet == null ? !x.is_new && 'Has never studied here' : quiet >= SIGNS.quiet && `No study for ${quiet} days`,
      ].filter(Boolean);
      return { ...x, quiet, signs };
    })
    .filter((x) => x.signs.length)
    .sort((a, b) => b.signs.length - a.signs.length || (a.average ?? 101) - (b.average ?? 101));
  send(
    res,
    f,
    'watch-list',
    ['Roll number', 'Name', 'Section', 'Signs', 'Average %', 'Attendance %', 'Reasons'],
    list,
    (x) => [
      x.roll_no,
      x.name,
      x.section ?? '',
      x.signs.length,
      x.average ?? '',
      x.attendance ?? '',
      x.signs.join('; '),
    ],
  );
});

r.get('/reports/attendance', staff, async (req, res) => {
  const [f, p] = await base(req);
  const rows = await many(
    `
      select u.id, u.name, u.roll_no, c.id as course_id, c.code, b.name as batch, count(*)::int as held,
        count(*) filter (where a.status='present')::int as present,
        count(*) filter (where a.status='late')::int as late,
        count(*) filter (where a.status='absent')::int as absent,
        count(*) filter (where a.status='excused')::int as excused, ${CAME('a')} as pct,
        (array_agg(a.status order by s.starts_at desc))[1:8] as recent
      from attendance a
      join class_sessions s on s.id=a.session_id
      join courses c on c.id=s.course_id
      join users u on u.id=a.student_id
      join enrollments e on e.course_id=c.id and e.student_id=u.id
      left join batches b on b.id=e.batch_id
      where ${MINE} and sees_seat($2, c.id, u.id, $5)
        and ($4='' or u.name ilike '%'||$4||'%' or u.roll_no ilike '%'||$4||'%')
      group by u.id, c.id, b.name
      order by pct nulls last, u.roll_no
      limit 5000
    `,
    [...p, f.search, f.batch],
  );
  send(
    res,
    f,
    'attendance',
    ['Roll number', 'Name', 'Course', 'Section', 'Classes', 'Present', 'Late', 'Absent', 'Excused', 'Attendance %'],
    rows,
    (x) => [x.roll_no, x.name, x.code, x.batch ?? '', x.held, x.present, x.late, x.absent, x.excused, x.pct ?? ''],
  );
});

r.get('/reports/batches', staff, async (req, res) => {
  const [f, p] = await base(req);
  const rows = await many(
    `
      select b.id, b.name, u.name as teacher, c.id as course_id, c.code, c.title as course,
        (select count(*)::int from enrollments e where e.batch_id=b.id) as students,
        (
          select round(avg(t.pct)::numeric,1)::float8
          from attempts t
          join assessments a on a.id=t.assessment_id
          join enrollments e on e.student_id=t.student_id and e.batch_id=b.id
          where a.course_id=c.id and t.counts and t.submitted_at is not null
        ) as average,
        (
          select round(100.0*avg(t.passed::int))::int
          from attempts t
          join assessments a on a.id=t.assessment_id
          join enrollments e on e.student_id=t.student_id and e.batch_id=b.id
          where a.course_id=c.id and t.counts and t.submitted_at is not null
        ) as pass_rate,
        (
          select ${CAME('a')}
          from attendance a
          join class_sessions s on s.id=a.session_id
          join enrollments e on e.student_id=a.student_id and e.batch_id=b.id
          where s.course_id=c.id
        ) as attendance,
        (
          select round(100.0*count(s.id)/nullif(count(*),0))::int
          from assignments a
          join enrollments e on e.batch_id=b.id
          left join submissions s on s.assignment_id=a.id and s.student_id=e.student_id
          where a.course_id=c.id and a.due_at < now() and (a.batch_id is null or a.batch_id=b.id)
        ) as handed
      from batches b
      join courses c on c.id=b.course_id
      left join users u on u.id=b.instructor_id
      where ${MINE} and sees_batch($2, c.id, b.id) and ($5=0 or b.id=$5)
        and ($4='' or b.name ilike '%'||$4||'%' or c.title ilike '%'||$4||'%' or c.code ilike '%'||$4||'%')
      order by c.code, b.name
    `,
    [...p, f.search, f.batch],
  );
  send(
    res,
    f,
    'sections',
    [
      'Course',
      'Section',
      'Teacher',
      'Students',
      'Average %',
      'Pass rate %',
      'Attendance %',
      'Written work handed in %',
    ],
    rows,
    (x) => [
      x.code,
      x.name,
      x.teacher ?? '',
      x.students,
      x.average ?? '',
      x.pass_rate ?? '',
      x.attendance ?? '',
      x.handed ?? '',
    ],
  );
});

/** Every topic of every course, hardest first: what to teach again. */
r.get('/reports/topics', staff, async (req, res) => {
  const [f, p] = await base(req);
  const rows = await many(
    `
      select t.id, t.name as topic, c.id as course_id, c.code,
        round(100.0*sum(x.earned)/sum(x.marks),1)::float8 as pct, count(*)::int as students,
        count(*) filter (where 100.0*x.earned/x.marks < 50)::int as weak, sum(x.asked)::int as answers,
        (select count(*)::int from materials m where m.topic_id=t.id) as materials,
        (select count(*)::int from questions q where q.topic_id=t.id and q.status='approved') as questions,
        (select count(*)::int from doubts d where d.topic_id=t.id) as doubts
      from (
        select student_id, topic_id, sum(earned) as earned, sum(marks) as marks, sum(asked) as asked
        from topic_scores
        group by 1,2
      ) x
      join topics t on t.id=x.topic_id
      join courses c on c.id=t.course_id
      join enrollments e on e.course_id=c.id and e.student_id=x.student_id
      where ${MINE} and sees_seat($2, c.id, x.student_id, $5)
        and ($4='' or t.name ilike '%'||$4||'%' or c.code ilike '%'||$4||'%')
      group by t.id, c.id
      order by pct
      limit 1000
    `,
    [...p, f.search, f.batch],
  );
  send(
    res,
    f,
    'topics',
    ['Course', 'Topic', 'Average %', 'Students', 'Below 50%', 'Materials', 'Questions', 'Doubts'],
    rows,
    (x) => [x.code, x.topic, x.pct, x.students, x.weak, x.materials, x.questions, x.doubts],
  );
});

/** What each instructor has on their desk. Work done and work waiting, no ranking of people. */
r.get('/reports/instructors', admin, async (req, res) => {
  const [f] = await base(req);
  const TESTS = (x) =>
    `
      (
        not exists (select 1 from assessment_batches y where y.assessment_id=${x})
          or exists (
            select 1
            from assessment_batches y
            where y.assessment_id=${x} and teaches_in(u.id, c.id, y.batch_id)
          )
      )
    `;
  const own = (sql) => `(select count(*)::int from ${sql})`,
    mine = 'teaches_in(u.id, c.id) and not c.archived';
  const rows = await many(
    `
      select u.id, u.name, u.email, d.code as department,
        coalesce(
          (
            select string_agg(
              c.code || coalesce(
                ' ' || (
                  select string_agg(b.name, ' + ' order by b.name)
                  from batches b
                  where b.course_id=c.id and b.instructor_id=u.id
                ),
                  ''
              ),
                ', '
              order by c.code
            )
            from courses c
            where ${mine}
          ),
            ''
        ) as courses,
        ${own(`
        enrollments e join courses c on c.id=e.course_id where ${mine} and teaches_in(u.id, c.id, e.batch_id)
      `)} as seats, ${own(`materials m join courses c on c.id=m.course_id where ${mine}`)} as materials, ${own(`
        class_sessions s
        join courses c on c.id=s.course_id
        where ${mine} and teaches_in(u.id, c.id, s.batch_id) and s.starts_at < now()
      `)} as classes, ${own(`
        class_sessions s
        join courses c on c.id=s.course_id
        where ${mine} and teaches_in(u.id, c.id, s.batch_id) and s.starts_at < now()
          and not exists (select 1 from attendance a where a.session_id=s.id)
      `)} as no_attendance, ${own(`
        assessment_state s
        join courses c on c.id=s.course_id
        where ${mine} and ${TESTS('s.id')} and s.phase in ('open','closed')
      `)} as tests, ${own(`
        assessment_state s
        join courses c on c.id=s.course_id
        where ${mine} and ${TESTS('s.id')} and s.phase='closed' and not s.released
      `)} as to_release,
        ${own(`questions q join courses c on c.id=q.course_id where ${mine} and q.status='pending'`)} as to_review,
        ${own(`
        submissions x
        join assignments a on a.id=x.assignment_id
        join courses c on c.id=a.course_id
        where ${mine}
          and exists (
            select 1
            from enrollments e
            where e.course_id=c.id and e.student_id=x.student_id and teaches_in(u.id, c.id, e.batch_id)
          )
          and x.marked_at is null
      `)} as to_mark, ${own(`
        doubts d
        join courses c on c.id=d.course_id
        where ${mine} and teaches_in(u.id, c.id, d.batch_id) and d.accepted_reply is null
      `)} as doubts,
        (
          select round((avg(extract(epoch from a.released_at - a.closes_at))/86400)::numeric,1)::float8
          from assessments a
          join courses c on c.id=a.course_id
          where teaches_in(u.id, c.id) and ${TESTS('a.id')} and a.released_at > a.closes_at
        ) as release_days,
        (select max(created_at) from activity a where a.user_id=u.id) as last_seen
      from users u
      left join departments d on d.id=u.department_id
      where is_teacher(u.id) and u.active and sees_person($1, u.id) and ($3=0 or u.department_id=$3)
        and ($2='' or u.name ilike '%'||$2||'%')
      order by u.name
      limit 1000
    `,
    [req.user.id, f.search, departmentOf(req)],
  );
  send(
    res,
    f,
    'instructors',
    [
      'Name',
      'Department',
      'Courses',
      'Students',
      'Materials',
      'Classes held',
      'Without attendance',
      'Tests',
      'To release',
      'Questions to review',
      'Work to mark',
      'Open doubts',
      'Days until results',
    ],
    rows,
    (x) => [
      x.name,
      x.department ?? '',
      x.courses,
      x.seats,
      x.materials,
      x.classes,
      x.no_attendance,
      x.tests,
      x.to_release,
      x.to_review,
      x.to_mark,
      x.doubts,
      x.release_days ?? '',
    ],
  );
});

// ---- one person, everything on one page ----
r.get('/admin/users/:id/profile', admin, async (req, res) => {
  const u = await one(
    `
      select u.id, u.name, u.email, u.role, u.roll_no, u.active, u.shared, u.demo, u.created_at,
        u.extra_time_pct, u.totp_on as two_step, d.name as department, section_name(u.section_id) as section
      from users u
      left join departments d on d.id=u.department_id
      where u.id=$1 and sees_person($2, u.id)
    `,
    [id(req.params.id), req.user.id],
  );
  if (!u) fail(404, 'User not found');
  const p = [u.id],
    out = {
      ...u,
      activity: await many(
        'select id, action, detail, created_at from activity where user_id=$1 order by id desc limit 30',
        p,
      ),
      sign_ins: await many('select ok, device, at from sign_ins where user_id=$1 order by id desc limit 10', p),
    };
  if (u.role !== 'student')
    out.courses = await many(
      `
        select c.id, c.code, c.title, b.name as section,
          (
            select count(*)::int
            from enrollments e
            where e.course_id=c.id and (b.id is null or e.batch_id=b.id)
          ) as students
        from courses c
        left join batches b on b.course_id=c.id and b.instructor_id=$1
        where (c.instructor_id=$1 or b.id is not null) and not c.archived
        order by c.code, b.name
      `,
      p,
    );
  if (u.role === 'admin' && !out.courses.length) delete out.courses;
  if (u.role === 'student') {
    out.courses = await many(
      `
        select c.id, c.code, c.title, b.name as batch,
          (
            select round(avg(t.pct)::numeric,1)::float8
            from attempts t
            join assessments a on a.id=t.assessment_id
            where a.course_id=c.id and t.student_id=$1 and t.counts and t.submitted_at is not null
          ) as average,
          (
            select ${CAME('x')}
            from attendance x
            join class_sessions s on s.id=x.session_id
            where x.student_id=$1 and s.course_id=c.id
          ) as attendance,
          (
            select count(*)::int
            from assignments a
            where a.course_id=c.id and (a.batch_id is null or a.batch_id=e.batch_id) and a.due_at < now()
              and (
                a.due_at > (select created_at from users where id=$1)
                  or exists (select 1 from submissions s where s.assignment_id=a.id and s.student_id=$1)
              )
          ) as due,
          (
            select count(*)::int
            from submissions s
            join assignments a on a.id=s.assignment_id
            where s.student_id=$1 and a.course_id=c.id and a.due_at < now()
          ) as handed
        from enrollments e
        join courses c on c.id=e.course_id
        left join batches b on b.id=e.batch_id
        where e.student_id=$1 and not c.archived
        order by c.code
      `,
      p,
    );
    out.papers = await many(
      `
        select t.id, a.title, c.code, t.pct, t.passed, t.submitted_at
        from attempts t
        join assessments a on a.id=t.assessment_id
        join courses c on c.id=a.course_id
        where t.student_id=$1 and t.counts and t.submitted_at is not null
        order by t.submitted_at
      `,
      p,
    );
    out.study = (await studyOf(p)).get(u.id);
  }
  res.json(out);
});
/** The same change for many people at once. Admins and shared demo accounts are left out on purpose. */
r.post('/admin/users/bulk', admin, async (req, res) => {
  const b = check(
    z.object({
      ids: z.array(z.number().int()).min(1, 'choose at least one person').max(2000),
      action: z.enum(['activate', 'deactivate', 'enrol', 'section']),
      course_id: z.number().int().optional(),
      section_id: z.number().int().optional(),
    }),
    req.body,
  );
  const people = await many(
    "select id, role from users where id = any($1::int[]) and role <> 'admin' and not shared and sees_person($2, id)",
    [b.ids, req.user.id],
  );
  const c =
    b.action === 'enrol'
      ? await one(
          `
            select id, code
            from courses c
            where id=$1 and not archived and whole_course($2, id)
              and not exists (select 1 from batches b where b.course_id=c.id)
          `,
          [b.course_id ?? 0, req.user.id],
        )
      : null;
  if (b.action === 'enrol' && !c)
    fail(400, 'Choose a course without sections. Students join the others through their section.');
  if (b.action === 'section') {
    const s = await sectionFor(req.user, b.section_id ?? 0),
      who = people.filter((u) => u.role === 'student').map((u) => u.id);
    const moved = await tx(async (t) => {
      const done = await placeStudents(t, s, who);
      if (done) await log(req.user.id, 'section.students', `${done} students moved to ${fullName(s)}`, t);
      return done;
    });
    return res.json({ changed: moved, skipped: b.ids.length - moved });
  }
  const ids = people.filter((u) => b.action !== 'enrol' || u.role === 'student').map((u) => u.id);
  const leaving =
    b.action === 'deactivate'
      ? await many('select id, token_version from users where active and id = any($1::int[])', [ids])
      : [];
  const n = await tx(async (t) => {
    const done =
      b.action === 'enrol'
        ? await many(
            `
              insert into enrollments (course_id, student_id)
              select $1::int, unnest($2::int[])
              on conflict do nothing
              returning student_id
            `,
            [c.id, ids],
            t,
          )
        : await many(
            `
              update users
              set active=$2::boolean, token_version = token_version + case when $2::boolean then 0 else 1 end
              where id = any($1::int[]) and active <> $2::boolean
              returning id
            `,
            [ids, b.action === 'activate'],
            t,
          );
    if (done.length)
      await log(
        req.user.id,
        b.action === 'enrol' ? 'course.enroll' : 'user.update',
        b.action === 'enrol'
          ? `Added ${done.length} students to ${c.code}`
          : `${b.action === 'activate' ? 'Reactivated' : 'Deactivated'} ${done.length} people`,
        t,
      );
    return done.length;
  });
  leaving.forEach(sendAway);
  res.json({ changed: n, skipped: b.ids.length - ids.length });
});

// ---- recycle bin ----
r.get('/admin/bin', admin, async (req, res) => res.json(await listBin(req.user.id)));
r.post('/admin/bin/:id/restore', admin, async (req, res) => {
  const b = await fromBin(id(req.params.id), req.user.id);
  await log(req.user.id, 'bin.restore', b.title);
  res.json({ ok: true });
});
r.delete('/admin/bin/:id', admin, async (req, res) => {
  const b = await one('delete from bin where id=$1 and sees_course($2, course_id) returning title', [
    id(req.params.id),
    req.user.id,
  ]);
  if (b) await log(req.user.id, 'bin.delete', b.title);
  res.json({ ok: true });
});

// ---- is everything running? No keys, addresses or server names leave through here. ----
r.get('/admin/system', admin, mainAdmin, async (req, res) => {
  const n = await one(
    `
      select (select count(*)::int from sign_ins where ok and at > now() - interval '24 hours') as signed_in,
        (select count(*)::int from sign_ins where not ok and at > now() - interval '24 hours') as refused,
        (
          select count(*)::int
          from activity
          where action like 'ai.%' and created_at > now() - interval '7 days'
        ) as ai_week,
        pg_database_size(current_database())::float8 as bytes,
        (
          select count(*)::int from users where role in ('admin','instructor') and active and (demo or not $1)
        ) as staff,
        (
          select count(*)::int
          from users
          where role in ('admin','instructor') and active and totp_on and (demo or not $1)
        ) as two_step
    `,
    [req.user.shared],
  );
  const days = await many(`
      select to_char(d, 'YYYY-MM-DD') as day,
        (
          select count(*)::int from sign_ins s where s.ok and (s.at at time zone 'Asia/Kolkata')::date=d::date
        ) as signed_in,
        (
          select count(*)::int
          from sign_ins s
          where not s.ok and (s.at at time zone 'Asia/Kolkata')::date=d::date
        ) as refused
      from generate_series(
        (now() at time zone 'Asia/Kolkata')::date - 13, (now() at time zone 'Asia/Kolkata')::date,
          interval '1 day'
      ) d
      order by d
    `);
  const records = await one(
    `
      select (select count(*)::int from questions) as questions,
        (select count(*)::int from answers) as answers, (select count(*)::int from materials) as materials,
        (select count(*)::int from attendance) as attendance,
        (select count(*)::int from submissions) as submissions,
        (select count(*)::int from activity) as activity
    `,
  );
  res.json({
    ...n,
    days,
    records,
    ai: aiReady() ? aiLabel() : null,
    ai_key: (await keyInfo()) ?? null,
    can_set_key: !req.user.shared && !req.user.demo,
    email: Boolean(process.env.FIREBASE_API_KEY),
    live: process.env.VERCEL ? null : Math.max(1, openPages()),
    up_minutes: Math.round(process.uptime() / 60),
  });
});
/** The key of the AI service. It is tried out first, stored encrypted, and never sent back. Not in the public demo. */
const ownCollege = (req, _res, next) => {
  if (req.user.shared || req.user.demo) fail(403, 'This cannot be changed in the demo.');
  next();
};
r.put('/admin/ai-key', admin, mainAdmin, ownCollege, async (req, res) => {
  const { key } = check(
    z.object({
      key: z
        .string()
        .trim()
        .min(20, 'is too short to be a key')
        .max(300)
        .regex(/^[\w.:-]+$/, 'has characters that a key never has'),
    }),
    req.body,
  );
  const wrong = await tryKey(key);
  if (wrong) fail(400, wrong);
  await keepKey(key, req.user.id);
  await log(req.user.id, 'settings.ai', 'AI key set');
  res.json({ ai: aiLabel() });
});
r.delete('/admin/ai-key', admin, mainAdmin, ownCollege, async (req, res) => {
  await dropKey();
  await log(req.user.id, 'settings.ai', 'AI key removed');
  res.json({ ok: true });
});
export default r;
