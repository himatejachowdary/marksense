import { Router } from 'express';
import { z } from 'zod';
import { many, one, log } from '../db.js';
import { check, fail } from '../http.js';
import { oddPapers } from '../integrity.js';

// Things every signed-in person has: search, notifications, a calendar, and rights over their own data.
const r = Router();
const RELEASED_AT = `case when s.released_at is not null then s.released_at else s.closes_at end`;
/** Courses this person may see. $1 is the user id, $2 the role. */
const MINE = `select c.id from courses c where not c.archived and $2::text is not null and sees_course($1, c.id)`;

r.get('/search', async (req, res) => {
  const { q } = check(z.object({ q: z.string().trim().max(80).default('') }), req.query);
  if (q.length < 2) return res.json([]);
  const staff = req.user.role !== 'student';
  const p = [req.user.id, req.user.role, q];
  const like = (col) => `${col} ilike '%' || $3 || '%'`;
  const [courses, materials, tests, people, work] = [
    await many(
      `
        select id, title, code as note
        from courses c
        where id in (${MINE}) and (${like('title')} or ${like('code')})
        limit 5
      `,
      p,
    ),
    await many(
      `
        select m.id, m.title, c.code as note
        from materials m
        join courses c on c.id=m.course_id
        where c.id in (${MINE}) and (${like('m.title')} or ${like('m.body')})
        order by (${like('m.title')}) desc, m.id
        limit 6
      `,
      p,
    ),
    await many(
      `
        select s.id, s.title, s.course_id, s.phase, c.code as note
        from assessment_state s
        join courses c on c.id=s.course_id
        where c.id in (${MINE}) and ($2 <> 'student' or s.status='published') and sees_test($1, s.id)
          and ${like('s.title')}
        order by s.closes_at desc
        limit 6
      `,
      p,
    ),
    staff
      ? await many(
          `
            select distinct on (u.id) u.id, u.name as title, u.roll_no as note, e.course_id
            from users u
            join enrollments e on e.student_id=u.id
            where e.course_id in (${MINE}) and sees_seat($1, e.course_id, u.id)
              and (${like('u.name')} or ${like('u.roll_no')})
            order by u.id, e.course_id
            limit 6
          `,
          p,
        )
      : [],
    await many(
      `
        select a.id, a.title, c.code as note
        from assignments a
        join courses c on c.id=a.course_id
        where ${FOR_ME('a')} and ${like('a.title')}
        order by a.due_at desc
        limit 5
      `,
      p,
    ),
  ];
  res.json(
    [
      ...courses.map((x) => ({ kind: 'Course', ...x, to: `/courses/${x.id}` })),
      ...materials.map((x) => ({ kind: 'Material', ...x, to: `/materials/${x.id}` })),
      ...tests.map((x) => ({
        kind: 'Test',
        ...x,
        to: !staff ? '/assessments' : x.phase === 'draft' ? `/assessments/${x.id}/edit` : `/assessments/${x.id}`,
      })),
      ...work.map((x) => ({ kind: 'Written work', ...x, to: `/assignments/${x.id}` })),
      ...people.map((x) => ({ kind: 'Student', ...x, to: `/courses/${x.course_id}/students/${x.id}` })),
    ].map(({ kind, title, note, to }) => ({ kind, title, note, to })),
  );
});

/** Built from what is already in the database, so it can never disagree with the pages it links to. */
r.get('/me/notifications', async (req, res) => {
  const p = [req.user.id, req.user.role];
  const since = `> now() - interval '30 days'`;
  const list =
    req.user.role === 'student'
      ? await many(
          `
            select *
            from (
              select 'result' as kind, s.title, 'Results are out' as text, '/results/' || t.id as "to",
                ${RELEASED_AT} as at
              from attempts t
              join assessment_state s on s.id=t.assessment_id
              where t.student_id=$1 and t.counts and s.released and s.course_id in (${MINE})
              union all select 'test', s.title, 'Open now', '/assessments', s.opens_at
              from assessment_state s
              where s.phase='open' and s.course_id in (${MINE}) and sees_test($1, s.id)
                and not exists (select 1 from attempts t where t.assessment_id=s.id and t.student_id=$1)
              union all select 'test', s.title,
                'Closes soon: ' || to_char(s.closes_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI'),
                '/assessments', greatest(s.opens_at, s.closes_at - interval '48 hours')
              from assessment_state s
              where s.phase='open' and s.closes_at - interval '48 hours' <= now() and s.course_id in (${MINE})
                and sees_test($1, s.id)
                and not exists (select 1 from attempts t where t.assessment_id=s.id and t.student_id=$1)
              union all select 'work', a.title,
                'Due soon: ' || to_char(a.due_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI'),
                '/assignments/' || a.id, a.due_at - interval '48 hours'
              from assignments a
              join enrollments e on e.course_id=a.course_id and e.student_id=$1
              where a.course_id in (${MINE}) and (a.batch_id is null or a.batch_id=e.batch_id)
                and a.due_at > now() and a.due_at - interval '48 hours' <= now()
                and not exists (select 1 from submissions x where x.assignment_id=a.id and x.student_id=$1)
              union all select 'flag', s.title, 'Your paper was cancelled: ' || coalesce(t.review_note, ''),
                '/results/' || t.id, l.at
              from attempts t
              join assessment_state s on s.id=t.assessment_id
              join lateral (
                select max(created_at) as at
                from activity
                where action='paper.cancelled' and user_id=t.reviewed_by
              ) l on true
              where t.student_id=$1 and t.voided
              union all select 'material', m.title, 'New material', '/materials/' || m.id, m.created_at
              from materials m
              where m.course_id in (${MINE})
              union all select 'news', c.title, left(a.body, 140), '/courses/' || c.id || '?tab=news',
                a.created_at
              from announcements a
              join courses c on c.id=a.course_id
              where c.id in (${MINE}) and sees_batch($1, a.course_id, a.batch_id)
              union all select 'class', k.title,
                'New class on ' || to_char(k.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI'),
                '/classes', k.created_at
              from class_sessions k
              join enrollments e on e.course_id=k.course_id and e.student_id=$1
              where k.course_id in (${MINE}) and (k.batch_id is null or k.batch_id=e.batch_id)
                and k.starts_at > now()
              union all select 'work', a.title,
                'New written work, due ' || to_char(a.due_at at time zone 'Asia/Kolkata', 'DD Mon'),
                '/assignments/' || a.id, a.created_at
              from assignments a
              join enrollments e on e.course_id=a.course_id and e.student_id=$1
              where a.course_id in (${MINE}) and (a.batch_id is null or a.batch_id=e.batch_id)
              union all select 'work', a.title, 'Your work was marked', '/assignments/' || a.id, s.marked_at
              from submissions s
              join assignments a on a.id=s.assignment_id
              where s.student_id=$1 and s.marked_at is not null and a.course_id in (${MINE})
              union all select 'doubt', d.title, coalesce(u.name, 'Someone') || ' replied to your doubt',
                '/doubts/' || d.id, x.created_at
              from doubt_replies x
              join doubts d on d.id=x.doubt_id
              left join users u on u.id=x.author_id
              where d.author_id=$1 and x.author_id is distinct from $1 and d.course_id in (${MINE})
            ) x
            where at ${since}
            order by at desc
            limit 60
          `,
          p,
        )
      : await many(
          `
            select *
            from (
              select 'review' as kind, c.title,
                count(*) || case
                  when count(*) = 1 then ' AI question waits for your review'
                  else ' AI questions wait for your review'
                end as text,
                '/courses/' || c.id || '?tab=questions' as "to", max(q.created_at) as at
              from questions q
              join courses c on c.id=q.course_id
              where q.status='pending' and c.id in (${MINE})
              group by c.id
              union all select 'test', s.title, 'Closed. Results can be released', '/assessments/' || s.id,
                s.closes_at
              from assessment_state s
              where s.phase='closed' and not s.released and s.course_id in (${MINE}) and sees_test($1, s.id)
              union all select 'result', s.title,
                count(*) || case when count(*) = 1 then ' paper handed in' else ' papers handed in' end,
                '/assessments/' || s.id, max(t.submitted_at)
              from attempts t
              join assessment_state s on s.id=t.assessment_id
              where t.submitted_at is not null and s.course_id in (${MINE})
                and sees_seat($1, s.course_id, t.student_id)
              group by s.id, s.title
              union all select 'work', a.title, count(*) || ' handed in, not marked yet',
                '/assignments/' || a.id, max(x.submitted_at)
              from submissions x
              join assignments a on a.id=x.assignment_id
              where x.marked_at is null and a.course_id in (${MINE})
                and sees_seat($1, a.course_id, x.student_id)
              group by a.id
              union all select 'doubt', d.title, 'New doubt in ' || c.code, '/doubts/' || d.id, d.created_at
              from doubts d
              join courses c on c.id=d.course_id
              where d.accepted_reply is null and d.author_id is distinct from $1 and c.id in (${MINE})
                and sees_batch($1, d.course_id, d.batch_id)
              union all select 'review', c.title,
                count(*) || case
                  when count(*) = 1 then ' question reported by a student'
                  else ' questions reported by students'
                end,
                '/courses/' || c.id || '?tab=questions', max(r.created_at)
              from question_reports r
              join questions q on q.id=r.question_id
              join courses c on c.id=q.course_id
              where r.resolved_at is null and c.id in (${MINE}) and sees_seat($1, c.id, r.student_id)
              group by c.id
              union all select 'person', coalesce(u.name, 'Someone') ,
                case
                  a.action
                  when 'user.create' then a.detail
                  when 'user.import' then 'imported ' || a.detail
                  when 'assessment.release' then 'released results: ' || a.detail
                  when 'assessment.publish' then 'published ' || a.detail
                  else a.detail
                end,
                '/activity', a.created_at
              from activity a
              join users u on u.id=a.user_id
              where $2='admin' and a.user_id is distinct from $1
                and a.action in (
                  'user.create','user.import','assessment.release','assessment.publish','course.create'
                )
                and sees_person($1, u.id)
              union all select 'flag', w.title,
                u.name || ' and ' || v.name || ' handed in the same ' || case
                  m.why
                  when 'text' then 'answers, ' || m.pct || '% alike'
                  else m.why
                end,
                '/checks?match=' || m.id, m.found_at
              from work_matches m
              join submissions x on x.id=m.a
              join submissions y on y.id=m.b
              join users u on u.id=x.student_id
              join users v on v.id=y.student_id
              join assignments w on w.id=x.assignment_id
              where m.decision is null and w.course_id in (${MINE})
                and (sees_seat($1, w.course_id, u.id) or sees_seat($1, w.course_id, v.id))
              union all select 'privacy', u.name, 'Asked for their data to be deleted', '/people',
                u.deletion_requested_at
              from users u
              where $2='admin' and u.deletion_requested_at is not null and sees_person($1, u.id)
            ) x
            where at ${since}
            order by at desc
            limit 60
          `,
          p,
        );
  if (req.user.role !== 'student') {
    const tests = await many(
      `
        select s.id, s.title
        from assessment_state s
        where s.status='published' and s.opens_at <= now() and s.closes_at ${since}
          and s.course_id in (${MINE}) and sees_test($1, s.id)
      `,
      p,
    );
    const odd = await oddPapers(
      tests.map((x) => x.id),
      req.user.id,
    );
    for (const x of tests)
      if (odd[x.id])
        list.push({
          kind: 'flag',
          title: x.title,
          text: odd[x.id].n === 1 ? '1 paper to look at closely' : `${odd[x.id].n} papers to look at closely`,
          to: `/assessments/${x.id}?tab=check`,
          at: odd[x.id].at,
        });
    list.sort((a, b) => b.at - a.at);
    list.splice(60);
  }
  const { notified_at, cleared_at } = await one('select notified_at, cleared_at from users where id=$1', [req.user.id]);
  const kept = cleared_at ? list.filter((n) => n.at > cleared_at) : list;
  res.json({
    unread: kept.filter((n) => n.at > notified_at).length,
    list: kept.map((n) => ({ ...n, unread: n.at > notified_at })),
  });
});
r.post('/me/notifications/seen', async (req, res) => {
  await one('update users set notified_at=now() where id=$1 returning id', [req.user.id]);
  res.json({ ok: true });
});
/** The list is built from the records, so nothing is deleted: what is older than this moment is left out. */
r.post('/me/notifications/clear', async (req, res) => {
  await one('update users set notified_at=now(), cleared_at=now() where id=$1 returning id', [req.user.id]);
  res.json({ ok: true });
});

/** Classes and assignments a person may see. Those of other sections stay hidden. */
const FOR_ME = (t) => `${t}.course_id in (${MINE}) and sees_batch($1, ${t}.course_id, ${t}.batch_id)`;
const dates = async (user) => {
  const p = [user.id, user.role];
  return [
    ...(
      await many(
        `
          select s.id, s.title, s.course_id, s.phase, s.opens_at, s.closes_at, c.code,
            (
              $2='student'
                and exists (
                  select 1
                  from attempts t
                  where t.assessment_id=s.id and t.student_id=$1 and t.submitted_at is not null
                )
            ) as done
          from assessment_state s
          join courses c on c.id=s.course_id
          where s.status='published' and c.id in (${MINE}) and sees_test($1, s.id)
          order by s.opens_at
        `,
        p,
      )
    ).flatMap(({ opens_at, closes_at, ...a }) => [
      { ...a, type: 'opens', at: opens_at },
      { ...a, type: 'closes', at: closes_at },
    ]),
    ...(await many(
      `
        select k.id, k.title, k.course_id, c.code, 'class' as type, k.starts_at as at, k.duration_min,
          k.place, b.name as batch
        from class_sessions k
        join courses c on c.id=k.course_id
        left join batches b on b.id=k.batch_id
        where ${FOR_ME('k')}
      `,
      p,
    )),
    ...(await many(
      `
        select a.id, a.title, a.course_id, c.code, 'due' as type, a.due_at as at,
          (
            $2='student'
              and exists (select 1 from submissions x where x.assignment_id=a.id and x.student_id=$1)
          ) as done
        from assignments a
        join courses c on c.id=a.course_id
        where ${FOR_ME('a')}
      `,
      p,
    )),
  ].sort((x, y) => x.at - y.at);
};
r.get('/me/calendar', async (req, res) => res.json(await dates(req.user)));

/** The same dates as a file that Google Calendar, Outlook and phones can import. */
r.get('/me/calendar.ics', async (req, res) => {
  const list = (await dates(req.user)).filter((e) => e.at > Date.now());
  const t = (d) => new Date(d).toISOString().replace(/[-:]|\.\d+/g, '');
  const esc = (x) => x.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  const event = (e) => [
    'BEGIN:VEVENT',
    `UID:marksense-${e.id}-${e.type}`,
    `DTSTAMP:${t(Date.now())}`,
    `DTSTART:${t(e.at)}`,
    `DTEND:${t(+new Date(e.at) + (e.duration_min ?? 15) * 6e4)}`,
    `SUMMARY:${esc(`${e.code}: ${e.title} ${e.type === 'class' ? 'class' : e.type}`)}`,
    ...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
    'END:VEVENT',
  ];
  res
    .set('Content-Disposition', 'attachment; filename="marksense.ics"')
    .type('text/calendar')
    .send(
      ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Marksense//EN', ...list.flatMap(event), 'END:VCALENDAR', ''].join(
        '\r\n',
      ),
    );
});

// ---- rights over one's own data ----
r.get('/me/export', async (req, res) => {
  const p = [req.user.id];
  const data = {
    exported_at: new Date(),
    profile: await one(
      `
        select u.name, u.email, u.role, u.roll_no, d.name as department,
          section_name(u.section_id) as section, u.created_at, u.consent_at, u.deletion_requested_at
        from users u
        left join departments d on d.id=u.department_id
        where u.id=$1
      `,
      p,
    ),
    courses: await many(
      'select c.code, c.title from enrollments e join courses c on c.id=e.course_id where e.student_id=$1',
      p,
    ),
    // Same rule as everywhere: no scores before release.
    tests: await many(
      `
        select s.title, t.started_at, t.submitted_at, t.attempt_no, t.focus_losses,
          (
            select json_agg(json_build_object('kind', e.kind, 'at', e.at, 'seconds', e.seconds))
            from attempt_events e
            where e.attempt_id=t.id
          ) as noticed,
          t.review, t.review_note, s.released, case when s.released then t.score end as score,
          case when s.released then t.max_score end as out_of
        from attempts t
        join assessment_state s on s.id=t.assessment_id
        where t.student_id=$1
        order by t.id
      `,
      p,
    ),
    practice: await many(
      `
        select q.text as question, p.is_correct, p.created_at
        from practice_answers p
        join questions q on q.id=p.question_id
        where p.student_id=$1
        order by p.id
      `,
      p,
    ),
    materials_opened: await many(
      `
        select m.title, v.first_opened
        from material_views v
        join materials m on m.id=v.material_id
        where v.student_id=$1
      `,
      p,
    ),
    study_plans: await many(
      `
        select t.name as topic, s.body, s.generator, s.created_at
        from study_plans s
        join topics t on t.id=s.topic_id
        where s.student_id=$1
      `,
      p,
    ),
    material_notes: await many(
      `
        select m.title, n.body, n.updated_at
        from material_notes n
        join materials m on m.id=n.material_id
        where n.student_id=$1
      `,
      p,
    ),
    doubts: await many('select title, body, created_at from doubts where author_id=$1 order by id', p),
    doubt_replies: await many('select body, created_at from doubt_replies where author_id=$1 order by id', p),
    attendance: await many(
      `
        select s.title, s.starts_at, a.status
        from attendance a
        join class_sessions s on s.id=a.session_id
        where a.student_id=$1
        order by s.starts_at
      `,
      p,
    ),
    assignments: await many(
      `
        select a.title, (select json_agg(q->>'text') from jsonb_array_elements(a.questions) q) as questions,
          s.answers, s.points, s.body, s.link, s.file_name, s.submitted_at, s.marks, a.max_marks, s.feedback
        from submissions s
        join assignments a on a.id=s.assignment_id
        where s.student_id=$1
        order by s.id
      `,
      p,
    ),
    poll_votes: await many(
      `
        select p.question, p.options->>v.choice as choice
        from poll_votes v
        join polls p on p.id=v.poll_id
        where v.student_id=$1
      `,
      p,
    ),
    question_reports: await many(
      `
        select q.text as question, r.note, r.created_at
        from question_reports r
        join questions q on q.id=r.question_id
        where r.student_id=$1
      `,
      p,
    ),
    certificates: await many(
      `
        select k.code, a.title, k.created_at
        from certificates k
        join attempts t on t.id=k.attempt_id
        join assessments a on a.id=t.assessment_id
        where t.student_id=$1
      `,
      p,
    ),
    sign_ins: req.user.shared ? [] : await many('select ok, device, at from sign_ins where user_id=$1 order by id', p),
    activity: await many('select action, detail, created_at from activity where user_id=$1 order by id', p),
  };
  res
    .set('Content-Disposition', 'attachment; filename="my-marksense-data.json"')
    .type('json')
    .send(JSON.stringify(data, null, 2));
});
r.get('/me/account', async (req, res) =>
  res.json(
    await one(
      `
        select name, email, role, roll_no, created_at, consent_at, deletion_requested_at, shared,
          password_hash is not null as own_password
        from users
        where id=$1
      `,
      [req.user.id],
    ),
  ),
);
r.post('/me/deletion', async (req, res) => {
  if (req.user.shared) fail(409, 'This is a shared demo account, so it cannot be deleted.');
  const { request } = check(z.object({ request: z.boolean() }), req.body);
  await one('update users set deletion_requested_at = case when $2::boolean then now() end where id=$1 returning id', [
    req.user.id,
    request,
  ]);
  await log(req.user.id, request ? 'privacy.request' : 'privacy.cancel');
  res.json({ ok: true });
});
export default r;
