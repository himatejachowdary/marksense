import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Flag } from 'lucide-react';
import { LETTERS, api, device, plural, post } from '../api.js';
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
    } catch (error) { setState({ data: null, error }); }
  }, [id, go]);
  useEffect(() => { load(); }, [load]);
  return <Load state={{ ...state, reload: load }} what="the assessment">{(d) => <Paper key={d.id} paper={d} />}</Load>;
}

function Paper({ paper }) {
  const go = useNavigate();
  const toast = useToast();
  const [answers, setAnswers] = useState(() => Object.fromEntries(paper.questions.map((q) => [q.id, { chosen: q.chosen, flagged: q.flagged }])));
  const [at, setAt] = useState(0);
  const [left, setLeft] = useState(() => new Date(paper.deadline_at) - Date.now() - paper.offset);
  const [saving, setSaving] = useState('saved'); // saved | saving | offline
  const [asking, setAsking] = useState(false);
  const [handing, setHanding] = useState(false);
  const [full, setFull] = useState(Boolean(document.fullscreenElement));
  const [without, setWithout] = useState(false);
  const queue = useRef(new Map());   // question id -> newest unsaved answer
  const worker = useRef(null);
  const done = useRef(false);
  const deadline = useRef(new Date(paper.deadline_at).getTime());

  const leave = useCallback(() => { done.current = true; go(`/results/${paper.id}`, { replace: true }); }, [go, paper.id]);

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
          if (e.status === 409) { toast(e.message, true); leave(); break; }
          if (e.status === 401) break;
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

  const change = useCallback((qid, patch) => {
    setAnswers((all) => {
      const value = { ...all[qid], ...patch };
      queue.current.set(qid, value);
      return { ...all, [qid]: value };
    });
    setTimeout(flush, 0);
  }, [flush]);

  const submit = useCallback(async () => {
    if (done.current) return;
    setHanding(true);
    // Give unsaved answers a moment, but never wait for ever on a dead connection.
    if (queue.current.size) await Promise.race([flush(), new Promise((r) => setTimeout(r, 4000))]);
    if (done.current) return;
    if (queue.current.size && deadline.current - Date.now() - paper.offset > 0) {
      setHanding(false); setAsking(false);
      return toast('Some answers are not saved yet. Check your connection, then submit again.', true);
    }
    try { await post(`/attempts/${paper.id}/submit`); leave(); }
    catch (e) { if (e.status === 409) leave(); else { setHanding(false); toast(e.message, true); } }
  }, [flush, leave, paper, toast]);

  useEffect(() => {
    const t = setInterval(() => {
      const ms = deadline.current - Date.now() - paper.offset;
      setLeft(ms);
      if (ms <= 0) { clearInterval(t); submit(); }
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
      if (at > deadline.current) toast(`Your instructor gave you ${plural(Math.round((at - deadline.current) / 60_000), 'more minute', 'more minutes')}.`);
      deadline.current = at;
    };
    const t = setInterval(look, 15_000), heard = (e) => { if (['clock', 'refresh'].includes(e.detail.kind)) look(); };
    window.addEventListener('live', heard); // extra minutes and an early closing arrive at once
    return () => { clearInterval(t); window.removeEventListener('live', heard); };
  }, [paper.id, leave, toast]);
  useEffect(() => {
    // What the instructor gets to see. The student was told before starting (StartButton).
    const note = (kind, seconds) => { if (!done.current) post(`/attempts/${paper.id}/events`, { kind, seconds }).catch(() => {}); };
    let gone = 0;
    const away = () => {
      if (document.hidden) { gone = Date.now(); note('left'); }
      else if (gone) { note('left', Math.round((Date.now() - gone) / 1000)); gone = 0; if (!done.current) toast('You left the assessment page. Your instructor can see this.', true); }
    };
    const clip = (e) => { note(e.type); if (paper.guard) e.preventDefault(); };
    const menu = (e) => { if (paper.guard) e.preventDefault(); };
    const print = () => note('print');
    const screen = () => { const on = Boolean(document.fullscreenElement); setFull(on); if (!on) note('fullscreen'); };
    document.addEventListener('copy', clip); document.addEventListener('paste', clip); document.addEventListener('contextmenu', menu); window.addEventListener('beforeprint', print);
    if (paper.guard) document.addEventListener('fullscreenchange', screen);
    const warn = (e) => { if (queue.current.size) e.preventDefault(); };
    document.addEventListener('visibilitychange', away); window.addEventListener('beforeunload', warn);
    return () => { document.removeEventListener('visibilitychange', away); window.removeEventListener('beforeunload', warn);
      document.removeEventListener('copy', clip); document.removeEventListener('paste', clip); document.removeEventListener('contextmenu', menu); window.removeEventListener('beforeprint', print); document.removeEventListener('fullscreenchange', screen); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, [paper.id, paper.guard, toast]);

  const gate = paper.guard && document.fullscreenEnabled && !full && !without;
  const q = paper.questions[at];
  const last = paper.questions.length - 1;
  useEffect(() => {
    const key = (e) => {
      if (asking || gate || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const i = 'abcd'.indexOf(k);
      if (i >= 0) change(q.id, { chosen: q.options[i].key });
      else if (k === 'arrowright') setAt((n) => Math.min(last, n + 1));
      else if (k === 'arrowleft') setAt((n) => Math.max(0, n - 1));
      else if (k === 'm') change(q.id, { flagged: !answers[q.id].flagged });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [q, last, answers, asking, gate, change]);

  const answered = Object.values(answers).filter((a) => a.chosen != null).length;
  const flagged = Object.values(answers).filter((a) => a.flagged).length;
  const secs = Math.max(0, Math.ceil(left / 1000));
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return <div className={`exam ${paper.guard ? 'guard' : ''}`}>
    <header className="exam-top"><div><b>{paper.title}{paper.attempt_no > 1 && `, attempt ${paper.attempt_no}`}</b><small className={saving === 'offline' ? 'fail' : ''} role="status">{saving === 'saved' ? 'All answers saved' : saving === 'saving' ? 'Saving…' : 'Offline. Your answers will be saved when you reconnect.'}</small></div>
      <div className={`clock ${secs <= 60 ? 'low' : ''}`} role="timer" aria-label="Time left">{clock}</div>
      <button className="btn primary" onClick={() => setAsking(true)}>Submit</button></header>
    <span className="sr" role="alert">{secs === 60 ? 'One minute left' : ''}</span>
    {gate && <div className="gate"><h1>This assessment runs in full screen</h1><p>Your clock is already running and your answers are kept. Leaving full screen is noted for your instructor.</p><button className="btn primary big" autoFocus onClick={() => document.documentElement.requestFullscreen().catch(() => setWithout(true))}>Go to full screen</button><button className="link-btn" onClick={() => { setWithout(true); post(`/attempts/${paper.id}/events`, { kind: 'fullscreen' }).catch(() => {}); }}>I cannot use full screen</button></div>}
    <div className="exam-body" hidden={gate}>
      <section className="question">
        <p className="muted">Question {at + 1} of {paper.questions.length} · {plural(q.marks, 'mark')}{paper.negative_pct > 0 && ` · a wrong answer costs ${paper.negative_pct}%`}</p>
        <h1>{q.text}</h1>
        <div className="options" role="radiogroup" aria-label="Options">{q.options.map((o, i) => {
          const on = answers[q.id].chosen === o.key;
          return <button key={o.key} role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => change(q.id, { chosen: o.key })}><span className={`bubble ${on ? 'on' : ''}`}>{LETTERS[i]}</span><span>{o.text}</span></button>;
        })}</div>
        <div className="exam-nav">
          <button className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</button>
          <button className="btn" disabled={at === last} onClick={() => setAt(at + 1)}>Next</button>
          <span className="grow" />
          <button className="btn" aria-pressed={answers[q.id].flagged} onClick={() => change(q.id, { flagged: !answers[q.id].flagged })}>{answers[q.id].flagged ? 'Marked for review' : 'Mark for review'}</button>
          <button className="btn" disabled={answers[q.id].chosen == null} onClick={() => change(q.id, { chosen: null })}>Clear answer</button>
        </div>
        <p className="keys">Keyboard: A to D to answer, ← → to move, M to mark for review.</p>
      </section>
      <aside className="omr" aria-label="Answer sheet"><h2>Answer sheet</h2>
        <ol>{paper.questions.map((x, n) => <li key={x.id} className={n === at ? 'now' : ''}>
          <button className="no" aria-label={`Go to question ${n + 1}${answers[x.id].flagged ? ', marked for review' : ''}`} onClick={() => setAt(n)}>{n + 1}</button>
          {x.options.map((o, i) => <button key={o.key} tabIndex={-1} aria-hidden="true" className={`bubble ${answers[x.id].chosen === o.key ? 'on' : ''}`} onClick={() => { setAt(n); change(x.id, { chosen: o.key }); }}>{LETTERS[i]}</button>)}
          <span className="flag" aria-hidden="true">{answers[x.id].flagged ? <Flag size={14} fill="currentColor" /> : ''}</span></li>)}</ol>
        <p>{answered} of {paper.questions.length} answered{flagged > 0 && `, ${flagged} to review`}</p></aside>
    </div>
    {asking && <Modal title="Submit your answers?" onClose={() => setAsking(false)}>
      <p>{answered === paper.questions.length ? 'You answered every question.' : `${plural(paper.questions.length - answered, 'question')} still without an answer.`}{flagged > 0 && ` ${flagged} marked for review.`} You cannot change anything after submitting.</p>
      <div className="form-foot"><button className="btn" onClick={() => setAsking(false)}>Keep working</button><button className="btn primary" disabled={handing} onClick={submit}>{handing ? 'Submitting…' : 'Submit answers'}</button></div></Modal>}
  </div>;
}
