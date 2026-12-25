import { many } from './db.js';
import { mailReady, sendAll } from './mail.js';
import { storeOn, save } from './store.js';

// One email a day before a deadline, to those who have not done it yet. The row is written first, so that a
// restart cannot send it twice. People who switched course emails off get none.
const PEOPLE = `u.active and not u.demo and not u.shared and not u.mail_off`;
const DUE = `
  with due as (
    select 'assessment' as kind, s.id as ref_id, e.student_id, s.title, s.closes_at as at, '/assessments' as path
    from assessment_state s
    join enrollments e on e.course_id=s.course_id
    where s.phase='open' and s.closes_at < now() + interval '24 hours' and sees_test(e.student_id, s.id)
      and not exists (select 1 from attempts t where t.assessment_id=s.id and t.student_id=e.student_id)
    union all
    select 'work', a.id, e.student_id, a.title, a.due_at, '/assignments/' || a.id
    from assignments a
    join enrollments e on e.course_id=a.course_id and (a.batch_id is null or a.batch_id=e.batch_id)
    where a.due_at > now() and a.due_at < now() + interval '24 hours'
      and not exists (select 1 from submissions x where x.assignment_id=a.id and x.student_id=e.student_id)
  ),
  fresh as (
    insert into reminders (kind, ref_id, student_id)
    select d.kind, d.ref_id, d.student_id
    from due d
    join users u on u.id=d.student_id
    where ${PEOPLE}
    on conflict do nothing
    returning kind, ref_id, student_id
  )
  select u.id, u.email, u.code_email, u.demo, u.shared, d.title, d.path,
    to_char(d.at at time zone 'Asia/Kolkata', 'DD Mon, HH24:MI') as at
  from fresh f
  join due d on d.kind=f.kind and d.ref_id=f.ref_id and d.student_id=f.student_id
  join users u on u.id=f.student_id
  limit 200
`;

/** Returns how many reminders were handed over. */
export async function remindDue() {
  if (!mailReady()) return 0;
  const list = await many(DUE);
  if (list.length && storeOn()) await save();
  for (const x of list)
    await sendAll([x], {
      subject: `Closing soon: ${x.title}`,
      lines: [`It closes on ${x.at} (India time) and you have not done it yet.`],
      button: ['Open Marksense', x.path],
      optional: true,
    });
  return list.length;
}
