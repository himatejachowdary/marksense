import { useId, useState } from 'react';
import { LETTERS, api, plural, post } from './api.js';
import { AnswerInput, Key, isAnswered, rightOnes, rightText } from './answer.jsx';
import { readNumber } from './calculate.js';
import { Field, Modal, useAction, useToast } from './ui.jsx';

// Writing a question, reading a pasted question paper, and drafts from the AI. The question bank of a course and the
// paper of an assessment both use these.
export const LEVELS = ['easy', 'medium', 'hard'];

/** Where a new question belongs. A course without topics gets its first one here, so nobody has to leave the form. */
export const firstTopic = (course, id) => (id ? { topic_id: id } : course.topics[0] ? { topic_id: course.topics[0].id } : { topic: '' });
export const topicReady = (v) => Boolean(v.topic_id || v.topic?.trim());
export const topicName = (course, v) => (v.topic_id ? course?.topics.find((t) => t.id === v.topic_id)?.name : v.topic) ?? '';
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

// ---- one question while it is being written ----
const TF = ['True', 'False'];
export const blank = () => ({ text: '', kind: 'single', options: ['', '', '', ''], correct: null, key: null, explanation: '', difficulty: 'medium' });
/** From the server into the form: a number is text there, so that "3." can be typed. */
export const intoForm = (q) => ({ text: q.text, kind: q.kind ?? 'single', options: [...q.options], correct: q.correct, key: q.kind === 'number' ? { value: String(q.key.value), within: q.key.within ? String(q.key.within) : '' } : q.key ?? null, explanation: q.explanation ?? '', difficulty: q.difficulty ?? 'medium' });
/** Out of the form: options that were left empty go away, and the marks for the right ones move with the others. */
export function outOfForm(v) {
  const base = { text: v.text.trim(), kind: v.kind, explanation: v.explanation.trim(), difficulty: v.difficulty };
  if (v.kind === 'number') return { ...base, options: [], correct: null, key: { value: readNumber(String(v.key?.value ?? '')), within: Math.abs(readNumber(String(v.key?.within ?? '')) ?? 0) } };
  const kept = v.options.map((o, i) => [o.trim(), i]).filter(([o]) => o), right = rightOnes(v).map((i) => kept.findIndex(([, n]) => n === i));
  return { ...base, options: kept.map(([o]) => o), correct: v.kind === 'single' ? right[0] ?? null : null, key: v.kind === 'multi' ? right : null };
}
/** What is still missing, in words, or ''. */
export function missing(v) {
  if (!v.text.trim()) return 'The question is empty.';
  if (v.kind === 'number') return Number.isFinite(readNumber(String(v.key?.value ?? ''))) ? (readNumber(String(v.key?.within ?? '')) === undefined ? 'The allowed difference is not a number.' : '') : 'Write the right number.';
  const q = outOfForm(v), need = v.kind === 'multi' ? 3 : 2;
  if (q.options.length < need) return `Write at least ${need === 3 ? 'three' : 'two'} options.`;
  if (new Set(q.options.map((o) => o.toLowerCase())).size < q.options.length) return 'Two options are the same.';
  if (v.kind === 'single' ? !(q.correct >= 0 && q.correct !== null) : !q.key.length || q.key.includes(-1)) return v.kind === 'single' ? 'Mark the right option: tap its letter.' : 'Mark the right options: tap their letters.';
  return '';
}
const isTF = (v) => v.kind === 'single' && v.options.length === 2 && v.options[0] === TF[0] && v.options[1] === TF[1];
const KIND = [['single', 'One right'], ['multi', 'Several right'], ['tf', 'True or false'], ['number', 'Number']];
/** Another kind keeps as much as it can. What does not fit waits in `was` until the teacher comes back to it. */
function toKind(v, kind) {
  const was = v.kind === 'number' || isTF(v) ? v.was ?? blank().options : v.options, right = rightOnes(isTF(v) ? {} : v);
  if (kind === 'tf') return { kind: 'single', options: [...TF], correct: null, key: null, was };
  if (kind === 'number') return { kind, correct: null, key: { value: '', within: '' }, was };
  return { kind, options: kind === 'multi' && was.length < 3 ? [...was, ''] : was, correct: kind === 'single' ? right[0] ?? null : null, key: kind === 'multi' ? right : null };
}
/** The question itself: its kind, the text, the options with the right ones marked, and why they are right. */
export function QuestionFields({ v, onChange, autoFocus }) {
  const set = (x) => onChange({ ...v, ...x }), tf = isTF(v), right = rightOnes(v), multi = v.kind === 'multi', id = useId();
  const option = (i, text) => set({ options: v.options.map((x, n) => (n === i ? text : x)) });
  const mark = (i) => set(multi ? { key: right.includes(i) ? right.filter((x) => x !== i) : [...right, i].sort((a, b) => a - b) } : { correct: i });
  const drop = (i) => { const move = (n) => (n === i ? null : n > i ? n - 1 : n); set({ options: v.options.filter((_, n) => n !== i), ...(multi ? { key: right.map(move).filter((n) => n !== null) } : { correct: v.correct == null ? null : move(v.correct) }) }); };
  // Several lines pasted into one option are several options, as they come out of Word.
  const paste = (e, i) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.replace(/^\s*(?:\(?[a-fA-F1-6][).:]|[-•*])\s+/, '').trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault(); const o = [...v.options]; lines.slice(0, 6 - i).forEach((l, n) => { o[i + n] = l; }); set({ options: o });
  };
  const code = (e) => { // puts the marked words, or whole lines, in the shape of program code
    const box = e.currentTarget.closest('.q-text').querySelector('textarea'), [a, b] = [box.selectionStart, box.selectionEnd], part = v.text.slice(a, b);
    set({ text: v.text.slice(0, a) + (part.includes('\n') ? `\`\`\`\n${part}\n\`\`\`` : `\`${part || 'code'}\``) + v.text.slice(b) }); box.focus();
  };
  return <><div className="seg kinds" role="group" aria-label="Kind of question">{KIND.map(([k, l]) => <button key={k} type="button" aria-pressed={k === 'tf' ? tf : v.kind === k && !tf} onClick={() => (k === 'tf' ? tf : v.kind === k && !tf) || set(toKind(v, k))}>{l}</button>)}</div>
    <div className="q-text"><label htmlFor={id} className="sr">Question</label><textarea id={id} rows={3} maxLength={2000} value={v.text} autoFocus={autoFocus} placeholder="Write the question here" onChange={(e) => set({ text: e.target.value })} /><button type="button" className="link-btn" onClick={code} title="Shows the marked words as program code">Mark as code</button></div>
    {v.kind === 'number' ? <div className="number-edit"><label>Right number<input inputMode="decimal" maxLength={30} value={v.key?.value ?? ''} onChange={(e) => set({ key: { ...v.key, value: e.target.value } })} /></label><label>Also right within ±<input inputMode="decimal" maxLength={30} placeholder="0" value={v.key?.within ?? ''} onChange={(e) => set({ key: { ...v.key, within: e.target.value } })} /></label><p className="hint">{Number(readNumber(String(v.key?.within ?? ''))) > 0 && Number.isFinite(readNumber(String(v.key?.value ?? ''))) ? `Every answer from ${+(readNumber(v.key.value) - readNumber(v.key.within)).toFixed(6)} to ${+(readNumber(v.key.value) + readNumber(v.key.within)).toFixed(6)} counts as right.` : 'Name the unit in the question, for example “in seconds”. Students type only the number.'}</p></div>
      : <div className="opt-list">{v.options.map((o, i) => <div className={`opt-edit ${right.includes(i) ? 'right' : ''}`} key={i}><button type="button" className={`bubble ${multi ? 'box' : ''} ${right.includes(i) ? 'on' : ''}`} aria-pressed={right.includes(i)} aria-label={`Option ${LETTERS[i]} is right`} onClick={() => mark(i)}>{LETTERS[i]}</button>
          {tf ? <span>{o}</span> : <input maxLength={400} aria-label={`Option ${LETTERS[i]}`} value={o} placeholder={`Option ${LETTERS[i]}`} onChange={(e) => option(i, e.target.value)} onPaste={(e) => paste(e, i)} />}{right.includes(i) && <small>Right</small>}{!tf && v.options.length > (multi ? 3 : 2) && <button type="button" className="icon-btn" aria-label={`Remove option ${LETTERS[i]}`} onClick={() => drop(i)}>×</button>}</div>)}
        <p className="hint">{right.length ? '' : multi ? 'Tap the letters of all right options. ' : 'Tap the letter of the right option. '}{!tf && v.options.length < 6 && <button type="button" className="link-btn" onClick={() => set({ options: [...v.options, ''] })}>Add an option</button>}</p></div>}
    <label className="why-right"><span>Why it is right <small>shown with the results, can stay empty</small></span><textarea rows={2} maxLength={1500} value={v.explanation} onChange={(e) => set({ explanation: e.target.value })} /></label></>;
}
/** The question as a student gets it. It can be answered, to see how it is marked. */
export function TryIt({ q }) {
  const [a, setA] = useState(null), full = outOfForm(q), right = isAnswered(a) && (q.kind === 'number' ? Math.abs(a.reply - full.key.value) <= full.key.within + 1e-9 : q.kind === 'multi' ? String(a.reply) === String(full.key) : a.chosen === full.correct);
  return <div className="try-it"><AnswerInput q={{ ...full, id: 'try' }} a={a} onChange={setA} />{isAnswered(a) && <p role="status" className={right ? 'pass' : 'fail'}><b>{right ? '✓ This gets the marks.' : '✗ This is marked as wrong.'}</b></p>}</div>;
}

/** One question of the question bank. onSaved gets { id, difficulty }. */
export function QuestionEditor({ course, q = {}, start, onClose, onSaved }) {
  const [v, setV] = useState({ ...(q.id ? intoForm(q) : blank()), pool: q.pool ?? 'exam' });
  const [topic, setTopic] = useState(q.topic_id ? firstTopic(course, q.topic_id) : start ?? firstTopic(course));
  const [more, setMore] = useState([]); // topics made here, until the course is loaded again
  const [done, setDone] = useState(0);
  const [run, busy] = useAction();
  const toast = useToast();
  const topics = [...course.topics, ...more.filter((t) => !course.topics.some((x) => x.id === t.id))];
  const save = async (e) => {
    e.preventDefault();
    const form = e.currentTarget, how = e.nativeEvent.submitter?.value, no = missing(v);
    if (no) return toast(no, true);
    const r = await run(async () => {
      const x = await api(q.id ? `/questions/${q.id}` : `/courses/${course.id}/questions`, { method: q.id ? 'PATCH' : 'POST', body: { ...outOfForm(v), pool: v.pool, ...topic } });
      if (how === 'approve') await post(`/questions/${q.id}/review`, { decision: 'approved' });
      return x;
    }, how === 'approve' ? 'Saved and approved' : 'Question saved');
    if (!r) return;
    onSaved({ id: q.id ?? r.id, difficulty: v.difficulty, approved: how === 'approve' || !q.id });
    if (how !== 'more') return onClose();
    if (topic.topic) { setMore([...more, { id: r.topic_id, name: r.topic }]); setTopic({ topic_id: r.topic_id }); }
    setV({ ...blank(), kind: v.kind, difficulty: v.difficulty, pool: v.pool, ...(isTF(v) && { options: [...TF] }), ...(v.kind === 'number' && { key: { value: '', within: '' } }) }); setDone(done + 1);
    form.closest('dialog').scrollTo(0, 0); form.querySelector('textarea').focus();
  };
  return <Modal wide title={q.id ? 'Edit question' : 'Write a question'} onClose={onClose}><form onSubmit={save}>
    {done > 0 && <p className="muted" role="status">{plural(done, 'question')} saved. Here is the next one.</p>}
    <QuestionFields v={v} onChange={setV} />
    <TopicField topics={topics} value={topic} onChange={setTopic} />
    <Level value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value })} /><Pool value={v.pool} onChange={(e) => setV({ ...v, pool: e.target.value })} />
    <div className="form-foot">{q.status === 'pending' ? <><button className="btn primary" disabled={busy} value="approve">Save and approve</button><button className="btn" disabled={busy} value="save">Save only</button></>
      : q.id ? <button className="btn primary" disabled={busy} value="save">Save question</button> : <><button className="btn primary" disabled={busy} value="more">Save and write another</button><button className="btn" disabled={busy} value="save">Save and close</button></>}<button type="button" className="link-btn" onClick={onClose}>{done ? 'Done' : 'Cancel'}</button></div></form></Modal>;
}

// ---- a question paper from Word or a PDF, or rows from a spreadsheet ----
const PAPER = `1. Which key identifies each row of a table?
A) Foreign key
B) Primary key
C) Index
D) View
Answer: B
Explanation: A primary key is unique and never empty.

2. Which of these change the rows of a table?
A) SELECT   B) UPDATE   C) DELETE   D) INSERT
Answer: B, C, D

3. A table has 4 rows, another has 6. How many rows has their cross join?
Answer: 24`;
/** The server says what it understood before anything is added. `onTake` gets the questions for a paper; without it they go to the bank. */
export function PasteForm({ course, start, onTake, onSaved }) {
  const [text, setText] = useState('');
  const [topic, setTopic] = useState(start ?? firstTopic(course));
  const [v, setV] = useState({ difficulty: 'medium', pool: 'exam' });
  const [report, setReport] = useState(null);
  const [run, busy] = useAction();
  const change = (fn) => { setReport(null); fn(); };
  const send = async (dry_run) => {
    const r = await run(() => post(`/courses/${course.id}/questions/import`, { text, ...v, topic: topicName(course, topic), dry_run }), (x) => (x.added ? `${plural(x.added, 'question')} added` : null));
    if (r) r.added ? onSaved() : setReport(r);
  };
  const take = () => { onTake(report.preview); setText(''); setReport(null); };
  return <div className="paste-form"><p>Copy your questions from Word, a PDF or Excel and paste them here, each with its answer. A question without options asks for a number.</p>
    <textarea rows={12} aria-label="Questions" value={text} onChange={(e) => change(() => setText(e.target.value))} placeholder={PAPER} spellCheck={false} />
    <div className="actions import-tools"><label className="btn small file-btn">Choose a text or CSV file<input type="file" accept=".txt,.csv,.tsv,.md" onChange={async (e) => { const f = e.target.files[0]; if (f) { const t = await f.text(); change(() => setText(t)); } e.target.value = ''; }} /></label>{!text && <button type="button" className="btn small" onClick={() => setText(PAPER)}>Fill in an example</button>}</div>
    <TopicField topics={course.topics} value={topic} onChange={(t) => change(() => setTopic(t))} />
    <Level value={v.difficulty} onChange={(e) => change(() => setV({ ...v, difficulty: e.target.value }))} />{!onTake && <Pool value={v.pool} onChange={(e) => change(() => setV({ ...v, pool: e.target.value }))} />}
    <p className="hint">A line such as “Topic: Joins” or “Level: hard” in the paper goes before these choices.</p>
    {report?.problems.length > 0 && <div className="notice bad"><p><b>Nothing was added yet.</b> Correct these and check again:</p><ul>{report.problems.map((p, i) => <li key={i}>Line {p.line}: {p.message}</li>)}</ul></div>}
    {report?.ready > 0 && <section className="paper-check"><h3>{plural(report.ready, 'question')} understood</h3>{report.new_topics?.length > 0 && <p>New {report.new_topics.length === 1 ? 'topic' : 'topics'} for this course: <b>{report.new_topics.join(', ')}</b></p>}<ol>{report.preview.map((q, i) => <li key={i}>{q.text}<small>{rightText(q)}</small></li>)}</ol></section>}
    <div className="form-foot">{report?.ready ? <button type="button" className="btn primary" disabled={busy} onClick={() => (onTake ? take() : send(false))}>{busy ? 'Adding…' : `Add ${plural(report.ready, 'question')}`}</button> : <button type="button" className="btn primary" disabled={busy || !text.trim() || !topicReady(topic)} onClick={() => send(true)}>{busy ? 'Reading…' : 'Check the questions'}</button>}</div></div>;
}
export const PasteQuestions = ({ course, onClose, onSaved }) => <Modal wide title="Paste a question paper" onClose={onClose}><PasteForm course={course} onSaved={() => { onSaved(); onClose(); }} /></Modal>;

// ---- drafts from the AI ----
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

/** Asks for drafts and shows them to be read. `onTake` gets each approved question; what is left undecided waits in the bank. */
export function AiForm({ course, ai, start, forTest, onTake, onSaved }) {
  const [topic, setTopic] = useState(start ?? firstTopic(course));
  const [v, setV] = useState({ difficulty: 'medium', count: 5, pool: 'exam' });
  const [source, setSource] = useState({ source: '' });
  const [got, setGot] = useState(null), [editing, setEditing] = useState(null);
  const [run, busy] = useAction();
  const toast = useToast();
  const submit = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (tooBig(source)) return toast('Files can be at most 4 MB.', true);
    const r = await run(() => api(`/courses/${course.id}/questions/generate`, { method: 'POST', body: aiBody({ ...v, ...topic }, source) }));
    if (r) { setGot(r); onSaved?.(); }
  };
  const mark = (ids, status) => setGot((g) => ({ ...g, questions: g.questions.map((q) => (ids.includes(q.id) ? { ...q, status } : q)) }));
  const decide = async (some, decision) => {
    const ok = [];
    await run(async () => { for (const q of some) { await post(`/questions/${q.id}/review`, { decision }); ok.push(q); } }, decision === 'rejected' ? 'Rejected' : forTest ? `${plural(some.length, 'question')} added to the paper` : `${plural(some.length, 'question')} approved`);
    mark(ok.map((q) => q.id), decision);
    if (decision === 'approved' && ok.length) onTake?.(ok); onSaved?.();
  };
  if (!got) return <form className="ai-form" onSubmit={submit}>
    <TopicField topics={course.topics} value={topic} onChange={setTopic} />
    <SourceField course={course} value={source} onChange={setSource} hint={source.source ? 'Every draft quotes the sentence it rests on, and we check that the sentence is really there.' : 'Without a text, drafts come from the general knowledge of the model.'} />
    <Level value={v.difficulty} onChange={(e) => setV({ ...v, difficulty: e.target.value })} />
    <Field label="How many"><input type="number" min={1} max={20} required value={v.count} onChange={(e) => setV({ ...v, count: e.target.value })} /></Field>
    {!forTest && <Pool value={v.pool} onChange={(e) => setV({ ...v, pool: e.target.value })} />}
    <p className="muted">{ai.ready ? `Written by ${ai.label}. ` : 'No AI service is connected yet, so simple drafts will be built from definitions in your notes. The main admin connects one under System. '}You read them next. Nothing reaches students until you approve it.</p>
    <div className="form-foot"><button className="btn primary" disabled={busy}>{busy ? 'Writing, up to a minute…' : 'Write the drafts'}</button></div></form>;
  const left = got.questions.filter((q) => q.status === 'pending');
  return <div className="ai-form"><p className="muted">{got.generator === 'offline drafter' ? 'Built from definitions in the text, without AI. Check each answer.' : `Written by ${got.generator}. AI can be wrong, so check each answer.`}{got.created < got.requested && ` Only ${got.created} of ${got.requested} were usable.`}</p>
    <ol className="drafts">{got.questions.map((q) => <li key={q.id} className={q.status}><p><b>{q.text}</b></p><Key q={q} />
      {q.explanation && <p className="explain">{q.explanation}</p>}<Source q={q} />
      <div className="actions">{q.status === 'pending' ? <><button type="button" className="btn small primary" disabled={busy} onClick={() => decide([q], 'approved')}>{forTest ? 'Approve and add' : 'Approve'}</button>{!forTest && <button type="button" className="btn small" onClick={() => setEditing(q)}>Edit</button>}<button type="button" className="btn small danger-text" disabled={busy} onClick={() => decide([q], 'rejected')}>Reject</button></> : <span className="muted">{q.status === 'approved' ? (forTest ? 'In the paper. You can still change it there.' : 'Approved') : 'Rejected'}</span>}</div></li>)}</ol>
    <div className="form-foot">{left.length > 1 && <button type="button" className="btn" disabled={busy} onClick={() => decide(left, 'approved')}>I have read them, {forTest ? 'add' : 'approve'} all {left.length}</button>}<button type="button" className="link-btn" onClick={() => setGot(null)}>Ask for more</button>{left.length > 0 && <span className="muted">The rest waits in the question bank.</span>}</div>
    {editing && <QuestionEditor course={course} q={editing} onClose={() => setEditing(null)} onSaved={async () => { onSaved?.(); const { questions } = await api(`/courses/${course.id}/questions`); setGot((g) => ({ ...g, questions: g.questions.map((q) => questions.find((n) => n.id === q.id) ?? q) })); }} />}</div>;
}
export const GenerateQuestions = ({ course, ai, onClose, onSaved }) => <Modal wide title="Write questions with AI" onClose={onClose}><AiForm course={course} ai={ai} onSaved={onSaved} /></Modal>;
export const Source = ({ q }) => q.source_quote ? <p className={`source ${q.quote_verified ? '' : 'unsure'}`}>{q.quote_verified ? <>Found in {q.material ? `“${q.material}”` : 'the text'}: </> : <b>Check this one. The quoted source is not in the text: </b>}<q>{q.source_quote}</q></p> : null;
