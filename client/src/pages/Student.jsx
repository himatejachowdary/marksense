import { useState } from 'react';
import { StreakRules, StreakWeek } from '../topbar.jsx';
import { Link, useNavigate } from 'react-router-dom';
import { date, dateTime, num, plural, post, useLoad } from '../api.js';
import { RotateCcw } from 'lucide-react';
import {
  Empty,
  Field,
  Home,
  Load,
  Mark,
  Modal,
  Outcome,
  Stats,
  StudyDays,
  Title,
  TopicBars,
  Trend,
  useAction,
} from '../ui.jsx';
import { useUser } from '../session.jsx';
import { Goal, Growth } from './Growth.jsx';
import { Agenda } from './Classes.jsx';
import { PollCard } from './Polls.jsx';
import { DueSoon, SemesterChart } from './Insight.jsx';

export function StartButton({ a, label, className = 'btn primary' }) {
  const go = useNavigate(),
    [open, setOpen] = useState(false),
    [run, busy] = useAction();
  if (a.open_attempt)
    return (
      <Link className={className} to={`/exam/${a.open_attempt}`}>
        {label ?? 'Continue'}
      </Link>
    );
  const start = async (e) => {
    e.preventDefault();
    const code = e.target.code?.value,
      r = await run(() => post(`/assessments/${a.id}/start`, { code }));
    if (r) go(`/exam/${r.attempt_id}`);
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label ?? 'Start'}
      </button>
      {open && (
        <Modal title={`Start ${a.title}?`} onClose={() => setOpen(false)}>
          <form onSubmit={start}>
            {a.needs_code && (
              <Field label="Entry code" hint="Your instructor says it in the room.">
                <input
                  name="code"
                  required
                  maxLength={20}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="code-in"
                />
              </Field>
            )}
            <ul className="start-rules">
              <li>
                You get <b>{a.duration_min} minutes</b> for {plural(a.question_count, 'question')}. The clock keeps
                running if you close or refresh the page.
              </li>
              <li>
                {a.allowed > 1 ? (
                  <>
                    This is{' '}
                    <b>
                      attempt {a.used + 1} of {a.allowed}
                    </b>
                    . Your best attempt counts.
                  </>
                ) : (
                  <>
                    You can sit this assessment <b>once</b>.
                  </>
                )}
                {a.negative_pct > 0 && ` A wrong answer costs ${a.negative_pct}% of its marks.`}
              </li>
              {a.one_way && (
                <li>
                  You see <b>one question at a time</b> and cannot go back to it later.
                </li>
              )}
              {a.calculator && <li>There is a calculator on the page.</li>}
              <li>
                {a.guard && 'It opens in full screen. '}Your instructor can see if you leave the page
                {a.guard && ' or full screen'}, copy, paste or print, or open the paper on a second device.
              </li>
            </ul>
            <div className="form-foot">
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                {busy ? 'Opening…' : 'Start now'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function StudentHome() {
  const s = useLoad('/me/dashboard'),
    day = useLoad('/today'),
    t = day.data;
  return (
    <>
      <Load state={s} what="your dashboard">
        {(d) => {
          const next = d.todo.find((a) => a.open_attempt) ?? d.todo.find((a) => a.phase === 'open');
          const weak = d.mastery.filter((m) => m.pct < 50).length;
          const average = d.results.length ? d.results.reduce((n, r) => n + r.pct, 0) / d.results.length : null;
          const open = d.todo.filter((a) => a.phase === 'open' || a.open_attempt).length;
          const head = next?.open_attempt
            ? 'Your paper is still open'
            : open
              ? `${open === 1 ? 'One assessment is' : `${open} assessments are`} waiting for you`
              : weak
                ? `${plural(weak, 'topic')} to bring up`
                : 'No assessments today';
          return (
            <>
              <Home
                page="Today"
                title={head}
                sub={
                  next?.open_attempt
                    ? 'The clock is running. Your answers so far are saved.'
                    : open
                      ? 'Pick a quiet moment before you start: the clock does not stop.'
                      : weak
                        ? 'No assessment is open, so this is a good time to work on them.'
                        : 'No assessment is open and no topic is below 50%.'
                }
              >
                {next && (
                  <div className="ticket">
                    <small>{next.open_attempt ? 'In progress' : 'Next assessment'}</small>
                    <h2>{next.title}</h2>
                    <dl>
                      <div>
                        <dt>Time</dt>
                        <dd>{next.duration_min} min</dd>
                      </div>
                      <div>
                        <dt>Questions</dt>
                        <dd>{next.question_count}</dd>
                      </div>
                      <div>
                        <dt>Closes</dt>
                        <dd>{date(next.closes_at)}</dd>
                      </div>
                    </dl>
                    <StartButton
                      a={next}
                      label={next.open_attempt ? 'Continue' : 'Start assessment'}
                      className="btn primary big"
                    />
                  </div>
                )}
              </Home>
              <DueSoon />
              {average != null && (
                <Stats
                  items={[
                    [`${Math.round(average)}%`, 'average score'],
                    [`${d.results.filter((r) => r.passed).length}/${d.results.length}`, 'assessments passed'],
                    ...(t?.attendance?.held
                      ? [
                          [
                            `${Math.round((100 * t.attendance.came) / t.attendance.held)}%`,
                            'attendance',
                            t.attendance.came / t.attendance.held < 0.75 ? 'warn' : '',
                          ],
                        ]
                      : []),
                    [weak, 'topics below 50%', weak ? 'warn' : ''],
                  ]}
                />
              )}
              <div className="split">
                <div>
                  <section>
                    <div className="head-row">
                      <h2>Assessments to sit</h2>
                      <Link to="/assessments">All assessments</Link>
                    </div>
                    {d.todo.length ? (
                      <ul className="list">
                        {d.todo.map((a) => (
                          <li key={a.id}>
                            <div>
                              <b>{a.title}</b>
                              <small>
                                {a.duration_min} min · {plural(a.question_count, 'question')} ·{' '}
                                {a.phase === 'open'
                                  ? `closes ${dateTime(a.closes_at)}`
                                  : `opens ${dateTime(a.opens_at)}`}
                              </small>
                            </div>
                            {a.phase === 'open' ? (
                              <StartButton a={a} />
                            ) : (
                              <span className="tag scheduled">Not open yet</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty>Nothing to sit right now. Good time to work on a weak topic.</Empty>
                    )}
                    {d.waiting.map((w) => (
                      <p className="waiting" key={w.id}>
                        {w.title}: handed in {date(w.submitted_at)}, results not released yet.
                      </p>
                    ))}
                  </section>
                  {t?.classes.length > 0 && (
                    <section>
                      <div className="head-row">
                        <h2>Next classes</h2>
                        <Link to="/classes">Timetable</Link>
                      </div>
                      <Agenda list={t.classes} now />
                    </section>
                  )}
                  {t?.work.length > 0 && (
                    <section>
                      <div className="head-row">
                        <h2>Written work to hand in</h2>
                        <Link to="/assessments?kind=written">All written work</Link>
                      </div>
                      <ul className="list">
                        {t.work.map((a) => (
                          <li key={a.id}>
                            <div>
                              <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                              <small>
                                {a.code} · {plural(a.max_marks, 'mark')} ·{' '}
                                {new Date(a.due_at) < Date.now() ? (
                                  <b className="fail">was due {dateTime(a.due_at)}</b>
                                ) : (
                                  `due ${dateTime(a.due_at)}`
                                )}
                              </small>
                            </div>
                            <Link className="btn" to={`/assignments/${a.id}`}>
                              Hand in
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {t?.polls.map((p) => (
                    <PollCard key={p.id} p={p} plain={false} onDone={day.reload} />
                  ))}
                  <Recommendations list={d.recommendations} hasResults={d.results.length > 0} onChange={s.reload} />
                </div>
                <aside>
                  <Link className="review-card" to="/review">
                    <RotateCcw size={26} aria-hidden="true" />
                    <span>
                      <b>
                        {d.review_due ? `${plural(d.review_due, 'question')} to review` : 'Review is done for today'}
                      </b>
                      <small>
                        {d.review_due
                          ? 'A few minutes now helps you remember for weeks'
                          : 'New ones arrive as they become due'}
                      </small>
                    </span>
                  </Link>
                  <section>
                    <h2>{d.study.streak ? `${plural(d.study.streak, 'study day')} in a row` : 'Study days'}</h2>
                    <StreakWeek study={d.study} />
                    <StudyDays study={d.study} />
                    <details className="why">
                      <summary>What counts as a study day?</summary>
                      <StreakRules />
                    </details>
                    <Goal />
                  </section>
                  <section>
                    <h2>Latest results</h2>
                    {d.results.length ? (
                      <ul className="list tight">
                        {d.results
                          .slice(-5)
                          .reverse()
                          .map((r) => (
                            <li key={r.attempt_id}>
                              <div>
                                <Link to={`/results/${r.attempt_id}`}>{r.title}</Link>
                                <small>{date(r.submitted_at)}</small>
                              </div>
                              <span className="right">
                                <b>{r.pct}%</b>
                                <Outcome passed={r.passed} />
                              </span>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <Empty>Results appear here once your instructor releases them.</Empty>
                    )}
                  </section>
                  {d.mastery.length > 0 && (
                    <section>
                      <h2>Strongest topics</h2>
                      <TopicBars rows={[...d.mastery].sort((a, b) => b.pct - a.pct).slice(0, 4)} />
                      <p>
                        <Link to="/progress">See all topics</Link>
                      </p>
                    </section>
                  )}
                </aside>
              </div>
            </>
          );
        }}
      </Load>
    </>
  );
}

export function Recommendations({ list, hasResults, onChange, staff }) {
  return (
    <section>
      <h2>{staff ? 'Recommended to this student' : 'Work on these next'}</h2>
      {!list.length && (
        <Empty>
          {hasResults
            ? 'No topic is below 50%. Nothing to catch up on.'
            : 'After your first released result, topics below 50% show up here with what to read and practise.'}
        </Empty>
      )}
      {list.map((r) => (
        <Recommendation key={r.topic_id} r={r} onChange={onChange} staff={staff} />
      ))}
    </section>
  );
}
function Recommendation({ r, onChange, staff }) {
  const [run, busy] = useAction();
  const next = r.materials.find((m) => !m.opened) ?? r.materials[0];
  return (
    <article className="rec">
      <header>
        <span className="rec-mark">
          <Mark pct={r.pct} />
        </span>
        <div>
          <h3>{r.topic}</h3>
          <small>
            {r.course} · {r.correct} of {plural(r.asked, 'question')} right
          </small>
        </div>
      </header>
      <ol>
        {next && (
          <li>
            {staff ? 'Read ' : next.opened ? 'Read again: ' : 'Read: '}
            <Link to={`/materials/${next.id}`}>{next.title}</Link>
            {!next.opened && <span className="new">not opened yet</span>}
          </li>
        )}
        {r.materials
          .filter((m) => m !== next)
          .map((m) => (
            <li key={m.id}>
              <Link to={`/materials/${m.id}`}>{m.title}</Link>
            </li>
          ))}
        {!r.materials.length && (
          <li>
            {staff
              ? 'No material covers this topic yet. Consider adding some.'
              : 'Ask your instructor for notes on this topic. None have been added yet.'}
          </li>
        )}
        {r.practice.total > 0 && (
          <li>
            {staff ? (
              `Practice: ${r.practice.solved} of ${r.practice.total} solved`
            ) : (
              <>
                <Link to={`/practice/${r.topic_id}`}>Practise {plural(r.practice.total, 'question')}</Link>
                {r.practice.solved > 0 && ` (${r.practice.solved} solved)`}
              </>
            )}
          </li>
        )}
      </ol>
      {r.plan && (
        <div className="plan">
          <p>{r.plan.body}</p>
          <small>
            {r.plan.generator === 'standard plan'
              ? 'Standard plan built from your results'
              : `Written by AI (${r.plan.generator}) from your results. It can be wrong.`}
            , {date(r.plan.created_at)}
          </small>
        </div>
      )}
      {!staff && (
        <button
          className="btn small"
          disabled={busy}
          onClick={() => run(() => post(`/topics/${r.topic_id}/plan`), 'Study plan ready').then((x) => x && onChange())}
        >
          {busy ? 'Writing your plan…' : r.plan ? 'Write a new plan' : 'Write me a study plan'}
        </button>
      )}
    </article>
  );
}

export function Progress() {
  const s = useLoad('/me/dashboard');
  const user = useUser();
  const [course, setCourse] = useState('');
  return (
    <>
      <Title
        sub={[user.name, user.roll_no].filter(Boolean).join(', ')}
        actions={
          <button className="btn" onClick={() => window.print()}>
            Print report
          </button>
        }
      >
        Progress
      </Title>
      <Load state={s} what="your progress">
        {(d) => {
          if (!d.results.length)
            return <Empty>Your progress is worked out from released results. There are none yet.</Empty>;
          const codes = [...new Set(d.results.map((r) => r.code))];
          const results = d.results.filter((r) => !course || r.code === course);
          const topics = d.mastery.filter((m) => !course || m.code === course);
          return (
            <>
              <div className="filters no-print">
                <Fieldless label="Course">
                  <select value={course} onChange={(e) => setCourse(e.target.value)}>
                    <option value="">All courses</option>
                    {codes.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Fieldless>
              </div>
              <SemesterChart results={results} />
              <div className="split even">
                <section>
                  <h2>Topic by topic</h2>
                  <TopicBars rows={topics} />
                </section>
                <section>
                  <h2>Over time</h2>
                  <Trend results={results} />
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Assessment</th>
                          <th>Date</th>
                          <th className="n">Score</th>
                          <th className="n">%</th>
                          <th>Outcome</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...results].reverse().map((r) => (
                          <tr key={r.attempt_id}>
                            <td>
                              <Link to={`/results/${r.attempt_id}`}>{r.title}</Link>
                            </td>
                            <td>{date(r.submitted_at)}</td>
                            <td className="n">
                              {num(r.score)}/{r.max_score}
                            </td>
                            <td className="n">{r.pct}</td>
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
              <Growth course={course} />
              <Recommendations
                list={d.recommendations.filter((r) => !course || r.code === course)}
                hasResults
                onChange={s.reload}
              />
            </>
          );
        }}
      </Load>
    </>
  );
}
export const Fieldless = ({ label, children }) => (
  <label className="filter">
    <span>{label}</span>
    {children}
  </label>
);
