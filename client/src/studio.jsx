import { useState } from 'react';
import { plural, post } from './api.js';
import { Key, Rich, plain } from './answer.jsx';
import {
  AiForm,
  LEVELS,
  PasteForm,
  QuestionFields,
  Source,
  TopicField,
  TryIt,
  Verdict,
  Waiting,
  blank,
  fine,
  forCheck,
  intoForm,
  missing,
  outOfForm,
  topicReady,
} from './questions.jsx';
import { Empty, useAction, useToast } from './ui.jsx';

// The paper of an assessment while it is put together: the list of questions, the one that is open, and the places to
// take more from. Everything stays on this page until the assessment is saved, so writing needs no waiting.
const uid = () => Math.random().toString(36).slice(2);
export const marksFor = (q) => (q?.difficulty === 'hard' ? 2 : 1);
/** A question of the bank, or a draft of an assessment, as a line of the paper. */
export const asLine = (q) => ({
  uid: uid(),
  id: q.id,
  topic: q.topic,
  marks: q.marks ?? marksFor(q),
  frozen: q.frozen,
  source_quote: q.source_quote,
  quote_verified: q.quote_verified,
  material: q.material,
  ...intoForm(q),
});
export const lineProblem = (x) =>
  (x.frozen ? '' : missing(x) || (x.topic?.trim() ? '' : 'Give it a topic.')) ||
  (x.marks >= 1 && x.marks <= 20 && Number.isInteger(x.marks) ? '' : 'Marks go from 1 to 20.');
/** What the server needs: a question of the bank by its id, a new or changed one with its text. */
export const forServer = (x) => ({
  ...(x.id && { id: x.id }),
  marks: x.marks,
  ...((!x.id || x.changed) && { question: { ...outOfForm(x), topic: x.topic.trim() } }),
});

export function Studio({ course, bank, ai, loading, list, alter, topic, reload }) {
  const [on, setOn] = useState(list[0]?.uid),
    [pane, setPane] = useState('edit'),
    [drag, setDrag] = useState(null);
  const cur = list.find((x) => x.uid === on) ?? null,
    at = list.indexOf(cur),
    last = list.at(-1),
    total = list.reduce((n, x) => n + (x.marks || 0), 0);
  const open = (x) => {
    setOn(x);
    setPane('edit');
  };
  const write = () => {
    const x = {
      uid: uid(),
      ...blank(),
      topic: cur?.topic || last?.topic || topic || course.topics[0]?.name || '',
      marks: last?.marks ?? 1,
      difficulty: last?.difficulty ?? 'medium',
      fresh: true,
    };
    alter((l) => [...l, x]);
    open(x.uid);
  };
  const take = (some) => {
    const now = some.map(asLine);
    alter((l) => [...l, ...now.filter((x) => !x.id || !l.some((y) => y.id === x.id))]);
    if (!cur) setOn(now[0]?.uid);
  };
  const edit = (x, content) =>
    alter((l) => l.map((y) => (y.uid === on ? { ...y, ...x, ...(content && { changed: true }) } : y)));
  const place = (from, to) =>
    alter((l) => {
      const n = [...l],
        [x] = n.splice(from, 1);
      n.splice(to, 0, x);
      return n;
    });
  const remove = () => {
    const near = list[at + 1] ?? list[at - 1];
    alter((l) => l.filter((x) => x.uid !== on));
    setOn(near?.uid);
  };
  const copy = () => {
    const { id: _i, frozen: _f, source_quote: _s, ...x } = cur,
      n = { ...x, uid: uid(), fresh: true };
    alter((l) => (cur.frozen ? l.map((y) => (y.uid === on ? n : y)) : [...l.slice(0, at + 1), n, ...l.slice(at + 1)]));
    setOn(n.uid);
  };
  const topics = Object.entries(Object.groupBy(list, (x) => x.topic?.trim() || 'No topic')).map(([t, x]) => [
    t,
    x.length,
  ]);
  // What the AI said about a question counts only as long as the question stays the same.
  const [said, setSaid] = useState({}),
    [ask, asking] = useAction(),
    toast = useToast(),
    sig = (x) => JSON.stringify(outOfForm(x)),
    verdict = (x) => (said[x.uid]?.of === sig(x) ? said[x.uid].r : null);
  const whole = list.filter((x) => !missing(x)).slice(0, 100);
  const solve = async (some) => {
    const r = await ask(() => post(`/courses/${course.id}/ai/check`, { questions: some.map(forCheck) }));
    if (!r) return;
    setSaid((s) => ({ ...s, ...Object.fromEntries(some.map((x, i) => [x.uid, { of: sig(x), r: r.results[i] }])) }));
    const doubts = r.results.filter((x) => x && !fine(x)).length,
      silent = r.results.filter((x) => !x).length;
    if (some.length > 1)
      toast(
        `${plural(some.length - silent, 'question')} solved again. ${doubts ? `${doubts} ${doubts === 1 ? 'needs' : 'need'} a look.` : 'Every answer was the same.'}`,
        doubts > 0,
      );
  };
  const insert = (q) => {
    const n = {
      ...cur,
      id: undefined,
      frozen: false,
      source_quote: undefined,
      ...intoForm(q),
      uid: uid(),
      marks: cur.marks,
    };
    alter((l) => [...l.slice(0, at + 1), n, ...l.slice(at + 1)]);
    setOn(n.uid);
  };
  const start = topicReady({ topic: cur?.topic || topic }) ? { topic: cur?.topic || topic } : undefined;
  return (
    <div
      className="studio"
      data-pane={pane}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          write();
        }
      }}
    >
      <div className="seg studio-switch" role="group" aria-label="What to show">
        {[
          ['list', `Paper (${list.length})`],
          ['edit', cur ? `Question ${at + 1}` : 'Start'],
          [
            'bank',
            <>
              <span>Question </span>bank
            </>,
          ],
          [
            'ai',
            <>
              <span>Write with </span>AI
            </>,
          ],
          [
            'paste',
            <>
              Paste<span> or photo</span>
            </>,
          ],
        ].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={pane === k} onClick={() => setPane(k)}>
            {l}
          </button>
        ))}
      </div>
      <nav className="studio-list" aria-label="Questions of this paper">
        <button type="button" className="btn primary" onClick={write}>
          Write a question
        </button>
        {list.length > 0 && (
          <ol>
            {list.map((x, i) => {
              const no = lineProblem(x);
              return (
                <li
                  key={x.uid}
                  draggable
                  className={drag !== null && drag !== i ? 'target' : ''}
                  onDragStart={() => setDrag(i)}
                  onDragEnd={() => setDrag(null)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (drag !== null && drag !== i) place(drag, i);
                    setDrag(null);
                  }}
                >
                  <button type="button" aria-current={x.uid === on ? 'true' : undefined} onClick={() => open(x.uid)}>
                    <b>{i + 1}</b>
                    <span>
                      <span className="line">{plain(x.text) || 'New question'}</span>
                      <small className={no || (verdict(x) && !fine(verdict(x))) ? 'fail' : ''}>
                        {no ||
                          (verdict(x) && !fine(verdict(x))
                            ? 'Check the answer'
                            : `${plural(x.marks, 'mark')} · ${x.topic}${verdict(x) ? ' · ✓' : ''}`)}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {topics.length > 0 && (
          <div className="covers">
            <b>
              {plural(list.length, 'question')}, {plural(total, 'mark')}
            </b>
            <ul>
              {topics.map(([t, n]) => (
                <li key={t}>
                  <span>{t}</span>
                  <i style={{ width: `${(100 * n) / list.length}%` }} />
                  <small>{n}</small>
                </li>
              ))}
            </ul>
            <small>
              {LEVELS.map((l) => [l, list.filter((x) => x.difficulty === l).length])
                .filter(([, n]) => n)
                .map(([l, n]) => `${n} ${l}`)
                .join(', ')}
            </small>
            {ai?.ready &&
              whole.length > 0 &&
              (asking ? (
                <Waiting what="Solving the paper" usual="AI does not see your answers." />
              ) : (
                <button type="button" className="btn small" onClick={() => solve(whole)}>
                  Check all answers with AI
                </button>
              ))}
          </div>
        )}
      </nav>
      <section className="studio-edit" aria-label="The open question" hidden={!['edit', 'list'].includes(pane)}>
        {cur ? (
          <Line
            key={cur.uid}
            x={cur}
            at={at}
            n={list.length}
            topics={course.topics}
            edit={edit}
            place={place}
            remove={remove}
            copy={copy}
            next={write}
            course={course}
            ai={ai}
            verdict={verdict(cur)}
            solve={() => solve([cur])}
            asking={asking}
            insert={insert}
          />
        ) : (
          <div className="studio-empty">
            <h3>Your paper is empty</h3>
            <div className="ways">
              {[
                [write, 'Write it yourself', 'One right, several right, true or false, or a number.'],
                [
                  () => setPane('ai'),
                  'Let AI write it',
                  'From a topic, your manual or your notes. You approve every question.',
                ],
                [
                  () => setPane('bank'),
                  'Take from the question bank',
                  loading
                    ? 'Loading the questions of this course…'
                    : bank.length
                      ? `${plural(bank.length, 'approved question')} of this course.`
                      : 'Empty for now. What you write goes there too.',
                ],
                [
                  () => setPane('paste'),
                  'Paste a paper, or take a photo',
                  'From Word, a PDF, Excel, or a picture of a printed paper.',
                ],
              ].map(([go, name, what]) => (
                <button type="button" key={name} onClick={go}>
                  <b>{name}</b>
                  <small>{what}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
      <section className="studio-add" aria-label="Question bank" hidden={pane !== 'bank'}>
        <div className="studio-card">
          <Bank {...{ bank, loading, list, take, alter }} wanted={topic} />
        </div>
      </section>
      <section className="studio-add" aria-label="Write with AI" hidden={pane !== 'ai'}>
        <div className="studio-card">
          {ai ? (
            <AiForm course={course} ai={ai} start={start} forTest list={list} onTake={take} onSaved={reload} />
          ) : (
            <p className="loading">Loading…</p>
          )}
        </div>
      </section>
      <section className="studio-add" aria-label="Paste or photo" hidden={pane !== 'paste'}>
        <div className="studio-card">
          <PasteForm course={course} ai={ai} start={start} onTake={take} />
        </div>
      </section>
    </div>
  );
}

/** The open question: written, looked at as a student, moved, copied or taken out. */
function Line({ x, at, n, topics, edit, place, remove, copy, next, course, ai, verdict, solve, asking, insert }) {
  const [seen, setSeen] = useState(false),
    no = lineProblem(x);
  return (
    <div className="sheet-q">
      <header>
        <b>Question {at + 1}</b>
        <label className="marks">
          Marks{' '}
          <input
            type="number"
            min={1}
            max={20}
            value={x.marks || ''}
            onChange={(e) => edit({ marks: Number(e.target.value) })}
          />
        </label>
        <span className="grow" />
        {!x.frozen && (
          <button
            type="button"
            className="link-btn"
            aria-pressed={seen}
            disabled={!seen && Boolean(missing(x))}
            onClick={() => setSeen(!seen)}
          >
            {seen ? 'Go on writing' : 'See it as a student'}
          </button>
        )}
      </header>
      {x.frozen ? (
        <>
          <p className="qtext">
            <Rich text={x.text} />
          </p>
          <Key q={{ ...x, key: outOfForm(x).key }} />
          <div className="notice">
            <p>Students have had this question in another assessment, so it stays as it is. A copy can be changed.</p>
            <button type="button" className="btn" onClick={copy}>
              Make a copy to change
            </button>
          </div>
        </>
      ) : seen ? (
        <>
          <p className="qtext">
            <Rich text={x.text} />
          </p>
          <TryIt q={x} />
        </>
      ) : (
        <>
          <QuestionFields v={x} autoFocus={x.fresh} onChange={(v) => edit(v, true)} />
          <Source q={x} />
          <Verdict r={verdict} />
          {ai?.ready && <Helper x={x} course={course} edit={edit} insert={insert} solve={solve} asking={asking} />}
          <div className="q-facts">
            <TopicField
              topics={topics}
              value={{ topic: x.topic ?? '' }}
              onChange={(t) => edit({ topic: t.topic ?? topics.find((y) => y.id === t.topic_id)?.name ?? '' }, true)}
            />
            <fieldset className="line-group">
              <legend>Difficulty</legend>
              <div className="seg" role="group" aria-label="Difficulty">
                {LEVELS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={x.difficulty === l}
                    onClick={() => edit({ difficulty: l }, true)}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </>
      )}
      <footer>
        <button type="button" className="link-btn" disabled={!at} onClick={() => place(at, at - 1)}>
          Move up
        </button>
        <button type="button" className="link-btn" disabled={at === n - 1} onClick={() => place(at, at + 1)}>
          Move down
        </button>
        {!x.frozen && (
          <button type="button" className="link-btn" onClick={copy}>
            Duplicate
          </button>
        )}
        <button type="button" className="link-btn danger-text" onClick={remove}>
          Take out
        </button>
        <span className="grow">{no && <small className="fail">{no}</small>}</span>
        <button type="button" className="btn" onClick={next} title="Ctrl + Enter">
          Next question
        </button>
      </footer>
    </div>
  );
}

const CHANGE = [
  ['options', 'Better wrong options'],
  ['easier', 'Easier'],
  ['harder', 'Harder'],
  ['similar', 'Another like this'],
  ['explain', 'Explain the answer'],
];
/** What the AI can do for the open question. It only proposes: nothing changes until the teacher takes it. */
function Helper({ x, course, edit, insert, solve, asking }) {
  const [run, busy] = useAction(),
    [got, setGot] = useState(null),
    [wish, setWish] = useState(''),
    whole = !missing(x),
    wait = busy || asking;
  const ask = async (how) => {
    setGot(null);
    const r = await run(() =>
      post(`/courses/${course.id}/ai/change`, {
        question: whole ? outOfForm(x) : null,
        how,
        wish: how === 'wish' ? wish.trim() : '',
        topic: x.topic?.trim() ?? '',
      }),
    );
    if (r) setGot({ how, q: r.question });
  };
  const say = (e) => {
    e?.preventDefault();
    if (wish.trim() && !wait) ask('wish');
  };
  const use = () => {
    if (got.how === 'similar') insert(got.q);
    else edit(intoForm(got.q), true);
    setGot(null);
    setWish('');
  };
  return (
    <div className="helper">
      <b>{whole ? 'Ask AI' : 'Or let AI write it'}</b>
      {whole && (
        <div className="topic-list">
          <button type="button" disabled={wait} onClick={solve}>
            Is my answer right?
          </button>
          {CHANGE.filter(([k]) => k !== 'options' || (x.kind !== 'number' && outOfForm(x).options.length > 2)).map(
            ([k, l]) => (
              <button type="button" key={k} disabled={wait} onClick={() => ask(k)}>
                {l}
              </button>
            ),
          )}
        </div>
      )}
      <div className="helper-say">
        <input
          maxLength={500}
          value={wish}
          aria-label="What AI should do"
          placeholder={
            whole
              ? 'Or say what to change, for example: use a bank account'
              : 'Say what it should ask, for example: a small table and its normal form'
          }
          onChange={(e) => setWish(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) say(e);
          }}
        />
        <button type="button" className="btn small" disabled={wait || !wish.trim()} onClick={say}>
          {whole ? 'Change it' : 'Write it'}
        </button>
      </div>
      {wait && <Waiting what={asking ? 'Solving it without your answer' : 'Writing'} usual="A few seconds." />}
      {got && (
        <div className="proposal">
          <p className="q">
            <Rich text={got.q.text} />
          </p>
          <Key q={got.q} />
          {got.q.explanation && (
            <p className="explain">
              <Rich text={got.q.explanation} />
            </p>
          )}
          <div className="actions">
            <button type="button" className="btn small primary" onClick={use}>
              {got.how === 'similar' ? 'Add it to the paper' : 'Use this'}
            </button>
            <button type="button" className="btn small" disabled={wait} onClick={() => ask(got.how)}>
              Try again
            </button>
            <button type="button" className="link-btn" onClick={() => setGot(null)}>
              {whole ? 'Keep mine' : 'No'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The approved questions of the course. A tap puts one into the paper, or takes it out again. */
function Bank({ bank, loading, list, take, alter, wanted }) {
  const names = [...new Set(bank.map((q) => q.topic))].sort(),
    used = new Set(list.map((x) => x.id)),
    rest = bank.filter((q) => !used.has(q.id));
  const [f, setF] = useState({ topic: names.includes(wanted) ? wanted : '', difficulty: '', kind: '', search: '' }),
    [many, setMany] = useState(10),
    set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const fits = (q) =>
      (!f.topic || q.topic === f.topic) &&
      (!f.difficulty || q.difficulty === f.difficulty) &&
      (!f.kind || q.kind === f.kind),
    shown = bank.filter((q) => fits(q) && q.text.toLowerCase().includes(f.search.toLowerCase())),
    choice = rest.filter(fits),
    n = Math.min(many || 0, choice.length);
  if (!bank.length)
    return (
      <Empty>
        {loading
          ? 'Loading the question bank…'
          : 'This course has no approved questions yet. What you write here also goes to the bank, for next time.'}
      </Empty>
    );
  return (
    <>
      <input
        type="search"
        placeholder={`Search ${plural(bank.length, 'question')}`}
        aria-label="Search questions"
        value={f.search}
        onChange={set('search')}
      />
      <div className="bank-filters">
        <select aria-label="Topic" value={f.topic} onChange={set('topic')}>
          <option value="">All topics</option>
          {names.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select aria-label="Difficulty" value={f.difficulty} onChange={set('difficulty')}>
          <option value="">Any level</option>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select aria-label="Kind" value={f.kind} onChange={set('kind')}>
          <option value="">Any kind</option>
          <option value="single">One right</option>
          <option value="multi">Several right</option>
          <option value="number">Number</option>
        </select>
      </div>
      <div className="pick-for-me">
        <label>
          Pick{' '}
          <input
            type="number"
            min={1}
            max={100}
            value={many || ''}
            onChange={(e) => setMany(Number(e.target.value))}
            aria-label="How many questions"
          />{' '}
          for me
        </label>
        <button type="button" className="btn small" disabled={!n} onClick={() => take(pickBalanced(choice, n))}>
          Add {n || ''}
        </button>
        <small>Topics take turns, and questions you have not used come first.</small>
      </div>
      {shown.length ? (
        <ul className="bank-list">
          {shown.map((q) => {
            const is = used.has(q.id);
            return (
              <li key={q.id} className={is ? 'on' : ''}>
                <details>
                  <summary>
                    <span>
                      {plain(q.text)}
                      <small>
                        {q.topic} · {q.difficulty}
                        {q.used_in > 0 && ` · used ${q.used_in}×`}
                      </small>
                    </span>
                  </summary>
                  {q.text.includes('`') && <Rich text={q.text} />}
                  <Key q={q} />
                </details>
                <button
                  type="button"
                  className="btn small"
                  aria-pressed={is}
                  aria-label={`${is ? 'Take out' : 'Add'}: ${plain(q.text)}`}
                  onClick={() => (is ? alter((l) => l.filter((x) => x.id !== q.id)) : take([q]))}
                >
                  {is ? 'Take out' : 'Add'}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>No question matches.</Empty>
      )}
    </>
  );
}

/** Picks n questions: topics take turns, least used first, and difficulties are mixed. */
export function pickBalanced(bank, n) {
  const want = ['medium', 'easy', 'hard'];
  const piles = Object.values(Object.groupBy(bank, (q) => q.topic)).map((list) =>
    list
      .map((q) => ({ q, r: Math.random() }))
      .sort((a, b) => a.q.used_in - b.q.used_in || a.r - b.r)
      .map((x) => x.q),
  );
  const out = [];
  for (let round = 0; out.length < n && piles.some((p) => p.length); round++)
    for (const pile of piles) {
      if (out.length === n || !pile.length) continue;
      const least = pile[0].used_in;
      const i = Math.max(
        0,
        pile.findIndex((q) => q.used_in === least && q.difficulty === want[round % 3]),
      );
      out.push(...pile.splice(i, 1));
    }
  return out;
}
