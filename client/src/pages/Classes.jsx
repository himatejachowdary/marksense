import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, forInput, plural, post, timeOnly, useLoad } from '../api.js';
import { Avatar, ConfirmButton, Empty, Field, Load, Mark, Modal, Stats, Title, useAction, useToast } from '../ui.jsx';
import { useUser } from '../session.jsx';
import { SectionPicker, useSections } from '../sections.jsx';

export const STATUS = { present: 'Present', late: 'Late', absent: 'Absent', excused: 'Excused' };
const ends = (k) => +new Date(k.starts_at) + k.duration_min * 60_000;
const DayTile = ({ at }) => {
  const d = new Date(at);
  return (
    <time dateTime={d.toISOString()}>
      <b>{d.getDate()}</b>
      <span>{d.toLocaleDateString('en-IN', { month: 'short' })}</span>
    </time>
  );
};
/**
 * Opens the meeting of a class. The sample classes have an address that cannot exist, so they say so instead of
 * opening a dead page.
 */
function JoinLink({ link, main }) {
  const toast = useToast(),
    look = `btn small ${main ? 'primary' : ''}`;
  if (/^https:\/\/meet\.example\.com\//.test(link))
    return (
      <button
        type="button"
        className={look}
        onClick={() => toast('This is a sample class, so there is no meeting to open.')}
      >
        Join online
      </button>
    );
  return (
    <a className={look} href={link} target="_blank" rel="noopener noreferrer">
      Join online
    </a>
  );
}
/** Classes as an agenda. Used on the Classes page, inside a course and on the first pages. */
export function Agenda({ list, staff, now, onEdit, onDone }) {
  const t = Date.now();
  return (
    <ul className={`agenda ${now ? 'now' : ''}`}>
      {list.map((k) => {
        const started = +new Date(k.starts_at) - 15 * 60_000 < t,
          over = ends(k) < t;
        return (
          <li key={k.id}>
            <DayTile at={k.starts_at} />
            <div>
              <b>{k.title}</b>
              <small>
                {k.code} · {new Date(k.starts_at).toLocaleDateString('en-IN', { weekday: 'long' })}{' '}
                {timeOnly(k.starts_at)} to {timeOnly(ends(k))}
                {k.place && ` · ${k.place}`}
                {k.batch && ` · ${k.batch}`}
              </small>
            </div>
            <span className="right">
              {!over && started && <span className="tag open">Now</span>}
              {k.link && !over && <JoinLink link={k.link} main={started} />}
              {staff ? (
                <>
                  {started &&
                    (k.marked ? (
                      <Link className="btn small" to={`/classes/${k.id}`}>
                        {k.came} of {k.expected} came
                      </Link>
                    ) : (
                      <Link className="btn small primary" to={`/classes/${k.id}`}>
                        Take attendance
                      </Link>
                    ))}
                  {onEdit && !over && (
                    <button className="btn small" onClick={() => onEdit(k)}>
                      Edit
                    </button>
                  )}
                  {onDone && !started && (
                    <ConfirmButton
                      className="btn small danger-text"
                      danger
                      title="Remove this class?"
                      text="It disappears from the timetable of every student."
                      yes="Remove class"
                      onYes={async () => {
                        await api(`/classes/${k.id}`, { method: 'DELETE' });
                        onDone();
                      }}
                    >
                      Remove
                    </ConfirmButton>
                  )}
                </>
              ) : (
                over && (
                  <span className={k.mine === 'absent' ? 'fail' : k.mine ? 'pass' : 'muted'}>
                    {STATUS[k.mine] ?? 'Not recorded yet'}
                  </span>
                )
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
export function ClassList({ course, tabs }) {
  const user = useUser(),
    staff = user.role !== 'student';
  const s = useLoad(`/classes${course ? `?course=${course.id}` : ''}`);
  const [view, setView] = useState('next');
  const [pick, setPick] = useState('');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <Load state={s} what="classes">
        {(all) => {
          const codes = [...new Set(all.map((k) => k.code))],
            mine = all.filter((k) => !pick || k.code === pick),
            t = Date.now();
          const next = mine.filter((k) => ends(k) >= t),
            past = mine.filter((k) => ends(k) < t).reverse(),
            open = past.filter((k) => staff && !k.marked && k.expected);
          const counted = past.filter((k) => k.mine && k.mine !== 'excused'),
            came = counted.filter((k) => k.mine !== 'absent').length;
          const views = [
              ['next', 'Coming up'],
              ...(staff ? [['open', 'Attendance to take', open.length]] : []),
              ['past', 'Held'],
            ],
            list = { next, past, open }[view];
          return (
            <>
              {!staff && counted.length > 0 && (
                <Stats
                  items={[
                    [
                      `${Math.round((100 * came) / counted.length)}%`,
                      'attendance',
                      came / counted.length < 0.75 ? 'warn' : '',
                    ],
                    [`${came}/${counted.length}`, 'classes attended'],
                    [past.filter((k) => k.mine === 'late').length, 'times late'],
                    [next.length, 'classes ahead'],
                  ]}
                />
              )}
              <div className="filters">
                <div className="seg" role="group" aria-label="Show">
                  {views.map(([k, l, n]) => (
                    <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>
                      {l}
                      {n ? ` (${n})` : ''}
                    </button>
                  ))}
                </div>
                {codes.length > 1 && (
                  <select aria-label="Course" value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">All courses</option>
                    {codes.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
                {course && staff && (
                  <>
                    <span className="grow" />
                    <button className="btn primary" onClick={() => setEdit({})}>
                      Plan a class
                    </button>
                  </>
                )}
              </div>
              <section>
                {list.length ? (
                  <Agenda list={list.slice(0, 60)} staff={staff} onEdit={staff && setEdit} onDone={staff && s.reload} />
                ) : (
                  <Empty>
                    {
                      {
                        next: 'No class is planned.',
                        past: 'No class has been held yet.',
                        open: 'Attendance is complete for every class so far.',
                      }[view]
                    }
                  </Empty>
                )}
              </section>
            </>
          );
        }}
      </Load>
      {(edit || tabs?.adding) && (
        <ClassForm
          k={edit?.id ? edit : null}
          course={course}
          onClose={() => {
            setEdit(null);
            tabs?.close();
          }}
          onDone={() => {
            setEdit(null);
            tabs?.close();
            s.reload();
          }}
        />
      )}
    </>
  );
}
export function ClassesPage() {
  const staff = useUser().role !== 'student';
  const [params, setParams] = useSearchParams();
  const close = () => setParams({}, { replace: true });
  return (
    <>
      <Title
        sub={
          staff
            ? 'Timetable and attendance. Students are told about new classes at once.'
            : 'Your timetable, and how often you were there.'
        }
        actions={
          <>
            <Link className="btn" to="/calendar">
              Calendar
            </Link>
            {staff && (
              <button className="btn primary" onClick={() => setParams({ add: 1 })}>
                Plan a class
              </button>
            )}
          </>
        }
      >
        Classes
      </Title>
      <ClassList tabs={{ adding: staff && params.get('add'), close }} />
    </>
  );
}
function ClassForm({ k, course, onClose, onDone }) {
  const [who, setWho] = useState({ ids: [], ready: Boolean(k) });
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const b = {
      title: f.title,
      starts_at: new Date(f.starts_at).toISOString(),
      duration_min: Number(f.duration_min),
      place: f.place,
      link: f.link,
    };
    if (
      await run(
        () =>
          k
            ? api(`/classes/${k.id}`, { method: 'PATCH', body: b })
            : post(`/courses/${f.course_id}/classes`, { ...b, weeks: Number(f.weeks), batch_ids: who.ids }),
        k ? 'Class changed' : (r) => `${plural(r.made, 'class', 'classes')} planned`,
      )
    )
      onDone();
  };
  const start = new Date(Date.now() + 864e5);
  start.setHours(10, 0, 0, 0);
  return (
    <Modal title={k ? 'Change this class' : 'Plan a class'} onClose={onClose}>
      <form onSubmit={save}>
        {!k && <CourseAndSections course={course} onChange={setWho} />}
        <Field label="What about">
          <input name="title" required maxLength={150} defaultValue={k?.title} />
        </Field>
        <Field label="Starts">
          <input name="starts_at" type="datetime-local" required defaultValue={forInput(k?.starts_at ?? start)} />
        </Field>
        <Field label="Length">
          <select name="duration_min" defaultValue={k?.duration_min ?? 60}>
            {[...new Set([30, 45, 50, 60, 90, 120, 180, ...(k ? [k.duration_min] : [])])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
          </select>
        </Field>
        {!k && (
          <Field label="Repeat" hint="Each week can still be changed by itself.">
            <select name="weeks" defaultValue={1}>
              <option value={1}>Only once</option>
              {[2, 4, 6, 8, 12, 16].map((w) => (
                <option key={w} value={w}>
                  Every week, {w} times
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Room">
          <input name="place" maxLength={120} defaultValue={k?.place} />
        </Field>
        <Field label="Online link" hint="A Google Meet, Teams or Zoom address, if there is one">
          <input name="link" type="url" placeholder="https://" defaultValue={k?.link ?? ''} />
        </Field>
        <div className="form-foot">
          <button className="btn primary" disabled={busy || !who.ready}>
            {k ? 'Save class' : 'Plan class'}
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
/** Which course, and which sections of it; `onChange` gets the chosen sections. */
function CourseAndSections({ course, onChange }) {
  const courses = useLoad('/courses?brief=yes');
  const [id, setId] = useState(course?.id ?? '');
  const c = course ?? courses.data?.find((x) => x.id === id) ?? courses.data?.[0];
  return (
    <>
      {!course && (
        <Field label="Course">
          <select name="course_id" required value={c?.id ?? ''} onChange={(e) => setId(Number(e.target.value))}>
            {courses.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} {x.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      {course && <input type="hidden" name="course_id" value={course.id} />}
      {c && <Parts key={c.id} course={c} onChange={onChange} />}
    </>
  );
}
function Parts({ course, onChange }) {
  const s = useSections(course);
  useEffect(() => {
    onChange({ ids: s.ids, ready: s.ready });
  }, [s.ids, s.ready]);
  return <SectionPicker s={s} label="For" />;
}

/** The attendance sheet: everyone starts as present, so only the exceptions need a tap. */
export function Attendance() {
  const { id } = useParams();
  const s = useLoad(`/classes/${id}/attendance`, { live: false });
  return (
    <Load state={s} what="this class">
      {(k) => <Sheet key={k.id} k={k} />}
    </Load>
  );
}
function Sheet({ k }) {
  const go = useNavigate();
  const taken = k.students.some((x) => x.status);
  const [m, setM] = useState(() => Object.fromEntries(k.students.map((x) => [x.id, x.status ?? 'present'])));
  const [dirty, setDirty] = useState(!taken);
  const [run, busy] = useAction();
  const early = +new Date(k.starts_at) - 15 * 60_000 > Date.now();
  useEffect(() => {
    if (!dirty || !taken) return;
    const stop = (e) => e.preventDefault();
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [dirty]);
  const count = (v) => Object.values(m).filter((x) => x === v).length;
  const save = async () => {
    if (
      await run(
        () =>
          api(`/classes/${k.id}/attendance`, {
            method: 'PUT',
            body: {
              marks: Object.entries(m).map(([student_id, status]) => ({ student_id: Number(student_id), status })),
            },
          }),
        'Attendance saved',
      )
    ) {
      setDirty(false);
      go('/classes');
    }
  };
  return (
    <>
      <Title
        back={['/classes', 'Classes']}
        sub={`${k.code} ${k.course}${k.batch ? `, ${k.batch} batch` : ''}. ${new Date(k.starts_at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${timeOnly(k.starts_at)}${k.place ? `, ${k.place}` : ''}.`}
      >
        {k.title}
      </Title>
      {early ? (
        <div className="notice">
          <p>You can take attendance from 15 minutes before the class starts.</p>
        </div>
      ) : !k.students.length ? (
        <Empty>No student belongs to this class yet.</Empty>
      ) : (
        <>
          <p className="muted">
            {taken
              ? 'Attendance was taken. You can still correct it.'
              : 'Everyone starts as present. Change only those who were not.'}
          </p>
          <div className="scroll">
            <table className="sheet">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Today</th>
                  <th className="n">So far</th>
                </tr>
              </thead>
              <tbody>
                {k.students.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <div className="person">
                        <Avatar name={x.name} />
                        <span>
                          <b>{x.name}</b>
                          <small className="code">{x.roll_no}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="marks4" role="radiogroup" aria-label={x.name}>
                        {Object.entries(STATUS).map(([v, l]) => (
                          <label key={v} className={v}>
                            <input
                              type="radio"
                              name={`s${x.id}`}
                              checked={m[x.id] === v}
                              onChange={() => {
                                setM({ ...m, [x.id]: v });
                                setDirty(true);
                              }}
                            />
                            <span>{l}</span>
                          </label>
                        ))}
                      </div>
                    </td>
                    <td className="n">
                      <Mark pct={x.pct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="save-bar">
            <button className="btn primary" disabled={busy || !dirty} onClick={save}>
              Save attendance
            </button>
            <span role="status">
              {count('present') + count('late')} of {k.students.length} came
              {count('late') > 0 && `, ${count('late')} late`}
              {count('absent') > 0 && `, ${count('absent')} absent`}
              {count('excused') > 0 && `, ${count('excused')} excused`}
            </span>
          </div>
        </>
      )}
    </>
  );
}
