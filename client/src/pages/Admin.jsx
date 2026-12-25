import { TransferForm } from './Transfer.jsx';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, date, dateTime, plural, post, useDebounced, useLoad } from '../api.js';
import {
  Avatar,
  Stats,
  ConfirmButton,
  Empty,
  Field,
  Home,
  Load,
  Mark,
  Modal,
  Tabs,
  Title,
  useAction,
  useToast,
} from '../ui.jsx';
import { useUser } from '../session.jsx';
import { DayColumns, Meter } from '../charts.jsx';
import { LogRow } from './Activity.jsx';
import Import from './Import.jsx';
import { Choose } from './Departments.jsx';
import { SectionOptions, yearName, yearsOf } from '../years.jsx';

/**
 * Main admins can look at one department at a time. Department admins always see their own, so nothing is shown
 * to them.
 */
function DepartmentSelect({ value, onChange, all = 'All departments' }) {
  const main = useUser().main,
    s = useLoad(main ? '/admin/departments' : '/auth/config');
  return main && s.data?.departments?.length ? (
    <select aria-label="Department" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all}</option>
      {s.data.departments.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  ) : null;
}

export function AdminHome() {
  const user = useUser();
  const [all, setAll] = useState(false);
  const [params, setParams] = useSearchParams(),
    dept = params.get('department') ?? '';
  const s = useLoad(`/admin/overview?department=${dept}`, { progress: true });
  const colleges = useLoad('/admin/departments');
  const watch = useLoad('/reports/watch');
  return (
    <Load state={s} what="the overview">
      {(d) => {
        const t = d.today,
          none = user.main && colleges.data?.departments.length === 0,
          jobs = [
            none && ['first', 'Add the first department', 'then its courses and people', '/departments', 'Departments'],
            !none &&
              !dept &&
              !d.counts.courses && [
                'course',
                'Add the first course',
                'then choose an instructor for each section',
                '/manage-courses',
                'Courses',
              ],
            ...d.attention.map((c) => [
              `c${c.id}`,
              `${c.code} ${c.title}`,
              [
                c.no_instructor && 'no active instructor',
                c.no_teacher && `no instructor for ${c.no_teacher}`,
                c.no_students && 'no students enrolled',
              ]
                .filter(Boolean)
                .join(', '),
              c.department_id ? `/departments/${c.department_id}` : '/manage-courses',
              'Set up',
            ]),
            t.unplaced > 0 && [
              'unplaced',
              `${plural(t.unplaced, 'student')} without a section`,
              'they have no subjects yet',
              '/people?role=student&section=none',
              'Place them',
            ],
            t.copies > 0 && [
              'copies',
              `${plural(t.copies, 'pair')} of students with the same written work`,
              'answers, files or links are alike',
              '/checks',
              'Compare',
            ],
            t.papers > 0 && [
              'papers',
              `${plural(t.papers, 'paper')} to check`,
              'unusual signs during an assessment',
              '/checks',
              'Look',
            ],
            ...d.release.map((a) => [
              `r${a.id}`,
              a.title,
              `${a.code}${a.sections ? ` ${a.sections}` : ''}, closed, results not released`,
              `/assessments/${a.id}`,
              'Check',
            ]),
            t.pending > 0 && [
              'pending',
              `${plural(t.pending, 'AI question')} not reviewed`,
              'waiting for an instructor',
              '/courses',
              'See courses',
            ],
            t.doubts > 0 && [
              'doubts',
              `${plural(t.doubts, 'doubt')} without an accepted answer`,
              'asked by students',
              '/courses',
              'See courses',
            ],
            t.deletions > 0 && [
              'del',
              `${plural(t.deletions, 'person', 'people')} asked for deletion`,
              'their data must be erased',
              '/people?role=student',
              'Open people',
            ],
          ].filter(Boolean);
        return (
          <>
            <Home
              page="Overview"
              title={user.department?.name ?? 'The whole college'}
              sub={`${plural(t.active, 'person has', 'people have')} been active today${t.writing ? `, and ${plural(t.writing, 'student is', 'students are')} writing an assessment now` : ''}. This page updates by itself.`}
            >
              <div className="home-actions">
                <DepartmentSelect
                  value={dept}
                  onChange={(v) => setParams(v ? { department: v } : {}, { replace: true })}
                />
                <Link className="btn" to="/people?role=instructor&add=1">
                  Add instructor
                </Link>
                <Link className="btn primary" to="/people?role=student&add=1">
                  Add student
                </Link>
              </div>
            </Home>
            <Stats
              items={[
                [d.counts.students, 'active students'],
                [d.counts.instructors, 'instructors'],
                [d.counts.sections, 'sections'],
                [d.counts.courses, 'courses'],
                [d.live.length, d.live.length === 1 ? 'open now' : 'open now'],
                [d.counts.submissions, 'papers handed in'],
              ]}
            />
            <div className="split">
              <div>
                <section>
                  <h2>Needs you</h2>
                  {jobs.length ? (
                    <>
                      <ul className="list">
                        {(all ? jobs : jobs.slice(0, 5)).map(([k, a, b, to, l]) => (
                          <li key={k}>
                            <div>
                              <b>{a}</b>
                              <small>{b}</small>
                            </div>
                            <Link className="btn" to={to}>
                              {l}
                            </Link>
                          </li>
                        ))}
                      </ul>
                      {jobs.length > 5 && (
                        <button className="link-btn" onClick={() => setAll(!all)}>
                          {all ? 'Show fewer' : `Show all ${jobs.length}`}
                        </button>
                      )}
                    </>
                  ) : (
                    <Empty>
                      Nothing is waiting. Every course has an instructor and students, and all results are out.
                    </Empty>
                  )}
                </section>
                {d.teaching.length > 0 && (
                  <section>
                    <div className="head-row">
                      <h2>Your classes</h2>
                      <Link to="/classes">All classes</Link>
                    </div>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Subject</th>
                            <th>Section</th>
                            <th className="n">Students</th>
                            <th>Next class</th>
                            <th className="n">To mark</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.teaching.map((c) => (
                            <tr key={`${c.id}-${c.batch_id}`}>
                              <td>
                                <Link to={`/courses/${c.id}?tab=register`}>{c.title}</Link>
                                <small className="code">{c.code}</small>
                              </td>
                              <td>{c.section ?? 'Whole course'}</td>
                              <td className="n">{c.students}</td>
                              <td>{c.next_class ? dateTime(c.next_class) : <span className="muted">None set</span>}</td>
                              <td className="n">{c.to_mark || '–'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
                {watch.data?.length > 0 && (
                  <section>
                    <div className="head-row">
                      <h2>Students to look at</h2>
                      <Link to="/reports?view=watch">All {watch.data.length}</Link>
                    </div>
                    <ul className="list">
                      {watch.data.slice(0, 5).map((x) => (
                        <li key={x.id}>
                          <div className="person">
                            <Avatar name={x.name} />
                            <span>
                              <Link to={`/people/${x.id}`}>{x.name}</Link>
                              <small className="code">{x.roll_no}</small>
                            </span>
                          </div>
                          <ul className="signs">
                            {x.signs.slice(0, 3).map((g) => (
                              <li key={g}>{g}</li>
                            ))}
                            {x.signs.length > 3 && <li>+{x.signs.length - 3}</li>}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {user.main && !dept && colleges.data?.departments.length > 0 && (
                  <section>
                    <div className="head-row">
                      <h2>Departments</h2>
                      <Link to="/departments">All details</Link>
                    </div>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Department</th>
                            <th>Head</th>
                            <th className="n">Sections</th>
                            <th className="n">Students</th>
                            <th className="n">Attendance</th>
                            <th className="n">Average</th>
                          </tr>
                        </thead>
                        <tbody>
                          {colleges.data.departments.map((x) => (
                            <tr key={x.id}>
                              <td>
                                <Link to={`/departments/${x.id}`}>{x.name}</Link>
                              </td>
                              <td>
                                {x.heads.map((h) => h.name).join(', ') || <span className="fail">Nobody yet</span>}
                              </td>
                              <td className="n">{x.sections.filter((k) => k.students).length}</td>
                              <td className="n">{x.students}</td>
                              <td className="n">{x.attendance == null ? '–' : `${x.attendance}%`}</td>
                              <td className="n">
                                <Mark pct={x.average} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
                <section>
                  <h2>Assessments running now</h2>
                  {d.live.length ? (
                    <ul className="list">
                      {d.live.slice(0, 5).map((a) => (
                        <li key={a.id}>
                          <div>
                            <Link to={`/assessments/${a.id}/live`}>{a.title}</Link>
                            <small>
                              {a.code}
                              {a.sections && ` ${a.sections}`} · closes {dateTime(a.closes_at)}
                            </small>
                          </div>
                          <span className="right run">
                            <span>
                              <b>
                                {a.done} of {a.students}
                              </b>{' '}
                              handed in
                              {a.writing > 0 && (
                                <>
                                  , <b>{a.writing}</b> writing
                                </>
                              )}
                            </span>
                            <Meter
                              pct={a.students ? (100 * a.done) / a.students : 0}
                              label={`${a.done} of ${a.students} handed in`}
                            />
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty>No assessment is open.</Empty>
                  )}
                </section>
                {d.health.length > 0 && (
                  <section>
                    <h2>Courses</h2>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Course</th>
                            <th className="n">Students</th>
                            <th>Work done</th>
                            <th className="n">Average</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.health.map((c) => (
                            <tr key={c.id}>
                              <td>
                                <Link to={`/courses/${c.id}`}>{c.title}</Link>
                                <small>
                                  {c.code} · {c.instructor ?? 'no instructor'}
                                </small>
                              </td>
                              <td className="n">{c.students}</td>
                              <td>
                                {c.progress == null ? (
                                  <span className="muted">–</span>
                                ) : (
                                  <>
                                    <Meter pct={c.progress} label={`${c.progress}% done`} />
                                    <small>{c.progress}%</small>
                                  </>
                                )}
                              </td>
                              <td className="n">
                                <Mark pct={c.average} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="muted">
                      Work done is the share of materials read and assessments taken, over all students of the course.
                    </p>
                  </section>
                )}
              </div>
              <aside>
                <section>
                  <h2>Students studying</h2>
                  <DayColumns days={d.days} value="students" what="student" />
                  <p>
                    <Link to="/reports?view=students">Who studied, and their streaks</Link>
                  </p>
                </section>
                <section>
                  <h2>Papers handed in</h2>
                  <DayColumns days={d.days} value="papers" what="paper" />
                </section>
                <section>
                  <h2>Latest activity</h2>
                  <ul className="log small">
                    {d.activity.slice(0, 8).map((a) => (
                      <LogRow key={a.id} a={a} at={ago} />
                    ))}
                  </ul>
                  <p>
                    <Link to="/activity">See all activity</Link>
                  </p>
                </section>
              </aside>
            </div>
          </>
        );
      }}
    </Load>
  );
}
const ago = (v) => {
  const m = Math.round((Date.now() - new Date(v)) / 60_000);
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`;
};

const ROLES = [
  ['instructor', 'Instructors'],
  ['student', 'Students'],
  ['admin', 'Admins'],
];
export const status = (u) =>
  u.deletion_requested_at ? (
    <span className="fail">Asked for deletion</span>
  ) : !u.active ? (
    'Inactive'
  ) : u.shared ? (
    'Demo account'
  ) : u.sign_in === 'invited' ? (
    u.invited_at ? (
      `Invited ${date(u.invited_at)}`
    ) : (
      <span className="fail">Not invited yet</span>
    )
  ) : (
    'Active'
  );
export function People() {
  const me = useUser();
  const [params, setParams] = useSearchParams();
  const role = ROLES.some(([r]) => r === params.get('role')) ? params.get('role') : 'instructor';
  const word = role === 'admin' ? 'admin' : role;
  const [f, setF] = useState({
    status: '',
    search: '',
    department: params.get('department') ?? '',
    section: params.get('section') ?? '',
  });
  const colleges = useLoad('/admin/departments'),
    depts = colleges.data?.departments ?? [];
  const sections = depts
    .filter((d) => !f.department || String(d.id) === f.department)
    .flatMap((d) => d.sections.map((x) => ({ ...x, code: me.main && !f.department ? d.code : '' })));
  const [edit, setEdit] = useState(
    params.get('add') ? { role, department_id: Number(params.get('department')) || undefined } : null,
  );
  const [reset, setReset] = useState(null);
  const [importing, setImporting] = useState(false);
  const [move, setMove] = useState(null);
  const [on, setOn] = useState(new Set());
  const [run, busy] = useAction();
  const courses = useLoad('/courses?brief=yes'),
    plain = courses.data?.filter((c) => !c.batches.length) ?? [];
  useEffect(() => {
    setOn(new Set());
  }, [role, f]);
  const bulk = async (body, done) => {
    if (
      await run(
        () => post('/admin/users/bulk', { ids: [...on], ...body }),
        (r) => `${done}: ${r.changed}${r.skipped ? `, left out: ${r.skipped}` : ''}`,
      )
    ) {
      setOn(new Set());
      s.reload();
    }
  };
  const s = useLoad(
    `/admin/users?${new URLSearchParams({ ...f, section: role === 'student' ? f.section : '', role, search: useDebounced(f.search) })}`,
  );
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const patch = (u, body) => async () => {
    await api(`/admin/users/${u.id}`, { method: 'PATCH', body });
    s.reload();
  };
  return (
    <>
      <Title
        sub={
          me.main
            ? 'Only admins create accounts. Everyone gets an invitation or a first password.'
            : `People of ${me.department.name}.`
        }
        actions={
          <>
            <button className="btn" onClick={() => setImporting(true)}>
              Import a list
            </button>
            <button
              className="btn primary"
              onClick={() => setEdit({ role, department_id: Number(f.department) || undefined })}
            >
              Add {word}
            </button>
          </>
        }
      >
        People
      </Title>
      <Tabs
        items={me.main ? ROLES : ROLES.slice(0, 2)}
        value={role}
        onChange={(r) => setParams({ role: r }, { replace: true })}
      />
      <div className="filters">
        <input
          type="search"
          placeholder={role === 'student' ? 'Name, email or roll number' : 'Name or email'}
          aria-label="Search people"
          value={f.search}
          onChange={set('search')}
        />
        <DepartmentSelect value={f.department} onChange={(v) => setF({ ...f, department: v, section: '' })} />
        {role === 'student' && (
          <select aria-label="Section" value={f.section} onChange={set('section')}>
            <option value="">All sections</option>
            <option value="none">Without a section</option>
            <SectionOptions sections={sections.filter((x) => x.students || String(x.id) === f.section)} />
          </select>
        )}
        <select aria-label="Status" value={f.status} onChange={set('status')}>
          <option value="">Active and inactive</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>
      <Load state={s} what="people">
        {(list) => {
          const free = list.filter((u) => !u.shared && u.role !== 'admin'),
            all = free.length > 0 && free.every((u) => on.has(u.id));
          return list.length ? (
            <>
              {on.size > 0 && (
                <div className="bulk">
                  <b>{on.size} chosen</b>
                  {role === 'student' && (
                    <select
                      aria-label="Move to a section"
                      disabled={busy}
                      value=""
                      onChange={(e) => bulk({ action: 'section', section_id: Number(e.target.value) }, 'Moved')}
                    >
                      <option value="" disabled>
                        Move to a section…
                      </option>
                      <SectionOptions sections={sections} />
                    </select>
                  )}
                  {role === 'student' && plain.length > 0 && (
                    <select
                      aria-label="Add to a course"
                      disabled={busy}
                      value=""
                      onChange={(e) =>
                        bulk({ action: 'enrol', course_id: Number(e.target.value) }, 'Added to the course')
                      }
                    >
                      <option value="" disabled>
                        Add to a course…
                      </option>
                      {plain.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} {c.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    className="btn small"
                    disabled={busy}
                    onClick={() => bulk({ action: 'activate' }, 'Reactivated')}
                  >
                    Reactivate
                  </button>
                  <ConfirmButton
                    className="btn small danger-text"
                    danger
                    title={`Deactivate ${plural(on.size, 'person', 'people')}?`}
                    text="They are signed out at once and cannot sign in. Their results are kept, and you can reactivate them later."
                    yes="Deactivate"
                    onYes={() => bulk({ action: 'deactivate' }, 'Deactivated')}
                  >
                    Deactivate
                  </ConfirmButton>
                  <button className="link-btn" onClick={() => setOn(new Set())}>
                    Clear
                  </button>
                </div>
              )}
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {role !== 'admin' && (
                        <th style={{ width: 40 }}>
                          <input
                            type="checkbox"
                            aria-label="Choose everyone shown"
                            checked={all}
                            disabled={!free.length}
                            onChange={() => setOn(new Set(all ? [] : free.map((u) => u.id)))}
                          />
                        </th>
                      )}
                      <th>Name</th>
                      {role === 'student' && <th>Roll no.</th>}
                      <th>Email</th>
                      <th>{{ student: 'Section', instructor: 'Teaches', admin: 'Looks after' }[role]}</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((u) => (
                      <tr key={u.id} className={u.active ? '' : 'off'}>
                        {role !== 'admin' && (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Choose ${u.name}`}
                              disabled={u.shared || u.role === 'admin'}
                              checked={on.has(u.id)}
                              onChange={() => {
                                const n = new Set(on);
                                if (!n.delete(u.id)) n.add(u.id);
                                setOn(n);
                              }}
                            />
                          </td>
                        )}
                        <td>
                          <div className="person">
                            <Avatar name={u.name} />
                            <span>
                              <Link to={`/people/${u.id}`}>
                                <b>{u.name}</b>
                              </Link>
                              {u.extra_time_pct > 0 && <small>{u.extra_time_pct}% extra time in assessments</small>}
                              {role === 'instructor' && u.role === 'admin' && (
                                <small>Also {u.department ? 'head of department' : 'main admin'}</small>
                              )}
                            </span>
                          </div>
                        </td>
                        {role === 'student' && <td className="code">{u.roll_no ?? '–'}</td>}
                        <td>{u.email}</td>
                        <td>
                          {role === 'admin' ? (
                            <>
                              {u.department ?? <b>All departments</b>}
                              {u.teaches && <small>Teaches {u.teaches}</small>}
                            </>
                          ) : role === 'student' ? (
                            <>
                              {u.section ?? <span className="fail">None yet</span>}
                              <small>
                                {[me.main && u.department, u.year && yearName(u.year)].filter(Boolean).join(', ')}
                              </small>
                            </>
                          ) : (
                            <>
                              {u.teaches ?? <span className="muted">Nothing yet</span>}
                              {me.main && <small>{u.department}</small>}
                            </>
                          )}
                        </td>
                        <td>{status(u)}</td>
                        <td className="n nowrap">
                          {(me.main || u.role !== 'admin' || u.id === me.id) && (
                            <>
                              {u.deletion_requested_at && (
                                <ConfirmButton
                                  className="btn small danger-text"
                                  danger
                                  title={`Erase ${u.name}?`}
                                  text="Their name, email, roll number, notes, doubts, practice and study plans are deleted for good. Test marks stay in class averages without a name. This cannot be undone."
                                  yes="Erase personal data"
                                  onYes={async () => {
                                    await post(`/admin/users/${u.id}/erase`);
                                    s.reload();
                                  }}
                                >
                                  Erase data
                                </ConfirmButton>
                              )}{' '}
                              <button className="btn small" onClick={() => setEdit(u)}>
                                Edit
                              </button>{' '}
                              {!u.shared && u.active && (
                                <button className="btn small" onClick={() => setReset(u)}>
                                  {u.sign_in === 'invited' ? 'Invite again' : 'Reset sign-in'}
                                </button>
                              )}{' '}
                              {!u.shared && (u.role === 'student' || (u.role === 'instructor' && me.main)) && (
                                <>
                                  <button className="btn small" onClick={() => setMove(u)}>
                                    Transfer
                                  </button>{' '}
                                </>
                              )}
                              {u.id !== me.id && !u.shared && u.role !== 'admin' && !u.deletion_requested_at && (
                                <>
                                  <ConfirmButton
                                    className="btn small danger-text"
                                    danger
                                    title={`Delete ${u.name}?`}
                                    text="Their name, email, roll number and own work are deleted for good. Test marks stay in class averages without a name. This cannot be undone. To stop sign-in only, use Deactivate."
                                    yes="Delete"
                                    onYes={async () => {
                                      await post(`/admin/users/${u.id}/erase`);
                                      s.reload();
                                    }}
                                  >
                                    Delete
                                  </ConfirmButton>{' '}
                                </>
                              )}
                              {u.id !== me.id &&
                                !u.shared &&
                                (u.active ? (
                                  <ConfirmButton
                                    className="btn small danger-text"
                                    danger
                                    title={`Deactivate ${u.name}?`}
                                    text="They are signed out at once and cannot sign in. Their results are kept, and you can reactivate them later."
                                    yes="Deactivate"
                                    onYes={patch(u, { active: false })}
                                  >
                                    Deactivate
                                  </ConfirmButton>
                                ) : (
                                  <ConfirmButton
                                    className="btn small"
                                    title={`Reactivate ${u.name}?`}
                                    text="They can sign in again with their old password."
                                    yes="Reactivate"
                                    onYes={patch(u, { active: true })}
                                  >
                                    Reactivate
                                  </ConfirmButton>
                                ))}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Empty>{f.search || f.status ? 'Nobody matches these filters.' : `No ${word}s yet.`}</Empty>
          );
        }}
      </Load>
      {move && (
        <TransferForm
          u={move}
          onClose={() => setMove(null)}
          onDone={() => {
            setMove(null);
            s.reload();
          }}
        />
      )}
      {edit && (
        <PersonForm
          u={edit}
          onClose={() => setEdit(null)}
          onDone={() => {
            setEdit(null);
            s.reload();
          }}
        />
      )}
      {reset && (
        <ResetForm
          u={reset}
          onClose={() => setReset(null)}
          onDone={() => {
            setReset(null);
            s.reload();
          }}
        />
      )}
      {importing && (
        <ImportPeople
          onClose={() => setImporting(false)}
          onDone={() => {
            setImporting(false);
            s.reload();
          }}
        />
      )}
    </>
  );
}
/** One choice from a few, filled in like a bubble on an answer sheet. */
function Pick({ type = 'radio', name, checked, disabled, onChange, mark, children, note }) {
  return (
    <label className={`pick ${checked ? 'on' : ''}`}>
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={onChange} />
      <span className={`bubble ${checked ? 'on' : ''}`} aria-hidden="true">
        {mark}
      </span>
      <span>
        {children}
        {note && <small>{note}</small>}
      </span>
    </label>
  );
}
/** Two ways into Marksense: a link by email, or a first password handed over in person. */
export function FirstAccess({ canEmail, why, way, setWay, password, setPassword }) {
  return (
    <fieldset className="line-group all">
      <legend>First sign-in</legend>
      <div className="picks-two">
        <Pick
          name="way"
          mark="A"
          checked={way === 'email'}
          disabled={!canEmail}
          onChange={() => setWay('email')}
          note={canEmail ? 'They choose their own password' : why}
        >
          Email them a link
        </Pick>
        <Pick
          name="way"
          mark="B"
          checked={way === 'password'}
          onChange={() => setWay('password')}
          note="They must replace it the first time"
        >
          Hand them a password
        </Pick>
        {way === 'password' && (
          <div className="inline all">
            <input
              aria-label="First password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              maxLength={72}
              required
              autoComplete="off"
              placeholder="Eight characters or more"
            />
            <button type="button" className="btn" onClick={() => setPassword(suggest())}>
              Suggest one
            </button>
          </div>
        )}
      </div>
    </fieldset>
  );
}
const suggest = () => {
  const w =
    'amber river pencil mango ladder window silver garden kettle lantern ribbon saddle velvet harbor cotton marble'.split(
      ' ',
    );
  const r = crypto.getRandomValues(new Uint32Array(5));
  return `${[0, 1, 2, 3].map((i) => w[r[i] % w.length]).join('-')}-${100 + (r[4] % 900)}`;
};
export function useAccess() {
  const config = useLoad('/auth/config');
  const { shared } = useUser();
  const canEmail = Boolean(config.data?.email) && !shared;
  const why = shared ? 'Off for the public demo admin' : 'Not set up on this server';
  const [chosen, setWay] = useState(null);
  const [password, setPassword] = useState('');
  const way = chosen ?? (canEmail ? 'email' : 'password');
  return {
    canEmail,
    why,
    way,
    setWay,
    password,
    setPassword,
    body: way === 'password' ? { password } : {},
    ready: Boolean(config.data) && (way === 'email' || password.length >= 8),
  };
}
/**
 * Adding someone starts from the right list, so the form only asks for what that person needs. The role is a
 * choice only for people who are already here.
 */
export function PersonForm({ u, onClose, onDone }) {
  const [role, setRole] = useState(u.role);
  const [picked, setPicked] = useState([]);
  const me = useUser(),
    mine = u.id === me.id;
  const [place, setPlace] = useState({
    department_id: u.department_id ?? me.department?.id ?? '',
    year: u.year ?? '',
    section_id: u.section_id ?? '',
  });
  const colleges = useLoad('/admin/departments'),
    depts = colleges.data?.departments ?? [],
    dept = depts.find((d) => d.id === Number(place.department_id));
  const access = useAccess();
  const courses = useLoad('/courses?brief=yes');
  const [run, busy] = useAction();
  const toast = useToast();
  const submit = async (e) => {
    e.preventDefault();
    const { way: _w, ...b } = Object.fromEntries(new FormData(e.target));
    b.role = role;
    if (b.extra_time_pct !== undefined) b.extra_time_pct = Number(b.extra_time_pct);
    if (u.shared) {
      delete b.email;
      delete b.role;
    }
    if (!u.shared) {
      b.department_id = Number(place.department_id) || null;
      if (role === 'student') b.section_id = Number(place.section_id) || null;
    }
    if (mine) {
      delete b.department_id;
      delete b.role;
    }
    const r = await run(() =>
      u.id
        ? api(`/admin/users/${u.id}`, { method: 'PATCH', body: b })
        : post('/admin/users', { ...b, course_ids: picked, ...access.body }),
    );
    if (!r) return;
    if (r.problem) toast(`Saved, but the invitation was not sent: ${r.problem}`, true);
    else
      toast(
        r.invited
          ? 'Saved. The invitation is on its way.'
          : u.id
            ? 'Changes saved'
            : 'Added. Give them the first password safely.',
      );
    onDone();
  };
  const toggle = (cid) => setPicked((p) => (p.includes(cid) ? p.filter((x) => x !== cid) : [...p, cid]));
  const student = role === 'student';
  const plain =
    courses.data?.filter(
      (c) => !c.batches.length && (!place.department_id || c.department_id === Number(place.department_id)),
    ) ?? [];
  return (
    <Modal className="person-form" title={u.id ? `Edit ${u.name}` : `Add ${role}`} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="person-grid">
          {u.id && !mine && !u.shared && (
            <fieldset className="line-group all">
              <legend>Role</legend>
              <div className="picks-row">
                {ROLES.filter(([r]) => r !== 'admin' || (!me.shared && me.main)).map(([r, l], i) => (
                  <Pick key={r} name="role" mark={'ABC'[i]} checked={role === r} onChange={() => setRole(r)}>
                    {l.slice(0, -1)}
                  </Pick>
                ))}
              </div>
              {u.role !== role && !student && u.teaches && <p className="hint">Keeps teaching {u.teaches}.</p>}
            </fieldset>
          )}
          <Field label="Name">
            <input name="name" defaultValue={u.name} required maxLength={100} autoComplete="off" />
          </Field>
          <Field
            label="Email"
            hint={
              u.shared
                ? 'A shared demo account keeps its address.'
                : u.id && u.sign_in !== 'local'
                  ? 'A new address signs them out and gets a new invitation.'
                  : undefined
            }
          >
            <input name="email" type="email" defaultValue={u.email} required disabled={u.shared} autoComplete="off" />
          </Field>
          {student && (
            <Field label="Roll number">
              <input name="roll_no" defaultValue={u.roll_no} required maxLength={30} autoComplete="off" />
            </Field>
          )}
          {me.main && !u.shared && !mine && (
            <Field
              label="Department"
              hint={
                role === 'admin'
                  ? 'A head sees and changes this department only. Heads and main admins can teach too.'
                  : undefined
              }
            >
              <select
                value={place.department_id}
                onChange={(e) => {
                  setPlace({ department_id: e.target.value, year: '', section_id: '' });
                  setPicked([]);
                }}
              >
                <option value="">{role === 'admin' ? 'All departments (main admin)' : 'None yet'}</option>
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {student && !u.shared && (
            <>
              <Field label="Year" hint={dept ? undefined : 'Choose the department first.'}>
                <select
                  value={place.year}
                  disabled={!dept}
                  onChange={(e) => setPlace({ ...place, year: e.target.value, section_id: '' })}
                >
                  <option value="">None yet</option>
                  {yearsOf(dept?.sections ?? []).map((y) => (
                    <option key={y} value={y}>
                      {yearName(y)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Section"
                hint={place.year ? 'Every subject of the section comes with it.' : 'Choose the year first.'}
              >
                <select
                  value={place.section_id}
                  disabled={!dept || !place.year}
                  onChange={(e) => setPlace({ ...place, section_id: e.target.value })}
                >
                  <option value="">None yet</option>
                  {dept?.sections
                    .filter((x) => x.year === Number(place.year))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </Field>
            </>
          )}
          {student && (
            <Field label="Extra time" hint="In every assessment, for an exam allowance.">
              <select name="extra_time_pct" defaultValue={u.extra_time_pct ?? 0}>
                <option value={0}>None</option>
                <option value={25}>25% more</option>
                <option value={50}>50% more</option>
                <option value={100}>Double time</option>
              </select>
            </Field>
          )}
          {!u.id && role !== 'admin' && plain.length > 0 && (
            <fieldset className="line-group all">
              <legend>{student ? 'Other courses' : 'Whole courses'}</legend>
              <div className="picks-two">
                {plain.map((c) => (
                  <Pick
                    type="checkbox"
                    key={c.id}
                    mark={picked.includes(c.id) ? '✓' : ''}
                    checked={picked.includes(c.id)}
                    onChange={() => toggle(c.id)}
                    note={
                      role === 'instructor' && c.instructor_name
                        ? picked.includes(c.id)
                          ? `Takes over from ${c.instructor_name}`
                          : `With ${c.instructor_name} now`
                        : undefined
                    }
                  >
                    <span className="code">{c.code}</span> {c.title}
                  </Pick>
                ))}
              </div>
            </fieldset>
          )}
          {!u.id && <FirstAccess {...access} />}
        </div>
        <div className="form-foot">
          <button className="btn primary" disabled={busy || (!u.id && !access.ready)}>
            {busy
              ? 'Saving…'
              : u.id
                ? 'Save changes'
                : access.way === 'email'
                  ? `Add ${role} and send the link`
                  : `Add ${role}`}
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ResetForm({ u, onClose, onDone }) {
  const access = useAccess();
  const [run, busy] = useAction();
  return (
    <Modal title={`${u.sign_in === 'invited' ? 'Invite' : 'Reset sign-in for'} ${u.name}`} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await run(
              () => post(`/admin/users/${u.id}/reset`, access.body),
              access.way === 'email' ? `Email sent to ${u.email}` : 'First password set. Give it to them safely.',
            )
          )
            onDone();
        }}
      >
        <p>
          {u.sign_in === 'invited'
            ? 'They have not signed in yet.'
            : 'They are signed out on every device, and the old password stops working once a new one is chosen.'}
        </p>
        <FirstAccess {...access} />
        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !access.ready}>
            {access.way === 'email' ? 'Send email' : 'Set password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function ImportPeople({ onClose, onDone }) {
  const access = useAccess();
  return (
    <Import
      title="Import a list of people"
      path="/admin/users/import"
      word="person"
      columns="name, email, role, roll_no, department, year, section, courses"
      body={access.body}
      blocked={!access.ready}
      onClose={onClose}
      onDone={onDone}
      sample={
        'name,email,role,roll_no,department,year,section,courses\nAnanya Bose,ananya@example.com,student,24DS201,DS,1,Alpha,\nSuresh Pillai,suresh@example.com,instructor,,DS,,,DS320'
      }
      extra={<FirstAccess {...access} />}
    />
  );
}

export function AdminCourses() {
  const user = useUser();
  const [f, setF] = useState({ search: '', archived: '', department: '' });
  const [edit, setEdit] = useState(null);
  const [enrol, setEnrol] = useState(null);
  const s = useLoad(`/courses?${new URLSearchParams({ ...f, search: useDebounced(f.search) })}`);
  const archive = (c, archived) => async () => {
    await api(`/admin/courses/${c.id}`, { method: 'PATCH', body: { archived } });
    s.reload();
  };
  return (
    <>
      <Title
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            Add course
          </button>
        }
      >
        Courses
      </Title>
      <div className="filters">
        <input
          type="search"
          placeholder="Search courses"
          aria-label="Search courses"
          value={f.search}
          onChange={(e) => setF({ ...f, search: e.target.value })}
        />
        <DepartmentSelect value={f.department} onChange={(v) => setF({ ...f, department: v })} />
        <select aria-label="Status" value={f.archived} onChange={(e) => setF({ ...f, archived: e.target.value })}>
          <option value="">Current</option>
          <option value="yes">Archived</option>
        </select>
      </div>
      <Load state={s} what="courses">
        {(list) =>
          list.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Title</th>
                    <th>Sections</th>
                    <th>Instructors</th>
                    <th className="n">Students</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id}>
                      <td className="code">{c.code}</td>
                      <td>
                        <Link to={`/courses/${c.id}`}>{c.title}</Link>
                        {user.main && <small>{c.department ?? 'No department'}</small>}
                      </td>
                      <td>{c.batches.map((b) => b.name).join(', ') || <span className="muted">Whole course</span>}</td>
                      <td>{c.instructor_name ?? <span className="fail">Not assigned</span>}</td>
                      <td className="n">{c.students}</td>
                      <td className="n nowrap">
                        {c.department_id && (
                          <Link className="btn small" to={`/departments/${c.department_id}`}>
                            Sections
                          </Link>
                        )}{' '}
                        {!c.batches.length && (
                          <button className="btn small" onClick={() => setEnrol(c)}>
                            Students
                          </button>
                        )}{' '}
                        <button className="btn small" onClick={() => setEdit(c)}>
                          Edit
                        </button>{' '}
                        {c.archived ? (
                          <ConfirmButton
                            className="btn small"
                            title={`Restore ${c.code}?`}
                            text="Enrolled students and the instructor can use it again."
                            yes="Restore course"
                            onYes={archive(c, false)}
                          >
                            Restore
                          </ConfirmButton>
                        ) : (
                          <ConfirmButton
                            className="btn small danger-text"
                            title={`Archive ${c.code}?`}
                            text="Students no longer see it. All results are kept, and you can restore it later."
                            yes="Archive course"
                            danger
                            onYes={archive(c, true)}
                          >
                            Archive
                          </ConfirmButton>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No course matches.</Empty>
          )
        }
      </Load>
      {edit && (
        <CourseForm
          c={edit}
          onClose={() => setEdit(null)}
          onDone={() => {
            setEdit(null);
            s.reload();
          }}
        />
      )}
      {enrol && (
        <Enrolment
          c={enrol}
          onClose={() => setEnrol(null)}
          onDone={() => {
            setEnrol(null);
            s.reload();
          }}
        />
      )}
    </>
  );
}
export function CourseForm({ c, onClose, onDone }) {
  const me = useUser(),
    colleges = useLoad('/admin/departments'),
    sections = c.batches?.length > 0;
  const people = useLoad('/admin/users?role=staff&status=active');
  const [run, busy] = useAction();
  const submit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    for (const k of ['instructor_id', 'department_id', 'year']) if (k in b) b[k] = Number(b[k]) || null;
    if (
      await run(
        () => (c.id ? api(`/admin/courses/${c.id}`, { method: 'PATCH', body: b }) : post('/admin/courses', b)),
        c.id ? 'Course saved' : c.year ? 'Subject added' : 'Course added',
      )
    )
      onDone();
  };
  return (
    <Modal title={c.id ? `Edit ${c.code}` : c.year ? 'Add subject' : 'Add course'} onClose={onClose}>
      <Load state={people} what="instructors">
        {(list) => (
          <form onSubmit={submit}>
            <Field label="Code">
              <input name="code" defaultValue={c.code} required maxLength={20} />
            </Field>
            <Field label="Title">
              <input name="title" defaultValue={c.title} required maxLength={150} />
            </Field>
            <Field label="Description">
              <textarea name="description" rows={3} defaultValue={c.description} />
            </Field>
            <Field label="Year" hint="The year that studies this subject.">
              <select name="year" defaultValue={c.year ?? ''}>
                <option value="">Not set</option>
                {[1, 2, 3, 4, 5, 6].map((y) => (
                  <option key={y} value={y}>
                    {yearName(y)}
                  </option>
                ))}
              </select>
            </Field>
            {me.main && !sections && colleges.data && (
              <Field label="Department">
                <select name="department_id" defaultValue={c.department_id ?? ''}>
                  <option value="">None</option>
                  {colleges.data.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {sections ? (
              <p className="muted">Each section has its own instructor. Change them on the department page.</p>
            ) : (
              <Field label="Instructor" hint="Leave empty if you choose one for each section on the department page.">
                <select name="instructor_id" defaultValue={c.instructor_id ?? ''}>
                  <option value="">Not assigned</option>
                  {list.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {u.role === 'admin' && ' (admin)'}
                    </option>
                  ))}
                  {c.instructor_id && !list.some((u) => u.id === c.instructor_id) && (
                    <option value={c.instructor_id}>{c.instructor_name}</option>
                  )}
                </select>
              </Field>
            )}
            <div className="form-foot">
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                {c.id ? 'Save course' : c.year ? 'Add subject' : 'Add course'}
              </button>
            </div>
          </form>
        )}
      </Load>
    </Modal>
  );
}
function Enrolment({ c, onClose, onDone }) {
  const s = useLoad(`/admin/courses/${c.id}/enrollments`);
  return (
    <Modal title={`Students in ${c.code}`} onClose={onClose}>
      <Load state={s} what="students">
        {(list) => (
          <Choose
            list={list}
            save={(ids) => api(`/admin/courses/${c.id}/enrollments`, { method: 'PUT', body: { student_ids: ids } })}
            onClose={onClose}
            onDone={onDone}
          />
        )}
      </Load>
    </Modal>
  );
}
