import { useEffect, useState } from 'react';
import { api, useDebounced, useLoad } from '../api.js';
import { Avatar, Empty, Load, Title, useAction } from '../ui.jsx';

export const VERB = {
  'class.create': 'planned a class',
  'work.match.fine': 'found equal work to be fine',
  'work.match.copied': 'marked work as copied',
  'work.match.none': 'took back a decision on equal work',
  'attempt.code': 'typed a wrong entry code',
  'settings.ai': 'changed the AI key',
  'class.update': 'changed a class',
  'class.delete': 'removed a class',
  'class.attendance': 'took attendance',
  'work.create': 'set written work',
  'work.update': 'changed written work',
  'work.delete': 'deleted written work',
  'work.submit': 'handed in written work',
  'work.mark': 'marked written work',
  'poll.create': 'started a poll',
  'poll.delete': 'deleted a poll',
  'department.create': 'added a department',
  'department.update': 'changed a department',
  'department.delete': 'deleted a department',
  'section.create': 'added a section',
  'section.update': 'changed a section',
  'section.delete': 'deleted a section',
  'section.students': 'changed who is in a section',
  'section.teacher': 'chose who teaches',
  'course.batch': 'changed batches',
  'bin.restore': 'restored from the bin',
  'bin.delete': 'deleted for good',
  system: 'set up the platform',
  'user.create': 'added a person',
  'user.update': 'changed a person',
  'course.create': 'created a course',
  'course.update': 'changed a course',
  'course.enroll': 'changed enrolment',
  'material.add': 'added material',
  'material.delete': 'deleted material',
  'material.open': 'opened a material',
  announcement: 'posted an announcement',
  'ai.generate': 'asked AI for questions',
  'ai.help': 'asked AI for help',
  'ai.plan': 'asked for a study plan',
  'ai.ask': 'asked about a material',
  'user.erase': 'erased a person',
  'user.import': 'imported people',
  'password.change': 'changed their password',
  'password.reset': 'reset a sign-in',
  'twostep.on': 'turned on two-step sign-in',
  'twostep.off': 'turned off two-step sign-in',
  'attempt.start': 'started an assessment',
  'attempt.submit': 'handed in an assessment',
  'attempt.extend': 'gave extra time',
  'attempt.another': 'allowed another attempt',
  'assessment.extend': 'moved a closing time',
  'assessment.attempts': 'raised the number of attempts',
  'question.import': 'imported questions',
  'privacy.request': 'asked for their data to be deleted',
  'privacy.cancel': 'withdrew a deletion request',
  'question.approved': 'approved a question',
  'question.rejected': 'rejected a question',
  'assessment.publish': 'published an assessment',
  'assessment.close': 'closed an assessment',
  'assessment.release': 'released results',
  'paper.cleared': 'checked a paper and found nothing wrong',
  'paper.cancelled': 'cancelled a paper',
  'paper.none': 'took back a decision about a paper',
};
const time = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export const LogRow = ({ a, at = time }) => (
  <li>
    <time>{at(a.created_at)}</time>
    <Avatar name={a.name ?? '?'} />
    <span>
      <b>{a.name ?? 'Removed user'}</b>
      {a.role && <i>{a.role}</i>} {VERB[a.action] ?? a.action}
      <small>{a.detail}</small>
    </span>
  </li>
);

export default function Activity() {
  const [f, setF] = useState({ role: '', area: '', day: '', search: '' });
  const [older, setOlder] = useState({ list: [], more: null });
  const [run, busy] = useAction();
  const query = new URLSearchParams({ ...f, search: useDebounced(f.search) }).toString();
  const s = useLoad(`/admin/activity?${query}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  useEffect(() => {
    setOlder({ list: [], more: null });
  }, [query]);
  return (
    <>
      <Title
        sub="Who did what, and when: students, instructors and admins. New lines appear by themselves."
        actions={
          <a className="btn primary" href={`/api/admin/activity?${query}&format=csv`}>
            Download CSV
          </a>
        }
      >
        Activity
      </Title>
      <div className="filters">
        <input
          type="search"
          placeholder="Name, roll number, assessment or course"
          aria-label="Search activity"
          value={f.search}
          onChange={set('search')}
        />
        <select aria-label="Role" value={f.role} onChange={set('role')}>
          <option value="">Everyone</option>
          <option value="student">Students</option>
          <option value="instructor">Instructors</option>
          <option value="admin">Admins</option>
        </select>
        <select aria-label="Area" value={f.area} onChange={set('area')}>
          <option value="">Everything</option>
          <option value="tests">Assessments</option>
          <option value="content">Courses and materials</option>
          <option value="class">Classes and written work</option>
          <option value="people">People and sign-in</option>
          <option value="ai">AI</option>
        </select>
        <label className="filter">
          <span>Day</span>
          <input type="date" value={f.day} onChange={set('day')} />
        </label>
        {Object.values(f).some(Boolean) && (
          <button className="btn small" onClick={() => setF({ role: '', area: '', day: '', search: '' })}>
            Clear filters
          </button>
        )}
      </div>
      <Load state={s} what="the activity log">
        {(d) => {
          const last = d.list.at(-1)?.id ?? 0,
            list = [...d.list, ...older.list.filter((a) => a.id < last)],
            more = older.more ?? d.more;
          return list.length ? (
            <>
              {Object.entries(
                Object.groupBy(list, (a) =>
                  new Date(a.created_at).toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  }),
                ),
              ).map(([day, x]) => (
                <section key={day}>
                  <h2>{day}</h2>
                  <ul className="log">
                    {x.map((a) => (
                      <LogRow key={a.id} a={a} />
                    ))}
                  </ul>
                </section>
              ))}
              {more && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={async () => {
                    const r = await run(() => api(`/admin/activity?${query}&before=${list.at(-1).id}`));
                    if (r) setOlder((o) => ({ list: [...o.list, ...r.list], more: r.more }));
                  }}
                >
                  Show older
                </button>
              )}
            </>
          ) : (
            <Empty>Nothing matches these filters.</Empty>
          );
        }}
      </Load>
    </>
  );
}
