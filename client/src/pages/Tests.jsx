import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dateTime, plural, useLoad, when } from '../api.js';
import { Empty, Load, Outcome } from '../ui.jsx';
import { StartButton } from './Student.jsx';

/** Every assessment test of a student in one place, or those of one course, sorted by what can be done with them. */
export function StudentTests({ course: only }) {
  const s = useLoad(only ? `/courses/${only.id}/assessments` : '/me/tests');
  const [course, setCourse] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <Load state={s} what="your assessments">
      {(all) => {
        const list = all.filter((a) => !course || a.code === course),
          codes = [...new Map(all.map((a) => [a.code, a.course])).entries()];
        const open = list
            .filter((a) => a.open_attempt || a.tries_left > 0)
            .sort((a, b) => !a.open_attempt - !b.open_attempt || a.closes_at.localeCompare(b.closes_at)),
          soon = list.filter((a) => a.phase === 'scheduled').reverse();
        const past = list.filter((a) => !open.includes(a) && a.phase !== 'scheduled');
        return (
          <>
            {codes.length > 1 && (
              <div className="filters">
                <label className="filter">
                  <span>Course</span>
                  <select value={course} onChange={(e) => setCourse(e.target.value)}>
                    <option value="">All courses</option>
                    {codes.map(([c, t]) => (
                      <option key={c} value={c}>
                        {c} {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <section>
              <h2>Open now</h2>
              {open.length ? (
                <div className="tickets">
                  {open.map((a) => (
                    <article className="ticket" key={a.id}>
                      <small>{a.course}</small>
                      <h3>{a.title}</h3>
                      <dl>
                        <div>
                          <dt>Time</dt>
                          <dd>{a.duration_min} min</dd>
                        </div>
                        <div>
                          <dt>Questions</dt>
                          <dd>{a.question_count}</dd>
                        </div>
                        <div>
                          <dt>Attempts</dt>
                          <dd>
                            {a.used} of {a.allowed} used
                          </dd>
                        </div>
                      </dl>
                      <p className="ticket-foot">
                        <span>
                          {a.open_attempt ? (
                            <b className="fail">Your clock is running</b>
                          ) : (
                            <>
                              Closes {when(a.closes_at, now)}
                              {a.used > 0 && (
                                <small>
                                  Handed in {a.used === 1 ? 'once' : a.used === 2 ? 'twice' : `${a.used} times`}. Your
                                  best attempt counts.
                                </small>
                              )}
                            </>
                          )}
                        </span>
                        <StartButton a={a} label={a.open_attempt ? 'Continue' : a.used ? 'Try again' : 'Start'} />
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <Empty>
                  No assessment is open for you right now. When an instructor opens one, it appears here by itself.
                </Empty>
              )}
            </section>
            {soon.length > 0 && (
              <section>
                <h2>Coming up</h2>
                <ul className="list">
                  {soon.map((a) => (
                    <li key={a.id}>
                      <div>
                        <b>{a.title}</b>
                        <small>
                          {a.code} · {a.duration_min} min · {plural(a.question_count, 'question')} ·{' '}
                          {plural(a.allowed, 'attempt')}
                        </small>
                      </div>
                      <span className="right">
                        <b>Opens {when(a.opens_at, now)}</b>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h2>Handed in and closed</h2>
              {past.length ? (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Assessment</th>
                        <th>Handed in</th>
                        <th className="n">Attempts</th>
                        <th>Result</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {past.map((a) => (
                        <tr key={a.id}>
                          <td>
                            <b>{a.title}</b>
                            <small>{a.code}</small>
                          </td>
                          <td>{a.submitted_at ? dateTime(a.submitted_at) : '–'}</td>
                          <td className="n">
                            {a.used}/{a.allowed}
                          </td>
                          <td>
                            {a.voided ? (
                              <span className="fail">Cancelled</span>
                            ) : a.pct != null ? (
                              <>
                                <b>{a.pct}%</b> <Outcome passed={a.passed} />
                              </>
                            ) : a.submitted_at ? (
                              <span className="muted">Waiting for your instructor</span>
                            ) : (
                              <span className="muted">Not taken</span>
                            )}
                          </td>
                          <td className="n">
                            {a.attempt_id && (
                              <Link className="btn small" to={`/results/${a.attempt_id}`}>
                                {a.pct != null ? 'See answers' : 'Details'}
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>Nothing yet. Assessments move here once you hand them in.</Empty>
              )}
              <p className="muted">
                Results show up here the moment your instructor releases them. You do not need to refresh.
              </p>
            </section>
          </>
        );
      }}
    </Load>
  );
}
