import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, dateTime, forInput, num, plural, post, useLoad, when } from '../api.js';
import { AudienceFields, Builder, Line, forWhom, useAudience } from '../build.jsx';
import { SourceField, TopicField, aiBody, firstTopic, tooBig, topicReady, LEVELS } from '../questions.jsx';
import { ConfirmButton, Empty, Field, Load, Mark, Modal, Stats, Title, useAction, useToast } from '../ui.jsx';
import { Meter } from '../charts.jsx';
import { Compare, Matches } from './Checks.jsx';
import { useUser } from '../session.jsx';

const late = (a) => new Date(a.due_at) < Date.now();
function StudentState({ a }) {
  if (a.marked_at)
    return (
      <b>
        {num(a.marks)}/{a.max_marks}
      </b>
    );
  if (a.submitted_at) return <span className="muted">Handed in, not marked yet</span>;
  return late(a) ? (
    <span className="fail">{a.allow_late ? 'Late' : 'Missed'}</span>
  ) : (
    <Link className="btn small primary" to={`/assignments/${a.id}`}>
      Hand in
    </Link>
  );
}
export function AssignmentList({ course }) {
  const staff = useUser().role !== 'student',
    { pathname, search } = useLocation();
  const s = useLoad(`/assignments${course ? `?course=${course.id}` : ''}`);
  const [pick, setPick] = useState('');
  return (
    <Load state={s} what="the written work">
      {(all) => {
        const codes = [...new Set(all.map((a) => a.code))],
          list = all.filter((a) => !pick || a.code === pick);
        const marked = all.filter((a) => a.marked_at),
          todo = all.filter((a) => !a.submitted_at && (!late(a) || a.allow_late)).length;
        const groups = staff
          ? [
              ['To mark', list.filter((a) => a.unmarked)],
              ['Open', list.filter((a) => !a.unmarked && !late(a)).reverse()],
              ['Finished', list.filter((a) => !a.unmarked && late(a))],
            ]
          : [
              ['To hand in', list.filter((a) => !a.submitted_at && (!late(a) || a.allow_late)).reverse()],
              ['Handed in and past', list.filter((a) => a.submitted_at || (late(a) && !a.allow_late))],
            ];
        const make = staff && course && (
          <Link
            className="btn primary"
            to={`/assessments/new?kind=written&course=${course.id}`}
            state={{ from: pathname + search }}
          >
            New written work
          </Link>
        );
        return (
          <>
            {!course && !staff && all.length > 0 && (
              <Stats
                items={[
                  [todo, 'to hand in'],
                  [all.filter((a) => a.submitted_at && !a.marked_at).length, 'waiting for marks'],
                  [
                    marked.length
                      ? `${Math.round(marked.reduce((n, a) => n + (100 * a.marks) / a.max_marks, 0) / marked.length)}%`
                      : '–',
                    'average',
                  ],
                ]}
              />
            )}
            {(codes.length > 1 || make) && (
              <div className="filters">
                {codes.length > 1 && (
                  <select aria-label="Course" value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">All courses</option>
                    {codes.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
                <span className="grow" />
                {make}
              </div>
            )}
            {!list.length && (
              <Empty>
                {staff
                  ? 'No written work yet. Set questions that students answer in their own words or in a file.'
                  : 'No written work has been set for you yet.'}
              </Empty>
            )}
            {groups.map(
              ([name, x]) =>
                x.length > 0 && (
                  <section key={name}>
                    <h2>{name}</h2>
                    <ul className="list">
                      {x.map((a) => (
                        <li key={a.id}>
                          <div>
                            <Link to={`/assignments/${a.id}`}>{a.title}</Link>
                            <small>
                              {a.code} · {late(a) ? 'was due' : 'due'} {dateTime(a.due_at)} ·{' '}
                              {plural(a.max_marks, 'mark')}
                              {a.batch && ` · ${a.batch}`}
                              {a.topic && ` · ${a.topic}`}
                            </small>
                          </div>
                          <span className="right">
                            {staff ? (
                              <span className="run">
                                <span>
                                  {a.handed} of {a.expected} handed in
                                  {a.unmarked > 0 && (
                                    <>
                                      , <b>{a.unmarked} to mark</b>
                                    </>
                                  )}
                                  {a.average != null && `, average ${a.average}%`}
                                </span>
                                <Meter
                                  pct={a.expected ? (100 * a.handed) / a.expected : 0}
                                  label={`${a.handed} of ${a.expected} handed in`}
                                />
                              </span>
                            ) : (
                              <StudentState a={a} />
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
            )}
          </>
        );
      }}
    </Load>
  );
}
const ownKey = (q) => ({ ...q, key: Math.random() });
/** New written work, or a change to one (`a`). The same steps as an assessment test. */
export function WorkBuilder({ a, start, onClose, onDone }) {
  const who = useAudience({
      fixed: a && { id: a.course_id, code: a.code, title: a.course, batches: [] },
      start: { course: start },
    }),
    cid = who.course?.id;
  const full = useLoad(cid ? `/courses/${cid}` : null, { live: false }),
    course = full.data?.id === cid ? full.data : null;
  const due = new Date(Date.now() + 7 * 864e5);
  due.setHours(23, 0, 0, 0);
  const [v, setV] = useState({
      title: a?.title ?? '',
      body: a?.body ?? '',
      max_marks: a?.max_marks ?? 20,
      due_at: forInput(a?.due_at ?? due),
      allow_late: a?.allow_late ?? true,
    }),
    [topics, setTopics] = useState({});
  const [list, setList] = useState(() => (a?.questions ?? []).map(ownKey)),
    [whole, setWhole] = useState(Boolean(a && !a.questions.length));
  const [at, setAt] = useState(0),
    [ai, setAi] = useState(false),
    [dirty, setDirty] = useState(false);
  const [run, busy] = useAction();
  // The answers belong to these questions, so they stay as they are once somebody has handed in work.
  const fixed = Boolean(a?.students?.some((x) => x.id)),
    topic = topics[cid] ?? {},
    asked = whole ? [] : list,
    total = whole ? Number(v.max_marks) : asked.reduce((n, q) => n + (Number(q.marks) || 0), 0);
  const put = (x) => {
      setDirty(true);
      setV({ ...v, ...x });
    },
    set = (k) => (e) => put({ [k]: e.target.value }),
    alter = (fn) => {
      setDirty(true);
      setList(fn);
    };
  const edit = (key, x) => alter((l) => l.map((q) => (q.key === key ? { ...q, ...x } : q))),
    add = (some) => alter((l) => [...l, ...some.map(ownKey)]);
  const wrong = whole
    ? !v.body.trim()
      ? 'Describe the task.'
      : !(total >= 1 && total <= 100)
        ? 'Marks go from 1 to 100.'
        : ''
    : !asked.length
      ? 'Add at least one question.'
      : asked.some((q) => !q.text.trim())
        ? 'One question is still empty.'
        : asked.some((q) => !(Number(q.marks) >= 0.5))
          ? 'Give each question its marks.'
          : !Number.isInteger(total)
            ? 'The marks together must be a whole number.'
            : total > 100
              ? `The marks together are ${total}. The most is 100.`
              : '';
  const dueOk = Boolean(v.due_at) && (a || new Date(v.due_at) > Date.now());
  const steps = [
    ['For whom', Boolean((a || who.ready) && v.title.trim()), who.course?.code],
    [
      'Questions',
      fixed || !wrong,
      wrong && !fixed ? '' : `${whole ? 'One task' : asked.length}, ${plural(total, 'mark')}`,
    ],
    ['Due date', Boolean(dueOk), ''],
    ['Check', false],
  ];
  const why = [
    !who.course ? '' : !a && !who.s.ready ? 'Choose at least one section.' : !v.title.trim() ? 'Give it a title.' : '',
    fixed ? '' : wrong,
    'The due date must be in the future.',
    '',
  ][at];
  const save = async () => {
    const b = {
      title: v.title.trim(),
      body: v.body,
      due_at: new Date(v.due_at).toISOString(),
      allow_late: v.allow_late,
      ...(!fixed && { questions: asked.map((q) => ({ text: q.text, marks: Number(q.marks), guide: q.guide ?? '' })) }),
    };
    const r = await run(
      () =>
        a
          ? api(`/assignments/${a.id}`, { method: 'PATCH', body: b })
          : post(`/courses/${cid}/assignments`, {
              ...b,
              max_marks: whole ? total : undefined,
              batch_ids: who.ids,
              ...topic,
            }),
      a ? 'Written work changed' : `Set for ${forWhom(who)}. They are told now.`,
    );
    if (r) onDone(r);
  };
  return (
    <Builder
      title={a ? 'Change this written work' : 'New written work'}
      steps={steps}
      at={at}
      go={setAt}
      ready={steps[at][1]}
      why={why}
      dirty={dirty}
      onClose={onClose}
      side={
        at === 1 &&
        !whole &&
        list.length > 0 && (
          <b>
            {plural(list.length, 'question')}, {plural(total, 'mark')}
          </b>
        )
      }
      foot={
        <button
          type="button"
          className="btn primary"
          disabled={busy || !steps.slice(0, 3).every((s) => s[1])}
          onClick={save}
        >
          {busy ? 'Saving…' : a ? 'Save changes' : 'Set written work'}
        </button>
      }
    >
      {at === 0 && (
        <>
          {a ? (
            <Field label="For">
              <input disabled value={`${a.code} ${a.course}${a.batch ? `, ${a.batch}` : ''}`} />
            </Field>
          ) : (
            <AudienceFields a={who} />
          )}
          <Field label="Title">
            <input
              maxLength={150}
              value={v.title}
              onChange={set('title')}
              placeholder="For example: Normal forms in your own words"
            />
          </Field>
          {!a && course && (
            <TopicField
              none
              topics={course.topics}
              value={topic}
              onChange={(t) => {
                setDirty(true);
                setTopics({ ...topics, [cid]: t });
              }}
            />
          )}
        </>
      )}
      {at === 1 &&
        (fixed ? (
          <p className="hint">Students have handed in work, so the questions can no longer change.</p>
        ) : (
          <>
            <div className="seg" role="group" aria-label="Kind">
              {[
                [false, 'Questions, one by one'],
                [true, 'One task'],
              ].map(([k, l]) => (
                <button
                  type="button"
                  key={l}
                  aria-pressed={whole === k}
                  onClick={() => {
                    setDirty(true);
                    setWhole(k);
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
            {whole ? (
              <>
                <Field label="The task" hint="Students answer with text, a file or a link.">
                  <textarea rows={8} maxLength={10000} value={v.body} onChange={set('body')} />
                </Field>
                <Field label="Marks">
                  <input type="number" min={1} max={100} value={v.max_marks} onChange={set('max_marks')} />
                </Field>
              </>
            ) : (
              <>
                <div className="add-questions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => add([{ text: '', marks: list.at(-1)?.marks ?? 5, guide: '', fresh: true }])}
                  >
                    {list.length ? 'Add another question' : 'Write a question'}
                  </button>
                  <button type="button" className="btn" disabled={!course} onClick={() => setAi(true)}>
                    Write with AI from a manual
                  </button>
                </div>
                {list.length ? (
                  <div className="tasks">
                    <ol>
                      {list.map((q, i) => (
                        <li key={q.key}>
                          <textarea
                            rows={3}
                            maxLength={3000}
                            aria-label={`Question ${i + 1}`}
                            value={q.text}
                            autoFocus={q.fresh}
                            onChange={(e) => edit(q.key, { text: e.target.value })}
                          />
                          <div className="task-row">
                            <label>
                              Marks{' '}
                              <input
                                type="number"
                                min={0.5}
                                max={100}
                                step={0.5}
                                value={q.marks}
                                onChange={(e) => edit(q.key, { marks: e.target.value })}
                              />
                            </label>
                            <span className="grow" />
                            <button
                              type="button"
                              className="link-btn"
                              disabled={!i}
                              onClick={() =>
                                alter((l) => {
                                  const n = [...l];
                                  [n[i - 1], n[i]] = [n[i], n[i - 1]];
                                  return n;
                                })
                              }
                            >
                              Move up
                            </button>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => alter((l) => l.filter((x) => x.key !== q.key))}
                            >
                              Remove
                            </button>
                          </div>
                          <details open={Boolean(q.guide)}>
                            <summary>Right answer or marking guide, only for teachers</summary>
                            <textarea
                              rows={3}
                              maxLength={3000}
                              aria-label={`Marking guide for question ${i + 1}`}
                              value={q.guide ?? ''}
                              placeholder="What a full answer contains"
                              onChange={(e) => edit(q.key, { guide: e.target.value })}
                            />
                          </details>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : (
                  <Empty>
                    No question yet. Write the first one, or let AI draft some from your manual. Each question has its
                    own marks.
                  </Empty>
                )}
              </>
            )}
          </>
        ))}
      {at === 2 && (
        <>
          <Field label="Due">
            <input type="datetime-local" value={v.due_at} onChange={set('due_at')} />
          </Field>
          <fieldset className="line-group">
            <legend>After that</legend>
            <label className="check">
              <input type="checkbox" checked={v.allow_late} onChange={(e) => put({ allow_late: e.target.checked })} />
              Accept late work. It is shown as late.
            </label>
          </fieldset>
          {!whole && (
            <Field label="Instructions">
              <textarea
                rows={3}
                maxLength={10000}
                value={v.body}
                onChange={set('body')}
                placeholder="You can leave this empty."
              />
            </Field>
          )}
        </>
      )}
      {at === 3 && (
        <>
          <dl className="check-lines">
            <Line name="For" onEdit={a ? null : () => setAt(0)}>
              {!a && who.branch && <small>{who.branch}</small>}
              <b>
                {who.course.code} {who.course.title}
              </b>
              , {a ? (a.batch ?? 'everyone in the course') : forWhom(who)}
            </Line>
            <Line name="Title" onEdit={() => setAt(0)}>
              {v.title}
            </Line>
            <Line name="Due" onEdit={() => setAt(2)}>
              {dateTime(v.due_at)}.{' '}
              {v.allow_late ? 'Late work is accepted and shown as late.' : 'Late work is not accepted.'}
            </Line>
            {v.body.trim() && (
              <Line name={whole ? 'The task' : 'Instructions'} onEdit={() => setAt(whole ? 1 : 2)}>
                <span className="work-text">{v.body}</span>
              </Line>
            )}
          </dl>
          <h3>
            {whole
              ? `One task, ${plural(total, 'mark')}`
              : `${plural(asked.length, 'question')}, ${plural(total, 'mark')}`}
          </h3>
          {asked.length > 0 && (
            <ol className="q-list">
              {asked.map((q) => (
                <li key={q.key}>
                  <p className="work-text">
                    {q.text} <small>{plural(Number(q.marks), 'mark')}</small>
                  </p>
                  {q.guide && <p className="muted work-text">Guide, not shown to students: {q.guide}</p>}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      {ai && course && (
        <DraftTasks
          c={course}
          start={topicReady(topic) ? topic : undefined}
          known={list.map((q) => q.text)}
          onClose={() => setAi(false)}
          onDone={(some) => {
            add(some);
            setAi(false);
          }}
        />
      )}
    </Builder>
  );
}
/** Written questions from the AI go into the form, where the teacher changes, removes or keeps them. */
function DraftTasks({ c, start, known, onClose, onDone }) {
  const [topic, setTopic] = useState(start ?? firstTopic(c));
  const [v, setV] = useState({ difficulty: 'medium', count: 3, marks: 5 });
  const [source, setSource] = useState({ source: '' });
  const [run, busy] = useAction();
  const toast = useToast();
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const send = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (tooBig(source)) return toast('Files can be at most 4 MB.', true);
    const r = await run(
      () =>
        api(`/courses/${c.id}/assignments/draft`, {
          method: 'POST',
          body: aiBody({ ...v, ...topic, known: known.filter(Boolean).join('\n') }, source),
        }),
      (x) => `${plural(x.questions.length, 'question')} from ${x.generator}. Read them before you set the work.`,
    );
    if (r) onDone(r.questions);
  };
  return (
    <Modal wide title="Write questions with AI" onClose={onClose}>
      <form onSubmit={send}>
        <TopicField topics={c.topics} value={topic} onChange={setTopic} />
        <SourceField
          course={c}
          value={source}
          onChange={setSource}
          hint="Choose a manual or your notes to keep the questions inside what you taught."
        />
        <Field label="Difficulty">
          <select value={v.difficulty} onChange={set('difficulty')}>
            {LEVELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="How many">
          <input type="number" min={1} max={15} required value={v.count} onChange={set('count')} />
        </Field>
        <Field label="Marks for each">
          <input type="number" min={1} max={50} required value={v.marks} onChange={set('marks')} />
        </Field>
        <p className="muted">
          They go into your form, where you can change or remove them. Each comes with a marking guide that students
          never see.
        </p>
        <div className="form-foot">
          <button className="btn primary" disabled={busy}>
            {busy ? 'Writing, up to a minute…' : 'Write the questions'}
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function AssignmentPage() {
  const { id } = useParams();
  const go = useNavigate();
  const staff = useUser().role !== 'student';
  const s = useLoad(`/assignments/${id}`, { progress: staff });
  const [edit, setEdit] = useState(false);
  return (
    <Load state={s} what="this work">
      {(a) => (
        <>
          <Title
            back={['/assessments?kind=written', 'Written work']}
            sub={
              <>
                <Link to={`/courses/${a.course_id}?tab=work`}>
                  {a.code} {a.course}
                </Link>
                {a.batch && `, section ${a.batch}`}
                {a.topic && `, about ${a.topic}`}. {plural(a.max_marks, 'mark')}. {late(a) ? 'Was due' : 'Due'}{' '}
                {dateTime(a.due_at)}.{!a.allow_late && ' Late work is not accepted.'}
              </>
            }
            actions={
              staff && (
                <>
                  <button className="btn" onClick={() => setEdit(true)}>
                    Edit
                  </button>
                  {!a.students.some((x) => x.id) && (
                    <ConfirmButton
                      className="btn danger-text"
                      danger
                      title="Delete this written work?"
                      text="Nobody has handed in work yet, so nothing is lost."
                      yes="Delete it"
                      onYes={async () => {
                        await api(`/assignments/${id}`, { method: 'DELETE' });
                        go('/assessments?kind=written');
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  )}
                </>
              )
            }
          >
            {a.title}
          </Title>
          {a.body && (
            <section>
              <h2>What to do</h2>
              <p className="work-text">{a.body}</p>
            </section>
          )}
          {staff && a.questions.length > 0 && (
            <section>
              <h2>Questions</h2>
              <ol className="tasks-list">
                {a.questions.map((q, i) => (
                  <li key={i}>
                    <p className="work-text">
                      <b>{q.text}</b> <span className="muted">{plural(q.marks, 'mark')}</span>
                    </p>
                    {q.guide && (
                      <details>
                        <summary>Marking guide</summary>
                        <p className="work-text">{q.guide}</p>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {staff ? <Marking a={a} reload={s.reload} /> : <HandIn a={a} reload={s.reload} />}
          {edit && (
            <WorkBuilder
              a={a}
              onClose={() => setEdit(false)}
              onDone={() => {
                setEdit(false);
                s.reload();
              }}
            />
          )}
        </>
      )}
    </Load>
  );
}
/** What a student handed in. `children` draws something under each question, such as the marks field. */
const Work = ({ s, a, children }) => (
  <>
    {a.questions.length > 0 && (
      <ol className="tasks-list">
        {a.questions.map((q, i) => (
          <li key={i}>
            <p className="work-text">
              <b>{q.text}</b>
            </p>
            {s.answers[i] ? <p className="work-text">{s.answers[i]}</p> : <p className="muted">No answer written.</p>}
            {children
              ? children(q, i)
              : s.points && (
                  <p>
                    <b>{num(s.points[i])}</b> of {plural(q.marks, 'mark')}
                  </p>
                )}
          </li>
        ))}
      </ol>
    )}
    {s.body && <p className="work-text">{s.body}</p>}
    {(s.link || s.file_name) && (
      <p className="actions">
        {s.file_name && (
          <a className="btn small" href={`/api/submissions/${s.id}/file`}>
            Download {s.file_name}
          </a>
        )}
        {s.link && (
          <a className="btn small" href={s.link} target="_blank" rel="noopener noreferrer nofollow">
            Open link
          </a>
        )}
      </p>
    )}
  </>
);
function HandIn({ a, reload }) {
  const m = a.mine;
  const [open, setOpen] = useState(!m);
  const [run, busy] = useAction();
  const toast = useToast();
  const send = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (a.questions.length)
      f.set(
        'answers',
        JSON.stringify(
          a.questions.map((_q, i) => {
            const x = f.get(`q${i}`);
            f.delete(`q${i}`);
            return x;
          }),
        ),
      );
    if (!f.get('file')?.size) f.delete('file');
    else if (!/\.pdf$/i.test(f.get('file').name)) return toast('Hand in your file as a PDF.', true);
    else if (f.get('file').size > 4 * 1024 * 1024) return toast('Files can be at most 4 MB.', true);
    if (await run(() => api(`/assignments/${a.id}/submit`, { method: 'POST', body: f }), 'Handed in')) {
      setOpen(false);
      reload();
    }
  };
  if (m?.marked_at)
    return (
      <>
        <section>
          <h2>Your marks</h2>
          <p>
            <b className="big-score">
              {num(m.marks)}
              <i>/{a.max_marks}</i>
            </b>
          </p>
          {m.feedback && <p className="work-text">{m.feedback}</p>}
          <p className="muted">Marked {dateTime(m.marked_at)}</p>
        </section>
        <section>
          <h2>What you handed in</h2>
          <Work s={m} a={a} />
        </section>
      </>
    );
  if (!m && late(a) && !a.allow_late)
    return (
      <div className="notice bad">
        <p>The due date has passed, and late work is not accepted here. Talk to your instructor.</p>
      </div>
    );
  return (
    <>
      {m && (
        <section>
          <h2>
            Handed in {dateTime(m.submitted_at)}
            {m.late && ', late'}
          </h2>
          <Work s={m} a={a} />
          {!open && (
            <button className="btn" onClick={() => setOpen(true)}>
              Replace it
            </button>
          )}
        </section>
      )}
      {open && (
        <section>
          <h2>{m ? 'Replace your work' : 'Hand in your work'}</h2>
          <form onSubmit={send}>
            {a.questions.length > 0 && (
              <ol className="tasks-list">
                {a.questions.map((q, i) => (
                  <li key={i}>
                    <Field
                      label={
                        <span className="work-text">
                          {q.text} <small>{plural(q.marks, 'mark')}</small>
                        </span>
                      }
                    >
                      <textarea name={`q${i}`} rows={5} maxLength={20000} defaultValue={m?.answers[i]} />
                    </Field>
                  </li>
                ))}
              </ol>
            )}
            <Field label={a.questions.length ? 'Anything else for your instructor' : 'Your answer'}>
              <textarea name="body" rows={a.questions.length ? 2 : 7} maxLength={20000} defaultValue={m?.body} />
            </Field>
            <div className="split even">
              <Field label="File" hint="PDF only, up to 4 MB">
                <input type="file" name="file" accept=".pdf,application/pdf" />
              </Field>
              <Field label="Link" hint="For example to your code">
                <input type="url" name="link" placeholder="https://" defaultValue={m?.link ?? ''} />
              </Field>
            </div>
            {m && <p className="muted">The new version replaces the old one completely, including its file.</p>}
            <button className="btn primary" disabled={busy}>
              {busy ? 'Sending…' : 'Hand in'}
            </button>{' '}
            <span className="muted">
              {late(a)
                ? 'This will be shown as late.'
                : `Closes ${when(a.due_at)}. You can replace it until it is marked.`}{' '}
              The same file or the same text from two students is shown to your instructor.
            </span>
          </form>
        </section>
      )}
    </>
  );
}
function Marking({ a, reload }) {
  const [on, setOnly] = useState(null);
  const [sum, setSum] = useState(null),
    [pair, setPair] = useState(null);
  const alike = new Map(
      a.matches
        .filter((m) => m.decision !== 'fine')
        .flatMap((m) => [
          [m.a.submission, m],
          [m.b.submission, m],
        ]),
    ),
    waiting = a.matches.filter((m) => !m.decision);
  const setOn = (x) => {
    setOnly(x);
    setSum(null);
  };
  const [run, busy] = useAction();
  const handed = a.students.filter((x) => x.id),
    marked = handed.filter((x) => x.marked_at),
    queue = handed.filter((x) => !x.marked_at);
  const cur = a.students.find((x) => x.id && x.id === on);
  const save = async (e) => {
    e.preventDefault();
    const f = e.target,
      points = a.questions.map((_q, i) => Number(f[`p${i}`].value));
    if (
      await run(
        () =>
          post(`/submissions/${cur.id}/mark`, {
            ...(points.length ? { points } : { marks: Number(f.marks.value) }),
            feedback: f.feedback.value,
          }),
        `Marked. ${cur.name} can see it now.`,
      )
    ) {
      setOn(queue.find((x) => x.id !== cur.id)?.id ?? null);
      reload();
    }
  };
  return (
    <>
      <Stats
        items={[
          [`${handed.length}/${a.students.length}`, 'handed in'],
          [queue.length, 'to mark', queue.length ? 'warn' : ''],
          [
            marked.length
              ? `${Math.round(marked.reduce((n, x) => n + (100 * x.marks) / a.max_marks, 0) / marked.length)}%`
              : '–',
            'average',
          ],
          [handed.filter((x) => x.late).length, 'late'],
          ...(a.matches.length ? [[waiting.length, 'to compare', waiting.length ? 'warn' : '']] : []),
        ]}
      />
      {a.matches.length > 0 && (
        <section>
          <h2>{waiting.length ? `${plural(waiting.length, 'pair')} with the same work` : 'Compared'}</h2>
          <p className="muted">Look at these before you give marks. The students are not told.</p>
          <Matches list={a.matches} onOpen={setPair} />
        </section>
      )}
      {pair && <Compare id={pair} onClose={() => setPair(null)} onDone={reload} />}
      <section>
        <div className="head-row">
          <h2>Students</h2>
          {queue.length > 0 && (
            <button className="btn primary" onClick={() => setOn(queue[0].id)}>
              Start marking
            </button>
          )}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Roll no.</th>
                <th>Name</th>
                <th>Handed in</th>
                <th className="n">Marks</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {a.students.map((x) => (
                <tr key={x.student_id}>
                  <td className="code">{x.roll_no}</td>
                  <td>
                    <Link to={`/courses/${a.course_id}/students/${x.student_id}`}>{x.name}</Link>
                  </td>
                  <td>
                    {x.id ? (
                      <>
                        {dateTime(x.submitted_at)}
                        {x.late && <small className="fail">late</small>}
                        {alike.has(x.id) && (
                          <button
                            type="button"
                            className="link-btn alike-tag"
                            onClick={() => setPair(alike.get(x.id).id)}
                          >
                            {alike.get(x.id).decision ? 'copied' : 'same as another'}
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="muted">{late(a) ? 'Missing' : 'Not yet'}</span>
                    )}
                  </td>
                  <td className="n">
                    {x.marked_at ? (
                      <>
                        <Mark pct={(100 * x.marks) / a.max_marks} />{' '}
                        <small>
                          {num(x.marks)}/{a.max_marks}
                        </small>
                      </>
                    ) : (
                      '–'
                    )}
                  </td>
                  <td className="n">
                    {x.id && (
                      <button className="btn small" onClick={() => setOn(x.id)}>
                        {x.marked_at ? 'See or change' : 'Mark'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {cur && (
        <Modal wide title={`${cur.name}, ${cur.roll_no}`} onClose={() => setOn(null)}>
          <form
            key={cur.id}
            onSubmit={save}
            onInput={(e) =>
              setSum(a.questions.reduce((n, _q, i) => n + (Number(e.currentTarget[`p${i}`]?.value) || 0), 0))
            }
          >
            <Work s={cur} a={a}>
              {a.questions.length > 0 &&
                ((q, i) => (
                  <div className="give">
                    <label>
                      Marks{' '}
                      <input
                        name={`p${i}`}
                        type="number"
                        min={0}
                        max={q.marks}
                        step={0.5}
                        required
                        autoFocus={!i}
                        defaultValue={cur.points?.[i] ?? (cur.answers[i] ? '' : 0)}
                      />{' '}
                      of {num(q.marks)}
                    </label>
                    {q.guide && (
                      <details>
                        <summary>Marking guide</summary>
                        <p className="work-text">{q.guide}</p>
                      </details>
                    )}
                  </div>
                ))}
            </Work>
            {a.questions.length ? (
              <p className="sum">
                Together <b>{num(sum ?? cur.marks ?? 0)}</b> of {a.max_marks}
              </p>
            ) : (
              <Field label={`Marks of ${a.max_marks}`}>
                <input
                  name="marks"
                  type="number"
                  min={0}
                  max={a.max_marks}
                  step={0.5}
                  required
                  autoFocus
                  defaultValue={cur.marks ?? ''}
                />
              </Field>
            )}
            <Field label="Feedback" hint="The student sees it at once.">
              <textarea name="feedback" rows={5} maxLength={4000} defaultValue={cur.feedback ?? ''} />
            </Field>
            <div className="form-foot">
              <button className="btn primary" disabled={busy}>
                {queue.some((x) => x.id !== cur.id) ? 'Save and next' : 'Save'}
              </button>
              <button type="button" className="link-btn" onClick={() => setOn(null)}>
                Close
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
