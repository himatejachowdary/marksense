import { Router } from 'express';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { allow, mainAdmin } from '../auth.js';
import { check, fail, id, text } from '../http.js';
import { toCsv } from '../csv.js';
import { usualSections, yearName } from '../years.js';

// The shape of the college: departments, their sections, and who teaches which subject to which section.
// A main admin works on all departments. A department admin works on their own.
const r = Router();
const admin = allow('admin');
const reach = (user, departmentId) => user.department_id == null || user.department_id === departmentId;

async function departmentFor(user, did) {
  const d = await one('select * from departments where id=$1', [id(did)]);
  if (!d || !reach(user, d.id)) fail(404, 'Department not found');
  return d;
}
export async function sectionFor(user, sid) {
  const s = await one(
    'select s.*, d.code as department from sections s join departments d on d.id=s.department_id where s.id=$1',
    [id(sid)],
  );
  if (!s || !reach(user, s.department_id)) fail(404, 'Section not found');
  return s;
}
export const fullName = (s) => `${s.department} ${s.name}, ${yearName(s.year)}`;
/** One subject can be taught to Alpha of two years. In that course, the second of them carries its year in the name. */
const nameIn = async (c, courseId, s) =>
  (await one(
    'select 1 from batches where course_id=$1 and name=$2 and section_id is distinct from $3',
    [courseId, s.name, s.id],
    c,
  ))
    ? `${s.name}, ${yearName(s.year)}`
    : s.name;
const freeName = async (departmentId, b, except = 0) => {
  if (
    await one('select 1 from sections where department_id=$1 and year=$2 and lower(name)=lower($3) and id<>$4', [
      departmentId,
      b.year,
      b.name,
      except,
    ])
  )
    fail(409, `The ${yearName(b.year)} already has a section ${b.name}.`);
};
/**
 * Every student of a section takes every subject taught to it, and leaves the subjects of the section they were
 * in before.
 */
export async function syncStudents(c, studentIds) {
  await c.query(
    `
      delete from enrollments e
      using batches b, users u
      where e.student_id = any($1::int[]) and b.id=e.batch_id and u.id=e.student_id
        and b.section_id is not null and b.section_id is distinct from u.section_id
    `,
    [studentIds],
  );
  await c.query(
    `
      insert into enrollments (course_id, student_id, batch_id)
      select b.course_id, u.id, b.id
      from users u
      join batches b on b.section_id=u.section_id
      where u.id = any($1::int[]) and u.role='student'
      on conflict (course_id, student_id) do update set batch_id=excluded.batch_id
    `,
    [studentIds],
  );
}
/** Moves students into a section, or out of every section with null. Returns how many moved. */
export async function placeStudents(c, section, studentIds) {
  const moved = await many(
    `
      update users
      set section_id=$2, department_id=coalesce($3, department_id)
      where id = any($1::int[]) and role='student' and section_id is distinct from $2
      returning id
    `,
    [studentIds, section?.id ?? null, section?.department_id ?? null],
    c,
  );
  await syncStudents(
    c,
    moved.map((x) => x.id),
  );
  return moved.length;
}

const Department = z.object({ school: text(100), code: text(12).transform((s) => s.toUpperCase()), name: text(100) });
r.get('/admin/departments', admin, async (req, res) => {
  const list = await many(
    `
      select d.*,
        coalesce(
          (
            select json_agg(json_build_object('id', u.id, 'name', u.name) order by u.name)
            from users u
            where u.role='admin' and u.active and u.department_id=d.id and (u.demo or not $2)
          ),
            '[]'
        ) as heads,
        coalesce(
          (
            select json_agg(
              json_build_object(
                'id', s.id, 'name', s.name, 'year', s.year, 'students',
                  (
                    select count(*)::int
                    from users u
                    where u.section_id=s.id and u.active and (u.demo or not $2)
                  )
              )
              order by s.year, section_order(s.name)
            )
            from sections s
            where s.department_id=d.id
          ),
            '[]'
        ) as sections,
        (
          select count(*)::int
          from users u
          where u.active and u.department_id=d.id and (u.demo or not $2) and is_teacher(u.id)
        ) as faculty,
        (
          select count(*)::int
          from users u
          where u.role='student' and u.active and u.department_id=d.id and (u.demo or not $2)
        ) as students,
        (select count(*)::int from courses c where c.department_id=d.id and not c.archived) as courses,
        (
          select count(*)::int
          from batches b
          join courses c on c.id=b.course_id
          where c.department_id=d.id and not c.archived and b.instructor_id is null
        ) as no_teacher,
        (
          select round(avg(t.pct)::numeric,1)::float8
          from attempts t
          join assessments a on a.id=t.assessment_id
          join courses c on c.id=a.course_id
          where c.department_id=d.id and t.counts and t.submitted_at is not null
        ) as average,
        (
          select round(
            100.0*count(*) filter (where a.status in ('present','late'))/nullif(
              count(*) filter (where a.status <> 'excused'),0
            )
          )::int
          from attendance a
          join class_sessions k on k.id=a.session_id
          join courses c on c.id=k.course_id
          where c.department_id=d.id
        ) as attendance
      from departments d
      where $1::int is null or d.id=$1::int
      order by d.school desc, d.id
    `,
    [req.user.department_id, req.user.shared],
  );
  const mains = req.user.department_id
    ? []
    : await many(
        `
          select id, name
          from users
          where role='admin' and active and department_id is null and (demo or not $1)
          order by name
        `,
        [req.user.shared],
      );
  res.json({ departments: list, main: !req.user.department_id, mains });
});
r.post('/admin/departments', admin, mainAdmin, async (req, res) => {
  const b = check(Department, req.body);
  const d = await tx(async (c) => {
    const made = await one(
      'insert into departments (school, code, name) values ($1,$2,$3) returning id',
      [b.school, b.code, b.name],
      c,
    );
    await usualSections(c);
    return made;
  });
  await log(req.user.id, 'department.create', b.name);
  res.status(201).json(d);
});
r.patch('/admin/departments/:id', admin, mainAdmin, async (req, res) => {
  const d = await departmentFor(req.user, req.params.id),
    b = { ...d, ...check(Department.partial(), req.body) };
  await one('update departments set school=$2, code=$3, name=$4 where id=$1 returning id', [
    d.id,
    b.school,
    b.code,
    b.name,
  ]);
  await log(req.user.id, 'department.update', b.name);
  res.json({ ok: true });
});
r.delete('/admin/departments/:id', admin, mainAdmin, async (req, res) => {
  const d = await departmentFor(req.user, req.params.id);
  if (
    await one(
      'select 1 from users where department_id=$1 union all select 1 from courses where department_id=$1 limit 1',
      [d.id],
    )
  )
    fail(409, 'This department still has people or courses, so it cannot be deleted.');
  await one('delete from departments where id=$1 returning id', [d.id]);
  await log(req.user.id, 'department.delete', d.name);
  res.json({ ok: true });
});

/** One department on one page: a grid with a row for each subject and a column for each section. */
r.get('/admin/departments/:id', admin, async (req, res) => {
  const d = await departmentFor(req.user, req.params.id),
    p = [d.id, req.user.shared];
  const [heads, sections, courses, teaching, faculty] = [
    await many(
      `
        select id, name, email
        from users
        where role='admin' and active and department_id=$1 and (demo or not $2)
        order by name
      `,
      p,
    ),
    await many(
      `
        select s.id, s.name, s.year,
          (
            select count(*)::int from users u where u.section_id=s.id and u.active and (u.demo or not $2)
          ) as students
        from sections s
        where s.department_id=$1
        order by s.year, section_order(s.name)
      `,
      p,
    ),
    // A subject whose year was never chosen counts as one of the first year that takes it.
    await many(
      `
        select c.id, c.code, c.title, c.description,
          coalesce(
            c.year, (select min(s.year) from batches b join sections s on s.id=b.section_id where b.course_id=c.id)
          ) as year
        from courses c
        where c.department_id=$1 and not c.archived
        order by c.code
      `,
      [d.id],
    ),
    await many(
      `
        select b.id, b.course_id, b.section_id, b.instructor_id, u.name as teacher,
          coalesce(u.active, false) as active
        from batches b
        join courses c on c.id=b.course_id
        left join users u on u.id=b.instructor_id
        where c.department_id=$1 and b.section_id is not null
      `,
      [d.id],
    ),
    await many(
      `
        select u.id, u.name, u.email, u.role
        from users u
        where u.active and (u.demo or not $2)
          and (
            (u.role <> 'student' and u.department_id=$1)
              or (u.role='admin' and u.department_id is null and $3)
          )
        order by u.role desc, u.name
      `,
      [...p, !req.user.department_id],
    ),
  ];
  const unplaced = await one(
    `
      select count(*)::int as n
      from users
      where role='student' and active and department_id=$1 and section_id is null and (demo or not $2)
    `,
    p,
  );
  res.json({ ...d, heads, sections, courses, teaching, faculty, unplaced: unplaced.n });
});

const Section = z.object({ name: text(40), year: z.number().int().min(1).max(6).default(1) });
r.post('/admin/departments/:id/sections', admin, async (req, res) => {
  const d = await departmentFor(req.user, req.params.id),
    b = check(Section, req.body);
  await freeName(d.id, b);
  const s = await one('insert into sections (department_id, name, year) values ($1,$2,$3) returning id', [
    d.id,
    b.name,
    b.year,
  ]);
  await log(req.user.id, 'section.create', fullName({ ...b, department: d.code }));
  res.status(201).json(s);
});
r.patch('/admin/sections/:id', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id),
    b = { ...s, ...check(Section.partial(), req.body) };
  await freeName(s.department_id, b, s.id);
  await tx(async (c) => {
    await c.query('update sections set name=$2, year=$3 where id=$1', [s.id, b.name, b.year]);
    for (const x of await many('select id, course_id from batches where section_id=$1', [s.id], c))
      await c.query('update batches set name=$2 where id=$1', [x.id, await nameIn(c, x.course_id, b)]);
    await log(req.user.id, 'section.update', fullName(b), c);
  });
  res.json({ ok: true });
});
r.delete('/admin/sections/:id', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id);
  if (
    await one('select 1 from users where section_id=$1 union all select 1 from batches where section_id=$1 limit 1', [
      s.id,
    ])
  )
    fail(409, 'This section still has students or subjects. Remove them first.');
  await one('delete from sections where id=$1 returning id', [s.id]);
  await log(req.user.id, 'section.delete', fullName(s));
  res.json({ ok: true });
});
/** Who is in this section, and who in the department could be added. */
r.get('/admin/sections/:id/students', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id),
    { format } = check(z.object({ format: z.enum(['json', 'csv']).default('json') }), req.query);
  const list = await many(
    `
      select u.id, u.name, u.email, u.roll_no, coalesce(u.section_id=$1, false) as enrolled,
        section_name(u.section_id) as section
      from users u
      where u.role='student' and u.active and u.department_id=$2 and sees_person($3, u.id)
      order by u.roll_no
    `,
    [s.id, s.department_id, req.user.id],
  );
  // The same columns as the file that is uploaded, so a downloaded list can be changed and used again.
  if (format === 'csv')
    return res
      .set(
        'Content-Disposition',
        `attachment; filename="${`${s.department}-year-${s.year}-${s.name}`.replace(/[^\w-]+/g, '-').toLowerCase()}.csv"`,
      )
      .type('text/csv')
      .send(
        toCsv([
          ['name', 'email', 'roll_no'],
          ...list.filter((u) => u.enrolled).map((u) => [u.name, u.email, u.roll_no]),
        ]),
      );
  res.json(list);
});
r.put('/admin/sections/:id/students', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id);
  const { student_ids } = check(z.object({ student_ids: z.array(z.number().int()).max(2000) }), req.body);
  await tx(async (c) => {
    const ok = (
      await many(
        `
          select id
          from users
          where id = any($1::int[]) and role='student' and department_id=$2 and sees_person($3, id)
        `,
        [student_ids, s.department_id, req.user.id],
        c,
      )
    ).map((x) => x.id);
    if (ok.length !== new Set(student_ids).size) fail(400, 'One of these students is not in this department.');
    const gone = (
      await many(
        'select id from users where section_id=$1 and not (id = any($2::int[])) and sees_person($3, id)',
        [s.id, ok, req.user.id],
        c,
      )
    ).map((x) => x.id);
    await placeStudents(c, null, gone);
    await placeStudents(c, s, ok);
    await log(req.user.id, 'section.students', `${fullName(s)} now has ${ok.length} students`, c);
  });
  res.json({ ok: true });
});
/** Gives a subject to a section and chooses its teacher. Everyone in the section is enrolled by the same step. */
r.put('/admin/sections/:id/subjects/:course', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id);
  const { instructor_id } = check(z.object({ instructor_id: z.number().int().nullable() }), req.body);
  const c = await one('select * from courses where id=$1 and department_id=$2 and not archived', [
    id(req.params.course),
    s.department_id,
  ]);
  if (!c) fail(404, 'Course not found in this department');
  const u = instructor_id
    ? await one("select id, name from users where id=$1 and role <> 'student' and active and sees_person($2, id)", [
        instructor_id,
        req.user.id,
      ])
    : null;
  if (instructor_id && !u) fail(400, 'Choose an active instructor of this department.');
  await tx(async (t) => {
    await t.query(
      `
        insert into batches (course_id, section_id, name, instructor_id)
        values ($1,$2,$3,$4)
        on conflict (course_id, section_id) do update set instructor_id=excluded.instructor_id
      `,
      [c.id, s.id, await nameIn(t, c.id, s), instructor_id],
    );
    await syncStudents(
      t,
      (await many('select id from users where section_id=$1', [s.id], t)).map((x) => x.id),
    );
    await log(
      req.user.id,
      'section.teacher',
      `${c.code} ${s.name}, ${yearName(s.year)}: ${u?.name ?? 'no instructor yet'}`,
      t,
    );
  });
  res.json({ ok: true });
});
r.delete('/admin/sections/:id/subjects/:course', admin, async (req, res) => {
  const s = await sectionFor(req.user, req.params.id);
  const b = await one(
    'select b.id, c.code from batches b join courses c on c.id=b.course_id where b.section_id=$1 and b.course_id=$2',
    [s.id, id(req.params.course)],
  );
  if (!b) fail(404, 'This section does not have that subject.');
  if (
    await one(
      `
        select 1
        from class_sessions
        where batch_id=$1
        union all select 1
        from assignments
        where batch_id=$1
        union all select 1
        from assessment_batches
        where batch_id=$1
        limit 1
      `,
      [b.id],
    )
  )
    fail(
      409,
      'This section already has classes, assignments or tests in this subject, so the records stay. You can change the instructor instead.',
    );
  await tx(async (t) => {
    await t.query('delete from enrollments where batch_id=$1', [b.id]);
    await t.query('delete from batches where id=$1', [b.id]);
    await log(req.user.id, 'section.teacher', `${b.code} is no longer taught to ${s.name}, ${yearName(s.year)}`, t);
  });
  res.json({ ok: true });
});
export default r;
