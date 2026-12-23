import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, plural, post, useLoad } from '../api.js';
import { SectionPicker, useSections } from '../sections.jsx';
import { ConfirmButton, Empty, Field, Load, Title, useAction } from '../ui.jsx';
import { GenerateQuestions, PasteQuestions, QuestionEditor } from '../questions.jsx';
import { LETTERS } from '../api.js';

const local = (d) => { const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

export function AssessmentEditor() {
  const { id, courseId } = useParams();
  const existing = useLoad(id ? `/assessments/${id}` : `/courses/${courseId}`, { live: false });
  return <Load state={existing} what="this test">{(d) => id && d.status !== 'draft'
    ? <Empty action={<Link className="btn" to={`/assessments/${id}`}>See the test</Link>}>This test is published, so it can no longer be edited.</Empty>
    : <WithBank courseId={id ? d.course_id : d.id} a={id ? d : null} />}</Load>;
}
function WithBank({ courseId, a }) {
  const bank = useLoad(`/courses/${courseId}/questions?status=approved&pool=exam`), course = useLoad(`/courses/${courseId}`);
  return <Load state={course} what="this course">{(c) => <Load state={bank} what="the question bank">{(d) => <EditorForm courseId={courseId} course={c} a={a} bank={d.questions} ai={d.ai} reload={() => { bank.reload(); course.reload(); }} />}</Load>}</Load>;
}
function EditorForm({ courseId, course, a, bank, ai, reload }) {
  const [open, setOpen] = useState(null); // 'write', 'paste' or 'ai'
  const forWhom = useSections(course, a?.batches.length ? a.batches.map((b) => b.id) : undefined);
  const go = useNavigate();
  const [run, busy] = useAction();
  const [v, setV] = useState(() => ({ title: a?.title ?? '', instructions: a?.instructions ?? '', duration_min: a?.duration_min ?? 20, pass_pct: a?.pass_pct ?? 40, negative_pct: a?.negative_pct ?? 0, shuffle: a?.shuffle ?? true, release_mode: a?.release_mode ?? 'manual', max_attempts: a?.max_attempts ?? 1, guard: a?.guard ?? false, opens_at: local(a?.opens_at ?? Date.now()), closes_at: local(a?.closes_at ?? Date.now() + 7 * 864e5) }));
  const [picked, setPicked] = useState(() => new Map(a?.questions.map((q) => [q.id, q.marks]) ?? []));
  const [f, setF] = useState({ topic: '', difficulty: '', search: '' });
  const [many, setMany] = useState(10);
  const [show, setShow] = useState(null);
  const set = (k, n) => (e) => setV({ ...v, [k]: n ? Number(e.target.value) : e.target.value });
  const topics = [...new Set(bank.map((q) => q.topic))];
  const shown = bank.filter((q) => (!f.topic || q.topic === f.topic) && (!f.difficulty || q.difficulty === f.difficulty) && q.text.toLowerCase().includes(f.search.toLowerCase()));
  const change = (fn) => setPicked((p) => { const n = new Map(p); fn(n); return n; });
  // A question made on this page belongs to this test, so it is chosen at once.
  const parts = { course, forTest: true, onClose: () => setOpen(null), onSaved: (x) => { const list = [x].flat().filter((q) => q.approved); if (list.length) change((n) => { for (const q of list) n.set(q.id, q.difficulty === 'hard' ? 2 : 1); }); reload(); } };
  const total = [...picked.values()].reduce((s, m) => s + m, 0);
  const balance = topics.map((t) => [t, bank.filter((q) => q.topic === t && picked.has(q.id)).length]).filter((x) => x[1]);
  const save = async (publish) => {
    const body = { ...v, batch_ids: forWhom.ids, opens_at: new Date(v.opens_at).toISOString(), closes_at: new Date(v.closes_at).toISOString(), questions: [...picked].map(([qid, marks]) => ({ id: qid, marks })) };
    let savedId = a?.id;
    const ok = await run(async () => {
      if (a) await api(`/assessments/${a.id}`, { method: 'PUT', body }); else savedId = (await post(`/courses/${courseId}/assessments`, body)).id;
      if (publish) {
        try { await post(`/assessments/${savedId}/publish`); }
        catch (e) { if (!a) go(`/assessments/${savedId}/edit`, { replace: true }); throw e; }
      }
    }, publish ? 'Published' : 'Draft saved');
    if (ok) go(publish ? `/assessments/${savedId}` : `/courses/${courseId}?tab=assessments`);
  };
  return <><form onSubmit={(e) => { e.preventDefault(); save(e.nativeEvent.submitter?.value === 'publish'); }}>
    <Title back={[`/courses/${courseId}?tab=assessments`, 'Tests']} actions={a && <ConfirmButton className="btn danger-text" danger title="Delete this draft?" text="The questions stay in the bank." yes="Delete draft" onYes={async () => { await api(`/assessments/${a.id}`, { method: 'DELETE' }); go(`/courses/${courseId}?tab=assessments`); }}>Delete draft</ConfirmButton>}>{a ? 'Edit test' : `New test in ${course.title}`}</Title>
    <div className="split editor"><section><h2>Questions</h2>
      <div className="add-questions"><button type="button" className="btn primary" onClick={() => setOpen('write')}>Write a question</button><button type="button" className="btn" onClick={() => setOpen('paste')}>Paste a question paper</button><button type="button" className="btn" onClick={() => setOpen('ai')}>Write with AI</button></div>
      {bank.length > 0 && <><h3>From the question bank</h3><div className="auto-pick"><label className="filter"><span>Pick for me</span><input type="number" min={1} max={Math.min(100, bank.length)} value={Math.min(many, bank.length)} onChange={(e) => setMany(e.target.value)} aria-label="How many questions" /></label><button type="button" className="btn" disabled={!(many > 0) || !bank.length} onClick={() => setPicked(new Map(pickBalanced(bank, Math.min(100, Number(many))).map((q) => [q.id, q.difficulty === 'hard' ? 2 : 1])))}>Choose questions</button><small className="muted">Spreads them over all topics and prefers questions you have not used. Replaces the current choice.</small></div>
      <div className="filters"><input type="search" placeholder="Search approved questions" aria-label="Search approved questions" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} /><select aria-label="Topic" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}><option value="">All topics</option>{topics.map((t) => <option key={t}>{t}</option>)}</select><select aria-label="Difficulty" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option value="">Any difficulty</option><option>easy</option><option>medium</option><option>hard</option></select></div></>}
      {shown.length ? <ul className="picker">{shown.map((q) => <li key={q.id} className={picked.has(q.id) ? 'on' : ''}><label><input type="checkbox" checked={picked.has(q.id)} onChange={(e) => change((n) => (e.target.checked ? n.set(q.id, q.difficulty === 'hard' ? 2 : 1) : n.delete(q.id)))} /><span>{q.text}<small>{q.topic} · {q.difficulty}{q.used_in > 0 && ` · used in ${plural(q.used_in, 'test')}`}</small></span></label><button type="button" className="link-btn" aria-expanded={show === q.id} onClick={() => setShow(show === q.id ? null : q.id)}>{show === q.id ? 'Hide' : 'Options'}</button>{picked.has(q.id) && <label className="marks">Marks <input type="number" min={1} max={20} required value={picked.get(q.id) || ''} onChange={(e) => change((n) => n.set(q.id, Number(e.target.value)))} /></label>}{show === q.id && <ol className="opts">{q.options.map((o, i) => <li key={i} className={i === q.correct ? 'right' : ''}><span className={`bubble ${i === q.correct ? 'on' : ''}`}>{LETTERS[i]}</span>{o}{i === q.correct && <span className="sr"> (correct)</span>}</li>)}</ol>}</li>)}</ul> : <Empty>{bank.length ? 'No approved question matches.' : 'This course has no questions yet. Write the first one here, paste a paper you already have, or let AI draft some. Each one also stays in the question bank for later tests.'}</Empty>}</section>
      <aside className="settings"><h2>Settings</h2>
        <SectionPicker s={forWhom} />
        <Field label="Title"><input required maxLength={200} value={v.title} onChange={set('title')} /></Field>
        <div className="row"><Field label="Minutes"><input type="number" min={1} max={300} required value={v.duration_min} onChange={set('duration_min', true)} /></Field><Field label="Pass mark, %"><input type="number" min={1} max={100} required value={v.pass_pct} onChange={set('pass_pct', true)} /></Field></div>
        <Field label="Opens"><input type="datetime-local" required value={v.opens_at} onChange={set('opens_at')} /></Field><Field label="Closes"><input type="datetime-local" required value={v.closes_at} onChange={set('closes_at')} /></Field>
        <Field label="Wrong answers"><select value={v.negative_pct} onChange={set('negative_pct', true)}><option value={0}>No deduction</option><option value={25}>Lose a quarter of the marks</option><option value={33}>Lose a third of the marks</option></select></Field>
        <Field label="Results and correct answers"><select value={v.release_mode} onChange={set('release_mode')}><option value="manual">I release them after closing</option><option value="on_close">Release as soon as the test closes</option></select></Field>
        <Field label="Attempts for each student" hint={v.max_attempts > 1 ? 'The best attempt counts.' : ''}><select value={v.max_attempts} onChange={set('max_attempts', true)}><option value={1}>One</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>Up to {n}</option>)}</select></Field>
        <label className="check"><input type="checkbox" checked={v.guard} onChange={(e) => setV({ ...v, guard: e.target.checked })} />Exam mode: full screen, no copying or right click</label>
        <label className="check"><input type="checkbox" checked={v.shuffle} onChange={(e) => setV({ ...v, shuffle: e.target.checked })} />Different question order for each student</label>
        <Field label="Instructions for students"><textarea rows={3} value={v.instructions} onChange={set('instructions')} /></Field>
        <div className="tally"><b>{plural(picked.size, 'question')}, {plural(total, 'mark')}</b>{balance.map(([t, n]) => <small key={t}>{t}: {n}</small>)}</div>
        <div className="form-foot"><button className="btn" disabled={busy || !forWhom.ready} value="save">Save draft</button><button className="btn primary" disabled={busy || !picked.size || !forWhom.ready} value="publish">Publish</button></div><p className="hint">After publishing, the questions and settings are fixed. You can still allow more attempts.</p></aside></div></form>
    {open === 'write' && <QuestionEditor {...parts} />}{open === 'paste' && <PasteQuestions {...parts} />}{open === 'ai' && <GenerateQuestions {...parts} ai={ai} />}</>;
}

/** Picks n questions: topics take turns, least used first, and difficulties are mixed. */
export function pickBalanced(bank, n) {
  const want = ['medium', 'easy', 'hard'];
  const piles = Object.values(Object.groupBy(bank, (q) => q.topic)).map((list) => list.map((q) => ({ q, r: Math.random() })).sort((a, b) => a.q.used_in - b.q.used_in || a.r - b.r).map((x) => x.q));
  const out = [];
  for (let round = 0; out.length < n && piles.some((p) => p.length); round++) for (const pile of piles) {
    if (out.length === n || !pile.length) continue;
    const least = pile[0].used_in;
    const i = Math.max(0, pile.findIndex((q) => q.used_in === least && q.difficulty === want[round % 3]));
    out.push(...pile.splice(i, 1));
  }
  return out;
}
