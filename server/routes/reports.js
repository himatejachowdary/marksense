import { Router } from 'express';
import { z } from 'zod';
import { many, one } from '../db.js';
import { allow } from '../auth.js';
import { check, courseFor, fail, id } from '../http.js';
import { picked } from '../scope.js';
import { sweepExpired } from '../grading.js';
import {
  SITTERS,
  recommendations,
  register,
  releasedResults,
  studentBasics,
  studyOf,
  topicMastery,
  WEAK_BELOW,
} from '../analytics.js';
import { matchesFor } from '../alike.js';
import { checkPapers, flagged } from '../integrity.js';
import { toCsv } from '../csv.js';
import { resultDetail } from './student.js';

const r = Router();
/** The sections a test is for, as text, when it is not for the whole course. */
const FOR = `
    (
      select string_agg(b.name, ', ' order by b.name)
      from assessment_batches x
      join batches b on b.id=x.batch_id
      where x.assessment_id=s.id and sees_batch($2, s.course_id, b.id)
    ) as sections
  `;
const SECTION = 'section_name(u.section_id) as section';
const staff = allow('admin', 'instructor');

r.get('/teach/dashboard', staff, async (req, res) => {
  await sweepExpired();
  const mine = `sees_course($2, c.id) and not c.archived and $1::text is not null`,
    seen = 'sees_seat($2, c.id, t.student_id)';
  const p = [req.user.role, req.user.id];
  const [pending, toRelease, live, courses, risk] = [
    await many(
      `
        select c.id, c.code, count(*)::int as n
        from questions q
        join courses c on c.id=q.course_id
        where q.status='pending' and ${mine}
        group by c.id
        order by c.code
      `,
      p,
    ),
    await many(
      `
        select s.id, s.title, c.code,
          (
            select count(*)::int from attempts t where t.assessment_id=s.id and t.counts and ${seen}
          ) as submissions,
          s.id as test
        from assessment_state s
        join courses c on c.id=s.course_id
        where s.phase='closed' and not s.released and ${mine} and sees_test($2, s.id)
        order by s.closes_at
      `,
      p,
    ),
    await many(
      `
        select s.id, s.title, s.phase, c.code, s.opens_at, s.closes_at,
          (
            select count(*)::int
            from attempts t
            where t.assessment_id=s.id and t.submitted_at is not null and t.counts and ${seen}
          ) as submissions,
          ${SITTERS(2)} as students, ${FOR}
        from assessment_state s
        join courses c on c.id=s.course_id
        where s.phase in ('open','scheduled') and ${mine} and sees_test($2, s.id)
        order by s.closes_at
      `,
      p,
    ),
    await many(
      `
        select c.id, c.code, c.title, b.id as batch_id, b.name as section,
          (
            select count(*)::int
            from enrollments e
            where e.course_id=c.id and e.batch_id is not distinct from b.id
          ) as students,
          round(avg(t.pct)::numeric,1)::float8 as average, count(t.id)::int as submissions,
          round(100.0*avg(t.passed::int),0)::int as pass_rate
        from courses c
        left join batches b on b.course_id=c.id and sees_batch($2, c.id, b.id)
        left join assessments a on a.course_id=c.id
        left join attempts t on t.assessment_id=a.id and t.submitted_at is not null and t.counts
          and exists (
            select 1
            from enrollments e
            where e.course_id=c.id and e.student_id=t.student_id and e.batch_id is not distinct from b.id
          )
        where ${mine}
        group by c.id, b.id
        order by c.code, b.name
      `,
      p,
    ),
    await many(
      `
        select u.id, u.name, u.roll_no, c.id as course_id, c.code,
          (select b.name from batches b where b.id=e.batch_id) as section, w.weak, w.lowest_topic, w.lowest
        from (
          select student_id, course_id, count(*)::int as weak,
            (array_agg(name order by pct))[1] as lowest_topic, min(pct)::int as lowest
          from (
            select ts.student_id, ts.course_id, tp.name, round(100.0*sum(earned)/sum(marks),1) as pct
            from topic_scores ts
            join topics tp on tp.id=ts.topic_id
            group by 1,2,tp.id
          ) x
          where pct < ${WEAK_BELOW}
          group by student_id, course_id
        ) w
        join users u on u.id=w.student_id and u.active
        join courses c on c.id=w.course_id
        join enrollments e on e.course_id=c.id and e.student_id=u.id
        where ${mine} and sees_seat($2, c.id, u.id)
        order by w.weak desc, w.lowest
      `,
      p,
    ),
  ];
  const recent = await many(
    `
      select s.id, s.title, c.code
      from assessment_state s
      join courses c on c.id=s.course_id
      where s.status='published' and s.opens_at <= now() and s.closes_at > now() - interval '60 days'
        and ${mine} and sees_test($2, s.id)
    `,
    p,
  );
  const flags = await flagged(
    recent.map((x) => x.id),
    req.user.id,
  );
  res.json({
    pending,
    toRelease,
    live,
    courses,
    risk,
    flags: recent.filter((x) => flags[x.id]).map((x) => ({ ...x, n: flags[x.id] })),
    copies: (await matchesFor(req.user.id, { open: true })).length,
  });
});
/** Everything a person has to look at twice: written work that is alike, and test papers with unusual signs. */
r.get('/checks', staff, async (req, res) => {
  const tests = await many(
    `
      select s.id, s.title, s.closes_at, c.code
      from assessment_state s
      join courses c on c.id=s.course_id
      where s.status='published' and s.opens_at <= now() and not c.archived and sees_course($1, c.id)
        and sees_test($1, s.id)
      order by s.closes_at desc
      limit 200
    `,
    [req.user.id],
  );
  const flags = await flagged(
    tests.map((x) => x.id),
    req.user.id,
  );
  res.json({
    work: await matchesFor(req.user.id),
    tests: tests.filter((x) => flags[x.id]).map((x) => ({ ...x, n: flags[x.id] })),
  });
});

r.get('/courses/:id/register', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  await sweepExpired();
  const batch = Number(req.query.batch) || 0;
  res.json(await register(c.id, req.user.id, batch));
});
r.get('/courses/:id/students/:sid', staff, async (req, res) => {
  const c = await courseFor(req.user, req.params.id);
  const s = await studentBasics(id(req.params.sid));
  if (
    !s ||
    !(await one('select 1 from enrollments where course_id=$1 and student_id=$2 and sees_seat($3, $1, $2)', [
      c.id,
      s.id,
      req.user.id,
    ]))
  )
    fail(404, 'Student not found in this course');
  const mastery = await topicMastery(s.id, { releasedOnly: false, courseId: c.id });
  const results = (await releasedResults(s.id, false)).filter((x) => x.code === c.code);
  res.json({
    student: s,
    course: { id: c.id, code: c.code, title: c.title },
    mastery,
    results,
    recommendations: await recommendations(s.id, mastery),
    classwork: {
      classes: await many(
        `
          select k.id, k.title, k.starts_at, a.status
          from attendance a
          join class_sessions k on k.id=a.session_id
          where a.student_id=$1 and k.course_id=$2
          order by k.starts_at desc
        `,
        [s.id, c.id],
      ),
      work: await many(
        `
          select a.id, a.title, a.due_at, a.max_marks, x.submitted_at, x.marks, x.marked_at
          from assignments a
          join enrollments e on e.course_id=a.course_id and e.student_id=$1
          left join submissions x on x.assignment_id=a.id and x.student_id=$1
          where a.course_id=$2 and (a.batch_id is null or a.batch_id=e.batch_id)
          order by a.due_at desc
        `,
        [s.id, c.id],
      ),
    },
  });
});
r.get('/teach/attempts/:id', staff, async (req, res) => {
  const t = await one(
    `
      select t.*, a.title, a.course_id, a.pass_pct, u.name, u.roll_no, c.code
      from attempts t
      join assessments a on a.id=t.assessment_id
      join courses c on c.id=a.course_id
      join users u on u.id=t.student_id
      where t.id=$1
    `,
    [id(req.params.id)],
  );
  if (!t) fail(404, 'Attempt not found');
  await courseFor(req.user, t.course_id);
  if (!(await one('select 1 where sees_seat($1,$2,$3)', [req.user.id, t.course_id, t.student_id])))
    fail(404, 'Attempt not found');
  if (!t.submitted_at) fail(409, 'This student is still writing the assessment.');
  res.json({
    id: t.id,
    title: t.title,
    code: t.code,
    name: t.name,
    roll_no: t.roll_no,
    submitted_at: t.submitted_at,
    auto_submitted: t.auto_submitted,
    focus_losses: t.focus_losses,
    attempt_no: t.attempt_no,
    counts: t.counts,
    voided: t.voided,
    review: t.review,
    review_note: t.review_note,
    score_was: t.score_was,
    marks_note: t.marks_note,
    assessment_id: t.assessment_id,
    signs: (await checkPapers([t.assessment_id])).get(t.id)?.signs ?? [],
    released: true,
    ...(await resultDetail(t)),
  });
});

const Filters = z.object({
  course: z.string().max(12).default(''),
  assessment: z.string().max(12).default(''),
  outcome: z.enum(['', 'pass', 'fail']).default(''),
  search: z.string().trim().max(100).default(''),
  from: z.union([z.literal(''), z.iso.date()]).default(''),
  to: z.union([z.literal(''), z.iso.date()]).default(''),
  format: z.enum(['json', 'csv']).default('json'),
});
r.get('/reports/results', staff, async (req, res) => {
  const f = await picked(check(Filters, req.query));
  await sweepExpired();
  const rows = await many(
    `
      select t.id as attempt_id, u.id as student_id, u.name, u.roll_no, c.id as course_id, c.code,
        (
          select b.name
          from enrollments e
          join batches b on b.id=e.batch_id
          where e.course_id=c.id and e.student_id=u.id
        ) as section,
        a.id as assessment_id, a.title, t.score, t.max_score, t.pct, t.passed, t.submitted_at,
        t.auto_submitted
      from attempts t
      join assessments a on a.id=t.assessment_id
      join courses c on c.id=a.course_id
      join users u on u.id=t.student_id
      where t.submitted_at is not null and t.counts and $1::text is not null and sees_course($2, c.id)
        and sees_seat($2, c.id, t.student_id, $9) and ($3='' or c.id::text=$3) and ($4='' or a.id::text=$4)
        and ($5='' or t.passed=($5='pass'))
        and ($6='' or u.name ilike '%'||$6||'%' or u.roll_no ilike '%'||$6||'%' or a.title ilike '%'||$6||'%')
        and ($7='' or (t.submitted_at at time zone 'Asia/Kolkata')::date >= nullif($7,'')::date)
        and ($8='' or (t.submitted_at at time zone 'Asia/Kolkata')::date <= nullif($8,'')::date)
      order by t.submitted_at desc, t.id desc
      limit 5000
    `,
    [req.user.role, req.user.id, f.course, f.assessment, f.outcome, f.search, f.from, f.to, f.batch],
  );
  if (f.format === 'csv') {
    const cols = ['roll_no', 'name', 'code', 'section', 'title', 'score', 'max_score', 'pct', 'passed', 'submitted_at'];
    const head = [
      'Roll number',
      'Name',
      'Course',
      'Section',
      'Assessment',
      'Score',
      'Out of',
      'Percent',
      'Passed',
      'Submitted (UTC)',
    ];
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="marksense-results.csv"',
    });
    return res.send(
      toCsv([
        head,
        ...rows.map((x) =>
          cols.map((k) =>
            k === 'passed' ? (x[k] ? 'yes' : 'no') : k === 'submitted_at' ? x[k].toISOString() : (x[k] ?? ''),
          ),
        ),
      ]),
    );
  }
  const n = rows.length;
  const bands = Array.from(
    { length: 10 },
    (_, i) => rows.filter((x) => Math.min(9, Math.floor(x.pct / 10)) === i).length,
  );
  res.json({
    rows,
    summary: {
      n,
      average: n ? Math.round((10 * rows.reduce((s, x) => s + x.pct, 0)) / n) / 10 : null,
      passed: rows.filter((x) => x.passed).length,
      bands,
    },
  });
});

/** One row per test: who came, how it went, how long it took, and how many papers need a look. */
r.get('/reports/tests', staff, async (req, res) => {
  const f = await picked(check(Filters, req.query));
  await sweepExpired();
  const rows = await many(
    `
      select s.id, s.title, s.phase, s.released, s.opens_at, s.closes_at, s.question_count, s.total_marks,
        s.pass_pct, c.id as course_id, c.code, c.title as course,
        (
          select count(*)::int
          from enrollments e
          where e.course_id=c.id and test_for(s.id, e.batch_id) and sees_seat($2, c.id, e.student_id, $7)
        ) as students,
        ${FOR}, count(t.id)::int as sat, round(avg(t.pct)::numeric,1)::float8 as average,
        round((percentile_cont(0.5) within group (order by t.pct))::numeric,1)::float8 as median,
        max(t.pct) as highest, min(t.pct) as lowest, round(100.0*avg(t.passed::int))::int as pass_rate,
        round(avg(extract(epoch from t.submitted_at-t.started_at)/60)::numeric,1)::float8 as minutes
      from assessment_state s
      join courses c on c.id=s.course_id
      left join attempts t on t.assessment_id=s.id and t.counts and t.submitted_at is not null
        and sees_seat($2, c.id, t.student_id, $7)
      where s.phase in ('open','closed') and $1::text is not null and sees_test($2, s.id)
        and ($7=0 or test_for(s.id, $7)) and ($3='' or c.id::text=$3)
        and ($4='' or s.title ilike '%'||$4||'%' or c.code ilike '%'||$4||'%')
        and ($5='' or (s.closes_at at time zone 'Asia/Kolkata')::date >= nullif($5,'')::date)
        and ($6='' or (s.opens_at at time zone 'Asia/Kolkata')::date <= nullif($6,'')::date)
      group by s.id, s.title, s.phase, s.released, s.opens_at, s.closes_at, s.question_count, s.total_marks,
        s.pass_pct, s.course_id, c.id
      order by s.closes_at desc
      limit 500
    `,
    [req.user.role, req.user.id, f.course, f.search, f.from, f.to, f.batch],
  );
  const flags = await flagged(
    rows.map((x) => x.id),
    req.user.id,
  );
  for (const x of rows) x.flagged = flags[x.id] ?? 0;
  if (f.format === 'csv')
    return res
      .set('Content-Disposition', 'attachment; filename="marksense-tests.csv"')
      .type('text/csv')
      .send(
        toCsv([
          [
            'Course',
            'Sections',
            'Test',
            'Closes (UTC)',
            'Students',
            'Sat',
            'Average %',
            'Median %',
            'Highest %',
            'Lowest %',
            'Pass rate %',
            'Average minutes',
            'Papers to check',
          ],
          ...rows.map((x) => [
            x.code,
            x.sections ?? '',
            x.title,
            x.closes_at.toISOString(),
            x.students,
            x.sat,
            x.average ?? '',
            x.median ?? '',
            x.highest ?? '',
            x.lowest ?? '',
            x.pass_rate ?? '',
            x.minutes ?? '',
            x.flagged,
          ]),
        ]),
      );
  res.json(rows);
});

/** One row per student: marks and study habits together. Instructors see their own courses only. */
r.get('/reports/students', staff, async (req, res) => {
  const f = await picked(check(Filters, req.query));
  const rows = await many(
    `
      with mine as (
        select id
        from courses c
        where not c.archived and $1::text is not null and sees_course($2, c.id) and ($3='' or c.id::text=$3)
      ),
        enrollments as (
          select e.*
          from public.enrollments e
          where e.course_id in (select id from mine) and sees_seat($2, e.course_id, e.student_id, $6)
        )
      select u.id, u.name, u.roll_no,
        (select min(e.course_id) from enrollments e where e.student_id=u.id) as course_id, ${SECTION},
        (
          select count(*)::int
          from assessment_state s
          join enrollments e on e.course_id=s.course_id and e.student_id=u.id and test_for(s.id, e.batch_id)
          where s.phase='closed' and s.closes_at > u.created_at and s.course_id in (select id from mine)
        ) as tests,
        (
          select count(*)::int
          from assessment_state s
          join enrollments e on e.course_id=s.course_id and e.student_id=u.id and test_for(s.id, e.batch_id)
          where s.phase='closed' and s.closes_at > u.created_at and s.course_id in (select id from mine)
            and not exists (select 1 from attempts t where t.assessment_id=s.id and t.student_id=u.id)
        ) as missed,
        (
          select round(avg(t.pct)::numeric,1)::float8
          from attempts t
          join assessments a on a.id=t.assessment_id
          where t.student_id=u.id and t.counts and t.submitted_at is not null
            and a.course_id in (select e.course_id from enrollments e where e.student_id=u.id)
        ) as average,
        (
          select count(*)::int
          from (
            select 1
            from topic_scores ts
            where ts.student_id=u.id
              and ts.course_id in (select e.course_id from enrollments e where e.student_id=u.id)
            group by ts.topic_id
            having 100.0*sum(earned)/sum(marks) < ${WEAK_BELOW}
          ) w
        ) as weak,
        (
          select count(*)::int
          from practice_answers p
          join questions q on q.id=p.question_id
          where p.student_id=u.id and q.course_id in (select id from mine)
        ) as practice,
        (
          select count(*)::int
          from material_views v
          join materials m on m.id=v.material_id
          where v.student_id=u.id and m.course_id in (select id from mine)
        ) as opened,
        (
          select count(*)::int
          from materials m
          join enrollments e on e.course_id=m.course_id and e.student_id=u.id
          where m.course_id in (select id from mine)
        ) as materials
      from users u
      where u.role='student' and u.active and (u.demo or not $5)
        and ($4='' or u.name ilike '%'||$4||'%' or u.roll_no ilike '%'||$4||'%')
        and exists (
          select 1 from enrollments e where e.student_id=u.id and e.course_id in (select id from mine)
        )
      order by u.roll_no
      limit 2000
    `,
    [req.user.role, req.user.id, f.course, f.search, req.user.shared, f.batch],
  );
  const study = await studyOf(rows.map((x) => x.id));
  for (const x of rows) {
    const s = study.get(x.id),
      day = (n) => new Date(Date.parse(s.today) - n * 864e5).toISOString().slice(0, 10);
    x.streak = s.streak;
    x.last_day = s.days.at(-1)?.day ?? null;
    x.today = s.days.at(-1)?.day === s.today;
    x.days_30 = s.days.filter((d) => d.day > day(30)).length;
    x.fortnight = Array.from({ length: 14 }, (_, i) => s.days.find((d) => d.day === day(13 - i))?.n ?? 0);
  }
  if (f.format === 'csv')
    return res
      .set('Content-Disposition', 'attachment; filename="marksense-students.csv"')
      .type('text/csv')
      .send(
        toCsv([
          [
            'Roll number',
            'Name',
            'Section',
            'Average %',
            'Tests closed',
            'Missed',
            'Topics below 50%',
            'Practice answers',
            'Materials opened',
            'Materials',
            'Study streak (days)',
            'Study days in the last 30',
            'Last study day',
          ],
          ...rows.map((x) => [
            x.roll_no,
            x.name,
            x.section ?? '',
            x.average ?? '',
            x.tests,
            x.missed,
            x.weak,
            x.practice,
            x.opened,
            x.materials,
            x.streak,
            x.days_30,
            x.last_day ?? '',
          ]),
        ]),
      );
  res.json(rows);
});
export default r;
