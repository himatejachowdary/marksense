import { useState } from 'react';
import { LETTERS, api, plural, post, useDebounced, useLoad } from '../api.js';
import Import from './Import.jsx';
import { ConfirmButton, Empty, Field, Load, Modal, useAction } from '../ui.jsx';

const LEVELS = ['easy', 'medium', 'hard'];
const BLANK = { topic: '', difficulty: '', status: '', pool: '', search: '' };

export default function Questions({ course }) {
  const [f, setF] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [importing, setImporting] = useState(false);
  const search = useDebounced(f.search);
  const s = useLoad(`/courses/${course.id}/questions?${new URLSearchParams({ ...f, search })}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const close = () => { setEditing(null); setGenerating(false); s.reload(); };
  return <><div className="filters">
      <input type="search" placeholder="Search questions" aria-label="Search questions" value={f.search} onChange={set('search')} />
      <select aria-label="Topic" value={f.topic} onChange={set('topic')}><option value="">All topics</option>{course.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <select aria-label="Difficulty" value={f.difficulty} onChange={set('difficulty')}><option value="">Any difficulty</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select>
      <select aria-label="Status" value={f.status} onChange={set('status')}><option value="">Any status</option><option value="pending">Waiting for review</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select>
      <select aria-label="Used for" value={f.pool} onChange={set('pool')}><option value="">Tests and practice</option><option value="exam">Tests</option><option value="practice">Practice</option></select>
      <span className="grow" /><a className="btn" href={`/api/courses/${course.id}/questions.csv`}>Export</a><button className="btn" disabled={!course.topics.length} onClick={() => setImporting(true)}>Import</button><button className="btn" disabled={!course.topics.length} onClick={() => setEditing({})}>Write a question</button><button className="btn primary" disabled={!course.topics.length} onClick={() => setGenerating(true)}>Generate with AI</button></div>
    <Reported course={course} />
    <Load state={s} what="questions">{(d) => <>
      {d.questions.length ? <ul className="qbank">{d.questions.map((q) => <Question key={q.id} q={q} onEdit={() => setEditing(q)} reload={s.reload} />)}</ul> : <Empty>{Object.values(f).some(Boolean) ? 'No question matches these filters.' : 'No questions yet. Write one, or let AI draft some from your materials.'}</Empty>}
      {generating && <Generate course={course} ai={d.ai} onClose={() => setGenerating(false)} onDone={() => { setF({ ...BLANK, status: 'pending' }); close(); }} />}</>}</Load>
    {editing && <Editor course={course} q={editing} onClose={() => setEditing(null)} onDone={close} />}
    {importing && <Import title="Import questions" path={`/courses/${course.id}/questions/import`} word="question" columns="topic, question, a, b, c, d, answer, explanation, difficulty, use" sample={`topic,question,a,b,c,d,answer,explanation,difficulty,use\n${course.topics[0].name},"What does this course code stand for?",First option,Second option,Third option,Fourth option,B,Why B is right,easy,test`} onClose={() => setImporting(false)} onDone={() => { setImporting(false); s.reload(); }} />}</>;
}
function Reported({ course }) {
  const s = useLoad(`/courses/${course.id}/question-reports`);
  const [run, busy] = useAction();
  if (!s.data?.length) return null;
  return <section className="reported"><h2>Reported by students</h2><ul className="list">{s.data.map((r) => <li key={r.id}><div className="grow"><b>{r.text}</b><small>Marked right: {r.options[r.correct]}</small><p>{r.name}: “{r.note}”</p></div><button className="btn small" disabled={busy} onClick={() => run(() => post(`/question-reports/${r.id}/resolve`), 'Marked as dealt with').then(s.reload)}>Dealt with</button></li>)}</ul></section>;
}

function Question({ q, onEdit, reload }) {
  const [run, busy] = useAction();
  const review = (decision) => run(() => post(`/questions/${q.id}/review`, { decision }), decision === 'approved' ? 'Approved. It can be used now.' : 'Rejected').then(reload);
  return <li className={q.status}>
    <div className="qmeta"><span className={`tag ${q.status}`}>{{ pending: 'Waiting for review', approved: 'Approved', rejected: 'Rejected' }[q.status]}</span><span>{q.topic}</span><span>{q.difficulty}</span><span>{q.pool === 'practice' ? 'Practice' : 'Tests'}</span>{q.source === 'ai' && <span>Drafted by {q.generator}</span>}</div>
    <p className="q"><b>{q.text}</b></p>
    <ol className="opts">{q.options.map((o, i) => <li key={i} className={i === q.correct ? 'right' : ''}><span className={`bubble ${i === q.correct ? 'on' : ''}`}>{LETTERS[i]}</span>{o}{i === q.correct && <span className="sr"> (correct)</span>}</li>)}</ol>
    {q.explanation && <p className="explain">{q.explanation}</p>}
    {q.source_quote && <p className={`source ${q.quote_verified ? '' : 'unsure'}`}>{q.quote_verified ? <>Found in {q.material ? `“${q.material}”` : 'the material'}: </> : <b>Check this one. The quoted source is not in the material: </b>}<q>{q.source_quote}</q></p>}
    <div className="actions">
      {q.status !== 'approved' && <button className="btn primary small" disabled={busy} onClick={() => review('approved')}>Approve</button>}
      {!q.frozen && <button className="btn small" onClick={onEdit}>Edit</button>}
      {q.status === 'pending' && <button className="btn small danger-text" disabled={busy} onClick={() => review('rejected')}>Reject</button>}
      {!q.used_in && q.status !== 'pending' && <ConfirmButton className="btn small danger-text" danger title="Delete this question?" text="This cannot be undone." yes="Delete question" onYes={async () => { await api(`/questions/${q.id}`, { method: 'DELETE' }); reload(); }}>Delete</ConfirmButton>}
      {q.frozen && <small className="muted">In a published test, so it can no longer change</small>}</div></li>;
}

function Editor({ course, q, onClose, onDone }) {
  const [v, setV] = useState({ topic_id: q.topic_id ?? course.topics[0].id, text: q.text ?? '', options: q.options ?? ['', '', '', ''], correct: q.correct ?? 0, explanation: q.explanation ?? '', difficulty: q.difficulty ?? 'medium', pool: q.pool ?? 'exam' });
  const [run, busy] = useAction();
  const set = (k, n) => (e) => setV({ ...v, [k]: n ? Number(e.target.value) : e.target.value });
  const save = async (approve) => {
    const ok = await run(async () => {
      await api(q.id ? `/questions/${q.id}` : `/courses/${course.id}/questions`, { method: q.id ? 'PATCH' : 'POST', body: v });
      if (approve) await post(`/questions/${q.id}/review`, { decision: 'approved' });
    }, approve ? 'Saved and approved' : 'Question saved');
    if (ok) onDone();
  };
  return <Modal wide title={q.id ? 'Edit question' : 'Write a question'} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); save(e.nativeEvent.submitter?.value === 'approve'); }}>
    <Field label="Question"><textarea rows={3} required value={v.text} onChange={set('text')} /></Field>
    <fieldset><legend className="label">Options. Mark the right one.</legend>{v.options.map((o, i) => <div className="opt-edit" key={i}><button type="button" className={`bubble ${v.correct === i ? 'on' : ''}`} aria-pressed={v.correct === i} aria-label={`Option ${LETTERS[i]} is the right answer`} onClick={() => setV({ ...v, correct: i })}>{LETTERS[i]}</button><input required aria-label={`Option ${LETTERS[i]}`} value={o} onChange={(e) => setV({ ...v, options: v.options.map((x, n) => (n === i ? e.target.value : x)) })} /></div>)}</fieldset>
    <Field label="Explanation" hint="Students see this after results are released."><textarea rows={2} value={v.explanation} onChange={set('explanation')} /></Field>
    <div className="row"><Field label="Topic"><select value={v.topic_id} onChange={set('topic_id', true)}>{course.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
      <Field label="Difficulty"><select value={v.difficulty} onChange={set('difficulty')}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></Field>
      <Field label="Use for"><select value={v.pool} onChange={set('pool')}><option value="exam">Tests</option><option value="practice">Practice</option></select></Field></div>
    <div className="form-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button>{q.status === 'pending' && <button className="btn" disabled={busy} value="save">Save only</button>}<button className="btn primary" disabled={busy} value={q.status === 'pending' ? 'approve' : 'save'}>{q.status === 'pending' ? 'Save and approve' : 'Save question'}</button></div></form></Modal>;
}

function Generate({ course, ai, onClose, onDone }) {
  const [v, setV] = useState({ topic_id: course.topics[0].id, difficulty: 'medium', count: 5, material_id: '', pool: 'exam' });
  const [run, busy] = useAction();
  const usable = course.materials.filter((m) => m.kind !== 'link' && m.text_length > 200);
  const submit = async (e) => {
    e.preventDefault();
    const r = await run(() => post(`/courses/${course.id}/questions/generate`, { ...v, material_id: v.material_id ? Number(v.material_id) : null }), (x) => `${plural(x.created, 'draft')} from ${x.generator}, ready for your review`);
    if (r) onDone();
  };
  return <Modal title="Generate questions" onClose={onClose}><form onSubmit={submit}>
    <Field label="Topic"><select value={v.topic_id} onChange={(e) => setV({ ...v, topic_id: Number(e.target.value), material_id: '' })}>{course.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
    <Field label="Base them on" hint={v.material_id ? 'Every draft quotes the sentence it rests on, and we check that the sentence exists.' : 'Without a material, drafts come from the general knowledge of the model.'}><select value={v.material_id} onChange={(e) => setV({ ...v, material_id: e.target.value })}><option value="">Only the topic name</option>{usable.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></Field>
    <div className="row"><Field label="Difficulty"><select value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value })}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></Field>
      <Field label="How many"><input type="number" min={1} max={10} required value={v.count} onChange={(e) => setV({ ...v, count: Number(e.target.value) })} /></Field>
      <Field label="Use for"><select value={v.pool} onChange={(e) => setV({ ...v, pool: e.target.value })}><option value="exam">Tests</option><option value="practice">Practice</option></select></Field></div>
    <p className="muted">{ai.ready ? `Model: ${ai.label}. ` : 'No AI service is connected, so simple drafts will be built from definitions in your notes. '}Nothing reaches students until you approve it.</p>
    <div className="form-foot"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Writing drafts, up to a minute…' : 'Generate drafts'}</button></div></form></Modal>;
}
