import { useId, useState } from 'react';
import { LETTERS, api, plural, post } from './api.js';
import { Field, Modal, useAction, useToast } from './ui.jsx';

// Four ways to get a question: write it, paste a question paper, bring a spreadsheet, or let AI draft it.
// The question bank and the test page both use these.
export const LEVELS = ['easy', 'medium', 'hard'];

/** Where a new question belongs. A course without topics gets its first one here, so nobody has to leave the form. */
export const firstTopic = (course, id) => (id ? { topic_id: id } : course.topics[0] ? { topic_id: course.topics[0].id } : { topic: '' });
export const topicReady = (v) => Boolean(v.topic_id || v.topic?.trim());
/** The topic is written by hand. The topics of the course are there to tap; any other name becomes a new topic. */
export function TopicField({ topics, value, onChange, none, hint }) {
  const id = useId(), now = value.topic ?? topics.find((t) => t.id === value.topic_id)?.name ?? '';
  const type = (name) => { const t = topics.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()); onChange(t && t.name === name ? { topic_id: t.id } : { topic: name }); };
  const isNew = value.topic?.trim() && !topics.some((t) => t.name.toLowerCase() === value.topic.trim().toLowerCase());
  return <div className="field topic"><label className="label" htmlFor={id}>Topic</label><div><input id={id} required={!none} maxLength={100} autoComplete="off" value={now} placeholder={topics.length ? 'Tap one below, or type a new one' : 'For example, the name of unit 1'} onChange={(e) => type(e.target.value)} />
    {topics.length > 0 && <div className="topic-list" role="group" aria-label="Topics of this course">{topics.map((t) => <button type="button" key={t.id} aria-pressed={now.trim().toLowerCase() === t.name.toLowerCase()} onClick={() => onChange(none && now === t.name ? {} : { topic_id: t.id })}>{t.name}</button>)}</div>}
    {(isNew || hint) && <span className="hint">{isNew ? 'This becomes a new topic of the course.' : hint}</span>}</div></div>;
}
const Level = ({ value, onChange }) => <Field label="Difficulty"><select value={value} onChange={onChange}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></Field>;
const Pool = ({ value, onChange }) => <Field label="Use for"><select value={value} onChange={onChange}><option value="exam">Assessments</option><option value="practice">Practice</option></select></Field>;

/** One question. `forTest` hides the choice between tests and practice. onSaved gets { id, difficulty }. */
export function QuestionEditor({ course, q = {}, start, forTest, onClose, onSaved }) {
  const empty = { text: '', options: ['', '', '', ''], correct: null, explanation: '' };
  const [v, setV] = useState({ ...empty, difficulty: 'medium', pool: 'exam', ...(q.id && { text: q.text, options: q.options, correct: q.correct, explanation: q.explanation, difficulty: q.difficulty, pool: q.pool }) });
  const [topic, setTopic] = useState(q.topic_id ? firstTopic(course, q.topic_id) : start ?? firstTopic(course));
  const [more, setMore] = useState([]); // topics made here, until the course is loaded again
  const [done, setDone] = useState(0);
  const [run, busy] = useAction();
  const toast = useToast();
  const topics = [...course.topics, ...more.filter((t) => !course.topics.some((x) => x.id === t.id))];
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    const form = e.currentTarget, how = e.nativeEvent.submitter?.value;
    if (v.correct === null) return toast('Mark the right answer: tap its letter.', true);
    const r = await run(async () => {
      const x = await api(q.id ? `/questions/${q.id}` : `/courses/${course.id}/questions`, { method: q.id ? 'PATCH' : 'POST', body: { ...v, ...topic } });
      if (how === 'approve') await post(`/questions/${q.id}/review`, { decision: 'approved' });
      return x;
    }, how === 'approve' ? 'Saved and approved' : 'Question saved');
    if (!r) return;
    onSaved({ id: q.id ?? r.id, difficulty: v.difficulty, approved: how === 'approve' || !q.id });
    if (how !== 'more') return onClose();
    if (topic.topic) { setMore([...more, { id: r.topic_id, name: r.topic }]); setTopic({ topic_id: r.topic_id }); }
    setV({ ...v, ...empty }); setDone(done + 1);
    form.closest('dialog').scrollTo(0, 0); form.querySelector('textarea').focus();
  };
  return <Modal wide title={q.id ? 'Edit question' : 'Write a question'} onClose={onClose}><form onSubmit={save}>
    {done > 0 && <p className="muted" role="status">{plural(done, 'question')} saved. Here is the next one.</p>}
    <Field label="Question"><textarea rows={3} required maxLength={1000} value={v.text} onChange={set('text')} /></Field>
    <fieldset className="line-group"><legend>Options</legend>{v.options.map((o, i) => <div className="opt-edit" key={i}><button type="button" className={`bubble ${v.correct === i ? 'on' : ''}`} aria-pressed={v.correct === i} aria-label={`Option ${LETTERS[i]} is the right answer`} onClick={() => setV({ ...v, correct: i })}>{LETTERS[i]}</button><input required maxLength={400} aria-label={`Option ${LETTERS[i]}`} value={o} onChange={(e) => setV({ ...v, options: v.options.map((x, n) => (n === i ? e.target.value : x)) })} /></div>)}
      <p className="hint">{v.correct === null ? 'Tap the letter of the right answer.' : `${LETTERS[v.correct]} is the right answer.`}</p></fieldset>
    <Field label="Explanation" hint="Students see this after results are released. You can leave it empty."><textarea rows={2} maxLength={1500} value={v.explanation} onChange={set('explanation')} /></Field>
    <TopicField topics={topics} value={topic} onChange={setTopic} />
    <Level value={v.difficulty} onChange={set('difficulty')} />{!forTest && <Pool value={v.pool} onChange={set('pool')} />}
    <div className="form-foot">{q.status === 'pending' ? <><button className="btn primary" disabled={busy} value="approve">Save and approve</button><button className="btn" disabled={busy} value="save">Save only</button></>
      : q.id ? <button className="btn primary" disabled={busy} value="save">Save question</button> : <><button className="btn primary" disabled={busy} value="more">Save and write another</button><button className="btn" disabled={busy} value="save">Save and close</button></>}<button type="button" className="link-btn" onClick={onClose}>{done ? 'Done' : 'Cancel'}</button></div></form></Modal>;
}

const PAPER = `1. Which key identifies each row of a table?
A) Foreign key
B) Primary key
C) Index
D) View
Answer: B
Explanation: A primary key is unique and never empty.

2. Which command removes a table?
A) DELETE   B) DROP   C) CLEAR   D) ERASE
Answer: B`;
/** A question paper from Word or a PDF, or rows from a spreadsheet. The server says what it understood before anything is added. */
export function PasteQuestions({ course, start, forTest, onClose, onSaved }) {
  const [text, setText] = useState('');
  const [topic, setTopic] = useState(start ?? firstTopic(course));
  const [v, setV] = useState({ difficulty: 'medium', pool: 'exam' });
  const [report, setReport] = useState(null);
  const [run, busy] = useAction();
  const change = (fn) => { setReport(null); fn(); };
  const send = async (dry_run) => {
    const name = topic.topic_id ? course.topics.find((t) => t.id === topic.topic_id)?.name : topic.topic;
    const r = await run(() => post(`/courses/${course.id}/questions/import`, { text, ...v, topic: name ?? '', dry_run }), (x) => (x.added ? `${plural(x.added, 'question')} added` : null));
    if (!r) return;
    if (r.added) { onSaved(r.ids.map((id, i) => ({ id, difficulty: report.preview[i]?.difficulty, approved: true }))); onClose(); } else setReport(r);
  };
  return <Modal wide title="Paste a question paper" onClose={onClose}>
    <p>Copy your questions from Word, a PDF or Excel and paste them here. Each one needs four options and its answer.</p>
    <Field label="Questions"><textarea rows={12} value={text} onChange={(e) => change(() => setText(e.target.value))} placeholder={PAPER} spellCheck={false} /></Field>
    <div className="actions import-tools"><label className="btn small file-btn">Choose a text or CSV file<input type="file" accept=".txt,.csv,.tsv,.md" onChange={async (e) => { const f = e.target.files[0]; if (f) { const t = await f.text(); change(() => setText(t)); } e.target.value = ''; }} /></label>{!text && <button type="button" className="btn small" onClick={() => setText(PAPER)}>Fill in an example</button>}</div>
    <TopicField topics={course.topics} value={topic} onChange={(t) => change(() => setTopic(t))} />
    <Level value={v.difficulty} onChange={(e) => change(() => setV({ ...v, difficulty: e.target.value }))} />{!forTest && <Pool value={v.pool} onChange={(e) => change(() => setV({ ...v, pool: e.target.value }))} />}
    <p className="hint">A line such as “Topic: Joins” or “Level: hard” in the paper goes before these choices.</p>
    {report?.problems.length > 0 && <div className="notice bad"><p><b>Nothing was added yet.</b> Correct these and check again:</p><ul>{report.problems.map((p, i) => <li key={i}>Line {p.line}: {p.message}</li>)}</ul></div>}
    {report?.ready > 0 && <section className="paper-check"><h3>{plural(report.ready, 'question')} understood</h3>{report.new_topics?.length > 0 && <p>New {report.new_topics.length === 1 ? 'topic' : 'topics'} for this course: <b>{report.new_topics.join(', ')}</b></p>}<ol>{report.preview.map((q, i) => <li key={i}>{q.text}<small>{LETTERS[q.correct]}. {q.options[q.correct]}</small></li>)}</ol></section>}
    <div className="form-foot">{report?.ready ? <button className="btn primary" disabled={busy} onClick={() => send(false)}>{busy ? 'Adding…' : `Add ${plural(report.ready, 'question')}`}</button> : <button className="btn primary" disabled={busy || !text.trim() || !topicReady(topic)} onClick={() => send(true)}>{busy ? 'Reading…' : 'Check the questions'}</button>}<button className="link-btn" onClick={onClose}>Cancel</button></div></Modal>;
}

/** What the AI reads. Shared by assessment tests and written work. `value.source` is '', a material id, 'file' or 'text'. */
export function SourceField({ course, value, onChange, hint }) {
  const usable = course.materials.filter((m) => m.kind !== 'link' && m.text_length > 200);
  return <><Field label="Base them on" hint={hint}><select value={value.source} onChange={(e) => onChange({ ...value, source: e.target.value, file: null })}><option value="">Only the topic name</option>{usable.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}<option value="file">A manual or notes from my computer…</option><option value="text">Text that I paste…</option></select></Field>
    {value.source === 'file' && <Field label="File" hint="PDF, TXT or MD, up to 4 MB. It is read once and not kept."><input type="file" required accept=".pdf,.txt,.md" onChange={(e) => onChange({ ...value, file: e.target.files[0] })} /></Field>}
    {value.source === 'text' && <Field label="Text"><textarea rows={7} required minLength={200} maxLength={200000} value={value.text ?? ''} onChange={(e) => onChange({ ...value, text: e.target.value })} /></Field>}</>;
}
/** Everything as form fields, because a file may be among them. */
export function aiBody(fields, source) {
  const f = new FormData();
  for (const [k, x] of Object.entries({ ...fields, ...(source.source === 'text' && { source_text: source.text }), ...(source.source === 'file' && { file: source.file }), ...(/^\d+$/.test(source.source) && { material_id: source.source }) })) if (x !== undefined && x !== null && x !== '') f.append(k, x);
  return f;
}
export const tooBig = (source) => source.source === 'file' && source.file?.size > 4 * 1024 * 1024;

export function GenerateQuestions({ course, ai, start, forTest, onClose, onSaved }) {
  const [topic, setTopic] = useState(start ?? firstTopic(course));
  const [v, setV] = useState({ difficulty: 'medium', count: 5, pool: 'exam' });
  const [source, setSource] = useState({ source: '' });
  const [drafts, setDrafts] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const submit = async (e) => {
    e.preventDefault();
    if (tooBig(source)) return toast('Files can be at most 4 MB.', true);
    const r = await run(() => api(`/courses/${course.id}/questions/generate`, { method: 'POST', body: aiBody({ ...v, ...topic }, source) }));
    if (r) { setDrafts(r); onSaved([]); }
  };
  if (drafts) return <Review course={course} got={drafts} forTest={forTest} onClose={onClose} onSaved={onSaved} />;
  return <Modal wide title="Write questions with AI" onClose={onClose}><form onSubmit={submit}>
    <TopicField topics={course.topics} value={topic} onChange={setTopic} />
    <SourceField course={course} value={source} onChange={setSource} hint={source.source ? 'Every draft quotes the sentence it rests on, and we check that the sentence is really there.' : 'Without a text, drafts come from the general knowledge of the model.'} />
    <Level value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value })} />
    <Field label="How many"><input type="number" min={1} max={20} required value={v.count} onChange={(e) => setV({ ...v, count: e.target.value })} /></Field>
    {!forTest && <Pool value={v.pool} onChange={(e) => setV({ ...v, pool: e.target.value })} />}
    <p className="muted">{ai.ready ? `Written by ${ai.label}. ` : 'No AI service is connected yet, so simple drafts will be built from definitions in your notes. '}You read them next. Nothing reaches students until you approve it.</p>
    <div className="form-foot"><button className="btn primary" disabled={busy}>{busy ? 'Writing, up to a minute…' : 'Write the drafts'}</button><button type="button" className="link-btn" onClick={onClose}>Cancel</button></div></form></Modal>;
}
/** The drafts straight after they were written. What is left undecided waits in the question bank. */
function Review({ course, got, forTest, onClose, onSaved }) {
  const [list, setList] = useState(got.questions);
  const [editing, setEditing] = useState(null);
  const [run, busy] = useAction();
  const left = list.filter((q) => q.status === 'pending'), mark = (ids, status) => setList((l) => l.map((q) => (ids.includes(q.id) ? { ...q, status } : q)));
  const decide = async (some, decision) => {
    const ok = [];
    await run(async () => { for (const q of some) { await post(`/questions/${q.id}/review`, { decision }); ok.push(q); } }, decision === 'rejected' ? 'Rejected' : forTest ? `${plural(some.length, 'question')} added to this test` : `${plural(some.length, 'question')} approved`);
    mark(ok.map((q) => q.id), decision);
    if (decision === 'approved') onSaved(ok.map((q) => ({ id: q.id, difficulty: q.difficulty, approved: true })));
  };
  return <Modal wide title={`${plural(list.length, 'draft')} to read`} onClose={onClose}>
    <p className="muted">{got.generator === 'offline drafter' ? 'Built from definitions in the text, without AI. Check each answer.' : `Written by ${got.generator}. AI can be wrong, so check each answer.`}{got.created < got.requested && ` Only ${got.created} of ${got.requested} were usable.`}</p>
    <ol className="drafts">{list.map((q) => <li key={q.id} className={q.status}><p><b>{q.text}</b></p><ol className="opts">{q.options.map((o, i) => <li key={i} className={i === q.correct ? 'right' : ''}><span className={`bubble ${i === q.correct ? 'on' : ''}`}>{LETTERS[i]}</span>{o}{i === q.correct && <span className="sr"> (correct)</span>}</li>)}</ol>
      {q.explanation && <p className="explain">{q.explanation}</p>}<Source q={q} />
      <div className="actions">{q.status === 'pending' ? <><button className="btn small primary" disabled={busy} onClick={() => decide([q], 'approved')}>{forTest ? 'Approve and add' : 'Approve'}</button><button className="btn small" onClick={() => setEditing(q)}>Edit</button><button className="btn small danger-text" disabled={busy} onClick={() => decide([q], 'rejected')}>Reject</button></> : <span className="muted">{q.status === 'approved' ? (forTest ? 'In this test' : 'Approved') : 'Rejected'}</span>}</div></li>)}</ol>
    <div className="form-foot">{left.length > 1 && <button className="btn" disabled={busy} onClick={() => decide(left, 'approved')}>I have read them, approve all {left.length}</button>}<button className="btn primary" onClick={onClose}>Done</button>{left.length > 0 && <span className="muted">The rest waits in the question bank.</span>}</div>
    {editing && <QuestionEditor course={course} q={editing} forTest={forTest} onClose={() => setEditing(null)} onSaved={async (x) => { if (x.approved) onSaved([x]); const { questions } = await api(`/courses/${course.id}/questions`); setList((l) => l.map((q) => questions.find((n) => n.id === q.id) ?? q)); }} />}</Modal>;
}
export const Source = ({ q }) => q.source_quote ? <p className={`source ${q.quote_verified ? '' : 'unsure'}`}>{q.quote_verified ? <>Found in {q.material ? `“${q.material}”` : 'the text'}: </> : <b>Check this one. The quoted source is not in the text: </b>}<q>{q.source_quote}</q></p> : null;
