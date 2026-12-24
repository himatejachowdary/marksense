import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { plural, useLoad } from './api.js';
import { SectionPicker } from './sections.jsx';
import { useUser } from './session.jsx';
import { Field, Modal } from './ui.jsx';

/**
 * A page of its own for something new, filled in step by step. Used for assessment tests and for written work.
 * steps: [name, done?, note?]. `foot` holds the buttons of the last step; `keep` saves what is there so far as
 * a draft. `wide` gives the whole width to the step instead of one column in the middle.
 */
export function Builder({ title, steps, at, go, ready, why, dirty, onClose, keep, side, foot, wide, children }) {
  const ref = useRef(),
    body = useRef(),
    titleId = useId();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    body.current.scrollTo(0, 0);
  }, [at]);
  useEffect(() => {
    // closing the tab by mistake asks first
    if (!dirty) return;
    const stay = (e) => e.preventDefault();
    window.addEventListener('beforeunload', stay);
    return () => window.removeEventListener('beforeunload', stay);
  }, [dirty]);
  const leave = () => (dirty ? setLeaving(true) : onClose()),
    last = at === steps.length - 1;
  return (
    <dialog
      ref={ref}
      className="builder"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (e.target === ref.current) leave();
      }}
    >
      <header className="builder-head">
        <h2 id={titleId}>{title}</h2>
        <ol className="steps">
          {steps.map(([name, done, note], i) => (
            <li key={name} className={i === at ? 'on' : done ? 'done' : ''}>
              <button
                type="button"
                aria-current={i === at ? 'step' : undefined}
                disabled={i > at && steps.slice(0, i).some((s) => !s[1])}
                onClick={() => go(i)}
              >
                <i aria-hidden="true">{done && i !== at ? '✓' : i + 1}</i>
                <span>
                  <b>{name}</b>
                  {note && <small>{note}</small>}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <button className="icon-btn" onClick={leave} aria-label="Close">
          ×
        </button>
      </header>
      <div className={`builder-body ${wide ? 'wide' : ''}`} ref={body}>
        {wide ? children : <div className="builder-col">{children}</div>}
      </div>
      <div className="builder-foot">
        {at > 0 && (
          <button type="button" className="btn" onClick={() => go(at - 1)}>
            Back
          </button>
        )}
        <span className="grow">{!ready && why ? <small>{why}</small> : side}</span>
        {keep && !last && (
          <button type="button" className="btn" onClick={keep}>
            Save draft
          </button>
        )}
        {last ? (
          foot
        ) : (
          <button type="button" className="btn primary" disabled={!ready} onClick={() => go(at + 1)}>
            Next: {steps[at + 1][0].toLowerCase()}
          </button>
        )}
      </div>
      {leaving && (
        <Modal title="Leave this unfinished?" onClose={() => setLeaving(false)}>
          <p>
            {keep
              ? 'You can keep it as a draft and go on later. Students do not see drafts.'
              : 'What you filled in here is not saved yet.'}
          </p>
          <div className="form-foot">
            <button className="btn" onClick={() => setLeaving(false)}>
              Go on writing
            </button>
            <button className="btn danger-text" onClick={onClose}>
              Leave without saving
            </button>
            {keep && (
              <button
                className="btn primary"
                onClick={() => {
                  setLeaving(false);
                  keep();
                }}
              >
                Keep as draft
              </button>
            )}
          </div>
        </Modal>
      )}
    </dialog>
  );
}

/**
 * Who something is for. The main admin chooses a branch first, then one of its courses; everybody else starts
 * with the course. Admins begin with all sections of the course. Teachers tap the sections they mean, unless
 * they have only one. `fixed` is { id, code, title, batches } for something that already belongs to a course;
 * `start` the course or sections to begin with.
 */
export function useAudience({ fixed, start = {} }) {
  const me = useUser(),
    list = useLoad(fixed ? null : '/courses?brief=yes', { live: false }),
    colleges = useLoad(me.main && !fixed ? '/admin/departments' : null, { live: false });
  const [branch, setBranch] = useState(null),
    [id, setId] = useState(start.course ?? null),
    [chosen, setChosen] = useState(start.sections ? { [fixed.id]: start.sections } : {});
  const all = list.data ?? [],
    branches = me.main ? (colleges.data?.departments ?? []) : [];
  const given = all.find((c) => c.id === id);
  const at = branch ?? given?.department_id ?? (branches.length === 1 ? branches[0].id : null);
  const courses = branches.length ? all.filter((c) => (at === 0 ? !c.department_id : c.department_id === at)) : all;
  const course = fixed ?? courses.find((c) => c.id === id) ?? (courses.length === 1 ? courses[0] : null);
  const sections = course?.batches ?? [];
  const ids = chosen[course?.id] ?? (sections.length === 1 || me.role === 'admin' ? sections.map((b) => b.id) : []);
  const s = {
    list: sections,
    ids,
    setIds: (x) => setChosen((o) => ({ ...o, [course.id]: x })),
    students: sections.filter((b) => ids.includes(b.id)).reduce((n, b) => n + b.students, 0),
    ready: !sections.length || ids.length > 0,
  };
  return {
    fixed,
    loading: !fixed && (!list.data || (me.main && !colleges.data)),
    error: list.error ?? colleges.error,
    branches,
    loose: all.some((c) => !c.department_id),
    at,
    courses,
    course,
    s,
    ids,
    ready: Boolean(course) && s.ready,
    names: sections.filter((b) => ids.includes(b.id)).map((b) => b.name),
    branch: branches.find((d) => d.id === at)?.name ?? course?.department,
    pickBranch: (x) => {
      setBranch(x);
      setId(null);
    },
    pickCourse: setId,
  };
}
export function AudienceFields({ a }) {
  const me = useUser();
  if (a.error)
    return (
      <div className="notice bad">
        <p>{a.error.message}</p>
      </div>
    );
  if (a.loading)
    return (
      <p className="loading" role="status">
        Loading your courses…
      </p>
    );
  const schools = [...new Set(a.branches.map((d) => d.school))];
  return (
    <>
      {a.branches.length > 0 && (
        <Field label="Branch">
          <select
            required
            value={a.at ?? ''}
            onChange={(e) => a.pickBranch(e.target.value === '' ? null : Number(e.target.value))}
          >
            <option value="">Choose a branch</option>
            {schools.map((x) => (
              <optgroup key={x} label={x}>
                {a.branches
                  .filter((d) => d.school === x)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
              </optgroup>
            ))}
            {a.loose && <option value={0}>Courses without a branch</option>}
          </select>
        </Field>
      )}
      {a.fixed ? (
        <Field label="Course">
          <input disabled value={`${a.fixed.code} ${a.fixed.title}`} />
        </Field>
      ) : a.branches.length > 0 && a.at === null ? (
        <Field label="Course">
          <select disabled>
            <option>Choose the branch first</option>
          </select>
        </Field>
      ) : a.courses.length ? (
        <Field label="Course">
          <select required value={a.course?.id ?? ''} onChange={(e) => a.pickCourse(Number(e.target.value) || null)}>
            <option value="">Choose a course</option>
            {a.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.title}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <div className="notice">
          <p>
            {me.role === 'admin' ? (
              <>
                {a.branch ? `${a.branch} has no course yet.` : 'There is no course yet.'}{' '}
                <Link to="/manage-courses">Add a course</Link> and give each section a teacher, then come back.
              </>
            ) : (
              'You do not teach a course yet. Your admin gives you one.'
            )}
          </p>
        </div>
      )}
      {a.course &&
        (a.s.list.length ? (
          <SectionPicker s={a.s} label="Sections" />
        ) : (
          <Field label="Sections">
            <input disabled value="None. It goes to everyone in the course." />
          </Field>
        ))}
    </>
  );
}
/** One line of the last check before something is set. */
export const Line = ({ name, children, onEdit }) => (
  <div className="check-line">
    <dt>{name}</dt>
    <dd>{children}</dd>
    {onEdit && (
      <button type="button" className="link-btn" onClick={onEdit}>
        Change
      </button>
    )}
  </div>
);
export const forWhom = (a) =>
  `${a.names.length ? a.names.join(', ') : 'Everyone in the course'}${a.s.students ? ` (${plural(a.s.students, 'student')})` : ''}`;
