import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LETTERS, plural, post, useLoad } from '../api.js';
import { Empty, Load, Title, useAction } from '../ui.jsx';

export default function Practice() {
  const s = useLoad(`/practice/${useParams().topicId}`, { live: false });
  return <Load state={s} what="practice">{(d) => <><Title back={[`/courses/${d.topic.course_id}`, d.topic.course]} sub="Practice does not count towards your marks. The answer shows as soon as you choose.">{`Practise ${d.topic.name}`}</Title>
    {d.questions.length ? <Round key={d.questions.map((q) => q.id).join()} questions={d.questions} /> : <Empty>There are no practice questions for this topic yet.</Empty>}</>}</Load>;
}
export function Review() {
  const s = useLoad('/me/review', { live: false });
  const [round, setRound] = useState(null); // keep the questions still while the student works through them
  if (s.data && !round) setRound(s.data);
  return <><Title sub="A question comes back after 1, 3, 7, 14, then 30 days as long as you get it right. After a mistake it comes back at once.">Daily review</Title>
    <Load state={s} what="your review">{() => round && (round.questions.length ? <><p className="muted">{plural(round.total, 'question')} due{round.total > round.questions.length && `. This round has ${round.questions.length}.`}</p><Round questions={round.questions} review /></> : <Empty action={<Link className="btn" to="/">Back to Today</Link>}>You are up to date. Come back tomorrow.</Empty>)}</Load></>;
}
function Round({ questions, review }) {
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState({});
  const [run, busy] = useAction();
  if (at === questions.length) {
    const right = questions.filter((q) => seen[q.id].chosen === seen[q.id].correct).length;
    return <div className="notice"><p><strong>{right} of {questions.length} right.</strong> {right === questions.length ? 'You are ready to move on.' : 'Read the notes once more, then try again.'}</p><div className="actions">{!review && <button className="btn" onClick={() => { setAt(0); setSeen({}); }}>Practise again</button>}<Link className="btn primary" to="/">Back to Today</Link></div></div>;
  }
  const q = questions[at], r = seen[q.id];
  const choose = async (chosen) => { const x = await run(() => post(`/practice/questions/${q.id}`, { chosen })); if (x) setSeen({ ...seen, [q.id]: { ...x, chosen } }); };
  return <section className="question practice"><p className="muted">Question {at + 1} of {questions.length} · {review ? `${q.code}, ${q.topic}` : q.difficulty}</p><h2 className="qtext">{q.text}</h2>
    <div className="options">{q.options.map((o, i) => <button key={i} disabled={busy || Boolean(r)} className={r ? (i === r.correct ? 'right' : i === r.chosen ? 'wrong' : '') : ''} onClick={() => choose(i)}><span className={`bubble ${r?.chosen === i ? 'on' : ''}`}>{LETTERS[i]}</span><span>{o}</span></button>)}</div>
    <div role="status">{r && <><p className={r.chosen === r.correct ? 'pass' : 'fail'}><b>{r.chosen === r.correct ? '✓ Right.' : `✗ The answer is ${LETTERS[r.correct]}.`}</b></p><p className="explain">{r.explanation}</p><button className="btn primary" onClick={() => setAt(at + 1)}>{at + 1 === questions.length ? 'Finish' : 'Next question'}</button></>}</div></section>;
}
