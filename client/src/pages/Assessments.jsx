import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, dateTime, forInput, plural, post, useLoad, when } from '../api.js';
import { AudienceFields, Builder, Line, forWhom, useAudience } from '../build.jsx';
import { ConfirmButton, Empty, Field, Load, Phase, Stats, Tabs, Title, useAction } from '../ui.jsx';
import { NumberField, TopicField, outOfForm, topicName } from '../questions.jsx';
import { Key, Rich } from '../answer.jsx';
import { Studio, asLine, forServer, lineProblem } from '../studio.jsx';
import { Meter } from '../charts.jsx';
import { useUser } from '../session.jsx';
import { StudentTests } from './Tests.jsx';
import { AssignmentList, WorkBuilder } from './Assignments.jsx';

const KINDS = [
  ['tests', 'Assessment tests'],
  ['written', 'Written work'],
];
/**
 * Everything students are asked to do, in one place: tests that mark themselves, and work a teacher marks.
 * `make` opens the window for a new or an unfinished one.
 */
export default function AssessmentsPage({ make }) {
  const staff = useUser().role !== 'student',
    { id } = useParams(),
    { state } = useLocation(),
    go = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') === 'written' ? 'written' : 'tests',
    written = kind === 'written',
    here = `/assessments${written ? '?kind=written' : ''}`;
  const close = () => go(state?.from ?? here),
    course = Number(params.get('course')) || undefined;
  return (
    <>
      <Title
        sub={
          staff
            ? written
              ? 'Students type answers or hand in a file, and you give the marks.'
              : 'Tests with a clock. Marks are given by themselves.'
            : 'What you can sit, what is coming up, and your results.'
        }
        actions={
          staff ? (
            <Link className="btn primary" to={`/assessments/new${written ? '?kind=written' : ''}`}>
              {written ? 'New written work' : 'New assessment'}
            </Link>
          ) : (
            <Link className="btn" to="/calendar">
              Calendar
            </Link>
          )
        }
      >
        Assessments
      </Title>
      <Tabs
        items={KINDS}
        value={kind}
        onChange={(k) => setParams(k === 'written' ? { kind: k } : {}, { replace: true })}
      />
      {written ? <AssignmentList /> : staff ? <StaffTests /> : <StudentTests />}
      {make === 'new' &&
        (written ? (
          <WorkBuilder start={course} onClose={close} onDone={(w) => go(w.made > 1 ? here : `/assignments/${w.id}`)} />
        ) : (
          <AssessmentBuilder start={course} onClose={close} />
        ))}
      {make === 'edit' && <Unfinished key={id} id={id} onClose={close} />}
    </>
  );
}
function Unfinished({ id, onClose }) {
  const s = useLoad(`/assessments/${id}`, { live: false });
  if (s.error) return <Load state={s} what="this assessment" />;
  return !s.data ? null : s.data.status === 'draft' ? (
    <AssessmentBuilder a={s.data} onClose={onClose} />
  ) : (
    <Navigate to={`/assessments/${id}`} replace />
  );
}

const STATES = [
  ['', 'All', () => true],
  ['open', 'Open', (a) => a.phase === 'open'],
  ['scheduled', 'Coming up', (a) => a.phase === 'scheduled'],
  ['draft', 'Drafts', (a) => a.phase === 'draft'],
  ['release', 'Results to release', (a) => a.phase === 'closed' && !a.released],
  ['done', 'Finished', (a) => a.released],
];
const NEXT = {
  draft: ['Go on', '/edit'],
  scheduled: ['Details', ''],
  open: ['Live view', '/live'],
  closed: ['Report', ''],
};
/** All assessment tests of a teacher, a department or the college. On a course page only those of the course. */
export function StaffTests({ course }) {
  const me = useUser(),
    s = useLoad(course ? `/courses/${course.id}/assessments` : '/assessments');
  const { pathname, search: query } = useLocation();
  const [f, setF] = useState({ state: '', search: '', branch: '', course: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'branch' && { course: '' }) });
  const drop = async (a) => {
    await api(`/assessments/${a.id}`, { method: 'DELETE' });
    await s.reload();
  };
  return (
    <Load state={s} what="the assessments">
      {(all) => {
        const branches =
          me.main && !course
            ? [...new Map(all.filter((a) => a.department_id).map((a) => [a.department_id, a.department])).entries()]
            : [];
        const inBranch = all.filter((a) => !f.branch || String(a.department_id) === f.branch),
          courses = [...new Map(inBranch.map((a) => [a.code, a.course])).entries()].sort();
        const mine = inBranch.filter(
          (a) =>
            (!f.course || a.code === f.course) &&
            `${a.title} ${a.code} ${a.course}`.toLowerCase().includes(f.search.toLowerCase()),
        );
        const list = mine.filter(STATES.find(([k]) => k === f.state)[2]),
          n = (k) => all.filter(STATES.find(([x]) => x === k)[2]).length;
        if (!all.length)
          return (
            <Empty
              action={
                <Link
                  className="btn primary"
                  to={`/assessments/new${course ? `?course=${course.id}` : ''}`}
                  state={{ from: pathname + query }}
                >
                  New assessment
                </Link>
              }
            >
              No assessment yet. Choose who it is for, add the questions, and set it. Students see it at once.
            </Empty>
          );
        return (
          <>
            {!course && (
              <Stats
                items={[
                  [n('open'), 'open now'],
                  [n('scheduled'), 'coming up'],
                  [n('release'), 'results to release', n('release') ? 'warn' : ''],
                  [n('draft'), n('draft') === 1 ? 'draft' : 'drafts'],
                ]}
              />
            )}
            <div className="filters">
              {!course && (
                <input
                  type="search"
                  placeholder="Search title or course"
                  aria-label="Search assessments"
                  value={f.search}
                  onChange={set('search')}
                />
              )}
              {branches.length > 1 && (
                <select aria-label="Branch" value={f.branch} onChange={set('branch')}>
                  <option value="">All branches</option>
                  {branches.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
              {!course && courses.length > 1 && (
                <select aria-label="Course" value={f.course} onChange={set('course')}>
                  <option value="">All courses</option>
                  {courses.map(([c, t]) => (
                    <option key={c} value={c}>
                      {c} {t}
                    </option>
                  ))}
                </select>
              )}
              {course && (
                <>
                  <span className="grow" />
                  <Link
                    className="btn primary"
                    to={`/assessments/new?course=${course.id}`}
                    state={{ from: pathname + query }}
                  >
                    New assessment
                  </Link>
                </>
              )}
            </div>
            <div className="chips" role="group" aria-label="Which ones">
              {STATES.map(([k, l, is]) => (
                <button key={k} type="button" aria-pressed={f.state === k} onClick={() => setF({ ...f, state: k })}>
                  {l} <span>{mine.filter(is).length}</span>
                </button>
              ))}
            </div>
            {list.length ? (
              <div className="scroll">
                <table className="all-tests">
                  <thead>
                    <tr>
                      <th>Assessment</th>
                      <th>For</th>
                      <th>When</th>
                      <th>Handed in</th>
                      <th className="n">Average</th>
                      <th>State</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((a) => {
                      const [label, to] = NEXT[a.phase];
                      return (
                        <tr key={a.id}>
                          <td>
                            <Link to={`/assessments/${a.id}${a.phase === 'draft' ? '/edit' : ''}`}>{a.title}</Link>
                            <small>
                              {!course && `${a.code} ${a.course} · `}
                              {plural(a.question_count, 'question')}
                              {a.pool_count > a.question_count && ` of ${a.pool_count}`} · {a.duration_min} min
                              {a.entry_code && ' · code'}
                            </small>
                          </td>
                          <td>
                            {a.sections ?? 'Whole course'}
                            {me.main && !course && a.department_code && <small>{a.department_code}</small>}
                          </td>
                          <td>
                            {a.phase === 'draft' ? (
                              <span className="muted">Not set yet</span>
                            ) : a.phase === 'scheduled' ? (
                              `Opens ${when(a.opens_at)}`
                            ) : a.phase === 'open' ? (
                              `Closes ${when(a.closes_at)}`
                            ) : (
                              dateTime(a.closes_at)
                            )}
                          </td>
                          <td>
                            {['draft', 'scheduled'].includes(a.phase) ? (
                              '–'
                            ) : (
                              <span className="half">
                                <Meter
                                  pct={a.students ? (100 * a.submissions) / a.students : 0}
                                  label={`${a.submissions} of ${a.students} handed in`}
                                />
                                {a.submissions}/{a.students}
                              </span>
                            )}
                          </td>
                          <td className="n">{a.average == null ? '–' : `${a.average}%`}</td>
                          <td>
                            <Phase a={a} />
                          </td>
                          <td className="n">
                            <span className="row-acts">
                              {a.phase === 'draft' && (
                                <ConfirmButton
                                  className="btn small danger-text"
                                  danger
                                  title={`Delete the draft “${a.title}”?`}
                                  text="Its questions stay in the question bank."
                                  yes="Delete draft"
                                  onYes={() => drop(a)}
                                >
                                  Delete
                                </ConfirmButton>
                              )}
                              <Link className="btn small" to={`/assessments/${a.id}${to}`}>
                                {a.phase === 'closed' && !a.released ? 'Release' : label}
                              </Link>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>No assessment matches.</Empty>
            )}
          </>
        );
      }}
    </Load>
  );
}

const HOUR = 36e5,
  LENGTHS = [
    ['1 hour', HOUR],
    ['1 day', 24 * HOUR],
    ['3 days', 72 * HOUR],
    ['1 week', 168 * HOUR],
  ];
/** Easy to say and to type: no O and 0, no I and 1. */
const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('');
const Group = ({ title, children }) => (
  <section className="rule-group">
    <h3>{title}</h3>
    {children}
  </section>
);
const Tick = ({ on, onChange, note, children }) => (
  <label className="tick">
    <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
    <span>
      {children}
      {note && <small>{note}</small>}
    </span>
  </label>
);

function AssessmentBuilder({ a, start, onClose }) {
  const go = useNavigate(),
    [run, busy] = useAction();
  const who = useAudience({
    fixed: a && { id: a.course_id, code: a.course_code, title: a.course_title, batches: a.choices },
    start: a ? { sections: a.batches.length ? a.batches.map((b) => b.id) : undefined } : { course: start },
  });
  const cid = who.course?.id,
    bankPath = cid && `/courses/${cid}/questions?status=approved&pool=exam`;
  const full = useLoad(cid ? `/courses/${cid}` : null, { live: false }),
    stock = useLoad(bankPath || null, { live: false });
  const course = full.data?.id === cid ? full.data : null,
    bank = stock.of === bankPath ? (stock.data?.questions ?? []) : [],
    ai = stock.of === bankPath ? stock.data?.ai : null;
  const [at, setAt] = useState(a ? 1 : 0),
    [dirty, setDirty] = useState(false),
    [plain, setPlain] = useState(false);
  const [v, setV] = useState(() => ({
    title: a?.title ?? '',
    instructions: a?.instructions ?? '',
    duration_min: a?.duration_min ?? 20,
    pass_pct: a?.pass_pct ?? 40,
    negative_pct: a?.negative_pct ?? 0,
    shuffle: a?.shuffle ?? true,
    release_mode: a?.release_mode ?? 'manual',
    max_attempts: a?.max_attempts ?? 1,
    guard: a?.guard ?? false,
    partial: a?.partial ?? false,
    draw: a?.draw ?? null,
    entry_code: a?.entry_code ?? null,
    one_way: a?.one_way ?? false,
    calculator: a?.calculator ?? false,
    now: !a || new Date(a.opens_at) <= Date.now(),
    opens_at: forInput(a?.opens_at ?? Date.now() + HOUR),
    closes_at: forInput(a && new Date(a.closes_at) > Date.now() ? a.closes_at : Date.now() + 168 * HOUR),
  }));
  // The paper and its topic belong to a course. Looking at another course and coming back does not lose them.
  const [papers, setPapers] = useState(() => (a ? { [a.course_id]: a.questions.map(asLine) } : {})),
    [topics, setTopics] = useState({});
  const list = papers[cid] ?? [],
    topic = topics[cid] ?? {};
  const put = (x) => {
      setDirty(true);
      setV({ ...v, ...x });
    },
    set = (k, n) => (e) => put({ [k]: n ? Number(e.target.value) : e.target.value });
  const alter = (fn) => {
    setDirty(true);
    setPapers((p) => ({ ...p, [cid]: fn(p[cid] ?? []) }));
  };
  const total = list.reduce((n, x) => n + (x.marks || 0), 0),
    even = new Set(list.map((x) => x.marks)).size < 2,
    some = v.draw !== null,
    each = some ? Math.min(v.draw, list.length) : list.length;
  const opens = v.now ? Date.now() : +new Date(v.opens_at),
    closes = +new Date(v.closes_at),
    broken = list.findIndex(lineProblem);
  const wrong =
    closes <= opens
      ? 'The closing time must be after the opening time.'
      : closes <= Date.now()
        ? 'The closing time has passed.'
        : !(v.duration_min >= 1 && v.duration_min <= 1440 && v.pass_pct >= 1 && v.pass_pct <= 100)
          ? 'Fill in the minutes and the pass mark.'
          : some && !(v.draw >= 1 && v.draw <= 100)
            ? 'Say how many questions each student gets.'
            : v.entry_code !== null && !/^[a-z0-9]{4,12}$/i.test(v.entry_code)
              ? 'The entry code needs 4 to 12 letters or numbers.'
              : '';
  const mixed =
    some && v.draw < list.length && !even
      ? 'When each student gets other questions, all of them need the same marks.'
      : '';
  const steps = [
    ['For whom', Boolean(who.ready && v.title.trim() && course), who.course?.code],
    ['Questions', list.length > 0 && broken < 0, list.length ? `${list.length}, ${plural(total, 'mark')}` : ''],
    ['Time and rules', !wrong && !mixed, `${v.duration_min || 0} min`],
    ['Check', false],
  ];
  const why = [
    !who.course ? '' : !who.s.ready ? 'Choose at least one section.' : !v.title.trim() ? 'Give it a title.' : '',
    broken < 0 ? 'Add at least one question.' : `Question ${broken + 1}: ${lineProblem(list[broken])}`,
    wrong || mixed,
    '',
  ][at];
  const save = async (publish) => {
    const { now: _n, ...rules } = v,
      body = {
        ...rules,
        title: v.title.trim() || 'Untitled assessment',
        entry_code: v.entry_code || null,
        batch_ids: who.ids,
        opens_at: new Date(opens).toISOString(),
        closes_at: new Date(closes).toISOString(),
        questions: list.map(forServer),
      };
    let id = a?.id;
    const ok = await run(
      async () => {
        const r = await (a
          ? api(`/assessments/${id}`, { method: 'PUT', body })
          : post(`/courses/${cid}/assessments`, body));
        id ??= r.id;
        // From here the new questions are in the bank. A second save must change them, not write them again.
        setPapers((p) => ({ ...p, [cid]: list.map((x, i) => ({ ...x, id: r.questions[i], changed: false })) }));
        if (publish)
          try {
            await post(`/assessments/${id}/publish`);
          } catch (e) {
            if (!a) go(`/assessments/${id}/edit`, { replace: true });
            throw e;
          }
      },
      publish ? `Set for ${forWhom(who)}. They are told now.` : 'Draft saved',
    );
    if (ok) publish ? go(`/assessments/${id}`) : onClose();
  };
  // A question that is half written cannot be kept, because the bank only takes whole ones.
  const keep = who.ready && course && !wrong && broken < 0 && dirty ? () => save(false) : null;
  return (
    <Builder
      title={a ? 'Go on with this assessment' : 'New assessment'}
      steps={steps}
      at={at}
      go={setAt}
      ready={steps[at][1]}
      why={why}
      dirty={dirty}
      onClose={onClose}
      keep={keep}
      wide={at === 1}
      foot={
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => save(false)}>
            Save draft
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !steps.slice(0, 3).every((s) => s[1])}
            onClick={() => save(true)}
          >
            {busy ? 'Setting…' : 'Set assessment'}
          </button>
        </>
      }
    >
      {at === 0 && (
        <>
          <AudienceFields a={who} />
          <Field label="Title">
            <input
              maxLength={200}
              value={v.title}
              onChange={set('title')}
              placeholder="For example: Unit 2, supervised learning"
            />
          </Field>
          {course && (
            <TopicField
              none
              topics={course.topics}
              value={topic}
              onChange={(t) => {
                setDirty(true);
                setTopics({ ...topics, [cid]: t });
              }}
              hint="New questions start with this topic. Each question can have another one."
            />
          )}
          <Field label="Instructions">
            <textarea
              rows={3}
              maxLength={3000}
              value={v.instructions}
              onChange={set('instructions')}
              placeholder="What students read before they start. You can leave this empty."
            />
          </Field>
        </>
      )}
      {at === 1 &&
        (course ? (
          <Studio
            key={cid}
            course={course}
            bank={bank}
            ai={ai}
            loading={stock.of !== bankPath}
            list={list}
            alter={alter}
            topic={topicName(course, topic)}
            reload={() => {
              full.reload();
              stock.reload();
            }}
          />
        ) : (
          <p className="loading" role="status">
            Loading the course…
          </p>
        ))}
      {at === 2 && (
        <>
          <Group title="When">
            <fieldset className="line-group">
              <legend>Opens</legend>
              <div className="seg" role="group" aria-label="Opens">
                <button type="button" aria-pressed={v.now} onClick={() => put({ now: true })}>
                  As soon as it is set
                </button>
                <button type="button" aria-pressed={!v.now} onClick={() => put({ now: false })}>
                  At a set time
                </button>
              </div>
              {!v.now && (
                <input
                  type="datetime-local"
                  required
                  aria-label="Opening time"
                  value={v.opens_at}
                  onChange={set('opens_at')}
                />
              )}
            </fieldset>
            <fieldset className="line-group">
              <legend>Closes</legend>
              <input
                type="datetime-local"
                required
                aria-label="Closing time"
                value={v.closes_at}
                onChange={set('closes_at')}
              />
              <div className="topic-list">
                {LENGTHS.map(([l, ms]) => (
                  <button type="button" key={l} onClick={() => put({ closes_at: forInput(opens + ms) })}>
                    {l} after opening
                  </button>
                ))}
              </div>
            </fieldset>
            <NumberField
              label="Minutes"
              quick={[
                ...new Set([
                  ...(list.length && list.length <= 1440 ? [list.length] : []),
                  15,
                  30,
                  45,
                  60,
                  90,
                  120,
                  180,
                ]),
              ].sort((x, y) => x - y)}
              min={1}
              max={1440}
              value={v.duration_min}
              onChange={(duration_min) => put({ duration_min })}
              hint={`You choose the time.${list.length ? ` ${plural(list.length, 'minute')} would be one for each question.` : ''} The clock of each student starts when that student starts, and a refresh does not stop it.`}
            />
            <Field label="Attempts" hint={v.max_attempts > 1 ? 'The best attempt counts.' : ''}>
              <select value={v.max_attempts} onChange={set('max_attempts', true)}>
                <option value={1}>One</option>
                {[2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    Up to {n}
                  </option>
                ))}
              </select>
            </Field>
          </Group>
          <Group title="Marks">
            <Field label="Pass mark, %">
              <input
                type="number"
                min={1}
                max={100}
                required
                value={v.pass_pct || ''}
                onChange={set('pass_pct', true)}
              />
            </Field>
            <Field label="Wrong answers">
              <select value={v.negative_pct} onChange={set('negative_pct', true)}>
                <option value={0}>No marks are taken away</option>
                <option value={25}>Lose a quarter of the marks</option>
                <option value={33}>Lose a third of the marks</option>
              </select>
            </Field>
            <Field label="Right answers" hint="Nobody sees them while the assessment is open.">
              <select value={v.release_mode} onChange={set('release_mode')}>
                <option value="manual">Shown when I release the results</option>
                <option value="on_close">Shown as soon as it closes</option>
              </select>
            </Field>
            {list.some((x) => x.kind === 'multi') && (
              <Tick
                on={v.partial}
                onChange={(partial) => put({ partial })}
                note="Two of three right options get two thirds of the marks. One wrong option gets none."
              >
                Part of the marks when only some right options are chosen
              </Tick>
            )}
          </Group>
          <Group title="The exam">
            <Tick
              on={some}
              onChange={(x) => put({ draw: x ? Math.max(1, Math.min(100, Math.ceil(list.length / 2))) : null })}
              note="They are drawn over all topics, so neighbours get other questions of the same weight."
            >
              Each student gets only some of the questions
            </Tick>
            {some && (
              <div className="under">
                <label>
                  Each student gets{' '}
                  <input
                    type="number"
                    min={1}
                    max={Math.min(100, list.length)}
                    value={v.draw || ''}
                    onChange={set('draw', true)}
                  />{' '}
                  of {list.length}
                </label>
                {mixed && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => alter((l) => l.map((x) => ({ ...x, marks: 1 })))}
                  >
                    Give every question 1 mark
                  </button>
                )}
              </div>
            )}
            <Tick on={v.shuffle} onChange={(shuffle) => put({ shuffle })}>
              Another order of questions and options for each student
            </Tick>
            <Tick
              on={v.one_way}
              onChange={(one_way) => put({ one_way })}
              note="Students cannot look at later questions or go back to earlier ones."
            >
              One question at a time
            </Tick>
            <Tick on={v.calculator} onChange={(calculator) => put({ calculator })}>
              A calculator on the page
            </Tick>
          </Group>
          <Group title="Safety">
            <Tick
              on={v.entry_code !== null}
              onChange={(x) => put({ entry_code: x ? newCode() : null })}
              note="Only students who are in the room can begin. You find the code in the live view."
            >
              An entry code to begin
            </Tick>
            {v.entry_code !== null && (
              <div className="under">
                <label>
                  Code{' '}
                  <input
                    className="code-in"
                    maxLength={12}
                    value={v.entry_code}
                    onChange={(e) => put({ entry_code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                  />
                </label>
                <button type="button" className="link-btn" onClick={() => put({ entry_code: newCode() })}>
                  Another one
                </button>
              </div>
            )}
            <Tick
              on={v.guard}
              onChange={(guard) => put({ guard })}
              note="Leaving the page, a second device and equal wrong answers are always noted."
            >
              Exam mode: full screen, no copying or right click
            </Tick>
          </Group>
        </>
      )}
      {at === 3 && (
        <>
          <dl className="check-lines">
            <Line name="For" onEdit={() => setAt(0)}>
              {who.branch && <small>{who.branch}</small>}
              <b>
                {who.course.code} {who.course.title}
              </b>
              , {forWhom(who)}
            </Line>
            <Line name="Title" onEdit={() => setAt(0)}>
              {v.title}
            </Line>
            <Line name="Time" onEdit={() => setAt(2)}>
              {v.now ? 'Opens as soon as you set it' : `Opens ${dateTime(opens)}`}, closes {dateTime(closes)}.{' '}
              {plural(v.duration_min, 'minute')} to write, {plural(v.max_attempts, 'attempt')}.
            </Line>
            <Line name="Marks" onEdit={() => setAt(2)}>
              Pass at {v.pass_pct}%.{' '}
              {v.negative_pct ? `A wrong answer costs ${v.negative_pct}% of its marks.` : 'Wrong answers cost nothing.'}{' '}
              Right answers are shown{' '}
              {v.release_mode === 'manual' ? 'when you release the results' : 'as soon as it closes'}.
            </Line>
            <Line name="The exam" onEdit={() => setAt(2)}>
              {[
                each < list.length
                  ? `Each student gets ${each} of ${list.length} questions`
                  : 'Every student gets all questions',
                v.one_way && 'one at a time, with no way back',
                v.calculator && 'with a calculator',
                v.guard && 'in full screen',
              ]
                .filter(Boolean)
                .join(', ')}
              .
              {v.entry_code && (
                <>
                  {' '}
                  Entry code <b className="code">{v.entry_code}</b>.
                </>
              )}
            </Line>
          </dl>
          <div className="head-row">
            <h3>
              {plural(list.length, 'question')}, {plural(total, 'mark')}
            </h3>
            <button type="button" className="link-btn" onClick={() => setPlain(!plain)}>
              {plain ? 'Show the right answers' : 'See it as a student'}
            </button>
          </div>
          <ol className="q-list">
            {list.map((x) => (
              <li key={x.uid}>
                <p>
                  <Rich text={x.text} /> <small>{plural(x.marks, 'mark')}</small>
                </p>
                <Key q={{ ...x, ...outOfForm(x) }} answers={!plain} />
              </li>
            ))}
          </ol>
          <p className="hint">
            After you set it, the questions and rules stay as they are. Students get a message on their page and by
            email.
          </p>
        </>
      )}
    </Builder>
  );
}
