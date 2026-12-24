import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { plural, post, useLoad } from '../api.js';
import { AnswerInput, Rich, isAnswered, rightText } from '../answer.jsx';
import { Empty, Load, Title, useAction } from '../ui.jsx';

export default function Practice() {
  const s = useLoad(`/practice/${useParams().topicId}`, { live: false });
  return (
    <Load state={s} what="practice">
      {(d) => (
        <>
          <Title
            back={[`/courses/${d.topic.course_id}`, d.topic.course]}
            sub="Practice does not count towards your marks. The answer shows as soon as you choose."
          >{`Practise ${d.topic.name}`}</Title>
          {d.questions.length ? (
            <Round key={d.questions.map((q) => q.id).join()} questions={d.questions} />
          ) : (
            <Empty>There are no practice questions for this topic yet.</Empty>
          )}
        </>
      )}
    </Load>
  );
}
export function Review() {
  const s = useLoad('/me/review', { live: false });
  const [round, setRound] = useState(null); // keep the questions still while the student works through them
  if (s.data && !round) setRound(s.data);
  return (
    <>
      <Title sub="A question comes back after 1, 3, 7, 14, then 30 days as long as you get it right. After a mistake it comes back at once.">
        Daily review
      </Title>
      <Load state={s} what="your review">
        {() =>
          round &&
          (round.questions.length ? (
            <>
              <p className="muted">
                {plural(round.total, 'question')} due
                {round.total > round.questions.length && `. This round has ${round.questions.length}.`}
              </p>
              <Round questions={round.questions} review />
            </>
          ) : (
            <Empty
              action={
                <Link className="btn" to="/">
                  Back to Today
                </Link>
              }
            >
              You are up to date. Come back tomorrow.
            </Empty>
          ))
        }
      </Load>
    </>
  );
}
function Round({ questions, review }) {
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState({}),
    [now, setNow] = useState({}); // `now` is an answer that is not sent yet
  const [run, busy] = useAction();
  if (at === questions.length) {
    const right = questions.filter((q) => seen[q.id].right).length;
    return (
      <div className="notice">
        <p>
          <strong>
            {right} of {questions.length} right.
          </strong>{' '}
          {right === questions.length ? 'You are ready to move on.' : 'Read the notes once more, then try again.'}
        </p>
        <div className="actions">
          {!review && (
            <button
              className="btn"
              onClick={() => {
                setAt(0);
                setSeen({});
                setNow({});
              }}
            >
              Practise again
            </button>
          )}
          <Link className="btn primary" to="/">
            Back to Today
          </Link>
        </div>
      </div>
    );
  }
  const q = questions[at],
    r = seen[q.id];
  const send = async (a) => {
    const x = await run(() => post(`/practice/questions/${q.id}`, a));
    if (x) setSeen({ ...seen, [q.id]: x });
  };
  // One option is an answer at once. Several options or a number are finished when the student says so.
  const change = (a) => {
    setNow({ ...now, [q.id]: a });
    if (q.kind === 'single') send(a);
  };
  return (
    <section className="question practice">
      <p className="muted">
        Question {at + 1} of {questions.length} · {review ? `${q.code}, ${q.topic}` : q.difficulty}
      </p>
      <h2 className="qtext">
        <Rich text={q.text} />
      </h2>
      <AnswerInput q={q} a={now[q.id]} onChange={change} busy={busy} result={r} />
      <div className="practice-foot" role="status">
        {!r && q.kind !== 'single' && (
          <button className="btn primary" disabled={busy || !isAnswered(now[q.id])} onClick={() => send(now[q.id])}>
            Check my answer
          </button>
        )}
        {r && (
          <>
            <p className={r.right ? 'pass' : 'fail'}>
              <b>{r.right ? '✓ Right.' : `✗ Right is: ${rightText({ ...q, ...r })}`}</b>
            </p>
            {r.explanation && (
              <p className="explain">
                <Rich text={r.explanation} />
              </p>
            )}
            <button className="btn primary" onClick={() => setAt(at + 1)}>
              {at + 1 === questions.length ? 'Finish' : 'Next question'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
