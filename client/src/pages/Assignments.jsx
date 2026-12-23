import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, dateTime, forInput, num, plural, post, useLoad, when } from '../api.js';
import { SourceField, TopicField, aiBody, firstTopic, tooBig, LEVELS } from '../questions.jsx';
import { ConfirmButton, Empty, Field, Load, Mark, Modal, Stats, Title, useAction, useToast } from '../ui.jsx';
import { Meter } from '../charts.jsx';
import { useUser } from '../session.jsx';
import { CourseAndSections } from './Classes.jsx';

const late = (a) => new Date(a.due_at) < Date.now();
function StudentState({ a }) {
  if (a.marked_at) return <b>{num(a.marks)}/{a.max_marks}</b>;
  if (a.submitted_at) return <span className="muted">Handed in, not marked yet</span>;
  return late(a) ? <span className="fail">{a.allow_late ? 'Late' : 'Missed'}</span> : <Link className="btn small primary" to={`/assignments/${a.id}`}>Hand in</Link>;
}
export function AssignmentList({ course, adding, closeAdding }) {
  const staff = useUser().role !== 'student';
  const s = useLoad(`/assignments${course ? `?course=${course.id}` : ''}`);
  const [make, setMake] = useState(false);
  const [pick, setPick] = useState('');
  const go = useNavigate();
  const close = () => { setMake(false); closeAdding?.(); };
  return <><Load state={s} what="assignments">{(all) => {
    const codes = [...new Set(all.map((a) => a.code))], list = all.filter((a) => !pick || a.code === pick);
    const marked = all.filter((a) => a.marked_at), todo = all.filter((a) => !a.submitted_at && (!late(a) || a.allow_late)).length;
    const groups = staff ? [['To mark', list.filter((a) => a.unmarked)], ['Open', list.filter((a) => !a.unmarked && !late(a)).reverse()], ['Finished', list.filter((a) => !a.unmarked && late(a))]]
      : [['To hand in', list.filter((a) => !a.submitted_at && (!late(a) || a.allow_late)).reverse()], ['Handed in and past', list.filter((a) => a.submitted_at || (late(a) && !a.allow_late))]];
    return <>{!course && !staff && all.length > 0 && <Stats items={[[todo, 'to hand in'], [all.filter((a) => a.submitted_at && !a.marked_at).length, 'waiting for marks'], [marked.length ? `${Math.round(marked.reduce((n, a) => n + (100 * a.marks) / a.max_marks, 0) / marked.length)}%` : '–', 'average']]} />}
      {(codes.length > 1 || (course && staff)) && <div className="filters">{codes.length > 1 && <select aria-label="Course" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">All courses</option>{codes.map((c) => <option key={c}>{c}</option>)}</select>}{course && staff && <><span className="grow" /><button className="btn primary" onClick={() => setMake(true)}>New assignment</button></>}</div>}
      {!list.length && <Empty>{staff ? 'No assignments yet.' : 'No assignment has been set for you yet.'}</Empty>}
      {groups.map(([name, x]) => x.length > 0 && <section key={name}><h2>{name}</h2><ul className="list">{x.map((a) => <li key={a.id}><div><Link to={`/assignments/${a.id}`}>{a.title}</Link><small>{a.code} · {late(a) ? 'was due' : 'due'} {dateTime(a.due_at)} · {plural(a.max_marks, 'mark')}{a.batch && ` · ${a.batch}`}{a.topic && ` · ${a.topic}`}</small></div>
        <span className="right">{staff ? <span className="run"><span>{a.handed} of {a.expected} handed in{a.unmarked > 0 && <>, <b>{a.unmarked} to mark</b></>}{a.average != null && `, average ${a.average}%`}</span><Meter pct={a.expected ? (100 * a.handed) / a.expected : 0} label={`${a.handed} of ${a.expected} handed in`} /></span> : <StudentState a={a} />}</span></li>)}</ul></section>)}</>;
  }}</Load>{(make || adding) && <AssignmentForm course={course} onClose={close} onDone={(a) => { close(); if (a.made > 1) s.reload(); else go(`/assignments/${a.id}`); }} />}</>;
}
export function AssignmentsPage() {
  const staff = useUser().role !== 'student';
  const [params, setParams] = useSearchParams();
  return <><Title sub={staff ? 'Written work, handed in and marked here.' : 'Written work: hand it in here and read the feedback.'} actions={staff && <button className="btn primary" onClick={() => setParams({ add: 1 })}>New assignment</button>}>Assignments</Title><AssignmentList adding={staff && params.get('add')} closeAdding={() => setParams({}, { replace: true })} /></>;
}
function AssignmentForm({ a, course, onClose, onDone }) {
  const [who, setWho] = useState({ ids: [], ready: Boolean(a) });
  const [list, setList] = useState(() => (a?.questions ?? []).map((q) => ({ ...q, key: Math.random() })));
  const [ai, setAi] = useState(false);
  const [run, busy] = useAction();
  // The answers belong to these questions, so they stay as they are once somebody has handed in work.
  const fixed = Boolean(a?.students?.some((x) => x.id)), total = list.reduce((n, q) => n + (Number(q.marks) || 0), 0), edit = (key, x) => setList((l) => l.map((q) => (q.key === key ? { ...q, ...x } : q)));
  const add = (some) => setList((l) => [...l, ...some.map((q) => ({ ...q, key: Math.random() }))]);
  const save = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    const b = { title: f.title, body: f.body, due_at: new Date(f.due_at).toISOString(), allow_late: Boolean(f.allow_late), ...(!fixed && { questions: list.map((q) => ({ text: q.text, marks: Number(q.marks), guide: q.guide ?? '' })) }) };
    const r = await run(() => (a ? api(`/assignments/${a.id}`, { method: 'PATCH', body: b }) : post(`/courses/${f.course_id}/assignments`, { ...b, max_marks: Number(f.max_marks) || undefined, batch_ids: who.ids, topic_id: f.topic_id ? Number(f.topic_id) : null })), a ? 'Assignment changed' : (x) => (x.made > 1 ? `Set for ${x.made} sections, each with its own list of work` : 'Assignment set'));
    if (r) onDone(r);
  };
  const due = new Date(Date.now() + 7 * 864e5); due.setHours(23, 0, 0, 0);
  return <Modal wide title={a ? 'Change this assignment' : 'New assignment'} onClose={onClose}><form id="assignment" onSubmit={save}>{!a && <CourseAndSections course={course} topics onChange={setWho} />}
    <Field label="Title"><input name="title" required maxLength={150} defaultValue={a?.title} /></Field><Field label={list.length ? 'Instructions' : 'What to do'} hint={list.length ? 'You can leave this empty.' : ''}><textarea name="body" rows={list.length ? 3 : 6} maxLength={10000} defaultValue={a?.body} /></Field>
    <fieldset className="line-group tasks"><legend>Questions</legend>
      {fixed ? <p className="hint">{list.length ? 'Students have handed in work, so the questions can no longer change.' : 'Students have handed in work, so no questions can be added.'}</p> : <>
        {!list.length && <p className="hint">Add questions with their own marks, or set the whole task above.</p>}
        <ol>{list.map((q, i) => <li key={q.key}><textarea required rows={3} maxLength={3000} aria-label={`Question ${i + 1}`} value={q.text} autoFocus={q.fresh} onChange={(e) => edit(q.key, { text: e.target.value })} />
          <div className="task-row"><label>Marks <input type="number" min={0.5} max={100} step={0.5} required value={q.marks} onChange={(e) => edit(q.key, { marks: e.target.value })} /></label>
            <button type="button" className="link-btn" disabled={!i} onClick={() => setList((l) => { const n = [...l]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}>Move up</button><button type="button" className="link-btn" onClick={() => setList((l) => l.filter((x) => x.key !== q.key))}>Remove</button></div>
          <details open={Boolean(q.guide)}><summary>Marking guide, only for teachers</summary><textarea rows={3} maxLength={3000} aria-label={`Marking guide for question ${i + 1}`} value={q.guide ?? ''} placeholder="What a full answer contains" onChange={(e) => edit(q.key, { guide: e.target.value })} /></details></li>)}</ol>
        <div className="actions"><button type="button" className="btn small" onClick={() => add([{ text: '', marks: list.at(-1)?.marks ?? 5, guide: '', fresh: true }])}>{list.length ? 'Add another question' : 'Write a question'}</button><button type="button" className="btn small" disabled={!a && !who.course} onClick={() => setAi(true)}>Write with AI</button>{list.length > 0 && <b>{plural(list.length, 'question')}, {plural(total, 'mark')}</b>}</div></>}</fieldset>
    {!a && !list.length && <Field label="Marks"><input name="max_marks" type="number" min={1} max={100} required defaultValue={20} /></Field>}<Field label="Due"><input name="due_at" type="datetime-local" required defaultValue={forInput(a?.due_at ?? due)} /></Field>
    <label className="check"><input type="checkbox" name="allow_late" defaultChecked={a?.allow_late ?? true} />Accept late work. It is shown as late.</label>
    <div className="form-foot"><button className="btn primary" disabled={busy || !who.ready}>{a ? 'Save assignment' : 'Set assignment'}</button><button type="button" className="link-btn" onClick={onClose}>Cancel</button></div></form>{ai && <DraftTasks courseId={a?.course_id ?? who.course.id} course={who.course} known={list.map((q) => q.text)} onClose={() => setAi(false)} onDone={(some) => { add(some); setAi(false); }} />}</Modal>;
}
/** Written questions from the AI go into the form, where the teacher changes, removes or keeps them. */
function DraftTasks({ courseId, course, known, onClose, onDone }) {
  const s = useLoad(`/courses/${courseId}`, { live: false }), c = course ?? s.data;
  return <Modal wide title="Write questions with AI" onClose={onClose}>{c ? <DraftForm c={c} known={known} onClose={onClose} onDone={onDone} /> : <p className="loading">Loading…</p>}</Modal>;
}
function DraftForm({ c, known, onClose, onDone }) {
  const [topic, setTopic] = useState(firstTopic(c));
  const [v, setV] = useState({ difficulty: 'medium', count: 3, marks: 5 });
  const [source, setSource] = useState({ source: '' });
  const [run, busy] = useAction();
  const toast = useToast();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (tooBig(source)) return toast('Files can be at most 4 MB.', true);
    const r = await run(() => api(`/courses/${c.id}/assignments/draft`, { method: 'POST', body: aiBody({ ...v, ...topic, known: known.filter(Boolean).join('\n') }, source) }), (x) => `${plural(x.questions.length, 'question')} from ${x.generator}. Read them before you set the assignment.`);
    if (r) onDone(r.questions);
  };
  return <form onSubmit={send}><TopicField topics={c.topics} value={topic} onChange={setTopic} /><SourceField course={c} value={source} onChange={setSource} hint="Choose a manual or your notes to keep the questions inside what you taught." />
    <Field label="Difficulty"><select value={v.difficulty} onChange={set('difficulty')}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></Field>
    <Field label="How many"><input type="number" min={1} max={15} required value={v.count} onChange={set('count')} /></Field><Field label="Marks for each"><input type="number" min={1} max={50} required value={v.marks} onChange={set('marks')} /></Field>
    <p className="muted">They go into your form, where you can change or remove them. Each comes with a marking guide that students never see.</p>
    <div className="form-foot"><button className="btn primary" disabled={busy}>{busy ? 'Writing, up to a minute…' : 'Write the questions'}</button><button type="button" className="link-btn" onClick={onClose}>Cancel</button></div></form>;
}
export function AssignmentPage() {
  const { id } = useParams();
  const go = useNavigate();
  const staff = useUser().role !== 'student';
  const s = useLoad(`/assignments/${id}`, { progress: staff });
  const [edit, setEdit] = useState(false);
  return <Load state={s} what="this assignment">{(a) => <><Title back={['/assignments', 'Assignments']} sub={<><Link to={`/courses/${a.course_id}?tab=work`}>{a.code} {a.course}</Link>{a.batch && `, section ${a.batch}`}{a.topic && `, about ${a.topic}`}. {plural(a.max_marks, 'mark')}. {late(a) ? 'Was due' : 'Due'} {dateTime(a.due_at)}.{!a.allow_late && ' Late work is not accepted.'}</>}
      actions={staff && <><button className="btn" onClick={() => setEdit(true)}>Edit</button>{!a.students.some((x) => x.id) && <ConfirmButton className="btn danger-text" danger title="Delete this assignment?" text="Nobody has handed in work yet, so nothing is lost." yes="Delete assignment" onYes={async () => { await api(`/assignments/${id}`, { method: 'DELETE' }); go('/assignments'); }}>Delete</ConfirmButton>}</>}>{a.title}</Title>
    {a.body && <section><h2>What to do</h2><p className="work-text">{a.body}</p></section>}
    {staff && a.questions.length > 0 && <section><h2>Questions</h2><ol className="tasks-list">{a.questions.map((q, i) => <li key={i}><p className="work-text"><b>{q.text}</b> <span className="muted">{plural(q.marks, 'mark')}</span></p>{q.guide && <details><summary>Marking guide</summary><p className="work-text">{q.guide}</p></details>}</li>)}</ol></section>}
    {staff ? <Marking a={a} reload={s.reload} /> : <HandIn a={a} reload={s.reload} />}
    {edit && <AssignmentForm a={a} onClose={() => setEdit(false)} onDone={() => { setEdit(false); s.reload(); }} />}</>}</Load>;
}
/** What a student handed in. `children` draws something under each question, such as the marks field. */
const Work = ({ s, a, children }) => <>{a.questions.length > 0 && <ol className="tasks-list">{a.questions.map((q, i) => <li key={i}><p className="work-text"><b>{q.text}</b></p>{s.answers[i] ? <p className="work-text">{s.answers[i]}</p> : <p className="muted">No answer written.</p>}{children ? children(q, i) : s.points && <p><b>{num(s.points[i])}</b> of {plural(q.marks, 'mark')}</p>}</li>)}</ol>}{s.body && <p className="work-text">{s.body}</p>}{(s.link || s.file_name) && <p className="actions">{s.file_name && <a className="btn small" href={`/api/submissions/${s.id}/file`}>Download {s.file_name}</a>}{s.link && <a className="btn small" href={s.link} target="_blank" rel="noopener noreferrer nofollow">Open link</a>}</p>}</>;
function HandIn({ a, reload }) {
  const m = a.mine;
  const [open, setOpen] = useState(!m);
  const [run, busy] = useAction();
  const toast = useToast();
  const send = async (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    if (a.questions.length) f.set('answers', JSON.stringify(a.questions.map((_q, i) => { const x = f.get(`q${i}`); f.delete(`q${i}`); return x; })));
    if (!f.get('file')?.size) f.delete('file'); else if (f.get('file').size > 4 * 1024 * 1024) return toast('Files can be at most 4 MB.', true);
    if (await run(() => api(`/assignments/${a.id}/submit`, { method: 'POST', body: f }), 'Handed in')) { setOpen(false); reload(); }
  };
  if (m?.marked_at) return <><section><h2>Your marks</h2><p><b className="big-score">{num(m.marks)}<i>/{a.max_marks}</i></b></p>{m.feedback && <p className="work-text">{m.feedback}</p>}<p className="muted">Marked {dateTime(m.marked_at)}</p></section><section><h2>What you handed in</h2><Work s={m} a={a} /></section></>;
  if (!m && late(a) && !a.allow_late) return <div className="notice bad"><p>The due date has passed, and this assignment does not take late work. Talk to your instructor.</p></div>;
  return <>{m && <section><h2>Handed in {dateTime(m.submitted_at)}{m.late && ', late'}</h2><Work s={m} a={a} />{!open && <button className="btn" onClick={() => setOpen(true)}>Replace it</button>}</section>}
    {open && <section><h2>{m ? 'Replace your work' : 'Hand in your work'}</h2><form onSubmit={send}>{a.questions.length > 0 && <ol className="tasks-list">{a.questions.map((q, i) => <li key={i}><Field label={<span className="work-text">{q.text} <small>{plural(q.marks, 'mark')}</small></span>}><textarea name={`q${i}`} rows={5} maxLength={20000} defaultValue={m?.answers[i]} /></Field></li>)}</ol>}<Field label={a.questions.length ? 'Anything else for your instructor' : 'Your answer'}><textarea name="body" rows={a.questions.length ? 2 : 7} maxLength={20000} defaultValue={m?.body} /></Field><div className="split even"><Field label="File" hint="PDF, TXT or MD, up to 4 MB"><input type="file" name="file" accept=".pdf,.txt,.md" /></Field><Field label="Link" hint="For example to your code"><input type="url" name="link" placeholder="https://" defaultValue={m?.link ?? ''} /></Field></div>
      {m && <p className="muted">The new version replaces the old one completely, including its file.</p>}<button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Hand in'}</button> <span className="muted">{late(a) ? 'This will be shown as late.' : `Closes ${when(a.due_at)}. You can replace it until it is marked.`}</span></form></section>}</>;
}
function Marking({ a, reload }) {
  const [on, setOnly] = useState(null);
  const [sum, setSum] = useState(null);
  const setOn = (x) => { setOnly(x); setSum(null); };
  const [run, busy] = useAction();
  const handed = a.students.filter((x) => x.id), marked = handed.filter((x) => x.marked_at), queue = handed.filter((x) => !x.marked_at);
  const cur = a.students.find((x) => x.id && x.id === on);
  const save = async (e) => { e.preventDefault(); const f = e.target, points = a.questions.map((_q, i) => Number(f[`p${i}`].value)); if (await run(() => post(`/submissions/${cur.id}/mark`, { ...(points.length ? { points } : { marks: Number(f.marks.value) }), feedback: f.feedback.value }), `Marked. ${cur.name} can see it now.`)) { setOn(queue.find((x) => x.id !== cur.id)?.id ?? null); reload(); } };
  return <><Stats items={[[`${handed.length}/${a.students.length}`, 'handed in'], [queue.length, 'to mark', queue.length ? 'warn' : ''], [marked.length ? `${Math.round(marked.reduce((n, x) => n + (100 * x.marks) / a.max_marks, 0) / marked.length)}%` : '–', 'average'], [handed.filter((x) => x.late).length, 'late']]} />
    <section><div className="head-row"><h2>Students</h2>{queue.length > 0 && <button className="btn primary" onClick={() => setOn(queue[0].id)}>Start marking</button>}</div><div className="scroll"><table><thead><tr><th>Roll no.</th><th>Name</th><th>Handed in</th><th className="n">Marks</th><th /></tr></thead><tbody>{a.students.map((x) => <tr key={x.student_id}><td className="code">{x.roll_no}</td><td><Link to={`/courses/${a.course_id}/students/${x.student_id}`}>{x.name}</Link></td><td>{x.id ? <>{dateTime(x.submitted_at)}{x.late && <small className="fail">late</small>}</> : <span className="muted">{late(a) ? 'Missing' : 'Not yet'}</span>}</td><td className="n">{x.marked_at ? <><Mark pct={(100 * x.marks) / a.max_marks} /> <small>{num(x.marks)}/{a.max_marks}</small></> : '–'}</td><td className="n">{x.id && <button className="btn small" onClick={() => setOn(x.id)}>{x.marked_at ? 'See or change' : 'Mark'}</button>}</td></tr>)}</tbody></table></div></section>
    {cur && <Modal wide title={`${cur.name}, ${cur.roll_no}`} onClose={() => setOn(null)}><form key={cur.id} onSubmit={save} onInput={(e) => setSum(a.questions.reduce((n, _q, i) => n + (Number(e.currentTarget[`p${i}`]?.value) || 0), 0))}>
      <Work s={cur} a={a}>{a.questions.length > 0 && ((q, i) => <div className="give"><label>Marks <input name={`p${i}`} type="number" min={0} max={q.marks} step={0.5} required autoFocus={!i} defaultValue={cur.points?.[i] ?? (cur.answers[i] ? '' : 0)} /> of {num(q.marks)}</label>{q.guide && <details><summary>Marking guide</summary><p className="work-text">{q.guide}</p></details>}</div>)}</Work>
      {a.questions.length ? <p className="sum">Together <b>{num(sum ?? cur.marks ?? 0)}</b> of {a.max_marks}</p> : <Field label={`Marks of ${a.max_marks}`}><input name="marks" type="number" min={0} max={a.max_marks} step={0.5} required autoFocus defaultValue={cur.marks ?? ''} /></Field>}<Field label="Feedback" hint="The student sees it at once."><textarea name="feedback" rows={5} maxLength={4000} defaultValue={cur.feedback ?? ''} /></Field><div className="form-foot"><button className="btn primary" disabled={busy}>{queue.some((x) => x.id !== cur.id) ? 'Save and next' : 'Save'}</button><button type="button" className="link-btn" onClick={() => setOn(null)}>Close</button></div></form></Modal>}</>;
}
