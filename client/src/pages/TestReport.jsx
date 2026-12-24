import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { dateTime, num, plural, post, useLoad } from '../api.js';
import { Bubble, Rich, numberText, rightOnes } from '../answer.jsx';
import {
  Bands,
  ConfirmButton,
  Empty,
  Field,
  Load,
  Modal,
  Outcome,
  Phase,
  Stats,
  Tabs,
  Title,
  TopicBars,
  useAction,
} from '../ui.jsx';
import { SectionSwitch } from '../sections.jsx';
import { TimeAndMarks } from '../charts.jsx';
import { Waiting } from '../questions.jsx';

function CopyButton({ id }) {
  const go = useNavigate();
  const [run, busy] = useAction();
  return (
    <button
      className="btn"
      disabled={busy}
      onClick={async () => {
        const r = await run(() => post(`/assessments/${id}/copy`), 'Copied as a draft');
        if (r) go(`/assessments/${r.id}/edit`);
      }}
    >
      Copy
    </button>
  );
}
/** The signs on one paper, and the decision a person makes about them. */
export function PaperCheck({ paper, onDone }) {
  const [cancel, setCancel] = useState(false);
  const [run, busy] = useAction();
  const decide = (decision, note) =>
    run(
      () => post(`/papers/${paper.attempt_id}/review`, { decision, note }),
      { cleared: 'Marked as fine', cancelled: 'Paper cancelled', none: 'Decision taken back' }[decision],
    ).then((ok) => {
      if (ok) {
        setCancel(false);
        onDone();
      }
    });
  return (
    <div className="paper-check">
      <ul>
        {paper.signs.length ? (
          paper.signs.map((x) => <li key={x}>{x}</li>)
        ) : (
          <li className="muted">Nothing unusual was recorded.</li>
        )}
      </ul>
      {paper.review ? (
        <p className="decision">
          <b className={paper.review === 'cancelled' ? 'fail' : 'pass'}>
            {paper.review === 'cancelled' ? 'Cancelled' : 'Checked, nothing wrong'}
          </b>
          {paper.review_note && ` “${paper.review_note}”`}{' '}
          <button className="link-btn" disabled={busy} onClick={() => decide('none')}>
            Take back
          </button>
        </p>
      ) : (
        <div className="actions">
          {paper.signs.length > 0 && (
            <button className="btn small" disabled={busy} onClick={() => decide('cleared')}>
              Nothing wrong
            </button>
          )}
          <button className="btn small danger-text" onClick={() => setCancel(true)}>
            Cancel this paper
          </button>
        </div>
      )}
      {cancel && (
        <Modal title={`Cancel ${paper.name ? `${paper.name}’s` : 'this'} paper?`} onClose={() => setCancel(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              decide('cancelled', e.target.note.value);
            }}
          >
            <p>It no longer counts in marks, averages or reports. You can take this back at any time.</p>
            <Field label="Reason" hint="The student sees this text. Talk to them first if you can.">
              <textarea name="note" rows={3} required minLength={5} maxLength={500} />
            </Field>
            <div className="form-foot">
              <button type="button" className="btn" onClick={() => setCancel(false)}>
                Keep it
              </button>
              <button className="btn danger" disabled={busy}>
                Cancel paper
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
function MoreAttempts({ a, onDone }) {
  const [run, busy] = useAction();
  if (!['open', 'scheduled'].includes(a.phase) || a.max_attempts >= 5) return null;
  return (
    <label className="filter no-print">
      <span>Attempts allowed</span>
      <select
        disabled={busy}
        value={a.max_attempts}
        onChange={(e) =>
          run(
            () => post(`/assessments/${a.id}/attempts`, { max_attempts: Number(e.target.value) }),
            'Attempts raised for everyone',
          ).then(onDone)
        }
      >
        {[1, 2, 3, 4, 5]
          .filter((n) => n >= a.max_attempts)
          .map((n) => (
            <option key={n}>{n}</option>
          ))}
      </select>
    </label>
  );
}
const Another = ({ t, a, onDone }) =>
  a.phase === 'open' && t.sat >= t.allowed && !(t.attempt_id && !t.submitted_at) ? (
    <ConfirmButton
      className="btn small"
      title={`One more attempt for ${t.name}?`}
      text="Only this student can sit the assessment once more, until it closes. The better paper counts."
      yes="Allow one more"
      onYes={async () => {
        await post(`/assessments/${a.id}/students/${t.student_id}/another`);
        onDone();
      }}
    >
      Allow another
    </ConfirmButton>
  ) : null;

/**
 * The AI reads how the class answered and names what was misunderstood. It is asked only on a click, and gets
 * no names.
 */
function ClassNotes({ id, batch, released }) {
  const [d, setD] = useState(null),
    [run, busy] = useAction();
  const ask = async () => {
    const r = await run(() => post(`/assessments/${id}/ai/notes`, { batch: Number(batch) || 0 }));
    if (r) setD(r);
  };
  return (
    <section className="class-notes">
      <h2>What the class misunderstood</h2>
      {busy ? (
        <Waiting what="Reading the answers" usual="Up to half a minute." />
      ) : d ? (
        <>
          {d.misunderstood.length ? (
            <ol>
              {d.misunderstood.map((m, i) => (
                <li key={i}>
                  <b>{m.idea}</b>
                  {m.seen && <p className="muted">{m.seen}</p>}
                  {m.teach && <p>{m.teach}</p>}
                </li>
              ))}
            </ol>
          ) : (
            <p>The answers show no common misunderstanding.</p>
          )}
          {d.unclear.length > 0 && (
            <div className="notice">
              <p>
                <b>
                  Look at {d.unclear.length === 1 ? 'this question' : 'these questions'} again
                  {released ? '' : ' before you release the results'}:
                </b>
              </p>
              <ul>
                {d.unclear.map((u) => (
                  <li key={u.n}>
                    Question {u.n}, “<Rich text={u.text} />” {u.why}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {d.next && (
            <p>
              <b>Next lesson.</b> {d.next}
            </p>
          )}
          <p className="muted">
            Written by {d.generator} from the numbers of this test, without names. It can be wrong.{' '}
            <button type="button" className="link-btn" onClick={ask}>
              Read them again
            </button>
          </p>
        </>
      ) : (
        <>
          <p className="muted">
            AI can read every wrong answer, say which ideas are mixed up, and suggest what to teach again.
          </p>
          <button type="button" className="btn" onClick={ask}>
            Let AI read the answers
          </button>
        </>
      )}
    </section>
  );
}

export default function TestReport() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'summary';
  const [batch, setBatch] = useState('');
  const s = useLoad(`/assessments/${id}/results?batch=${batch}`);
  const act = (what) => async () => {
    await post(`/assessments/${id}/${what}`);
    await s.reload();
  };
  return (
    <Load state={s} what="this assessment">
      {({ assessment: a, attempts, items, topics, previous, ai }) => {
        const done = attempts.filter((t) => t.submitted_at && !t.voided),
          marks = done.map((t) => t.pct).sort((x, y) => x - y),
          n = done.length;
        const avg = n ? Math.round((marks.reduce((x, y) => x + y, 0) / n) * 10) / 10 : null,
          median = n ? (marks[(n - 1) >> 1] + marks[n >> 1]) / 2 : null;
        const passed = done.filter((t) => t.passed).length,
          away = attempts.filter((t) => !t.attempt_id),
          check = attempts
            .filter((t) => t.signs.length || t.review)
            .sort((x, y) => !!x.review - !!y.review || y.level - x.level),
          waiting = check.filter((t) => t.level === 2 && !t.review).length;
        const bands = Array(10).fill(0);
        for (const m of marks) bands[Math.min(9, Math.floor(m / 10))]++;
        const weak = topics.filter((t) => t.pct < 50),
          hardest = items
            .filter((q) => q.answered_by)
            .sort((x, y) => x.right_count / x.answered_by - y.right_count / y.answered_by)[0];
        return (
          <>
            <Title
              back={['/assessments', 'Assessments']}
              sub={
                <>
                  <Phase a={a} /> <Link to={`/courses/${a.course_id}?tab=assessments`}>{a.course_title}</Link>
                  {a.batches.length > 0 && `, ${a.batches.map((b) => b.name).join(' and ')}`}.{' '}
                  {plural(a.question_count, 'question')}
                  {a.pool_count > a.question_count && ` for each student out of ${a.pool_count}`}, {a.total_marks}{' '}
                  marks, {a.duration_min} minutes, pass at {a.pass_pct}%. {a.phase === 'closed' ? 'Closed' : 'Closes'}{' '}
                  {dateTime(a.closes_at)}.
                </>
              }
              actions={
                <>
                  {a.can_edit && <CopyButton id={id} />}
                  {n > 0 && (
                    <a className="btn" href={`/api/assessments/${id}/results?format=csv&batch=${batch}`}>
                      Download CSV
                    </a>
                  )}
                  {a.phase !== 'closed' && (
                    <Link className="btn" to={`/assessments/${id}/live`}>
                      Live view
                    </Link>
                  )}
                  {a.can_edit && a.phase === 'open' && (
                    <ConfirmButton
                      title="Close this assessment now?"
                      text="Students who are still writing are submitted with the answers they have. Nobody else can start."
                      yes="Close it"
                      danger
                      onYes={act('close')}
                    >
                      Close now
                    </ConfirmButton>
                  )}
                  {a.can_edit && a.phase === 'closed' && !a.released && (
                    <ConfirmButton
                      className="btn primary"
                      title="Release results?"
                      text={`${waiting ? `${plural(waiting, 'paper')} still ${waiting === 1 ? 'needs' : 'need'} a check. ` : ''}Every student who sat this assessment sees the score, the correct answers and the explanations at once, without refreshing. This cannot be taken back.`}
                      yes="Release results"
                      onYes={act('release')}
                    >
                      Release results
                    </ConfirmButton>
                  )}
                </>
              }
            >
              {a.title}
            </Title>
            <Tabs
              items={[
                ['summary', 'Summary'],
                ['students', 'Students'],
                ['questions', 'Questions'],
                ['check', 'To check', waiting],
              ]}
              value={tab}
              onChange={(t) => setParams({ tab: t }, { replace: true })}
            />
            {a.batches.length > 1 && (
              <div className="filters">
                <SectionSwitch list={a.batches} value={batch} onChange={setBatch} />
              </div>
            )}
            {tab === 'summary' &&
              (n ? (
                <>
                  <Stats
                    items={[
                      [`${n}/${attempts.length}`, 'sat the assessment'],
                      [`${avg}%`, 'average'],
                      [`${num(Math.round(median * 10) / 10)}%`, 'median'],
                      [`${Math.round((100 * passed) / n)}%`, `passed (${passed})`],
                      [`${Math.round(marks[0])}–${Math.round(marks.at(-1))}%`, 'lowest to highest'],
                    ]}
                  />
                  <section>
                    <h2>In short</h2>
                    <ul className="plain">
                      {previous && (
                        <li>
                          The average is{' '}
                          {Math.abs(Math.round((avg - previous.average) * 10) / 10) < 0.1 ? (
                            'the same as'
                          ) : (
                            <>
                              <b>
                                {Math.abs(Math.round((avg - previous.average) * 10) / 10)} points{' '}
                                {avg > previous.average ? 'higher' : 'lower'}
                              </b>{' '}
                              than
                            </>
                          )}{' '}
                          in <Link to={`/assessments/${previous.id}`}>{previous.title}</Link> ({previous.average}%).
                        </li>
                      )}
                      <li>
                        {weak.length ? (
                          <>
                            The class is below 50% in <b>{weak.map((t) => t.topic).join(' and ')}</b>. Worth another
                            lesson.
                          </>
                        ) : (
                          'The class is above 50% in every topic.'
                        )}
                      </li>
                      {hardest && (
                        <li>
                          The hardest question was <b>“{hardest.text}”</b>, answered correctly by{' '}
                          {Math.round((100 * hardest.right_count) / hardest.answered_by)}%.
                        </li>
                      )}
                      {away.length > 0 && (
                        <li>
                          <b>{plural(away.length, 'student')}</b> did not take it
                          {away.length <= 6 && `: ${away.map((t) => t.name).join(', ')}`}.
                        </li>
                      )}
                      {waiting > 0 && (
                        <li>
                          <button className="link-btn" onClick={() => setParams({ tab: 'check' })}>
                            {plural(waiting, 'paper')} should be checked
                          </button>{' '}
                          before you release the results.
                        </li>
                      )}
                    </ul>
                  </section>
                  <div className="split even">
                    <section>
                      <h2>By topic</h2>
                      <TopicBars rows={topics} />
                    </section>
                    <section>
                      <h2>How the marks are spread</h2>
                      <Bands bands={bands} />
                    </section>
                  </div>
                  {ai && n > 2 && <ClassNotes key={batch} id={id} batch={batch} released={a.released} />}
                  <section>
                    <h2>Time and marks</h2>
                    <TimeAndMarks papers={done} minutes={a.duration_min} link={(p) => `/papers/${p.attempt_id}`} />
                  </section>
                </>
              ) : (
                <Empty>Nobody has handed in yet. The report fills itself as papers come in.</Empty>
              ))}
            {tab === 'students' && (
              <section>
                <div className="head-row">
                  <h2>Students</h2>
                  {a.can_edit && <MoreAttempts a={a} onDone={s.reload} />}
                </div>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Roll no.</th>
                        <th>Name</th>
                        <th className="n">Score</th>
                        <th className="n">%</th>
                        <th>Outcome</th>
                        <th>Handed in</th>
                        <th className="n">Minutes</th>
                        <th className="n">Attempts</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {attempts.map((t) => (
                        <tr key={t.student_id}>
                          <td className="code">{t.roll_no}</td>
                          <td>
                            {t.submitted_at ? <Link to={`/papers/${t.attempt_id}`}>{t.name}</Link> : t.name}
                            {t.section && !batch && <small>{t.section}</small>}
                          </td>
                          {t.voided ? (
                            <td colSpan={5} className="fail">
                              Paper cancelled
                            </td>
                          ) : t.submitted_at ? (
                            <>
                              <td className="n">
                                {num(t.score)}/{t.max_score}
                              </td>
                              <td className="n">{t.pct}</td>
                              <td>
                                <Outcome passed={t.passed} />
                              </td>
                              <td>
                                {dateTime(t.submitted_at)}
                                {t.auto_submitted && <small>time ran out</small>}
                              </td>
                              <td className="n">{Math.round(t.seconds / 60)}</td>
                            </>
                          ) : (
                            <td colSpan={5} className="muted">
                              {t.attempt_id ? 'Writing now' : 'Not started'}
                            </td>
                          )}
                          <td className="n">
                            {t.sat}/{t.allowed}
                          </td>
                          <td className="n">
                            <Another t={t} a={a} onDone={s.reload} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {a.max_attempts > 1 && (
                  <p className="muted">When a student has several papers, the best one counts and is shown here.</p>
                )}
              </section>
            )}
            {tab === 'questions' &&
              (n ? (
                <section>
                  <h2>How the questions worked</h2>
                  <p className="muted">
                    “Gap” is how much more often the stronger half of the class got it right than the weaker half. A gap
                    near or below zero can mean an unclear question or a wrong answer key.
                  </p>
                  <div className="scroll">
                    <table className="items">
                      <thead>
                        <tr>
                          <th>Question</th>
                          <th className="n">Right</th>
                          <th>Answers</th>
                          <th className="n">Time</th>
                          <th className="n">Gap</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((q) => {
                          const p = Math.round((100 * q.right_count) / q.answered_by);
                          if (!q.answered_by)
                            return (
                              <tr key={q.id}>
                                <td>
                                  <Rich text={q.text} />
                                  <small>
                                    {q.topic} · {q.difficulty}
                                  </small>
                                </td>
                                <td colSpan={4} className="muted">
                                  No student was given this one yet
                                </td>
                              </tr>
                            );
                          return (
                            <tr key={q.id}>
                              <td>
                                <Rich text={q.text} />
                                <small>
                                  {q.topic} · {q.difficulty}
                                </small>
                              </td>
                              <td className="n">{p}%</td>
                              <td>
                                <div className="picks">
                                  {q.kind === 'number' ? (
                                    <>
                                      <span className="right">
                                        <span className="bubble on">=</span>
                                        {numberText(q.key)}
                                      </span>
                                      {q.numbers
                                        .filter(([x]) => Math.abs(x - q.key.value) > (q.key.within || 0) + 1e-9)
                                        .slice(0, 3)
                                        .map(([x, k]) => (
                                          <span key={x} title={`${k} wrote ${num(x)}`}>
                                            {num(x)}
                                            <small>×{k}</small>
                                          </span>
                                        ))}
                                    </>
                                  ) : (
                                    q.picks.map((k, i) => (
                                      <span
                                        key={i}
                                        className={rightOnes(q).includes(i) ? 'right' : ''}
                                        title={`${q.options[i]}: ${k}`}
                                      >
                                        <Bubble q={q} i={i} on={rightOnes(q).includes(i)} />
                                        {k}
                                      </span>
                                    ))
                                  )}
                                  {q.skipped > 0 && <span className="muted">{q.skipped} blank</span>}
                                </div>
                              </td>
                              <td className="n">
                                {q.seconds
                                  ? q.seconds < 90
                                    ? `${Math.round(q.seconds)} s`
                                    : `${Math.round(q.seconds / 6) / 10} min`
                                  : '–'}
                              </td>
                              <td className="n">
                                {n < 4 ? (
                                  '–'
                                ) : (
                                  <>
                                    {q.gap > 0 ? '+' : ''}
                                    {q.gap}
                                    {q.gap <= 0 && p < 90 && <small className="fail">check</small>}
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : (
                <Empty>There is nothing to analyse until the first paper is in.</Empty>
              ))}
            {tab === 'check' && (
              <section>
                <h2>Papers worth a second look</h2>
                <p className="muted">
                  Marksense notes when a student leaves the page or full screen, copies or prints, opens the paper on a
                  second device, finishes far too fast, or shares many identical wrong answers with somebody. Each of
                  these can be innocent. You decide, never the system.
                </p>
                {check.length ? (
                  <ul className="checks">
                    {check.map((t) => (
                      <li key={t.attempt_id} className={t.level === 2 && !t.review ? 'strong' : ''}>
                        <div>
                          <Link to={`/papers/${t.attempt_id}`}>{t.name}</Link>
                          <small className="code">
                            {t.roll_no}
                            {!t.voided && `, ${t.pct}%`}
                          </small>
                          <small>{t.level === 2 ? 'Look closely' : 'Minor'}</small>
                        </div>
                        <PaperCheck paper={t} onDone={s.reload} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>{n ? 'No paper shows anything unusual.' : 'No papers yet.'}</Empty>
                )}
              </section>
            )}
          </>
        );
      }}
    </Load>
  );
}
