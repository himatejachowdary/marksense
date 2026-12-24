import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Calculator as CalcIcon, Flag } from 'lucide-react';
import { LETTERS, api, device, plural, post } from '../api.js';
import { AnswerInput, Rich, chosenOnes, isAnswered } from '../answer.jsx';
import { Calculator } from '../calculator.jsx';
import { Load, Modal, useToast } from '../ui.jsx';

export default function Exam() {
  const { id } = useParams();
  const go = useNavigate();
  const [state, setState] = useState({ data: null, error: null });
  const load = useCallback(async () => {
    try {
      const asked = Date.now();
      const data = await api(`/attempts/${id}`, { headers: { 'x-device': device() } });
      if (data.submitted) return go(`/results/${id}`, { replace: true });
      // The server's clock decides. We only keep the difference to this device's clock.
      data.offset = new Date(data.server_now).getTime() - (asked + Date.now()) / 2;
      setState({ data, error: null });
    } catch (error) {
      setState({ data: null, error });
    }
  }, [id, go]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (state.data) document.title = `${state.data.title} · Marksense`;
  }, [state.data]);
  return (
    <Load state={{ ...state, reload: load }} what="the assessment">
      {(d) => <Paper key={d.id} paper={d} />}
    </Load>
  );
}

const startOf = (qs) =>
  Object.fromEntries(qs.map((q) => [q.id, { chosen: q.chosen, reply: q.reply, flagged: q.flagged }]));
const toggled = (list, k) =>
  (list ?? []).includes(k) ? list.filter((x) => x !== k) : [...(list ?? []), k].sort((a, b) => a - b);
function Paper({ paper }) {
  const go = useNavigate();
  const toast = useToast();
  // When there is no way back, `qs` holds only the question that is open, and `place` says which one it is.
  const [qs, setQs] = useState(paper.questions),
    [place, setPlace] = useState(paper.place),
    one = paper.one_way,
    total = paper.total;
  const [answers, setAnswers] = useState(() => startOf(paper.questions));
  const [at, setAt] = useState(0);
  const [calc, setCalc] = useState(false),
    [bare, setBare] = useState(false),
    [moving, setMoving] = useState(false);
  const spent = useRef(Object.fromEntries(paper.questions.map((q) => [q.id, q.seconds ?? 0]))),
    count = useRef(() => {}); // seconds each question was on the screen
  const [left, setLeft] = useState(() => new Date(paper.deadline_at) - Date.now() - paper.offset);
  const [saving, setSaving] = useState('saved'); // saved | saving | offline
  const [asking, setAsking] = useState(false);
  const [handing, setHanding] = useState(false);
  const [full, setFull] = useState(Boolean(document.fullscreenElement));
  const [without, setWithout] = useState(false);
  const queue = useRef(new Map()); // question id -> newest unsaved answer
  const worker = useRef(null);
  const done = useRef(false);
  const deadline = useRef(new Date(paper.deadline_at).getTime());

  const leave = useCallback(() => {
    done.current = true;
    go(`/results/${paper.id}`, { replace: true });
  }, [go, paper.id]);

  // Saves one answer at a time, newest value per question, retrying while offline.
  const flush = useCallback(() => {
    worker.current ??= (async () => {
      while (queue.current.size && !done.current) {
        const [qid, value] = queue.current.entries().next().value;
        setSaving((s) => (s === 'offline' ? s : 'saving'));
        try {
          await api(`/attempts/${paper.id}/answers/${qid}`, { method: 'PUT', body: value });
          if (queue.current.get(qid) === value) queue.current.delete(qid);
        } catch (e) {
          if (e.status === 409) {
            toast(e.message, true);
            leave();
            break;
          }
          if (e.status === 401) break;
          if ([400, 404, 422].includes(e.status)) {
            queue.current.delete(qid);
            toast(e.message, true);
            continue;
          } // trying again would not help
          setSaving('offline');
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        if (!queue.current.size) setSaving('saved');
      }
      worker.current = null;
    })();
    return worker.current;
  }, [paper.id, leave, toast]);

  const change = useCallback(
    (qid, patch) => {
      count.current();
      setAnswers((all) => {
        const value = { ...all[qid], ...patch, seconds: Math.round(spent.current[qid] ?? 0) };
        queue.current.set(qid, value);
        return { ...all, [qid]: value };
      });
      setTimeout(flush, 0);
    },
    [flush],
  );

  const submit = useCallback(async () => {
    if (done.current) return;
    setHanding(true);
    // Give unsaved answers a moment, but never wait for ever on a dead connection.
    if (queue.current.size) await Promise.race([flush(), new Promise((r) => setTimeout(r, 4000))]);
    if (done.current) return;
    if (queue.current.size && deadline.current - Date.now() - paper.offset > 0) {
      setHanding(false);
      setAsking(false);
      return toast('Some answers are not saved yet. Check your connection, then submit again.', true);
    }
    count.current();
    try {
      await post(`/attempts/${paper.id}/submit`, {
        seconds: Object.fromEntries(
          Object.entries(spent.current)
            .map(([k, n]) => [k, Math.round(n)])
            .filter(([, n]) => n > 0),
        ),
      });
      leave();
    } catch (e) {
      if (e.status === 409) leave();
      else {
        setHanding(false);
        toast(e.message, true);
      }
    }
  }, [flush, leave, paper, toast]);

  useEffect(() => {
    const t = setInterval(() => {
      const ms = deadline.current - Date.now() - paper.offset;
      setLeft(ms);
      if (ms <= 0) {
        clearInterval(t);
        submit();
      }
    }, 500);
    return () => clearInterval(t);
  }, [paper, submit]);
  // The instructor may give more time, or close the assessment, while the student is writing.
  useEffect(() => {
    const look = async () => {
      const c = await api(`/attempts/${paper.id}/clock`).catch(() => null);
      if (!c || done.current) return;
      if (c.submitted) return leave();
      const at = new Date(c.deadline_at).getTime();
      if (at > deadline.current)
        toast(
          `Your instructor gave you ${plural(Math.round((at - deadline.current) / 60_000), 'more minute', 'more minutes')}.`,
        );
      deadline.current = at;
    };
    const t = setInterval(look, 15_000),
      heard = (e) => {
        if (['clock', 'refresh'].includes(e.detail.kind)) look();
      };
    window.addEventListener('live', heard); // extra minutes and an early closing arrive at once
    return () => {
      clearInterval(t);
      window.removeEventListener('live', heard);
    };
  }, [paper.id, leave, toast]);
  useEffect(() => {
    // What the instructor gets to see. The student was told before starting (StartButton).
    const note = (kind, seconds) => {
      if (!done.current) post(`/attempts/${paper.id}/events`, { kind, seconds }).catch(() => {});
    };
    let gone = 0;
    const away = () => {
      if (document.hidden) {
        gone = Date.now();
        note('left');
      } else if (gone) {
        note('left', Math.round((Date.now() - gone) / 1000));
        gone = 0;
        if (!done.current) toast('You left the assessment page. Your instructor can see this.', true);
      }
    };
    const clip = (e) => {
      note(e.type);
      if (paper.guard) e.preventDefault();
    };
    const menu = (e) => {
      if (paper.guard) e.preventDefault();
    };
    const print = () => note('print');
    const screen = () => {
      const on = Boolean(document.fullscreenElement);
      setFull(on);
      if (!on) note('fullscreen');
    };
    document.addEventListener('copy', clip);
    document.addEventListener('paste', clip);
    document.addEventListener('contextmenu', menu);
    window.addEventListener('beforeprint', print);
    if (paper.guard) document.addEventListener('fullscreenchange', screen);
    const warn = (e) => {
      if (queue.current.size) e.preventDefault();
    };
    document.addEventListener('visibilitychange', away);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('copy', clip);
      document.removeEventListener('paste', clip);
      document.removeEventListener('contextmenu', menu);
      window.removeEventListener('beforeprint', print);
      document.removeEventListener('fullscreenchange', screen);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [paper.id, paper.guard, toast]);

  const gate = paper.guard && document.fullscreenEnabled && !full && !without;
  const q = one ? qs[0] : qs[at],
    n = one ? place : at,
    last = total - 1;
  useEffect(() => {
    let since = document.hidden ? 0 : Date.now();
    count.current = () => {
      if (since) spent.current[q.id] = (spent.current[q.id] ?? 0) + (Date.now() - since) / 1000;
      since = document.hidden ? 0 : Date.now();
    };
    const turn = () => count.current();
    document.addEventListener('visibilitychange', turn);
    return () => {
      count.current();
      document.removeEventListener('visibilitychange', turn);
    };
  }, [q.id]);
  /** On to the next question for good. The answer has to be saved first. */
  const next = async () => {
    setBare(false);
    setMoving(true);
    if (queue.current.size) await Promise.race([flush(), new Promise((r) => setTimeout(r, 5000))]);
    if (done.current) return;
    if (queue.current.size) {
      setMoving(false);
      return toast('Your answer is not saved yet. Check your connection, then go on.', true);
    }
    try {
      const r = await post(`/attempts/${paper.id}/next`, { from: place });
      setAnswers((all) => ({ ...startOf(r.questions), ...all }));
      setQs(r.questions);
      setPlace(r.place);
      scrollTo(0, 0);
    } catch (e) {
      if (e.status === 409) leave();
      else toast(e.message, true);
    }
    setMoving(false);
  };
  useEffect(() => {
    const key = (e) => {
      if (asking || gate || bare || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea')) return;
      const k = e.key.toLowerCase(),
        i = k.length === 1 ? 'abcdef'.indexOf(k) : -1,
        o = q.options[i]?.key;
      if (o !== undefined)
        change(q.id, q.kind === 'multi' ? { reply: toggled(answers[q.id].reply, o) } : { chosen: o });
      else if (one) return;
      else if (k === 'arrowright') setAt((x) => Math.min(last, x + 1));
      else if (k === 'arrowleft') setAt((x) => Math.max(0, x - 1));
      else if (k === 'm') change(q.id, { flagged: !answers[q.id].flagged });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [q, last, answers, asking, gate, bare, one, change]);

  const answered = Object.values(answers).filter(isAnswered).length;
  const flagged = Object.values(answers).filter((a) => a.flagged).length;
  const secs = Math.max(0, Math.ceil(left / 1000));
  const two = (n) => String(n).padStart(2, '0'),
    clock =
      secs < 3600
        ? `${Math.floor(secs / 60)}:${two(secs % 60)}`
        : `${Math.floor(secs / 3600)}:${two(Math.floor(secs / 60) % 60)}:${two(secs % 60)}`;

  return (
    <div className={`exam ${paper.guard ? 'guard' : ''}`}>
      <header className="exam-top">
        <div>
          <b>
            {paper.title}
            {paper.attempt_no > 1 && `, attempt ${paper.attempt_no}`}
          </b>
          <small className={saving === 'offline' ? 'fail' : ''} role="status">
            {saving === 'saved'
              ? 'All answers saved'
              : saving === 'saving'
                ? 'Saving…'
                : 'Offline. Your answers will be saved when you reconnect.'}
          </small>
        </div>
        <div className={`clock ${secs <= 60 ? 'low' : ''}`} role="timer" aria-label="Time left">
          {clock}
        </div>
        {paper.calculator && (
          <button className="btn calc-btn" aria-label="Calculator" aria-pressed={calc} onClick={() => setCalc(!calc)}>
            <CalcIcon size={18} aria-hidden="true" />
            <span>Calculator</span>
          </button>
        )}
        <button className="btn primary" onClick={() => setAsking(true)}>
          Submit
        </button>
      </header>
      {calc && !gate && <Calculator onClose={() => setCalc(false)} />}
      <span className="sr" role="alert">
        {secs === 60 ? 'One minute left' : ''}
      </span>
      {gate && (
        <div className="gate">
          <h1>This assessment runs in full screen</h1>
          <p>
            Your clock is already running and your answers are kept. Leaving full screen is noted for your instructor.
          </p>
          <button
            className="btn primary big"
            autoFocus
            onClick={() => document.documentElement.requestFullscreen().catch(() => setWithout(true))}
          >
            Go to full screen
          </button>
          <button
            className="link-btn"
            onClick={() => {
              setWithout(true);
              post(`/attempts/${paper.id}/events`, { kind: 'fullscreen' }).catch(() => {});
            }}
          >
            I cannot use full screen
          </button>
        </div>
      )}
      <div className="exam-body" hidden={gate}>
        <section className="question">
          <p className="muted">
            Question {n + 1} of {total} · {plural(q.marks, 'mark')}
            {paper.negative_pct > 0 && ` · a wrong answer costs ${paper.negative_pct}%`}
            {paper.partial && q.kind === 'multi' && ' · a part of the right options gives a part of the marks'}
          </p>
          <h1>
            <Rich text={q.text} />
          </h1>
          <AnswerInput q={q} a={answers[q.id]} onChange={(x) => change(q.id, x)} />
          <div className="exam-nav">
            {one ? (
              <>
                {n < last ? (
                  <button
                    className="btn primary"
                    disabled={moving}
                    onClick={() => (isAnswered(answers[q.id]) ? next() : setBare(true))}
                  >
                    {moving ? 'Saving…' : 'Save and go on'}
                  </button>
                ) : (
                  <button className="btn primary" onClick={() => setAsking(true)}>
                    Submit the paper
                  </button>
                )}
              </>
            ) : (
              <>
                <button className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>
                  Previous
                </button>
                <button className="btn" disabled={at === last} onClick={() => setAt(at + 1)}>
                  Next
                </button>
              </>
            )}
            <span className="grow" />
            {!one && (
              <button
                className="btn"
                aria-pressed={answers[q.id].flagged}
                onClick={() => change(q.id, { flagged: !answers[q.id].flagged })}
              >
                {answers[q.id].flagged ? 'Marked for review' : 'Mark for review'}
              </button>
            )}
            {q.kind !== 'number' && (
              <button
                className="btn"
                disabled={!isAnswered(answers[q.id])}
                onClick={() => change(q.id, { chosen: null, reply: null })}
              >
                Clear answer
              </button>
            )}
          </div>
          <p className="keys">
            {one
              ? 'You cannot come back to a question after you go on.'
              : `Keyboard: ${q.kind === 'number' ? '' : `A to ${LETTERS[q.options.length - 1]} to answer, `}← → to move, M to mark for review.`}
          </p>
        </section>
        {one ? (
          <aside className="omr one-way" aria-label="Where you are">
            <h2>
              Question {n + 1} of {total}
            </h2>
            <ol>
              {Array.from({ length: total }, (_, i) => (
                <li key={i} className={i < n ? 'past' : i === n ? 'now' : ''}>
                  <span className="sr">{i < n ? 'Finished: ' : i === n ? 'Open: ' : 'To come: '}</span>
                  {i + 1}
                </li>
              ))}
            </ol>
            <p>One question at a time, and no way back. A refresh keeps you on the same question.</p>
          </aside>
        ) : (
          <aside className="omr" aria-label="Answer sheet">
            <h2>Answer sheet</h2>
            <ol>
              {qs.map((x, i) => {
                const a = answers[x.id],
                  on = chosenOnes({ ...x, ...a });
                return (
                  <li key={x.id} className={i === at ? 'now' : ''}>
                    <button
                      className="no"
                      aria-label={`Go to question ${i + 1}, ${isAnswered(a) ? 'answered' : 'not answered'}${a.flagged ? ', marked for review' : ''}`}
                      onClick={() => setAt(i)}
                    >
                      {i + 1}
                    </button>
                    {x.kind === 'number' ? (
                      <button
                        tabIndex={-1}
                        aria-hidden="true"
                        className={`typed ${a.reply == null ? '' : 'on'}`}
                        onClick={() => setAt(i)}
                      >
                        {a.reply ?? 'number'}
                      </button>
                    ) : (
                      x.options.map((o, k) => (
                        <button
                          key={o.key}
                          tabIndex={-1}
                          aria-hidden="true"
                          className={`bubble ${x.kind === 'multi' ? 'box' : ''} ${on.includes(o.key) ? 'on' : ''}`}
                          onClick={() => {
                            setAt(i);
                            change(x.id, x.kind === 'multi' ? { reply: toggled(a.reply, o.key) } : { chosen: o.key });
                          }}
                        >
                          {LETTERS[k]}
                        </button>
                      ))
                    )}
                    <span className="flag" aria-hidden="true">
                      {a.flagged ? <Flag size={14} fill="currentColor" /> : ''}
                    </span>
                  </li>
                );
              })}
            </ol>
            <p>
              {answered} of {total} answered{flagged > 0 && `, ${flagged} to review`}
            </p>
          </aside>
        )}
      </div>
      {bare && (
        <Modal title="Go on without an answer?" onClose={() => setBare(false)}>
          <p>You cannot come back to this question.</p>
          <div className="form-foot">
            <button className="btn" onClick={() => setBare(false)}>
              Stay here
            </button>
            <button className="btn primary" disabled={moving} onClick={next}>
              Go on
            </button>
          </div>
        </Modal>
      )}
      {asking && (
        <Modal title="Submit your answers?" onClose={() => setAsking(false)}>
          <p>
            {one
              ? n < last
                ? `${plural(last - n, 'question')} would stay unseen.`
                : 'This was the last question.'
              : answered === total
                ? 'You answered every question.'
                : `${plural(total - answered, 'question')} still without an answer.`}
            {flagged > 0 && ` ${flagged} marked for review.`} You cannot change anything after submitting.
          </p>
          <div className="form-foot">
            <button className="btn" onClick={() => setAsking(false)}>
              Keep working
            </button>
            <button className="btn primary" disabled={handing} onClick={submit}>
              {handing ? 'Submitting…' : 'Submit answers'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
