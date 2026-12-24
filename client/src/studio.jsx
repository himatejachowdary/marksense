import { useState } from 'react';
import { plural } from './api.js';
import { Key, Rich, plain } from './answer.jsx';
import { AiForm, LEVELS, PasteForm, QuestionFields, Source, TopicField, TryIt, blank, intoForm, missing, outOfForm, topicReady } from './questions.jsx';
import { Empty } from './ui.jsx';

// The paper of an assessment while it is put together: the list of questions, the one that is open, and the places to
// take more from. Everything stays on this page until the assessment is saved, so writing needs no waiting.
const uid = () => Math.random().toString(36).slice(2);
export const marksFor = (q) => (q?.difficulty === 'hard' ? 2 : 1);
/** A question of the bank, or a draft of an assessment, as a line of the paper. */
export const asLine = (q) => ({ uid: uid(), id: q.id, topic: q.topic, marks: q.marks ?? marksFor(q), frozen: q.frozen, source_quote: q.source_quote, quote_verified: q.quote_verified, material: q.material, ...intoForm(q) });
export const lineProblem = (x) => (x.frozen ? '' : missing(x) || (x.topic?.trim() ? '' : 'Give it a topic.')) || (x.marks >= 1 && x.marks <= 20 && Number.isInteger(x.marks) ? '' : 'Marks go from 1 to 20.');
/** What the server needs: a question of the bank by its id, a new or changed one with its text. */
export const forServer = (x) => ({ ...(x.id && { id: x.id }), marks: x.marks, ...((!x.id || x.changed) && { question: { ...outOfForm(x), topic: x.topic.trim() } }) });

export function Studio({ course, bank, ai, loading, list, alter, topic, reload }) {
  const [on, setOn] = useState(list[0]?.uid), [pane, setPane] = useState('edit'), [from, setFrom] = useState('bank'), [drag, setDrag] = useState(null);
  const cur = list.find((x) => x.uid === on) ?? null, at = list.indexOf(cur), last = list.at(-1), total = list.reduce((n, x) => n + (x.marks || 0), 0);
  const open = (x) => { setOn(x); setPane('edit'); };
  const write = () => { const x = { uid: uid(), ...blank(), topic: cur?.topic || last?.topic || topic || course.topics[0]?.name || '', marks: last?.marks ?? 1, difficulty: last?.difficulty ?? 'medium', fresh: true }; alter((l) => [...l, x]); open(x.uid); };
  const take = (some) => { const now = some.map(asLine); alter((l) => [...l, ...now.filter((x) => !x.id || !l.some((y) => y.id === x.id))]); if (!cur) setOn(now[0]?.uid); };
  const edit = (x, content) => alter((l) => l.map((y) => (y.uid === on ? { ...y, ...x, ...(content && { changed: true }) } : y)));
  const place = (from, to) => alter((l) => { const n = [...l], [x] = n.splice(from, 1); n.splice(to, 0, x); return n; });
  const remove = () => { const near = list[at + 1] ?? list[at - 1]; alter((l) => l.filter((x) => x.uid !== on)); setOn(near?.uid); };
  const copy = () => { const { id: _i, frozen: _f, source_quote: _s, ...x } = cur, n = { ...x, uid: uid(), fresh: true }; alter((l) => (cur.frozen ? l.map((y) => (y.uid === on ? n : y)) : [...l.slice(0, at + 1), n, ...l.slice(at + 1)])); setOn(n.uid); };
  const topics = Object.entries(Object.groupBy(list, (x) => x.topic?.trim() || 'No topic')).map(([t, x]) => [t, x.length]);
  const start = topicReady({ topic: cur?.topic || topic }) ? { topic: cur?.topic || topic } : undefined;
  return <div className="studio" data-pane={pane} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); write(); } }}>
    <div className="seg studio-switch" role="group" aria-label="What to show">{[['list', `Paper (${list.length})`], ['edit', 'Question'], ['add', 'Add from']].map(([k, l]) => <button key={k} type="button" aria-pressed={pane === k} onClick={() => setPane(k)}>{l}</button>)}</div>
    <nav className="studio-list" aria-label="Questions of this paper">
      <button type="button" className="btn primary" onClick={write}>Write a question</button>
      {list.length > 0 && <ol>{list.map((x, i) => { const no = lineProblem(x); return <li key={x.uid} draggable className={drag !== null && drag !== i ? 'target' : ''} onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag !== null && drag !== i) place(drag, i); setDrag(null); }}>
        <button type="button" aria-current={x.uid === on ? 'true' : undefined} onClick={() => open(x.uid)}><b>{i + 1}</b><span><span className="line">{plain(x.text) || 'New question'}</span><small className={no ? 'fail' : ''}>{no || `${plural(x.marks, 'mark')} · ${x.topic}`}</small></span></button></li>; })}</ol>}
      {topics.length > 0 && <div className="covers"><b>{plural(list.length, 'question')}, {plural(total, 'mark')}</b><ul>{topics.map(([t, n]) => <li key={t}><span>{t}</span><i style={{ width: `${(100 * n) / list.length}%` }} /><small>{n}</small></li>)}</ul><small>{LEVELS.map((l) => [l, list.filter((x) => x.difficulty === l).length]).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(', ')}</small></div>}</nav>
    <section className="studio-edit" aria-label="The open question">{cur ? <Line key={cur.uid} x={cur} at={at} n={list.length} topics={course.topics} edit={edit} place={place} remove={remove} copy={copy} next={write} />
      : <div className="studio-empty"><h3>Your paper is empty</h3><p>Write the first question here, or take some from the question bank, from a paper you already have, or as drafts that AI writes from your manual.</p><div className="actions"><button type="button" className="btn primary" onClick={write}>Write a question</button>{[['bank', 'Question bank'], ['ai', 'AI from a manual'], ['paste', 'Paste a paper']].map(([k, l]) => <button type="button" key={k} className="btn" onClick={() => { setFrom(k); setPane('add'); }}>{l}</button>)}</div></div>}</section>
    <aside className="studio-add" aria-label="Add from"><div className="seg" role="group" aria-label="Where from">{[['bank', 'Question bank'], ['ai', 'AI'], ['paste', 'Paste']].map(([k, l]) => <button key={k} type="button" aria-pressed={from === k} onClick={() => setFrom(k)}>{l}</button>)}</div>
      <div hidden={from !== 'bank'}><Bank {...{ bank, loading, list, take, alter }} wanted={topic} /></div>
      <div hidden={from !== 'ai'}>{ai ? <AiForm course={course} ai={ai} start={start} forTest onTake={take} onSaved={reload} /> : <p className="loading">Loading…</p>}</div>
      <div hidden={from !== 'paste'}><PasteForm course={course} start={start} onTake={take} /></div></aside></div>;
}

/** The open question: written, looked at as a student, moved, copied or taken out. */
function Line({ x, at, n, topics, edit, place, remove, copy, next }) {
  const [seen, setSeen] = useState(false), no = lineProblem(x);
  return <div className="sheet-q"><header><b>Question {at + 1}</b><label className="marks">Marks <input type="number" min={1} max={20} value={x.marks || ''} onChange={(e) => edit({ marks: Number(e.target.value) })} /></label><span className="grow" />
      {!x.frozen && <button type="button" className="link-btn" aria-pressed={seen} disabled={!seen && Boolean(missing(x))} onClick={() => setSeen(!seen)}>{seen ? 'Go on writing' : 'See it as a student'}</button>}</header>
    {x.frozen ? <><p className="qtext"><Rich text={x.text} /></p><Key q={{ ...x, key: outOfForm(x).key }} /><div className="notice"><p>Students have had this question in another assessment, so it stays as it is. A copy can be changed.</p><button type="button" className="btn" onClick={copy}>Make a copy to change</button></div></>
      : seen ? <><p className="qtext"><Rich text={x.text} /></p><TryIt q={x} /></>
      : <><QuestionFields v={x} autoFocus={x.fresh} onChange={(v) => edit(v, true)} /><Source q={x} />
        <div className="q-facts"><TopicField topics={topics} value={{ topic: x.topic ?? '' }} onChange={(t) => edit({ topic: t.topic ?? topics.find((y) => y.id === t.topic_id)?.name ?? '' }, true)} />
          <fieldset className="line-group"><legend>Difficulty</legend><div className="seg" role="group" aria-label="Difficulty">{LEVELS.map((l) => <button key={l} type="button" aria-pressed={x.difficulty === l} onClick={() => edit({ difficulty: l }, true)}>{l}</button>)}</div></fieldset></div></>}
    <footer><button type="button" className="link-btn" disabled={!at} onClick={() => place(at, at - 1)}>Move up</button><button type="button" className="link-btn" disabled={at === n - 1} onClick={() => place(at, at + 1)}>Move down</button>{!x.frozen && <button type="button" className="link-btn" onClick={copy}>Duplicate</button>}<button type="button" className="link-btn danger-text" onClick={remove}>Take out</button><span className="grow">{no && <small className="fail">{no}</small>}</span><button type="button" className="btn" onClick={next} title="Ctrl + Enter">Next question</button></footer></div>;
}

/** The approved questions of the course. A tap puts one into the paper, or takes it out again. */
function Bank({ bank, loading, list, take, alter, wanted }) {
  const names = [...new Set(bank.map((q) => q.topic))].sort(), used = new Set(list.map((x) => x.id)), rest = bank.filter((q) => !used.has(q.id));
  const [f, setF] = useState({ topic: names.includes(wanted) ? wanted : '', difficulty: '', kind: '', search: '' }), [many, setMany] = useState(10), set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const fits = (q) => (!f.topic || q.topic === f.topic) && (!f.difficulty || q.difficulty === f.difficulty) && (!f.kind || q.kind === f.kind), shown = bank.filter((q) => fits(q) && q.text.toLowerCase().includes(f.search.toLowerCase())), choice = rest.filter(fits), n = Math.min(many || 0, choice.length);
  if (!bank.length) return <Empty>{loading ? 'Loading the question bank…' : 'This course has no approved questions yet. What you write here also goes to the bank, for next time.'}</Empty>;
  return <><input type="search" placeholder={`Search ${plural(bank.length, 'question')}`} aria-label="Search questions" value={f.search} onChange={set('search')} />
    <div className="bank-filters"><select aria-label="Topic" value={f.topic} onChange={set('topic')}><option value="">All topics</option>{names.map((t) => <option key={t}>{t}</option>)}</select><select aria-label="Difficulty" value={f.difficulty} onChange={set('difficulty')}><option value="">Any level</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select><select aria-label="Kind" value={f.kind} onChange={set('kind')}><option value="">Any kind</option><option value="single">One right</option><option value="multi">Several right</option><option value="number">Number</option></select></div>
    <div className="pick-for-me"><label>Pick <input type="number" min={1} max={100} value={many || ''} onChange={(e) => setMany(Number(e.target.value))} aria-label="How many questions" /> for me</label><button type="button" className="btn small" disabled={!n} onClick={() => take(pickBalanced(choice, n))}>Add {n || ''}</button><small>Topics take turns, and questions you have not used come first.</small></div>
    {shown.length ? <ul className="bank-list">{shown.map((q) => { const is = used.has(q.id); return <li key={q.id} className={is ? 'on' : ''}><details><summary><span>{plain(q.text)}<small>{q.topic} · {q.difficulty}{q.used_in > 0 && ` · used ${q.used_in}×`}</small></span></summary>{q.text.includes('`') && <Rich text={q.text} />}<Key q={q} /></details><button type="button" className="btn small" aria-pressed={is} aria-label={`${is ? 'Take out' : 'Add'}: ${plain(q.text)}`} onClick={() => (is ? alter((l) => l.filter((x) => x.id !== q.id)) : take([q]))}>{is ? 'Take out' : 'Add'}</button></li>; })}</ul> : <Empty>No question matches.</Empty>}</>;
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
