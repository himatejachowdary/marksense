import { many, one } from './db.js';

export const WEAK_BELOW = 50; // the brief: below 50% in a topic must trigger a recommendation

/**
 * A student's score per topic, from graded answers. Students only ever see released assessments; staff see
 * every submission.
 */
export const topicMastery = (studentId, { releasedOnly, courseId = null }) =>
  many(
    `
      select ts.topic_id, t.name as topic, c.id as course_id, c.code, c.title as course,
        sum(ts.earned)::int as earned, sum(ts.marks)::int as marks, sum(ts.asked)::int as asked,
        sum(ts.correct)::int as correct, round(100.0*sum(ts.earned)/sum(ts.marks), 1)::float8 as pct
      from topic_scores ts
      join topics t on t.id=ts.topic_id
      join courses c on c.id=ts.course_id
      where ts.student_id=$1 and (not $2::boolean or ts.released) and ($3::int is null or c.id=$3::int)
        and exists (select 1 from enrollments e where e.course_id=c.id and e.student_id=$1) and not c.archived
      group by ts.topic_id, t.name, c.id
      order by c.code, ts.topic_id
    `,
    [studentId, releasedOnly, courseId],
  );

/** Every topic under 50%, each with things to read and practise. Weakest first. */
export async function recommendations(studentId, mastery) {
  const weak = mastery.filter((m) => m.pct < WEAK_BELOW).sort((a, b) => a.pct - b.pct);
  if (!weak.length) return [];
  const ids = weak.map((w) => w.topic_id);
  const materials = await many(
    `select m.id, m.title, m.kind, m.topic_id, v.material_id is not null as opened from materials m
     left join material_views v on v.material_id=m.id and v.student_id=$1
     where m.topic_id = any($2::int[]) order by opened, m.id`,
    [studentId, ids],
  );
  const practice = await many(
    `
      select q.topic_id, count(*)::int as total,
        count(*) filter (
          where exists (
            select 1 from practice_answers p where p.question_id=q.id and p.student_id=$1 and p.is_correct
          )
        )::int as solved
      from questions q
      where q.topic_id = any($2::int[]) and q.status='approved' and q.pool='practice'
      group by q.topic_id
    `,
    [studentId, ids],
  );
  const plans = await many('select * from study_plans where student_id=$1 and topic_id = any($2::int[])', [
    studentId,
    ids,
  ]);
  return weak.map((w) => ({
    ...w,
    materials: materials.filter((m) => m.topic_id === w.topic_id),
    practice: practice.find((p) => p.topic_id === w.topic_id) ?? { total: 0, solved: 0 },
    plan: plans.find((p) => p.topic_id === w.topic_id) ?? null,
  }));
}

export const releasedResults = (studentId, releasedOnly = true) =>
  many(
    `
      select t.id as attempt_id, s.id as assessment_id, s.title, c.code, c.title as course, t.submitted_at,
        t.score, t.max_score, t.pct, t.passed, s.pass_pct, s.released
      from attempts t
      join assessment_state s on s.id=t.assessment_id
      join courses c on c.id=s.course_id
      where t.student_id=$1 and t.submitted_at is not null and t.counts and (not $2::boolean or s.released)
        and (
          not $2::boolean
            or (
              not c.archived
                and exists (select 1 from enrollments e where e.course_id=c.id and e.student_id=$1)
            )
        )
      order by t.submitted_at
    `,
    [studentId, releasedOnly],
  );

/** The register: one row per student, one column per topic. */
export async function register(courseId, uid, batch = 0) {
  const topics = await many('select id, name from topics where course_id=$1 order by id', [courseId]);
  const students = await many(
    `
      select u.id, u.name, u.roll_no, b.name as section,
        (
          select count(*)::int
          from attempts t
          join assessments a on a.id=t.assessment_id
          where t.student_id=u.id and a.course_id=$1 and t.submitted_at is not null and t.counts
        ) as submissions,
        (
          select round(avg(t.pct)::numeric,1)::float8
          from attempts t
          join assessments a on a.id=t.assessment_id
          where t.student_id=u.id and a.course_id=$1 and t.submitted_at is not null and t.counts
        ) as average
      from users u
      join enrollments e on e.student_id=u.id and e.course_id=$1
      left join batches b on b.id=e.batch_id
      where sees_seat($2,$1,u.id,$3)
      order by b.name, u.roll_no
    `,
    [courseId, uid, batch],
  );
  const cells = await many(
    `select ts.student_id, ts.topic_id, round(100.0*sum(earned)/sum(marks))::int as pct from topic_scores ts
     join enrollments e on e.student_id=ts.student_id and e.course_id=ts.course_id
     where ts.course_id=$1 and sees_seat($2,$1,ts.student_id,$3) group by ts.student_id, ts.topic_id`,
    [courseId, uid, batch],
  );
  const totals = await many(
    `
      select ts.topic_id, round(100.0*sum(earned)/sum(marks))::int as pct
      from topic_scores ts
      join enrollments e on e.student_id=ts.student_id and e.course_id=ts.course_id
      where ts.course_id=$1 and sees_seat($2,$1,ts.student_id,$3)
      group by ts.topic_id
    `,
    [courseId, uid, batch],
  );
  const by = {};
  for (const c of cells) (by[c.student_id] ??= {})[c.topic_id] = c.pct;
  return {
    topics: topics.map((t) => ({ ...t, pct: totals.find((x) => x.topic_id === t.id)?.pct ?? null })),
    students: students.map((s) => ({ ...s, topics: by[s.id] ?? {} })),
  };
}
/**
 * Real study: handing in a test, answering a practice question, or opening a material for the first time. $1 is
 * a list of students.
 */
const STUDY = `
  select student_id, (created_at at time zone 'Asia/Kolkata')::date as d
  from practice_answers
  where student_id = any($1::int[])
  union all select student_id, (submitted_at at time zone 'Asia/Kolkata')::date
  from attempts
  where student_id = any($1::int[]) and submitted_at is not null
  union all select student_id, (first_opened at time zone 'Asia/Kolkata')::date
  from material_views
  where student_id = any($1::int[])
`;
/**
 * For each student: the days with study, and the run of days up to today. Today still counts as open until
 * midnight.
 */
export async function studyOf(studentIds) {
  const rows = await many(
    `
      select student_id, to_char(d, 'YYYY-MM-DD') as day, count(*)::int as n
      from (${STUDY}) x
      where d > (now() at time zone 'Asia/Kolkata')::date - 400
      group by student_id, d
      order by d
    `,
    [studentIds],
  );
  const { today } = await one(`select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as today`);
  const back = (n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);
  const out = new Map(studentIds.map((s) => [s, { today, days: [], streak: 0 }]));
  for (const { student_id, ...day } of rows) out.get(student_id).days.push(day);
  for (const s of out.values()) {
    const have = new Set(s.days.map((d) => d.day));
    for (let n = have.has(today) ? 0 : 1; have.has(back(n)); n++) s.streak++;
  }
  return out;
}
export const studyDays = async (studentId) => (await studyOf([studentId])).get(studentId);

/** The students a test is for, as far as this person sees them. `uid` is the number of the parameter with their id. */
export const SITTERS = (uid) =>
  `
    (
      select count(*)::int
      from enrollments e
      where e.course_id=s.course_id and test_for(s.id, e.batch_id)
        and sees_seat($${uid}, s.course_id, e.student_id)
    )
  `;
/**
 * Course progress as one percentage: how far each material was read, and each test that has opened, handed in
 * or not. Every item weighs the same. For staff it is the average over the students they see.
 */
export const PROGRESS = (uid, all = 'false') => `
  (
    select round((coalesce(sum(p.done),0)::numeric) / nullif(sum(p.items),0))::int
    from (
      select coalesce(
        (
          select sum(v.pct)
          from material_views v
          join materials m on m.id=v.material_id
          where m.course_id=c.id and v.student_id=e.student_id
        ),
          0
      ) + 100 * (
        select count(distinct t.assessment_id)
        from attempts t
        join assessments a on a.id=t.assessment_id
        where a.course_id=c.id and t.student_id=e.student_id and t.submitted_at is not null and not t.voided
          and test_for(a.id, e.batch_id)
      ) as done,
        (select count(*) from materials m where m.course_id=c.id) + (
          select count(*)
          from assessment_state s
          where s.course_id=c.id and s.phase in ('open','closed') and test_for(s.id, e.batch_id)
        ) as items
      from enrollments e
      where e.course_id=c.id and (${all} or sees_seat($${uid}, c.id, e.student_id))
    ) p
  )
`;
export const studentBasics = (sid) =>
  one("select id, name, roll_no, email from users where id=$1 and role='student'", [sid]);
