import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, date, dateTime, plural, post, useLoad } from '../api.js';
import {
  ConfirmButton,
  Empty,
  Field,
  Load,
  Mark,
  Modal,
  Outcome,
  Stats,
  StudyDays,
  Title,
  Trend,
  useAction,
} from '../ui.jsx';
import { DayColumns } from '../charts.jsx';
import { VERB } from './Activity.jsx';

export function Profile() {
  const { id } = useParams();
  const s = useLoad(`/admin/users/${id}/profile`);
  return (
    <Load state={s} what="this person">
      {(u) => {
        const word = u.role === 'student' ? 'Students' : u.role === 'instructor' ? 'Instructors' : 'Admins',
          papers = u.papers ?? [],
          avg = papers.length ? Math.round(papers.reduce((n, p) => n + p.pct, 0) / papers.length) : null;
        return (
          <>
            <Title
              back={[`/people?role=${u.role}`, word]}
              sub={[u.roll_no, u.email, u.active ? null : 'inactive'].filter(Boolean).join(', ')}
              actions={
                u.role === 'student' ? (
                  <Link className="btn" to={`/report-card/${u.id}`}>
                    Progress report (PDF)
                  </Link>
                ) : (
                  <button className="btn" onClick={() => window.print()}>
                    Print
                  </button>
                )
              }
            >
              {u.name}
            </Title>
            {u.role === 'student' && (
              <Stats
                items={[
                  [avg == null ? '–' : `${avg}%`, 'average', avg != null && avg < 50 ? 'warn' : ''],
                  [`${papers.filter((p) => p.passed).length}/${papers.length}`, 'assessments passed'],
                  [u.study.streak, 'day streak'],
                  [u.study.days.length, 'study days in all'],
                ]}
              />
            )}
            <div className="split">
              <div>
                {u.courses && (
                  <section>
                    <h2>Courses</h2>
                    {u.courses.length ? (
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Course</th>
                              {u.role === 'student' ? (
                                <>
                                  <th>Section</th>
                                  <th className="n">Average</th>
                                  <th className="n">Attendance</th>
                                  <th className="n">Written work</th>
                                </>
                              ) : (
                                <>
                                  <th>Section</th>
                                  <th className="n">Students</th>
                                </>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {u.courses.map((c) => (
                              <tr key={`${c.id}-${c.section}`}>
                                <td>
                                  <Link
                                    to={u.role === 'student' ? `/courses/${c.id}/students/${u.id}` : `/courses/${c.id}`}
                                  >
                                    {c.title}
                                  </Link>
                                  <small>{c.code}</small>
                                </td>
                                {u.role === 'student' ? (
                                  <>
                                    <td>{c.batch ?? '–'}</td>
                                    <td className="n">
                                      <Mark pct={c.average} />
                                    </td>
                                    <td className="n">
                                      {c.attendance == null ? (
                                        '–'
                                      ) : (
                                        <span className={c.attendance < 75 ? 'fail' : ''}>{c.attendance}%</span>
                                      )}
                                    </td>
                                    <td className="n">
                                      {c.handed}/{c.due}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td>{c.section ?? 'Whole course'}</td>
                                    <td className="n">{c.students}</td>
                                  </>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <Empty>No courses.</Empty>
                    )}
                  </section>
                )}
                {papers.length > 0 && (
                  <section>
                    <h2>Assessments</h2>
                    <Trend results={papers} />
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Assessment</th>
                            <th>Handed in</th>
                            <th className="n">%</th>
                            <th>Outcome</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...papers].reverse().map((p) => (
                            <tr key={p.id}>
                              <td>
                                <Link to={`/papers/${p.id}`}>{p.title}</Link>
                                <small>{p.code}</small>
                              </td>
                              <td>{date(p.submitted_at)}</td>
                              <td className="n">{p.pct}</td>
                              <td>
                                <Outcome passed={p.passed} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
                <section>
                  <h2>Activity</h2>
                  {u.activity.length ? (
                    <ul className="list tight">
                      {u.activity.map((a) => (
                        <li key={a.id}>
                          <div>
                            <b>{(VERB[a.action] ?? a.action).replace(/^./, (x) => x.toUpperCase())}</b>
                            <small>{a.detail}</small>
                          </div>
                          <small>{dateTime(a.created_at)}</small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty>Nothing recorded yet.</Empty>
                  )}
                </section>
              </div>
              <aside>
                <section>
                  <h2>Account</h2>
                  <dl className="facts-list">
                    <dt>Role</dt>
                    <dd>{u.role === 'admin' ? (u.department ? 'Department admin' : 'Main admin') : u.role}</dd>
                    {u.department && (
                      <>
                        <dt>Department</dt>
                        <dd>{u.department}</dd>
                      </>
                    )}
                    {u.section && (
                      <>
                        <dt>Section</dt>
                        <dd>{u.section}</dd>
                      </>
                    )}
                    <dt>Added</dt>
                    <dd>{date(u.created_at)}</dd>
                    <dt>Two-step</dt>
                    <dd>{u.two_step ? 'On' : 'Off'}</dd>
                    {u.role === 'student' && (
                      <>
                        <dt>Extra time</dt>
                        <dd>{u.extra_time_pct ? `${u.extra_time_pct}%` : 'None'}</dd>
                      </>
                    )}
                  </dl>
                </section>
                {u.study && (
                  <section>
                    <h2>Study days</h2>
                    <StudyDays study={u.study} />
                  </section>
                )}
                <section>
                  <h2>Recent sign-ins</h2>
                  {u.sign_ins.length ? (
                    <ul className="list tight">
                      {u.sign_ins.map((x) => (
                        <li key={x.at}>
                          <div>
                            {x.device}
                            <small>{dateTime(x.at)}</small>
                          </div>
                          {x.ok ? <span className="muted">Signed in</span> : <span className="fail">Refused</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty>None in the last 90 days.</Empty>
                  )}
                </section>
              </aside>
            </div>
          </>
        );
      }}
    </Load>
  );
}
export function Bin() {
  const s = useLoad('/admin/bin');
  const [run, busy] = useAction();
  return (
    <>
      <Title sub="Deleted materials and announcements wait here until you restore them or delete them for good.">
        Recycle bin
      </Title>
      <Load state={s} what="the recycle bin">
        {(list) =>
          list.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>What</th>
                    <th>Course</th>
                    <th>Deleted by</th>
                    <th>When</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <b>{b.title}</b>
                        <small>{b.kind === 'material' ? 'Material' : 'Announcement'}</small>
                      </td>
                      <td>{b.code}</td>
                      <td>{b.by ?? 'Removed user'}</td>
                      <td>{dateTime(b.deleted_at)}</td>
                      <td className="n nowrap">
                        <button
                          className="btn small"
                          disabled={busy}
                          onClick={() => run(() => post(`/admin/bin/${b.id}/restore`), 'Restored').then(s.reload)}
                        >
                          Restore
                        </button>{' '}
                        <ConfirmButton
                          className="btn small danger-text"
                          danger
                          title="Delete for good?"
                          text={`“${b.title}” cannot be brought back after this.`}
                          yes="Delete for good"
                          onYes={async () => {
                            await api(`/admin/bin/${b.id}`, { method: 'DELETE' });
                            s.reload();
                          }}
                        >
                          Delete for good
                        </ConfirmButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>The bin is empty.</Empty>
          )
        }
      </Load>
    </>
  );
}
const size = (b) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const upFor = (m) =>
  m < 60 ? plural(m, 'minute') : m < 2880 ? plural(Math.floor(m / 60), 'hour') : plural(Math.floor(m / 1440), 'day');
/** The key of the AI service. It goes to the server once and is never shown again. */
function AiKey({ d, reload }) {
  const [open, setOpen] = useState(false),
    [run, busy] = useAction(),
    k = d.ai_key;
  const save = async (e) => {
    e.preventDefault();
    if (
      await run(
        () => api('/admin/ai-key', { method: 'PUT', body: { key: e.target.key.value } }),
        'The key works. AI is connected.',
      )
    ) {
      setOpen(false);
      reload();
    }
  };
  return (
    <section>
      <h2>AI key</h2>
      <p>
        {k ? (
          <>
            The key ending in <b className="code">{k.hint}</b> is in use{k.by && `, set by ${k.by}`} on{' '}
            {dateTime(k.changed_at)}.
          </>
        ) : d.ai ? (
          'The key from the settings of the server is in use. A key you enter here goes before it.'
        ) : (
          'With a key from Google AI Studio, questions and marking guides are written from your manuals. Google has a free plan for it.'
        )}
      </p>
      {d.can_set_key ? (
        <div className="actions">
          <button className="btn primary" onClick={() => setOpen(true)}>
            {k ? 'Change the key' : 'Add a key'}
          </button>
          {k && (
            <ConfirmButton
              className="btn danger-text"
              danger
              title="Remove the AI key?"
              text="Questions are then drafted without AI, unless the settings of the server have a key."
              yes="Remove it"
              onYes={async () => {
                await api('/admin/ai-key', { method: 'DELETE' });
                reload();
              }}
            >
              Remove
            </ConfirmButton>
          )}
        </div>
      ) : (
        <p className="muted">This cannot be changed in the demo.</p>
      )}
      {open && (
        <Modal title={k ? 'Change the AI key' : 'Add an AI key'} onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <p>
              Make a key in{' '}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                Google AI Studio
              </a>
              , copy it and paste it here. Use a new one that has not been sent in a chat or an email.
            </p>
            <Field label="Key" hint="It is tried out first, then stored encrypted. Nobody can read it here again.">
              <input
                name="key"
                type="password"
                required
                minLength={20}
                maxLength={300}
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <div className="form-foot">
              <button className="btn primary" disabled={busy}>
                {busy ? 'Trying it out…' : 'Save key'}
              </button>
              <button type="button" className="link-btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
export function System() {
  const s = useLoad('/admin/system');
  return (
    <>
      <Title sub="Is everything running? Keys and addresses are never shown here.">System</Title>
      <Load state={s} what="the system page">
        {(d) => (
          <>
            <Stats
              items={[
                [d.live ?? '–', 'pages open now'],
                [d.signed_in, 'sign-ins in 24 hours'],
                [d.refused, 'refused in 24 hours', d.refused > 20 ? 'warn' : ''],
                [size(d.bytes), 'database'],
              ]}
            />
            <div className="split even">
              <section>
                <h2>Services</h2>
                <ul className="list">
                  {[
                    ['Database', 'Answering', true, `Server up for ${upFor(d.up_minutes)}`],
                    [
                      'AI',
                      d.ai ? 'Connected' : 'Not connected',
                      d.ai,
                      d.ai
                        ? `${d.ai}, used ${plural(d.ai_week, 'time')} this week`
                        : 'A simple question writer without AI is used until a key is added',
                    ],
                    [
                      'Password emails',
                      d.email ? 'Set up' : 'Not set up',
                      d.email,
                      d.email ? 'Sent by Firebase' : 'Give people a first password by hand',
                    ],
                    [
                      'Live updates',
                      d.live == null ? 'Every 20 seconds' : 'At once',
                      d.live != null,
                      d.live == null
                        ? 'This host cannot keep a line open'
                        : 'Results and news appear without a refresh',
                    ],
                  ].map(([t, v, ok, note]) => (
                    <li key={t}>
                      <div>
                        <b>{t}</b>
                        <small>{s.old ? 'What this page showed last is being checked' : note}</small>
                      </div>
                      <span className={ok && !s.old ? 'pass' : 'muted'}>
                        {s.old ? (
                          'Checking'
                        ) : (
                          <>
                            {ok && '✓ '}
                            {v}
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <AiKey d={d} reload={s.reload} />
              <section>
                <h2>Sign-ins</h2>
                <DayColumns days={d.days} value="signed_in" what="sign-in" />
                <p className="muted">
                  {plural(
                    d.days.reduce((n, x) => n + x.refused, 0),
                    'attempt',
                  )}{' '}
                  with a wrong password or code in these 14 days.
                </p>
              </section>
              <section>
                <h2>Two-step sign-in</h2>
                <p>
                  <b className="big-score">
                    {d.two_step}
                    <i> of {d.staff} staff</i>
                  </b>
                </p>
                <p className="muted">
                  {d.two_step < d.staff
                    ? 'Staff accounts can see marks. Ask them to turn it on under Account.'
                    : 'Every staff account is protected by a second step.'}
                </p>
              </section>
              <section>
                <h2>What is stored</h2>
                <dl className="pairs">
                  {[
                    ['Questions', 'questions'],
                    ['Answers in assessments', 'answers'],
                    ['Materials', 'materials'],
                    ['Attendance marks', 'attendance'],
                    ['Written work handed in', 'submissions'],
                    ['Lines in the activity log', 'activity'],
                  ].map(([l, k]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt>{l}</dt>
                      <dd>
                        <b>{d.records[k].toLocaleString('en-IN')}</b>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          </>
        )}
      </Load>
    </>
  );
}
