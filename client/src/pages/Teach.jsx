import { Link, useParams } from 'react-router-dom';
import { date, dateTime, num, plural, useLoad } from '../api.js';
import { Avatar, Stats, Empty, Home, Load, Outcome, Title, TopicBars, Trend } from '../ui.jsx';
import { Recommendations } from './Student.jsx';
import { Agenda, STATUS } from './Classes.jsx';

export function TeachHome() {
  const s = useLoad('/teach/dashboard'),
    day = useLoad('/today');
  return (
    <>
      <Load state={s} what="your desk">
        {(d) => {
          const papers = d.flags.reduce((n, f) => n + f.n, 0);
          const pending = d.pending.reduce((n, p) => n + p.n, 0);
          const t = day.data ?? { classes: [], unmarked: [], work: [] },
            toMark = t.work.reduce((n, a) => n + a.n, 0);
          const jobs = [
            t.unmarked.length && `attendance for ${plural(t.unmarked.length, 'class', 'classes')}`,
            toMark && `${plural(toMark, 'piece')} of written work to mark`,
            pending && `${plural(pending, 'AI question')} to review`,
            d.toRelease.length && `${plural(d.toRelease.length, 'assessment')} to release`,
            papers && `${plural(papers, 'paper')} to check`,
            d.copies && `${plural(d.copies, 'pair')} of equal work`,
          ].filter(Boolean);
          const running = d.live.find((a) => a.phase === 'open') ?? d.live[0];
          return (
            <>
              <Home
                page="Desk"
                title={jobs.length ? `${plural(jobs.length, 'job')} on your desk` : 'Your desk is clear'}
                sub={
                  jobs.length
                    ? `${new Intl.ListFormat('en').format(jobs).replace(/^./, (x) => x.toUpperCase())}.`
                    : 'Every question is reviewed and every result is out.'
                }
              >
                {running && (
                  <div className="ticket">
                    <small>{running.phase === 'open' ? 'Running now' : 'Coming up'}</small>
                    <h2>
                      {running.title}
                      {running.sections && <small>{running.sections}</small>}
                    </h2>
                    <dl>
                      <div>
                        <dt>Handed in</dt>
                        <dd>
                          {running.submissions} of {running.students}
                        </dd>
                      </div>
                      <div>
                        <dt>{running.phase === 'open' ? 'Closes' : 'Opens'}</dt>
                        <dd>{date(running.phase === 'open' ? running.closes_at : running.opens_at)}</dd>
                      </div>
                    </dl>
                    <Link
                      className="btn primary big"
                      to={`/assessments/${running.id}${running.phase === 'open' ? '/live' : ''}`}
                    >
                      {running.phase === 'open' ? 'Open live view' : 'See the assessment'}
                    </Link>
                  </div>
                )}
              </Home>
              <Stats
                items={[
                  [d.courses.length, d.courses.length === 1 ? 'section to teach' : 'sections to teach'],
                  [d.courses.reduce((n, c) => n + c.submissions, 0), 'papers marked'],
                  [d.live.filter((a) => a.phase === 'open').length, 'open now'],
                  [new Set(d.risk.map((r) => r.id)).size, 'students to look after', d.risk.length ? 'warn' : ''],
                ]}
              />
              <div className="split">
                <div>
                  <section>
                    <h2>Waiting for you</h2>
                    {jobs.length ? (
                      <ul className="list">
                        {t.unmarked.map((k) => (
                          <li key={`k${k.id}`}>
                            <div>
                              <b>{k.title}</b>
                              <small>
                                {k.code} · {dateTime(k.starts_at)}
                                {k.batch && ` · ${k.batch}`} · attendance not taken
                              </small>
                            </div>
                            <Link className="btn" to={`/classes/${k.id}`}>
                              Take attendance
                            </Link>
                          </li>
                        ))}
                        {t.work.map((a) => (
                          <li key={`w${a.id}`}>
                            <div>
                              <b>{a.title}</b>
                              <small>
                                {a.code}
                                {a.section && ` ${a.section}`} · {plural(a.n, 'paper')} to mark
                              </small>
                            </div>
                            <Link className="btn" to={`/assignments/${a.id}`}>
                              Mark
                            </Link>
                          </li>
                        ))}
                        {d.pending.map((p) => (
                          <li key={`q${p.id}`}>
                            <div>
                              <b>{plural(p.n, 'AI question')} to review</b>
                              <small>{p.code}</small>
                            </div>
                            <Link className="btn" to={`/courses/${p.id}?tab=questions`}>
                              Review
                            </Link>
                          </li>
                        ))}
                        {d.toRelease.map((a) => (
                          <li key={a.id}>
                            <div>
                              <b>{a.title}</b>
                              <small>
                                {a.code} · closed, {plural(a.submissions, 'submission')}, results not released
                              </small>
                            </div>
                            <Link className="btn" to={`/assessments/${a.id}`}>
                              Check and release
                            </Link>
                          </li>
                        ))}
                        {d.copies > 0 && (
                          <li>
                            <div>
                              <b>{plural(d.copies, 'pair')} of students with the same written work</b>
                              <small>Answers, files or links are alike</small>
                            </div>
                            <Link className="btn" to="/checks">
                              Compare
                            </Link>
                          </li>
                        )}
                        {d.flags.map((a) => (
                          <li key={`f${a.id}`}>
                            <div>
                              <b>{plural(a.n, 'paper')} to check</b>
                              <small>
                                {a.code} · unusual signs in {a.title}
                              </small>
                            </div>
                            <Link className="btn" to={`/assessments/${a.id}?tab=check`}>
                              Look
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty>Nothing is waiting. Every question is reviewed and every result is out.</Empty>
                    )}
                  </section>
                  <section>
                    <h2>Students to look after</h2>
                    {d.risk.length ? (
                      <>
                        <p className="muted">
                          Below 50% in at least one topic, most topics first.
                          {d.risk.length > 8 && ` Showing 8 of ${d.risk.length}; the register has the rest.`}
                        </p>
                        <table>
                          <thead>
                            <tr>
                              <th>Student</th>
                              <th>Course</th>
                              <th>Lowest topic</th>
                              <th className="n">Weak topics</th>
                            </tr>
                          </thead>
                          <tbody>
                            {d.risk.slice(0, 8).map((r) => (
                              <tr key={`${r.id}-${r.course_id}`}>
                                <td>
                                  <div className="person">
                                    <Avatar name={r.name} />
                                    <span>
                                      <Link to={`/courses/${r.course_id}/students/${r.id}`}>{r.name}</Link>
                                      <small className="code">{r.roll_no}</small>
                                    </span>
                                  </div>
                                </td>
                                <td>
                                  {r.code}
                                  <small>{r.section}</small>
                                </td>
                                <td>
                                  {r.lowest_topic} <span className="mark low">{r.lowest}</span>
                                </td>
                                <td className="n">{r.weak}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </>
                    ) : (
                      <Empty>No student is below 50% in any topic.</Empty>
                    )}
                  </section>
                </div>
                <aside>
                  {t.classes.length > 0 && (
                    <section>
                      <div className="head-row">
                        <h2>Next classes</h2>
                        <Link to="/classes">All</Link>
                      </div>
                      <Agenda list={t.classes} now staff />
                    </section>
                  )}
                  <section>
                    <h2>Running assessments</h2>
                    {d.live.length ? (
                      <ul className="list tight">
                        {d.live.map((a) => (
                          <li key={a.id}>
                            <div>
                              <Link to={`/assessments/${a.id}`}>{a.title}</Link>
                              <small>
                                {a.sections && `${a.sections} · `}
                                {a.phase === 'open'
                                  ? `closes ${dateTime(a.closes_at)}`
                                  : `opens ${dateTime(a.opens_at)}`}
                              </small>
                            </div>
                            <span className="right">
                              <b>
                                {a.submissions}/{a.students}
                              </b>
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty>No assessment is open or scheduled.</Empty>
                    )}
                  </section>
                  <section>
                    <h2>Your sections</h2>
                    {d.courses.length ? (
                      <table>
                        <thead>
                          <tr>
                            <th>Section</th>
                            <th className="n">Average</th>
                            <th className="n">Pass rate</th>
                          </tr>
                        </thead>
                        <tbody>
                          {d.courses.map((c) => (
                            <tr key={`${c.id}-${c.batch_id}`}>
                              <td>
                                <Link to={`/courses/${c.id}?tab=register`}>{c.section ?? c.code}</Link>
                                <small>
                                  {c.title} · {plural(c.students, 'student')}
                                </small>
                              </td>
                              <td className="n">{c.average == null ? '–' : `${c.average}%`}</td>
                              <td className="n">{c.pass_rate == null ? '–' : `${c.pass_rate}%`}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <Empty>No courses are assigned to you yet.</Empty>
                    )}
                  </section>
                </aside>
              </div>
            </>
          );
        }}
      </Load>
    </>
  );
}

export function StudentRecord() {
  const { courseId, sid } = useParams();
  const s = useLoad(`/courses/${courseId}/students/${sid}`);
  return (
    <Load state={s} what="this student">
      {(d) => (
        <>
          <Title
            back={[`/courses/${courseId}?tab=register`, `${d.course.title} register`]}
            sub={`${d.student.roll_no}, ${d.student.email}`}
            actions={
              <button className="btn" onClick={() => window.print()}>
                Print report
              </button>
            }
          >
            {d.student.name}
          </Title>
          {d.classwork && (d.classwork.classes.length > 0 || d.classwork.work.length > 0) && (
            <div className="split even">
              <section>
                <h2>Attendance</h2>
                <Attended list={d.classwork.classes} />
              </section>
              <section>
                <h2>Written work</h2>
                {d.classwork.work.length ? (
                  <ul className="list tight">
                    {d.classwork.work.map((a) => (
                      <li key={a.id}>
                        <div>
                          <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                          <small>due {date(a.due_at)}</small>
                        </div>
                        <span className="right">
                          {a.marked_at ? (
                            <b>
                              {num(a.marks)}/{a.max_marks}
                            </b>
                          ) : a.submitted_at ? (
                            'To mark'
                          ) : new Date(a.due_at) < Date.now() ? (
                            <span className="fail">Missing</span>
                          ) : (
                            <span className="muted">Not yet</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>None set.</Empty>
                )}
              </section>
            </div>
          )}
          {d.results.length ? (
            <>
              <div className="split even">
                <section>
                  <h2>Topic by topic</h2>
                  <TopicBars rows={d.mastery.map((m) => ({ ...m, code: null }))} />
                </section>
                <section>
                  <h2>Assessments</h2>
                  <Trend results={d.results} />
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Assessment</th>
                          <th>Date</th>
                          <th className="n">Score</th>
                          <th>Outcome</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.results.map((r) => (
                          <tr key={r.attempt_id}>
                            <td>
                              <Link to={`/papers/${r.attempt_id}`}>{r.title}</Link>
                            </td>
                            <td>{date(r.submitted_at)}</td>
                            <td className="n">
                              {num(r.score)}/{r.max_score}
                            </td>
                            <td>
                              <Outcome passed={r.passed} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
              <Recommendations staff list={d.recommendations} hasResults />
            </>
          ) : (
            <Empty>This student has not submitted an assessment in this course.</Empty>
          )}
        </>
      )}
    </Load>
  );
}
/** The letters of the last classes, newest first, and the percentage above them. */
export const Recent = ({ list }) => (
  <span className="recent">
    {list.map((x, i) => (
      <i key={i} className={x} title={STATUS[x]}>
        <span aria-hidden="true">{x[0].toUpperCase()}</span>
        <span className="sr">{STATUS[x]}</span>
      </i>
    ))}
  </span>
);
function Attended({ list }) {
  const held = list.filter((x) => x.status !== 'excused'),
    came = held.filter((x) => x.status !== 'absent').length,
    away = list.filter((x) => x.status === 'absent');
  return list.length ? (
    <>
      <p>
        <b className={`big-score ${came / held.length < 0.75 ? 'fail' : ''}`}>
          {held.length ? Math.round((100 * came) / held.length) : 0}%
        </b>{' '}
        {came} of {held.length} classes
      </p>
      <Recent list={list.slice(0, 12).map((x) => x.status)} />
      {away.length > 0 && (
        <p className="muted gap">
          Last absent: {away[0].title}, {date(away[0].starts_at)}
        </p>
      )}
    </>
  ) : (
    <Empty>No attendance yet.</Empty>
  );
}
