import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LETTERS, api, dateTime, forInput, plural, post, useLoad, when } from '../api.js';
import { AudienceFields, Builder, Line, forWhom, useAudience } from '../build.jsx';
import { ConfirmButton, Empty, Field, Load, Phase, Stats, Tabs, Title, useAction } from '../ui.jsx';
import { GenerateQuestions, PasteQuestions, QuestionEditor, TopicField, topicReady } from '../questions.jsx';
import { Meter } from '../charts.jsx';
import { useUser } from '../session.jsx';
import { StudentTests } from './Tests.jsx';
import { AssignmentList, WorkBuilder } from './Assignments.jsx';

const KINDS = [['tests', 'Assessment tests'], ['written', 'Written work']];
/** Everything students are asked to do, in one place: tests that mark themselves, and work a teacher marks. `make` opens the window for a new or an unfinished one. */
export default function AssessmentsPage({ make }) {
  const staff = useUser().role !== 'student', { id } = useParams(), { state } = useLocation(), go = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') === 'written' ? 'written' : 'tests', written = kind === 'written', here = `/assessments${written ? '?kind=written' : ''}`;
  const close = () => go(state?.from ?? here), course = Number(params.get('course')) || undefined;
  return <><Title sub={staff ? (written ? 'Students type answers or hand in a file, and you give the marks.' : 'Multiple choice with a clock. Marks are given by themselves.') : 'What you can sit, what is coming up, and your results.'}
      actions={staff ? <Link className="btn primary" to={`/assessments/new${written ? '?kind=written' : ''}`}>{written ? 'New written work' : 'New assessment'}</Link> : <Link className="btn" to="/calendar">Calendar</Link>}>Assessments</Title>
    <Tabs items={KINDS} value={kind} onChange={(k) => setParams(k === 'written' ? { kind: k } : {}, { replace: true })} />
    {written ? <AssignmentList /> : staff ? <StaffTests /> : <StudentTests />}
    {make === 'new' && (written ? <WorkBuilder start={course} onClose={close} onDone={(w) => go(w.made > 1 ? here : `/assignments/${w.id}`)} /> : <AssessmentBuilder start={course} onClose={close} />)}
    {make === 'edit' && <Unfinished key={id} id={id} onClose={close} />}</>;
}
function Unfinished({ id, onClose }) {
  const s = useLoad(`/assessments/${id}`, { live: false });
  if (s.error) return <Load state={s} what="this assessment" />;
  return !s.data ? null : s.data.status === 'draft' ? <AssessmentBuilder a={s.data} onClose={onClose} /> : <Navigate to={`/assessments/${id}`} replace />;
}

const STATES = [['', 'All', () => true], ['open', 'Open', (a) => a.phase === 'open'], ['scheduled', 'Coming up', (a) => a.phase === 'scheduled'], ['draft', 'Drafts', (a) => a.phase === 'draft'], ['release', 'Results to release', (a) => a.phase === 'closed' && !a.released], ['done', 'Finished', (a) => a.released]];
const NEXT = { draft: ['Go on', '/edit'], scheduled: ['Details', ''], open: ['Live view', '/live'], closed: ['Report', ''] };
/** All assessment tests of a teacher, a department or the college. On a course page only those of the course. */
export function StaffTests({ course }) {
  const me = useUser(), s = useLoad(course ? `/courses/${course.id}/assessments` : '/assessments');
  const { pathname, search: query } = useLocation();
  const [f, setF] = useState({ state: '', search: '', branch: '', course: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'branch' && { course: '' }) });
  const drop = async (a) => { await api(`/assessments/${a.id}`, { method: 'DELETE' }); await s.reload(); };
  return <Load state={s} what="the assessments">{(all) => {
    const branches = me.main && !course ? [...new Map(all.filter((a) => a.department_id).map((a) => [a.department_id, a.department])).entries()] : [];
    const inBranch = all.filter((a) => !f.branch || String(a.department_id) === f.branch), courses = [...new Map(inBranch.map((a) => [a.code, a.course])).entries()].sort();
    const mine = inBranch.filter((a) => (!f.course || a.code === f.course) && `${a.title} ${a.code} ${a.course}`.toLowerCase().includes(f.search.toLowerCase()));
    const list = mine.filter(STATES.find(([k]) => k === f.state)[2]), n = (k) => all.filter(STATES.find(([x]) => x === k)[2]).length;
    if (!all.length) return <Empty action={<Link className="btn primary" to={`/assessments/new${course ? `?course=${course.id}` : ''}`} state={{ from: pathname + query }}>New assessment</Link>}>No assessment yet. Choose who it is for, add the questions, and set it. Students see it at once.</Empty>;
    return <>{!course && <Stats items={[[n('open'), 'open now'], [n('scheduled'), 'coming up'], [n('release'), 'results to release', n('release') ? 'warn' : ''], [n('draft'), n('draft') === 1 ? 'draft' : 'drafts']]} />}
      <div className="filters">{!course && <input type="search" placeholder="Search title or course" aria-label="Search assessments" value={f.search} onChange={set('search')} />}
        {branches.length > 1 && <select aria-label="Branch" value={f.branch} onChange={set('branch')}><option value="">All branches</option>{branches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
        {!course && courses.length > 1 && <select aria-label="Course" value={f.course} onChange={set('course')}><option value="">All courses</option>{courses.map(([c, t]) => <option key={c} value={c}>{c} {t}</option>)}</select>}
        {course && <><span className="grow" /><Link className="btn primary" to={`/assessments/new?course=${course.id}`} state={{ from: pathname + query }}>New assessment</Link></>}</div>
      <div className="chips" role="group" aria-label="Which ones">{STATES.map(([k, l, is]) => <button key={k} type="button" aria-pressed={f.state === k} onClick={() => setF({ ...f, state: k })}>{l} <span>{mine.filter(is).length}</span></button>)}</div>
      {list.length ? <div className="scroll"><table className="all-tests"><thead><tr><th>Assessment</th><th>For</th><th>When</th><th>Handed in</th><th className="n">Average</th><th>State</th><th /></tr></thead><tbody>{list.map((a) => { const [label, to] = NEXT[a.phase]; return <tr key={a.id}>
        <td><Link to={`/assessments/${a.id}${a.phase === 'draft' ? '/edit' : ''}`}>{a.title}</Link><small>{!course && `${a.code} ${a.course} · `}{plural(a.question_count, 'question')} · {a.duration_min} min</small></td>
        <td>{a.sections ?? 'Whole course'}{me.main && !course && a.department_code && <small>{a.department_code}</small>}</td>
        <td>{a.phase === 'draft' ? <span className="muted">Not set yet</span> : a.phase === 'scheduled' ? `Opens ${when(a.opens_at)}` : a.phase === 'open' ? `Closes ${when(a.closes_at)}` : dateTime(a.closes_at)}</td>
        <td>{['draft', 'scheduled'].includes(a.phase) ? '–' : <span className="half"><Meter pct={a.students ? (100 * a.submissions) / a.students : 0} label={`${a.submissions} of ${a.students} handed in`} />{a.submissions}/{a.students}</span>}</td>
        <td className="n">{a.average == null ? '–' : `${a.average}%`}</td><td><Phase a={a} /></td>
        <td className="n"><span className="row-acts">{a.phase === 'draft' && <ConfirmButton className="btn small danger-text" danger title={`Delete the draft “${a.title}”?`} text="Its questions stay in the question bank." yes="Delete draft" onYes={() => drop(a)}>Delete</ConfirmButton>}<Link className="btn small" to={`/assessments/${a.id}${to}`}>{a.phase === 'closed' && !a.released ? 'Release' : label}</Link></span></td></tr>; })}</tbody></table></div>
        : <Empty>No assessment matches.</Empty>}</>;
  }}</Load>;
}

const HOUR = 36e5, marksFor = (q) => (q?.difficulty === 'hard' ? 2 : 1);
const LENGTHS = [['1 hour', HOUR], ['1 day', 24 * HOUR], ['3 days', 72 * HOUR], ['1 week', 168 * HOUR]];
export const Options = ({ q, answers = true }) => <ol className="opts">{q.options.map((o, i) => <li key={i} className={answers && i === q.correct ? 'right' : ''}><span className={`bubble ${answers && i === q.correct ? 'on' : ''}`}>{LETTERS[i]}</span>{o}{answers && i === q.correct && <span className="sr"> (right answer)</span>}</li>)}</ol>;

function AssessmentBuilder({ a, start, onClose }) {
  const go = useNavigate(), [run, busy] = useAction();
  const who = useAudience({ fixed: a && { id: a.course_id, code: a.course_code, title: a.course_title, batches: a.choices }, start: a ? { sections: a.batches.length ? a.batches.map((b) => b.id) : undefined } : { course: start } });
  const cid = who.course?.id, bankPath = cid && `/courses/${cid}/questions?status=approved&pool=exam`;
  const full = useLoad(cid ? `/courses/${cid}` : null, { live: false }), stock = useLoad(bankPath || null, { live: false });
  const course = full.data?.id === cid ? full.data : null, bank = stock.of === bankPath ? stock.data?.questions ?? [] : [], ai = stock.data?.ai;
  const [at, setAt] = useState(a ? 1 : 0), [open, setOpen] = useState(null), [view, setView] = useState('mine'), [dirty, setDirty] = useState(false), [plain, setPlain] = useState(false);
  const [v, setV] = useState(() => ({ title: a?.title ?? '', instructions: a?.instructions ?? '', duration_min: a?.duration_min ?? 20, pass_pct: a?.pass_pct ?? 40, negative_pct: a?.negative_pct ?? 0, shuffle: a?.shuffle ?? true, release_mode: a?.release_mode ?? 'manual', max_attempts: a?.max_attempts ?? 1, guard: a?.guard ?? false,
    now: !a || new Date(a.opens_at) <= Date.now(), opens_at: forInput(a?.opens_at ?? Date.now() + HOUR), closes_at: forInput(a && new Date(a.closes_at) > Date.now() ? a.closes_at : Date.now() + 168 * HOUR) }));
  // Questions and topic belong to a course. Looking at another course and coming back does not lose them.
  const [picks, setPicks] = useState(() => (a ? { [a.course_id]: new Map(a.questions.map((q) => [q.id, q.marks])) } : {})), [topics, setTopics] = useState({});
  const picked = picks[cid] ?? new Map(), topic = topics[cid] ?? {}, known = new Map([...(a?.questions ?? []), ...bank].map((q) => [q.id, q]));
  const put = (x) => { setDirty(true); setV({ ...v, ...x }); }, set = (k, n) => (e) => put({ [k]: n ? Number(e.target.value) : e.target.value });
  const change = (fn) => { setDirty(true); setPicks((p) => { const m = new Map(p[cid]); return { ...p, [cid]: fn(m) ?? m }; }); };
  const reload = () => { full.reload(); stock.reload(); };
  const parts = { course, forTest: true, start: topicReady(topic) ? topic : undefined, onClose: () => setOpen(null), onSaved: (x) => { const some = [x].flat().filter((q) => q.approved); if (some.length) { change((m) => { for (const q of some) if (!m.has(q.id)) m.set(q.id, marksFor(q)); }); setView('mine'); } reload(); } };
  const total = [...picked.values()].reduce((n, m) => n + m, 0), opens = v.now ? Date.now() : +new Date(v.opens_at), closes = +new Date(v.closes_at);
  const timeOk = v.duration_min >= 1 && v.duration_min <= 300 && v.pass_pct >= 1 && v.pass_pct <= 100 && closes > opens && closes > Date.now();
  const steps = [['For whom', Boolean(who.ready && v.title.trim() && course), who.course?.code], ['Questions', picked.size > 0 && [...picked.values()].every((m) => m >= 1), picked.size ? `${picked.size}, ${plural(total, 'mark')}` : ''], ['Time and rules', timeOk, `${v.duration_min || 0} min`], ['Check', false]];
  const why = [!who.course ? '' : !who.s.ready ? 'Choose at least one section.' : !v.title.trim() ? 'Give it a title.' : '', 'Add at least one question.', closes <= opens ? 'The closing time must be after the opening time.' : closes <= Date.now() ? 'The closing time has passed.' : 'Fill in the minutes and the pass mark.', ''][at];
  const save = async (publish) => {
    const body = { title: v.title.trim() || 'Untitled assessment', instructions: v.instructions, duration_min: v.duration_min, pass_pct: v.pass_pct, negative_pct: v.negative_pct, shuffle: v.shuffle, release_mode: v.release_mode, max_attempts: v.max_attempts, guard: v.guard, batch_ids: who.ids, opens_at: new Date(opens).toISOString(), closes_at: new Date(closes).toISOString(), questions: [...picked].map(([id, marks]) => ({ id, marks })) };
    let id = a?.id;
    const ok = await run(async () => {
      if (a) await api(`/assessments/${id}`, { method: 'PUT', body }); else id = (await post(`/courses/${cid}/assessments`, body)).id;
      if (publish) try { await post(`/assessments/${id}/publish`); } catch (e) { if (!a) go(`/assessments/${id}/edit`, { replace: true }); throw e; }
    }, publish ? `Set for ${forWhom(who)}. They are told now.` : 'Draft saved');
    if (ok) publish ? go(`/assessments/${id}`) : onClose();
  };
  return <Builder title={a ? 'Go on with this assessment' : 'New assessment'} steps={steps} at={at} go={setAt} ready={steps[at][1]} why={why} dirty={dirty} onClose={onClose} keep={who.ready && timeOk ? () => save(false) : null} side={at === 1 && <b>{plural(picked.size, 'question')}, {plural(total, 'mark')}</b>}
      foot={<><button type="button" className="btn" disabled={busy} onClick={() => save(false)}>Save draft</button><button type="button" className="btn primary" disabled={busy || !steps.slice(0, 3).every((s) => s[1])} onClick={() => save(true)}>{busy ? 'Setting…' : 'Set assessment'}</button></>}>
    {at === 0 && <><AudienceFields a={who} /><Field label="Title"><input maxLength={200} value={v.title} onChange={set('title')} placeholder="For example: Unit 2, supervised learning" /></Field>
      {course && <TopicField none topics={course.topics} value={topic} onChange={(t) => { setDirty(true); setTopics({ ...topics, [cid]: t }); }} hint="New questions start with this topic. Each question can have another one." />}
      <Field label="Instructions"><textarea rows={3} maxLength={3000} value={v.instructions} onChange={set('instructions')} placeholder="What students read before they start. You can leave this empty." /></Field></>}
    {at === 1 && <Questions {...{ bank, picked, known, change, view, setView, setOpen, topic, course }} loading={stock.of !== bankPath} />}
    {at === 2 && <><fieldset className="line-group"><legend>Opens</legend><div className="seg" role="group" aria-label="Opens"><button type="button" aria-pressed={v.now} onClick={() => put({ now: true })}>As soon as it is set</button><button type="button" aria-pressed={!v.now} onClick={() => put({ now: false })}>At a set time</button></div>{!v.now && <input type="datetime-local" required aria-label="Opening time" value={v.opens_at} onChange={set('opens_at')} />}</fieldset>
      <fieldset className="line-group"><legend>Closes</legend><input type="datetime-local" required aria-label="Closing time" value={v.closes_at} onChange={set('closes_at')} /><div className="topic-list">{LENGTHS.map(([l, ms]) => <button type="button" key={l} onClick={() => put({ closes_at: forInput(opens + ms) })}>{l} after opening</button>)}</div></fieldset>
      <Field label="Minutes" hint="The clock of each student starts when that student starts, and a refresh does not stop it."><input type="number" min={1} max={300} required value={v.duration_min || ''} onChange={set('duration_min', true)} /></Field>
      <Field label="Pass mark, %"><input type="number" min={1} max={100} required value={v.pass_pct || ''} onChange={set('pass_pct', true)} /></Field>
      <Field label="Right answers" hint="Nobody sees them while the assessment is open."><select value={v.release_mode} onChange={set('release_mode')}><option value="manual">Shown when I release the results</option><option value="on_close">Shown as soon as it closes</option></select></Field>
      <Field label="Wrong answers"><select value={v.negative_pct} onChange={set('negative_pct', true)}><option value={0}>No marks are taken away</option><option value={25}>Lose a quarter of the marks</option><option value={33}>Lose a third of the marks</option></select></Field>
      <Field label="Attempts" hint={v.max_attempts > 1 ? 'The best attempt counts.' : ''}><select value={v.max_attempts} onChange={set('max_attempts', true)}><option value={1}>One</option>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>Up to {n}</option>)}</select></Field>
      <fieldset className="line-group"><legend>During it</legend><label className="check"><input type="checkbox" checked={v.guard} onChange={(e) => put({ guard: e.target.checked })} />Exam mode: full screen, no copying or right click</label>
        <label className="check"><input type="checkbox" checked={v.shuffle} onChange={(e) => put({ shuffle: e.target.checked })} />Another question order for each student</label></fieldset></>}
    {at === 3 && <><dl className="check-lines"><Line name="For" onEdit={() => setAt(0)}>{who.branch && <small>{who.branch}</small>}<b>{who.course.code} {who.course.title}</b>, {forWhom(who)}</Line><Line name="Title" onEdit={() => setAt(0)}>{v.title}</Line>
        <Line name="Time" onEdit={() => setAt(2)}>{v.now ? 'Opens as soon as you set it' : `Opens ${dateTime(opens)}`}, closes {dateTime(closes)}. {plural(v.duration_min, 'minute')} to write.</Line>
        <Line name="Rules" onEdit={() => setAt(2)}>Pass at {v.pass_pct}%. {v.negative_pct ? `A wrong answer costs ${v.negative_pct}% of its marks.` : 'Wrong answers cost nothing.'} {plural(v.max_attempts, 'attempt')}.{v.guard && ' Exam mode.'} Right answers are shown {v.release_mode === 'manual' ? 'when you release the results' : 'as soon as it closes'}.</Line></dl>
      <div className="head-row"><h3>{plural(picked.size, 'question')}, {plural(total, 'mark')}</h3><button type="button" className="link-btn" onClick={() => setPlain(!plain)}>{plain ? 'Show the right answers' : 'See it as a student'}</button></div>
      <ol className="q-list">{[...picked].map(([id, m]) => { const q = known.get(id); return <li key={id}>{q ? <><p>{q.text} <small>{plural(m, 'mark')}</small></p><Options q={q} answers={!plain} /></> : 'Loading…'}</li>; })}</ol>
      <p className="hint">After you set it, the questions and rules stay as they are. Students get a message on their page and by email.</p></>}
    {course && open === 'write' && <QuestionEditor {...parts} />}{course && open === 'paste' && <PasteQuestions {...parts} />}{course && open === 'ai' && ai && <GenerateQuestions {...parts} ai={ai} />}{course && open?.text && <QuestionEditor {...parts} q={open} />}
  </Builder>;
}

/** Step two: what is in the assessment, with the right answers, and the question bank to take more from. */
function Questions({ bank, picked, known, change, view, setView, setOpen, topic, course, loading }) {
  const names = [...new Set(bank.map((q) => q.topic))].sort(), wanted = topic.topic ?? course?.topics.find((t) => t.id === topic.topic_id)?.name;
  const [f, setF] = useState({ topic: names.includes(wanted) ? wanted : '', difficulty: '', search: '' }), [many, setMany] = useState(10);
  const shown = bank.filter((q) => (!f.topic || q.topic === f.topic) && (!f.difficulty || q.difficulty === f.difficulty) && q.text.toLowerCase().includes(f.search.toLowerCase()));
  const up = (id) => change((m) => { const l = [...m], i = l.findIndex(([x]) => x === id); [l[i - 1], l[i]] = [l[i], l[i - 1]]; return new Map(l); });
  const Marks = ({ id }) => <label className="marks">Marks <input type="number" min={1} max={20} required value={picked.get(id) || ''} onChange={(e) => change((m) => { m.set(id, Number(e.target.value)); })} /></label>;
  return <><div className="add-questions"><button type="button" className="btn primary" disabled={!course} onClick={() => setOpen('write')}>Write a question</button><button type="button" className="btn" disabled={!course} onClick={() => setOpen('paste')}>Paste a question paper</button><button type="button" className="btn" disabled={!course || loading} onClick={() => setOpen('ai')}>Write with AI from a manual</button></div>
    <div className="seg" role="group" aria-label="Questions">{[['mine', `In this assessment (${picked.size})`], ['bank', `Question bank (${bank.length})`]].map(([k, l]) => <button type="button" key={k} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
    {view === 'mine' ? picked.size ? <ol className="q-list">{[...picked.keys()].map((id, i) => { const q = known.get(id); return <li key={id}>{q ? <><p>{q.text}</p><Options q={q} /><div className="task-row">{Marks({ id })}<small className="muted">{q.topic}, {q.difficulty}</small><span className="grow" /><button type="button" className="link-btn" disabled={!i} onClick={() => up(id)}>Move up</button>{bank.some((x) => x.id === id && !x.frozen) && <button type="button" className="link-btn" onClick={() => setOpen(q)}>Edit</button>}<button type="button" className="link-btn" onClick={() => change((m) => { m.delete(id); })}>Remove</button></div></> : 'Loading…'}</li>; })}</ol>
      : <Empty action={bank.length > 0 && <button type="button" className="btn" onClick={() => setView('bank')}>Look in the question bank</button>}>{loading ? 'Loading the question bank…' : bank.length ? 'No question yet. Write one, paste a paper you already have, let AI draft some, or take them from the question bank.' : 'No question yet. Write the first one, paste a paper you already have, or let AI draft some from your manual. Each one also stays in the question bank for later.'}</Empty>
      : <>{bank.length > 0 && <><div className="auto-pick"><label className="filter"><span>Pick for me</span><input type="number" min={1} max={Math.min(100, bank.length)} value={Math.min(many, bank.length) || ''} onChange={(e) => setMany(Number(e.target.value))} aria-label="How many questions" /></label><button type="button" className="btn" disabled={!(many > 0)} onClick={() => { change(() => new Map(pickBalanced(f.topic ? bank.filter((q) => q.topic === f.topic) : bank, Math.min(100, many)).map((q) => [q.id, marksFor(q)]))); setView('mine'); }}>Choose questions</button><small className="muted">{f.topic ? `From ${f.topic}.` : 'Spread over all topics.'} Questions you have not used come first. This replaces the current choice.</small></div>
        <div className="filters"><input type="search" placeholder="Search questions" aria-label="Search questions" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} /><select aria-label="Topic" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}><option value="">All topics</option>{names.map((t) => <option key={t}>{t}</option>)}</select><select aria-label="Difficulty" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option value="">Any difficulty</option><option>easy</option><option>medium</option><option>hard</option></select></div></>}
        {shown.length ? <ul className="picker">{shown.map((q) => <li key={q.id} className={picked.has(q.id) ? 'on' : ''}><label><input type="checkbox" checked={picked.has(q.id)} onChange={(e) => change((m) => { if (e.target.checked) m.set(q.id, marksFor(q)); else m.delete(q.id); })} /><span>{q.text}<small>{q.topic} · {q.difficulty}{q.used_in > 0 && ` · used in ${plural(q.used_in, 'assessment')}`}</small></span></label>{picked.has(q.id) && Marks({ id: q.id })}<Options q={q} /></li>)}</ul>
          : <Empty>{bank.length ? 'No question matches.' : 'This course has no approved questions yet.'}</Empty>}</>}</>;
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
