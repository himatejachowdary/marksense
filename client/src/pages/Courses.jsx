import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, date, dateTime, plural, post, useDebounced, useLoad } from '../api.js';
import { Avatar, ConfirmButton, Empty, Field, Load, Mark, Modal, Tabs, Title, useAction, useToast } from '../ui.jsx';
import { FileText, Link2, StickyNote } from 'lucide-react';
import { Meter } from '../charts.jsx';
import { useUser } from '../session.jsx';

import Questions from './Questions.jsx';
import { DoubtList } from './Doubts.jsx';
import Sections from './Sections.jsx';
import { SectionPicker, SectionSwitch, useSections } from '../sections.jsx';
import Polls from './Polls.jsx';
import { ClassList } from './Classes.jsx';
import { AssignmentList } from './Assignments.jsx';
import { StaffTests } from './Assessments.jsx';
import { StudentTests } from './Tests.jsx';
import { TopicField, firstTopic } from '../questions.jsx';

export function CourseList() {
  const user = useUser();
  const [search, setSearch] = useState('');
  const s = useLoad(`/courses?search=${encodeURIComponent(useDebounced(search))}`);
  return (
    <>
      <Title>Courses</Title>
      <div className="filters">
        <input
          type="search"
          placeholder="Search courses"
          aria-label="Search courses"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Load state={s} what="courses">
        {(list) =>
          list.length ? (
            <ul className="courses">
              {list.map((c) => (
                <li key={c.id}>
                  <Link to={`/courses/${c.id}`}>
                    <span className="course-top">
                      <span className="code-tile">{c.code}</span>
                      {c.open_assessments > 0 && (
                        <small>
                          <b>{plural(c.open_assessments, 'open assessment')}</b>
                        </small>
                      )}
                    </span>
                    <h2>{c.title}</h2>
                    <small>
                      {user.role === 'instructor' && c.batches.length
                        ? c.batches.map((b) => `${b.name} (${b.students})`).join(', ')
                        : `${c.batches.length ? `${c.batches.map((b) => b.name).join(', ')} · ` : ''}${c.instructor_name ?? 'No instructor yet'}`}
                    </small>
                    <p className="muted">{c.description}</p>
                    <div className="course-low">
                      {c.progress != null && (
                        <span className="done-line">
                          <Meter wide pct={c.progress} label={`${c.progress}% done`} />
                          <b>{c.progress}%</b>
                        </span>
                      )}
                      <small>
                        {user.role !== 'student' && `${plural(c.students, 'student')} · `}
                        {plural(c.materials, 'material')}
                        {c.pending_questions > 0 && (
                          <b className="fail"> · {plural(c.pending_questions, 'question')} to review</b>
                        )}
                        {c.average != null && ` · average ${c.average}%`}
                      </small>
                      <span className="open-book">
                        {user.role !== 'student'
                          ? 'Open course'
                          : c.progress === 100
                            ? 'Read again'
                            : c.progress
                              ? 'Continue'
                              : 'Start this course'}{' '}
                        →
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>
              {search
                ? `No course matches “${search}”.`
                : user.role === 'student'
                  ? 'You are not enrolled in any course yet. Your admin adds you.'
                  : user.role === 'admin'
                    ? 'No courses yet. Add them under Courses in the menu.'
                    : 'No courses are assigned to you yet. Your admin assigns them.'}
            </Empty>
          )
        }
      </Load>
    </>
  );
}

export function CoursePage() {
  const { id } = useParams();
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const staff = user.role !== 'student';
  const s = useLoad(`/courses/${id}`);
  const tab = params.get('tab') || 'materials';
  const items = (c) => [
    ['materials', 'Materials'],
    ['classes', 'Classes'],
    ['assessments', 'Assessments'],
    ['work', 'Written work'],
    ['news', 'Announcements'],
    ['doubts', 'Doubts'],
    ['polls', 'Polls'],
    ...(staff
      ? [
          ['questions', 'Question bank'],
          ...(c.batches.length ? [['sections', 'Sections']] : []),
          ['register', 'Register'],
        ]
      : []),
  ];
  return (
    <Load state={s} what="this course">
      {(c) => {
        const next = c.materials.find((m) => m.read_pct < 100);
        return (
          <>
            <div className="course-head">
              <Title
                back={['/courses', 'Courses']}
                sub={`${c.code}${c.instructor_name && user.role !== 'instructor' ? `, taught by ${c.instructor_name}` : ''}${c.batches.length ? `. ${c.batches.length > 1 ? 'Sections' : 'Section'} ${c.batches.map((b) => b.name).join(', ')}` : ''}${c.department && user.role === 'admin' ? `. ${c.department}` : ''}`}
                actions={
                  !staff &&
                  next && (
                    <Link className="btn primary" to={`/materials/${next.id}`}>
                      {next.read_pct ? 'Continue' : 'Read next'}: {next.title}
                    </Link>
                  )
                }
              >
                {c.title}
              </Title>
              {c.progress != null && (
                <div className="course-done">
                  <strong>{c.progress}%</strong>
                  <Meter wide pct={c.progress} label={`${c.progress}% done`} />
                  <small>
                    {staff
                      ? 'of the work done, over the whole class'
                      : 'done. Materials you read and assessments you take count.'}
                  </small>
                </div>
              )}
            </div>
            {c.archived && (
              <div className="notice">
                <p>This course is archived. You can read it, but not change it.</p>
              </div>
            )}
            <Tabs items={items(c)} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
            {tab === 'materials' && <Materials course={c} staff={staff} reload={s.reload} />}
            {tab === 'news' && <News course={c} staff={staff} />}
            {tab === 'classes' && <ClassList course={c} />}
            {tab === 'work' && <AssignmentList course={c} />}
            {tab === 'polls' && <Polls course={c} />}
            {tab === 'sections' && staff && <Sections course={c} />}
            {tab === 'doubts' && <DoubtList course={c} />}
            {tab === 'questions' && staff && <Questions course={c} reload={s.reload} />}
            {tab === 'assessments' && (staff ? <StaffTests course={c} /> : <StudentTests course={c} />)}
            {tab === 'register' && staff && <Register course={c} />}
          </>
        );
      }}
    </Load>
  );
}

function Materials({ course, staff, reload }) {
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const hit = (m) => `${m.title} ${m.topic ?? ''}`.toLowerCase().includes(search.toLowerCase());
  const groups = [
    ...course.topics.map((t) => ({ ...t, list: course.materials.filter((m) => m.topic_id === t.id && hit(m)) })),
    { id: 0, name: 'Other', list: course.materials.filter((m) => !m.topic_id && hit(m)) },
  ].filter((g) => g.list.length || (staff && g.id && !search));
  return (
    <>
      <div className="filters">
        <input
          type="search"
          placeholder="Search materials"
          aria-label="Search materials"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span className="grow" />
        {staff && (
          <>
            <TopicManager course={course} reload={reload} />
            <button className="btn primary" onClick={() => setAdding(true)}>
              Add material
            </button>
          </>
        )}
      </div>
      {!groups.length && (
        <Empty>
          {search
            ? `Nothing matches “${search}”.`
            : staff
              ? 'Start by adding the topics of this course. Materials and questions belong to topics.'
              : 'Your instructor has not added materials yet.'}
        </Empty>
      )}
      {groups.map((g) => (
        <section key={g.id} className="group">
          <h2>{g.name}</h2>
          {g.list.length ? (
            <ul className="list">
              {g.list.map((m) => (
                <li key={m.id}>
                  <KindIcon kind={m.kind} />
                  <div className="grow">
                    <Link to={`/materials/${m.id}`}>{m.title}</Link>
                    <small>
                      {{ note: 'Note', file: m.file_name, link: 'Link' }[m.kind]} · {date(m.created_at)}
                      {staff && ` · read by ${plural(m.readers, 'student')}`}
                      {staff &&
                        m.kind === 'file' &&
                        !(m.text_length > 200) &&
                        ' · no readable text, so AI cannot use it'}
                    </small>
                  </div>
                  {!staff &&
                    (m.read_pct === 100 ? (
                      <span className="pass">✓ Read</span>
                    ) : m.opened ? (
                      <span className="half">
                        <Meter pct={m.read_pct} label={`${m.read_pct}% read`} />
                        {m.read_pct}%
                      </span>
                    ) : (
                      <span className="tag">New</span>
                    ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No materials yet.</p>
          )}
        </section>
      ))}
      {adding && (
        <AddMaterial
          course={course}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </>
  );
}
const KINDS = { note: StickyNote, file: FileText, link: Link2 };
const KindIcon = ({ kind }) => {
  const I = KINDS[kind];
  return (
    <span className={`kind ${kind}`}>
      <I size={19} aria-hidden="true" />
    </span>
  );
};
function News({ course, staff }) {
  const forWhom = useSections(course);
  const s = useLoad(`/courses/${course.id}/announcements`);
  const [run, busy] = useAction();
  const send = async (e) => {
    e.preventDefault();
    const form = e.target;
    if (
      await run(
        () => post(`/courses/${course.id}/announcements`, { body: form.body.value, batch_ids: forWhom.ids }),
        'Announcement posted',
      )
    ) {
      form.reset();
      s.reload();
    }
  };
  return (
    <>
      {staff && (
        <section>
          <form onSubmit={send}>
            <SectionPicker s={forWhom} />
            <Field label="New announcement" hint="The students see it here and in their notifications.">
              <textarea name="body" rows={3} required maxLength={2000} />
            </Field>
            <button className="btn primary" disabled={busy || !forWhom.ready}>
              Post announcement
            </button>
          </form>
        </section>
      )}
      <Load state={s} what="announcements">
        {(list) =>
          list.length ? (
            <ul className="news">
              {list.map((a) => (
                <li key={a.id}>
                  <Avatar name={a.author ?? '?'} />
                  <div>
                    <b>{a.author ?? 'Former instructor'}</b>{' '}
                    <small>
                      {dateTime(a.created_at)}
                      {staff && a.section && `, ${a.section}`}
                    </small>
                    <p>{a.body}</p>
                  </div>
                  {staff && (
                    <ConfirmButton
                      className="btn small danger-text"
                      danger
                      title="Delete this announcement?"
                      text="Students will no longer see it."
                      yes="Delete announcement"
                      onYes={async () => {
                        await api(`/announcements/${a.id}`, { method: 'DELETE' });
                        s.reload();
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No announcements yet.</Empty>
          )
        }
      </Load>
    </>
  );
}
/** Reads a note aloud with the voice built into the browser. Nothing is sent anywhere by us. */
function Listen({ text }) {
  const [on, setOn] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  if (!window.speechSynthesis) return null;
  const toggle = () => {
    speechSynthesis.cancel();
    if (on) return setOn(false);
    // Short pieces: some browsers stop in the middle of long texts.
    const parts = text.match(/[^.!?\n]+[.!?]*/g) ?? [];
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.trim());
      u.lang = 'en-IN';
      if (i === parts.length - 1) u.onend = () => setOn(false);
      speechSynthesis.speak(u);
    });
    setOn(true);
  };
  return (
    <button className="btn" aria-pressed={on} onClick={toggle}>
      {on ? 'Stop' : 'Listen'}
    </button>
  );
}
/** A private notebook next to the material. Saves by itself. */
function MyNote({ id }) {
  const s = useLoad(`/materials/${id}/note`);
  const [state, setState] = useState('');
  const timer = useRef();
  const pending = useRef(null);
  const save = async () => {
    clearTimeout(timer.current);
    const body = pending.current;
    if (body == null) return;
    pending.current = null;
    try {
      await api(`/materials/${id}/note`, { method: 'PUT', body: { body } });
      setState('Saved');
    } catch {
      pending.current ??= body;
      setState('Not saved. Check your connection and type again.');
    }
  };
  useEffect(
    () => () => {
      save();
    },
    [],
  );
  return (
    <section className="my-note no-print">
      <h2>My notes</h2>
      <Load state={s} what="your notes">
        {(n) => (
          <textarea
            aria-label="My notes"
            rows={4}
            maxLength={10000}
            defaultValue={n.body}
            placeholder="Only you can see this."
            onChange={(e) => {
              pending.current = e.target.value;
              setState('Saving…');
              clearTimeout(timer.current);
              timer.current = setTimeout(save, 700);
            }}
            onBlur={save}
          />
        )}
      </Load>
      <small role="status">{state || 'Only you can see this. It saves by itself.'}</small>
    </section>
  );
}
function Ask({ material }) {
  const [turns, setTurns] = useState([]);
  const [run, busy] = useAction();
  const send = async (e) => {
    e.preventDefault();
    const form = e.target,
      question = form.q.value.trim();
    const r = await run(() => post(`/materials/${material.id}/ask`, { question }));
    if (r) {
      setTurns((t) => [...t, { question, ...r }]);
      form.reset();
    }
  };
  return (
    <section className="ask no-print">
      <h2>Ask about this material</h2>
      <div aria-live="polite">
        {turns.map((t, i) => (
          <div className="turn" key={i}>
            <p className="asked">{t.question}</p>
            <p className="answer">{t.answer}</p>
            {t.quote && <blockquote>{t.quote}</blockquote>}
            <small>
              {t.generator === 'text search'
                ? 'Found by text search, not AI'
                : `Answered by AI (${t.generator})${t.quote ? '. The quote was checked against the material.' : '. It can be wrong.'}`}
            </small>
          </div>
        ))}
      </div>
      <form className="inline" onSubmit={send}>
        <input
          name="q"
          required
          minLength={3}
          maxLength={400}
          aria-label="Your question"
          placeholder="What does this mean?"
          autoComplete="off"
        />
        <button className="btn primary" disabled={busy}>
          {busy ? 'Reading…' : 'Ask'}
        </button>
      </form>
    </section>
  );
}
function AddMaterial({ course, onClose, onDone }) {
  const [kind, setKind] = useState('file');
  const [topic, setTopic] = useState(firstTopic(course));
  const [run, busy] = useAction();
  const toast = useToast();
  const submit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    f.set('kind', kind);
    for (const [k, x] of Object.entries(topic)) f.set(k, x);
    const file = f.get('file');
    if (kind === 'file' && file?.size > 4 * 1024 * 1024) return toast('Files can be at most 4 MB.', true);
    if (await run(() => api(`/courses/${course.id}/materials`, { method: 'POST', body: f }), 'Material added'))
      onDone();
  };
  return (
    <Modal title="Add material" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="seg" role="group" aria-label="Kind">
          {[
            ['file', 'File'],
            ['note', 'Note'],
            ['link', 'Link'],
          ].map(([k, l]) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {l}
            </button>
          ))}
        </div>
        <Field label="Title">
          <input name="title" required maxLength={200} />
        </Field>
        <TopicField topics={course.topics} value={topic} onChange={setTopic} />
        {kind === 'file' && (
          <Field label="File" hint="PDF, TXT or MD, up to 4 MB. Text in the file can be used to generate questions.">
            <input type="file" name="file" accept=".pdf,.txt,.md" required />
          </Field>
        )}
        {kind === 'note' && (
          <Field label="Text">
            <textarea name="body" rows={10} required />
          </Field>
        )}
        {kind === 'link' && (
          <Field label="Address">
            <input name="url" type="url" placeholder="https://" required />
          </Field>
        )}
        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Adding…' : 'Add material'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function TopicManager({ course, reload }) {
  const [open, setOpen] = useState(false);
  const [run, busy] = useAction();
  const add = async (e) => {
    e.preventDefault();
    const form = e.target;
    if (await run(() => post(`/courses/${course.id}/topics`, { name: form.name.value }), 'Topic added')) {
      form.reset();
      reload();
    }
  };
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        Topics
      </button>
      {open && (
        <Modal title="Topics" onClose={() => setOpen(false)}>
          <ul className="list tight">
            {course.topics.map((t) => (
              <li key={t.id}>
                <form
                  className="inline"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await run(
                      () => api(`/topics/${t.id}`, { method: 'PATCH', body: { name: e.target.name.value } }),
                      'Topic renamed',
                    );
                    reload();
                  }}
                >
                  <input name="name" defaultValue={t.name} aria-label="Topic name" required />
                  <button className="btn small">Rename</button>
                </form>
                <button
                  className="btn small danger-text"
                  disabled={busy}
                  onClick={async () => {
                    await run(() => api(`/topics/${t.id}`, { method: 'DELETE' }), 'Topic deleted');
                    reload();
                  }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
          <form className="inline" onSubmit={add}>
            <input name="name" placeholder="New topic" aria-label="New topic" required />
            <button className="btn primary small" disabled={busy}>
              Add topic
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

function Register({ course }) {
  const [batch, setBatch] = useState('');
  const s = useLoad(`/courses/${course.id}/register?batch=${batch}`);
  const [search, setSearch] = useState('');
  const [weak, setWeak] = useState(false);
  return (
    <Load state={s} what="the register">
      {(r) => {
        const rows = r.students.filter(
          (x) =>
            `${x.name} ${x.roll_no}`.toLowerCase().includes(search.toLowerCase()) &&
            (!weak || Object.values(x.topics).some((p) => p < 50)),
        );
        return (
          <>
            <div className="filters">
              {course.batches.length > 1 && <SectionSwitch list={course.batches} value={batch} onChange={setBatch} />}
              <input
                type="search"
                placeholder="Search name or roll number"
                aria-label="Search students"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label className="check">
                <input type="checkbox" checked={weak} onChange={(e) => setWeak(e.target.checked)} />
                Only students with a topic below 50%
              </label>
            </div>
            <p className="muted">
              Percent of marks earned per topic, over all submitted assessments. Anything below 50 is circled.
            </p>
            {rows.length ? (
              <div className="scroll">
                <table className="register">
                  <thead>
                    <tr>
                      <th>Roll no.</th>
                      <th>Name</th>
                      {r.topics.map((t) => (
                        <th key={t.id} className="n">
                          {t.name}
                        </th>
                      ))}
                      <th className="n">Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.id}>
                        <td className="code">{x.roll_no}</td>
                        <td>
                          <Link to={`/courses/${course.id}/students/${x.id}`}>{x.name}</Link>
                          {x.section && !batch && <small>{x.section}</small>}
                        </td>
                        {r.topics.map((t) => (
                          <td key={t.id} className="n">
                            <Mark pct={x.topics[t.id]} suffix="" />
                          </td>
                        ))}
                        <td className="n">
                          <b>{x.average ?? '–'}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td />
                      <th>Whole class</th>
                      {r.topics.map((t) => (
                        <td key={t.id} className="n">
                          <Mark pct={t.pct} suffix="" />
                        </td>
                      ))}
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <Empty>
                {r.students.length ? 'No student matches.' : 'No students are enrolled yet. An admin can add them.'}
              </Empty>
            )}
          </>
        );
      }}
    </Load>
  );
}

/**
 * The text of a note. For students it remembers how far they read, at a believable speed, so scrolling down is
 * not enough.
 */
function NoteText({ m, track }) {
  const box = useRef(),
    [read, setRead] = useState(m.read_pct ?? 0),
    best = useRef(m.read_pct ?? 0),
    [run, busy] = useAction();
  const save = (pct) =>
    api(`/materials/${m.id}/progress`, { method: 'PUT', body: { pct } }).then((r) => {
      best.current = r.pct;
      setRead(r.pct);
    });
  useEffect(() => {
    if (!track) return;
    const words = m.body.split(/\s+/).length;
    let seconds = 0;
    const t = setInterval(() => {
      if (document.hidden || best.current === 100) return;
      seconds += 2;
      const r = box.current.getBoundingClientRect(),
        seen = (100 * (window.innerHeight - r.top)) / r.height,
        able = best.current + (100 * seconds) / (words / 6);
      const pct = Math.floor(Math.min(100, seen, able));
      if (pct >= best.current + 10 || (pct === 100 && best.current < 100)) {
        seconds = 0;
        save(pct).catch(() => {});
      }
    }, 2000);
    return () => clearInterval(t);
  }, [m.id, track]);
  return (
    <>
      {track && (
        <p className="read-line no-print" role="status">
          {read === 100 ? (
            <span className="pass">✓ Read</span>
          ) : (
            <>
              <Meter pct={read} label={`${read}% read`} />
              <span>{read}% read</span>
              <button className="btn small" disabled={busy} onClick={() => run(() => save(100), 'Marked as read')}>
                Mark as read
              </button>
            </>
          )}
        </p>
      )}
      <div ref={box}>
        {m.body.split(/\n\s*\n/).map((p, i) => (
          <p key={i} className="prose">
            {p}
          </p>
        ))}
      </div>
    </>
  );
}
export function MaterialPage() {
  const { id } = useParams();
  const user = useUser();
  const go = useNavigate();
  const s = useLoad(`/materials/${id}`);
  const [editing, setEditing] = useState(false);
  const [run, busy] = useAction();
  return (
    <Load state={s} what="this material">
      {(m) => (
        <article className="reading">
          <Title
            back={[`/courses/${m.course_id}`, m.course_title]}
            actions={
              <>
                {m.kind === 'note' && <Listen text={m.body} />}
                {user.role !== 'student' && (
                  <>
                    {m.kind === 'note' && (
                      <button className="btn" onClick={() => setEditing(!editing)}>
                        {editing ? 'Stop editing' : 'Edit'}
                      </button>
                    )}
                    <ConfirmButton
                      className="btn danger-text"
                      danger
                      title="Delete this material?"
                      text={`“${m.title}” will be removed for all students, with their reading marks and private notes. An admin can put the material itself back from the recycle bin.`}
                      yes="Delete material"
                      onYes={async () => {
                        await api(`/materials/${m.id}`, { method: 'DELETE' });
                        go(`/courses/${m.course_id}`);
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  </>
                )}
              </>
            }
          >
            {m.title}
          </Title>
          {m.kind === 'note' &&
            (editing ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.target);
                  if (
                    await run(
                      () => api(`/materials/${m.id}`, { method: 'PATCH', body: Object.fromEntries(f) }),
                      'Note saved',
                    )
                  ) {
                    setEditing(false);
                    s.reload();
                  }
                }}
              >
                <Field label="Title">
                  <input name="title" defaultValue={m.title} required />
                </Field>
                <Field label="Text">
                  <textarea name="body" rows={18} defaultValue={m.body} required />
                </Field>
                <button className="btn primary" disabled={busy}>
                  Save note
                </button>
              </form>
            ) : (
              <NoteText key={m.id} m={m} track={user.role === 'student'} />
            ))}
          {m.kind === 'link' && (
            <p>
              <a className="btn primary" href={m.url} target="_blank" rel="noopener noreferrer">
                Open link
              </a>{' '}
              <span className="muted">{m.url}</span>
            </p>
          )}
          {m.kind === 'file' && (
            <div className="notice">
              <p>
                <strong>{m.file_name}</strong>
              </p>
              <div className="actions">
                <a className="btn primary" href={`/api/materials/${m.id}/file`} target="_blank" rel="noopener">
                  Open file
                </a>
                <a className="btn" href={`/api/materials/${m.id}/file?download=1`}>
                  Download
                </a>
              </div>
            </div>
          )}
          {user.role === 'student' && <MyNote id={m.id} />}
          {m.has_text && <Ask material={m} />}
          {user.role === 'student' && m.topic_id && (
            <p className="after">
              <Link className="btn" to={`/practice/${m.topic_id}`}>
                Practise this topic
              </Link>
            </p>
          )}
        </article>
      )}
    </Load>
  );
}
