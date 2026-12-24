import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { dateTime, num, post, useLoad } from '../api.js';
import { Bubble, Rich, chosenOnes, isAnswered, numberText, rightOnes } from '../answer.jsx';
import { PaperCheck } from './TestReport.jsx';
import { ConfirmButton, Field, Load, Modal, Outcome, Title, TopicBars, useAction } from '../ui.jsx';

function CertificateButton({ r }) {
  const go = useNavigate();
  const [run, busy] = useAction();
  if (r.certificate)
    return (
      <Link className="btn primary" to={`/verify/${r.certificate}`}>
        See certificate
      </Link>
    );
  return (
    <ConfirmButton
      className="btn primary"
      disabled={busy}
      title="Create a certificate?"
      text="Anyone you give its code to can see your name, this test, your score and the date."
      yes="Create certificate"
      onYes={async () => {
        const c = await run(() => post(`/attempts/${r.id}/certificate`));
        if (c) go(`/verify/${c.code}`);
      }}
    >
      Get certificate
    </ConfirmButton>
  );
}
function ReportQuestion({ attempt, q, sent, onDone }) {
  const [open, setOpen] = useState(false);
  const [run, busy] = useAction();
  if (sent) return <p className="hint no-print">You reported this question to your instructor.</p>;
  if (!open)
    return (
      <button className="link-btn no-print" onClick={() => setOpen(true)}>
        Something wrong with this question?
      </button>
    );
  return (
    <form
      className="inline no-print"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await run(
            () => post(`/attempts/${attempt}/report`, { question_id: q.id, note: e.target.note.value }),
            'Sent to your instructor',
          )
        )
          onDone();
      }}
    >
      <input
        name="note"
        autoFocus
        required
        minLength={5}
        maxLength={500}
        aria-label="What is wrong?"
        placeholder="What is wrong with it?"
      />
      <button className="btn" disabled={busy}>
        Send
      </button>
    </form>
  );
}

/** For instructors: other marks for this paper, always with a reason. */
function EditMarks({ r, onDone }) {
  const [open, setOpen] = useState(false);
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (
      await run(
        () => post(`/papers/${r.id}/marks`, { score: Number(f.score.value), note: f.note.value }),
        'Marks saved',
      )
    ) {
      setOpen(false);
      onDone();
    }
  };
  return (
    <>
      <button className="btn small no-print" onClick={() => setOpen(true)}>
        Change marks
      </button>
      {open && (
        <Modal title={`Marks for ${r.name}`} onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <Field
              label={`Marks out of ${r.max_score}`}
              hint={
                r.score_was != null
                  ? `Graded at first: ${num(r.score_was)}. Enter that again to undo the change.`
                  : undefined
              }
            >
              <input
                name="score"
                type="number"
                min={0}
                max={r.max_score}
                step="0.25"
                required
                autoFocus
                defaultValue={r.score}
              />
            </Field>
            <Field label="Reason" hint="The student sees this text.">
              <textarea name="note" rows={3} maxLength={500} defaultValue={r.marks_note ?? ''} />
            </Field>
            <p className="hint">Topic percentages stay as the answers were graded.</p>
            <div className="form-foot">
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy}>
                Save marks
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** What was answered next to what is right. The options stand in the order this student saw. */
function Given({ q, staff }) {
  const mine = staff ? 'Chosen' : 'Your answer';
  if (q.kind === 'number')
    return (
      <ul>
        {q.reply != null && (
          <li className={q.is_correct ? 'right' : 'wrong'}>
            <span className="bubble on">=</span>
            <b>{num(q.reply)}</b>
            <em>
              {mine}
              {q.is_correct && ', right'}
            </em>
          </li>
        )}
        {!(q.is_correct && !q.key.within) && (
          <li className="right">
            <span className="bubble">=</span>
            {numberText(q.key)}
            <em>Right answer</em>
          </li>
        )}
      </ul>
    );
  const right = rightOnes(q),
    on = chosenOnes(q);
  return (
    <ul>
      {q.order.map((k, i) => (
        <li key={k} className={right.includes(k) ? 'right' : on.includes(k) ? 'wrong' : ''}>
          <Bubble q={q} i={i} on={on.includes(k)} />
          <Rich text={q.options[k]} />
          <em>{[right.includes(k) && 'Right answer', on.includes(k) && mine].filter(Boolean).join(', ')}</em>
        </li>
      ))}
    </ul>
  );
}

export default function Result({ staff }) {
  const { id } = useParams();
  const s = useLoad(staff ? `/teach/attempts/${id}` : `/attempts/${id}/result`);
  const [only, setOnly] = useState(false);
  return (
    <Load state={s} what="this result">
      {(r) => (
        <>
          <Title
            back={staff ? [`/assessments/${r.assessment_id}?tab=students`, r.title] : ['/assessments', 'Assessments']}
            sub={`${staff ? `${r.name}, ${r.roll_no}. ` : ''}${r.code}, submitted ${dateTime(r.submitted_at)}${r.auto_submitted ? ' automatically' : ''}`}
            actions={
              r.released && (
                <>
                  {!staff && r.passed && <CertificateButton r={r} />}
                  <button className="btn" onClick={() => window.print()}>
                    Print
                  </button>
                </>
              )
            }
          >
            {r.title}
          </Title>
          {!staff && r.tries?.length > 1 && (
            <nav className="tries no-print" aria-label="Your attempts">
              {r.tries.map((x) => (
                <Link key={x.id} to={`/results/${x.id}`} aria-current={x.id === r.id ? 'page' : undefined}>
                  <b>Attempt {x.attempt_no}</b>
                  <span>
                    {x.voided
                      ? 'cancelled'
                      : x.pct != null
                        ? `${x.pct}%${x.counts ? ', counts' : ''}`
                        : r.released
                          ? ''
                          : 'handed in'}
                  </span>
                </Link>
              ))}
            </nav>
          )}
          {r.voided && !staff ? (
            <div className="notice bad">
              <p>
                <strong>Your instructor cancelled this paper.</strong> {r.review_note} It does not count. If you think
                this is a mistake, talk to your instructor.
              </p>
            </div>
          ) : !r.released ? (
            <div className="notice">
              <p>
                <strong>Your answers are in.</strong> The score and the correct answers appear on this page the moment
                your instructor releases the results. You can leave it open.
              </p>
              <Link className="btn" to="/assessments">
                Back to Assessments
              </Link>
            </div>
          ) : (
            <>
              {staff && (
                <section className="no-print">
                  <h2>{r.counts ? 'During the test' : `Attempt ${r.attempt_no}, a better one counts`}</h2>
                  <PaperCheck paper={{ ...r, attempt_id: r.id }} onDone={s.reload} />
                </section>
              )}
              <div className="split even">
                <section className="score">
                  <span className={`stamp ${r.passed ? 'ok' : ''}`}>{Math.round(r.pct)}%</span>
                  <p>
                    <b className="big-score">
                      {num(r.score)}
                      <i>/{r.max_score}</i>
                    </b>
                    <Outcome passed={r.passed} />
                    <br />
                    <span className="muted">{r.pass_pct}% needed to pass</span>
                    {r.score_was != null && (
                      <>
                        <br />
                        <span className="changed">
                          Changed by {staff ? 'an' : 'your'} instructor from {num(r.score_was)}
                          {r.marks_note && `: ${r.marks_note}`}
                        </span>
                      </>
                    )}
                  </p>
                  {staff && !r.voided && <EditMarks r={r} onDone={s.reload} />}
                </section>
                <section>
                  <h2>By topic</h2>
                  <TopicBars rows={r.topics} />
                </section>
              </div>
              <section>
                <div className="head-row">
                  <h2>Answers</h2>
                  <label className="check">
                    <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
                    Only what went wrong
                  </label>
                </div>
                <ol className="answers">
                  {r.questions.map(
                    (q, n) =>
                      (!only || !q.is_correct) && (
                        <li key={q.id} value={n + 1}>
                          <p className="q">
                            <b>
                              <Rich text={q.text} />
                            </b>
                            <span className={q.is_correct ? 'pass' : 'fail'}>
                              {q.is_correct ? '✓' : q.marks_awarded > 0 ? '½' : '✗'} {num(q.marks_awarded)}/{q.marks}
                            </span>
                          </p>
                          <Given q={q} staff={staff} />
                          {!isAnswered(q) && <p className="fail">Not answered</p>}
                          {q.explanation && (
                            <p className="explain">
                              <Rich text={q.explanation} />
                            </p>
                          )}
                          {q.seconds > 0 && (
                            <p className="hint">
                              {q.seconds < 60
                                ? `${q.seconds} seconds`
                                : `${Math.floor(q.seconds / 60)} min ${q.seconds % 60} s`}{' '}
                              on this question
                            </p>
                          )}
                          {!staff && (
                            <ReportQuestion attempt={r.id} q={q} sent={r.reported.includes(q.id)} onDone={s.reload} />
                          )}
                        </li>
                      ),
                  )}
                </ol>
              </section>
            </>
          )}
        </>
      )}
    </Load>
  );
}
