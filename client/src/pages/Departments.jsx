import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, plural, post, useLoad } from '../api.js';
import { ConfirmButton, Empty, Field, Load, Mark, Modal, Title, useAction } from '../ui.jsx';
import { useUser } from '../session.jsx';
import { yearName, yearsOf } from '../years.jsx';
import { CourseForm, PersonForm } from './Admin.jsx';
import { Upload } from './Section.jsx';

/** Main admins only: the whole college on one page, department by department. */
export function Departments() {
  const me = useUser();
  const s = useLoad('/admin/departments');
  const [edit, setEdit] = useState(null);
  return (
    <>
      <Title
        sub="Each department has a head, four years with their sections, and its own subjects. A head sees that department only."
        actions={
          <button className="btn primary" onClick={() => setEdit({})}>
            Add department
          </button>
        }
      >
        Departments
      </Title>
      <Load state={s} what="the departments">
        {({ departments, mains }) => {
          const heads = departments.flatMap((d) => d.heads);
          return (
            <>
              <section>
                <h2>{plural(mains.length + heads.length, 'administrator')}</h2>
                <ul className="admins">
                  {mains.map((p) => (
                    <li key={p.id} className="main">
                      <Link to={`/people/${p.id}`}>{p.name}</Link>
                      <small>Main admin, all departments</small>
                    </li>
                  ))}
                  {departments.map((d) =>
                    d.heads.length ? (
                      d.heads.map((p) => (
                        <li key={p.id}>
                          <Link to={`/people/${p.id}`}>{p.name}</Link>
                          <small>{d.name}</small>
                        </li>
                      ))
                    ) : (
                      <li key={d.id} className="open">
                        {me.shared ? (
                          <b className="fail">No head yet</b>
                        ) : (
                          <Link to={`/people?role=admin&add=1&department=${d.id}`}>Add a head</Link>
                        )}
                        <small>{d.name}</small>
                      </li>
                    ),
                  )}
                </ul>
              </section>
              {Object.entries(Object.groupBy(departments, (d) => d.school)).map(([school, list]) => (
                <section key={school}>
                  <h2>{school}</h2>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Department</th>
                          <th>Sections</th>
                          <th className="n">Instructors</th>
                          <th className="n">Students</th>
                          <th className="n">Courses</th>
                          <th className="n">Attendance</th>
                          <th className="n">Average</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((d) => (
                          <tr key={d.id}>
                            <td>
                              <Link to={`/departments/${d.id}`}>
                                <b>{d.name}</b>
                              </Link>
                              <small>
                                {d.no_teacher ? (
                                  <span className="fail">{plural(d.no_teacher, 'subject')} without an instructor</span>
                                ) : (
                                  d.heads.map((h) => h.name).join(', ') || 'No head yet'
                                )}
                              </small>
                            </td>
                            <td>
                              {Object.entries(
                                Object.groupBy(
                                  d.sections.filter((x) => x.students),
                                  (x) => x.year,
                                ),
                              ).map(([y, l]) => (
                                <div key={y}>
                                  {yearName(y)}: {l.map((x) => x.name).join(', ')}
                                </div>
                              ))}
                              {!d.sections.some((x) => x.students) && <span className="muted">No students yet</span>}
                            </td>
                            <td className="n">{d.faculty}</td>
                            <td className="n">{d.students}</td>
                            <td className="n">{d.courses}</td>
                            <td className="n">{d.attendance == null ? '–' : `${d.attendance}%`}</td>
                            <td className="n">
                              <Mark pct={d.average} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
              {!departments.length && (
                <Empty>
                  No department yet. Add the first one, and it gets four years with five sections each. Then add courses
                  and people.
                </Empty>
              )}
            </>
          );
        }}
      </Load>
      {edit && (
        <DepartmentForm
          d={edit}
          onClose={() => setEdit(null)}
          onDone={() => {
            setEdit(null);
            s.reload();
          }}
        />
      )}
    </>
  );
}
function DepartmentForm({ d, onClose, onDone }) {
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    if (
      await run(
        () => (d.id ? api(`/admin/departments/${d.id}`, { method: 'PATCH', body: b }) : post('/admin/departments', b)),
        'Department saved',
      )
    )
      onDone();
  };
  return (
    <Modal title={d.id ? 'Change this department' : 'Add department'} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="School">
          <input name="school" required maxLength={100} defaultValue={d.school} placeholder="School of Engineering" />
        </Field>
        <Field label="Name">
          <input name="name" required maxLength={100} defaultValue={d.name} placeholder="CSE Data Science" />
        </Field>
        <Field label="Short code">
          <input name="code" required maxLength={12} defaultValue={d.code} placeholder="DS" />
        </Field>
        <div className="form-foot">
          <button className="btn primary" disabled={busy}>
            Save department
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** One department, one year at a time: its sections, and who teaches which subject to them. */
export function DepartmentPage() {
  const { id } = useParams(),
    [params, setParams] = useSearchParams();
  const me = useUser(),
    go = useNavigate();
  const s = useLoad(`/admin/departments/${id}`);
  const [edit, setEdit] = useState(null),
    [section, setSection] = useState(null),
    [upload, setUpload] = useState(null),
    [subject, setSubject] = useState(null),
    [student, setStudent] = useState(null),
    [all, setAll] = useState(false);
  const [run, busy] = useAction();
  const done = () => {
    setSubject(null);
    setStudent(null);
    setEdit(null);
    setSection(null);
    setUpload(null);
    s.reload();
  };
  return (
    <Load state={s} what="this department">
      {(d) => {
        // Without a year in the address, the page opens on the first year that has students.
        const years = yearsOf(d.sections),
          asked = Number(params.get('year')),
          year = years.includes(asked) ? asked : (d.sections.find((x) => x.students)?.year ?? 1);
        const here = d.sections.filter((x) => x.year === year),
          size = (y) => d.sections.filter((x) => x.year === y).reduce((n, x) => n + x.students, 0),
          studied = (y) => d.courses.filter((c) => c.year === y),
          undated = d.courses.filter((c) => !c.year);
        // Admins may be given a class, but only those who have one are listed as instructors.
        const teachers = d.faculty.filter(
          (f) => f.role === 'instructor' || d.teaching.some((t) => t.instructor_id === f.id),
        );
        const cell = (c, x) => d.teaching.find((t) => t.course_id === c.id && t.section_id === x.id);
        const set = (c, x, v) =>
          run(
            () =>
              v === 'none'
                ? api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'DELETE' })
                : api(`/admin/sections/${x.id}/subjects/${c.id}`, {
                    method: 'PUT',
                    body: { instructor_id: v ? Number(v) : null },
                  }),
            v === 'none'
              ? `${x.name} no longer takes ${c.title}`
              : `${c.title}, ${x.name}: ${d.faculty.find((f) => f.id === Number(v))?.name ?? 'no instructor yet'}`,
          ).then(s.reload);
        // Sections with students get the subject; a year that has none yet gets it in every section.
        const setAllSections = (c, v) => {
          const filled = here.filter((x) => x.students || cell(c, x)),
            to = filled.length ? filled : here;
          return run(
            async () => {
              for (const x of to)
                await api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'PUT', body: { instructor_id: v } });
            },
            `${c.title}: ${d.faculty.find((f) => f.id === v)?.name} in ${plural(to.length, 'section')}`,
          ).then(s.reload);
        };
        const open = d.courses.reduce(
          (n, c) =>
            n +
            here.filter((x) => {
              const t = cell(c, x);
              return t && !t.active;
            }).length,
          0,
        );
        // Subjects of other years would only be in the way here.
        const mine = d.courses.filter((c) => c.year === year || !c.year || here.some((x) => cell(c, x))),
          others = d.courses.length - mine.length,
          courses = all ? d.courses : mine;
        const places = (f) =>
          d.teaching
            .filter((t) => t.instructor_id === f.id)
            .map((t) => {
              const x = d.sections.find((k) => k.id === t.section_id);
              return `${d.courses.find((c) => c.id === t.course_id)?.code ?? ''} ${x?.name} (${yearName(x?.year)})`;
            });
        return (
          <>
            <Title
              back={me.main ? ['/departments', 'Departments'] : null}
              sub={`${d.school}. ${d.heads.length ? `Headed by ${d.heads.map((h) => h.name).join(' and ')}.` : 'No head chosen yet.'}`}
              actions={
                me.main && (
                  <>
                    {!d.courses.length &&
                      !d.heads.length &&
                      !teachers.length &&
                      !d.unplaced &&
                      !d.sections.some((x) => x.students) && (
                        <ConfirmButton
                          className="btn danger-text"
                          danger
                          title={`Delete ${d.name}?`}
                          text="It has no people and no courses. Its empty sections go with it."
                          yes="Delete department"
                          onYes={async () => {
                            await api(`/admin/departments/${d.id}`, { method: 'DELETE' });
                            go('/departments');
                          }}
                        >
                          Delete
                        </ConfirmButton>
                      )}
                    <button className="btn" onClick={() => setEdit(d)}>
                      Edit
                    </button>
                  </>
                )
              }
            >
              {d.name}
            </Title>
            {d.unplaced > 0 && (
              <div className="notice">
                <p>
                  <b>{plural(d.unplaced, 'student')} without a section.</b> They have no subjects until you add them to
                  one.
                </p>
                <Link className="btn" to={`/people?role=student&department=${d.id}&section=none`}>
                  See them
                </Link>
              </div>
            )}
            <div className="seg years" role="group" aria-label="Year">
              {years.map((y) => (
                <button key={y} aria-pressed={y === year} onClick={() => setParams({ year: y }, { replace: true })}>
                  <b>{yearName(y)}</b>
                  <small>
                    {plural(size(y), 'student')}, {plural(studied(y).length, 'subject')}
                  </small>
                </button>
              ))}
            </div>
            <div className="head-row year-bar">
              <p>
                <b>{yearName(year)}:</b> {plural(size(year), 'student')}, {plural(studied(year).length, 'subject')},{' '}
                {plural(here.length, 'section')}
                {open > 0 && <span className="fail">, {plural(open, 'place')} without an instructor</span>}
              </p>
              <div className="actions">
                <button className="btn primary" onClick={() => setSubject({ department_id: d.id, year })}>
                  Add subject
                </button>
                <button
                  className="btn primary"
                  onClick={() => setStudent({ role: 'student', department_id: d.id, year, section_id: '' })}
                >
                  Add student
                </button>
                <button className="btn" onClick={() => setSection({ year })}>
                  Add section
                </button>
              </div>
            </div>
            <section>
              <div className="head-row">
                <h2>Subjects of the {yearName(year)}</h2>
              </div>
              {studied(year).length ? (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Subject</th>
                        <th>Sections taking it</th>
                        <th>Instructors</th>
                        {here.length > 0 && <th>One instructor for all sections</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {studied(year).map((c) => {
                        const taken = here.filter((x) => cell(c, x)),
                          who = [...new Set(taken.map((x) => cell(c, x).teacher).filter(Boolean))];
                        return (
                          <tr key={c.id}>
                            <td className="code">{c.code}</td>
                            <td>
                              <Link to={`/courses/${c.id}`}>{c.title}</Link>
                            </td>
                            <td>{taken.map((x) => x.name).join(', ') || <span className="muted">None yet</span>}</td>
                            <td>{who.join(', ') || <span className="muted">Not chosen</span>}</td>
                            {here.length > 0 && (
                              <td>
                                <select
                                  aria-label={`Instructor of ${c.title} for all sections`}
                                  disabled={busy}
                                  value=""
                                  onChange={(e) => setAllSections(c, Number(e.target.value))}
                                >
                                  <option value="">Choose</option>
                                  {d.faculty.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                      {f.role === 'admin' && ' (admin)'}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No subject in the {yearName(year)} yet. Add the first one.</Empty>
              )}
              {undated.length > 0 && (
                <>
                  <p className="muted">These subjects have no year yet. Give each one its year.</p>
                  <ul className="list">
                    {undated.map((c) => (
                      <li key={c.id}>
                        <div>
                          <Link to={`/courses/${c.id}`}>{c.title}</Link>
                          <small className="code">{c.code}</small>
                        </div>
                        <button
                          className="btn small right"
                          disabled={busy}
                          onClick={() =>
                            run(
                              () => api(`/admin/courses/${c.id}`, { method: 'PATCH', body: { year } }),
                              `${c.title} is now a subject of the ${yearName(year)}`,
                            ).then(s.reload)
                          }
                        >
                          Move to {yearName(year)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
            <section>
              <div className="head-row">
                <h2>Sections of the {yearName(year)}</h2>
              </div>
              {here.length ? (
                <ul className="rooms">
                  {here.map((x) => {
                    const taken = d.courses.filter((c) => cell(c, x));
                    return (
                      <li key={x.id} className={x.students ? '' : 'empty-room'}>
                        <Link to={`/departments/${d.id}/sections/${x.id}`}>{x.name}</Link>
                        <p>{x.students ? plural(x.students, 'student') : 'No students yet'}</p>
                        {taken.length ? (
                          <ul className="room-subjects">
                            {taken.map((c) => (
                              <li key={c.id}>{c.title}</li>
                            ))}
                          </ul>
                        ) : (
                          <small>No subjects yet</small>
                        )}
                        <div className="room-acts">
                          <button
                            className="btn small"
                            aria-label={`Add a student to ${x.name}`}
                            onClick={() =>
                              setStudent({ role: 'student', department_id: d.id, year: x.year, section_id: x.id })
                            }
                          >
                            Add student
                          </button>
                          <button
                            className="btn small"
                            aria-label={`Upload CSV to ${x.name}`}
                            onClick={() => setUpload(x)}
                          >
                            Upload CSV
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty>No section in this year yet.</Empty>
              )}
              <p className="muted">
                Open a section to see its students and to add more. A CSV file uploaded to a section adds its students
                there and nowhere else.
              </p>
            </section>
            <section>
              <h2>Who teaches what in the {yearName(year)}</h2>
              <p className="muted">
                Choose an instructor for each subject and section. The students of the section are enrolled in the same
                step, and only this instructor sees their work.
                {open > 0 && <b className="fail"> {plural(open, 'place')} without an instructor.</b>}
              </p>
              {here.length > 0 && courses.length > 0 && (
                <div className="scroll">
                  <table className="teach-grid">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        {here.map((x) => (
                          <th key={x.id}>
                            <Link to={`/departments/${d.id}/sections/${x.id}`}>{x.name}</Link>
                            <small>{plural(x.students, 'student')}</small>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {courses.map((c) => (
                        <tr key={c.id}>
                          <th scope="row">
                            <Link to={`/courses/${c.id}`}>{c.title}</Link>
                            <small className="code">{c.code}</small>
                          </th>
                          {here.map((x) => {
                            const t = cell(c, x);
                            return (
                              <td key={x.id} className={!t ? 'off' : t.active ? '' : 'todo'}>
                                <select
                                  aria-label={`${c.title}, ${x.name}`}
                                  disabled={busy}
                                  value={t ? (t.instructor_id ?? '') : 'none'}
                                  onChange={(e) => set(c, x, e.target.value)}
                                >
                                  <option value="none">Not taught</option>
                                  <option value="">Choose instructor</option>
                                  {d.faculty.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                      {f.role === 'admin' && ' (admin)'}
                                    </option>
                                  ))}
                                  {t?.instructor_id && !d.faculty.some((f) => f.id === t.instructor_id) && (
                                    <option value={t.instructor_id}>{t.teacher}</option>
                                  )}
                                </select>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!d.courses.length ? (
                <Empty
                  action={
                    <Link className="btn" to="/manage-courses">
                      Open courses
                    </Link>
                  }
                >
                  This department has no course yet.
                </Empty>
              ) : (
                here.length > 0 && (
                  <>
                    {!courses.length && <Empty>No subject is taught in this year yet.</Empty>}
                    {others > 0 && (
                      <button className="link-btn" onClick={() => setAll(!all)}>
                        {all ? 'Hide the subjects of other years' : `Show ${plural(others, 'subject')} of other years`}
                      </button>
                    )}
                  </>
                )
              )}
            </section>
            <section>
              <div className="head-row">
                <h2>Instructors</h2>
                <Link to={`/people?role=instructor&add=1&department=${d.id}`}>Add</Link>
              </div>
              {teachers.length ? (
                <ul className="list">
                  {teachers.map((f) => {
                    const list = places(f);
                    return (
                      <li key={f.id}>
                        <div>
                          <Link to={`/people/${f.id}`}>{f.name}</Link>
                          <small>
                            {f.role === 'admin' && 'Admin, teaches '}
                            {list.join(', ') || 'Not teaching yet'}
                          </small>
                        </div>
                        <span className="right">{plural(list.length, 'section')}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty>No instructors yet.</Empty>
              )}
            </section>
            {subject && <CourseForm c={subject} onClose={() => setSubject(null)} onDone={done} />}
            {student && <PersonForm u={student} onClose={() => setStudent(null)} onDone={done} />}
            {edit && <DepartmentForm d={edit} onClose={() => setEdit(null)} onDone={done} />}
            {section && <SectionForm d={d} x={section} onClose={() => setSection(null)} onDone={done} />}
            {upload && (
              <Upload
                x={upload}
                label={`${upload.name}, ${yearName(upload.year)}`}
                onClose={() => setUpload(null)}
                onDone={done}
              />
            )}
          </>
        );
      }}
    </Load>
  );
}
export function SectionForm({ d, x, onClose, onDone }) {
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    const b = { name: e.target.name.value, year: Number(e.target.year.value) };
    if (
      await run(
        () =>
          x.id
            ? api(`/admin/sections/${x.id}`, { method: 'PATCH', body: b })
            : post(`/admin/departments/${d.id}/sections`, b),
        'Section saved',
      )
    )
      onDone();
  };
  return (
    <Modal title={x.id ? `Change ${x.name}, ${yearName(x.year)}` : 'Add section'} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Name">
          <input name="name" required maxLength={40} defaultValue={x.name} placeholder="Omega" />
        </Field>
        <Field label="Year">
          <select name="year" defaultValue={x.year}>
            {[1, 2, 3, 4, 5, 6].map((y) => (
              <option key={y} value={y}>
                {yearName(y)}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-foot">
          <button className="btn primary" disabled={busy}>
            Save section
          </button>
          <button type="button" className="link-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function Fill({ x, onClose, onDone }) {
  const s = useLoad(`/admin/sections/${x.id}/students`, { live: false });
  return (
    <Modal title={`Students in ${x.name}, ${yearName(x.year)}`} onClose={onClose}>
      <Load state={s} what="students">
        {(list) => (
          <Choose
            list={list}
            save={(ids) => api(`/admin/sections/${x.id}/students`, { method: 'PUT', body: { student_ids: ids } })}
            here={x.name}
            note="They take every subject of this section. A student who moves keeps old marks."
            onClose={onClose}
            onDone={onDone}
          />
        )}
      </Load>
    </Modal>
  );
}
/** A list of students with a tick each. Used for sections, and for courses that have none. */
export function Choose({ list, save, here, note, onClose, onDone }) {
  const [on, setOn] = useState(() => new Set(list.filter((x) => x.enrolled).map((x) => x.id)));
  const [q, setQ] = useState('');
  const [run, busy] = useAction();
  const shown = list.filter((x) => `${x.name} ${x.roll_no}`.toLowerCase().includes(q.toLowerCase())),
    all = shown.length > 0 && shown.every((x) => on.has(x.id));
  const toggle = (ids, add) => {
    const n = new Set(on);
    ids.forEach((i) => (add ? n.add(i) : n.delete(i)));
    setOn(n);
  };
  return (
    <>
      {note && <p className="muted">{note}</p>}
      <input
        type="search"
        placeholder="Search name or roll number"
        aria-label="Search students"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={all}
          onChange={() =>
            toggle(
              shown.map((x) => x.id),
              !all,
            )
          }
        />
        Select all shown
      </label>
      <ul className="enrol">
        {shown.map((x) => (
          <li key={x.id}>
            <label className="check">
              <input type="checkbox" checked={on.has(x.id)} onChange={(e) => toggle([x.id], e.target.checked)} />
              <span className="code">{x.roll_no}</span>
              <span>
                {x.name}
                {x.section && !(here && x.enrolled) && <small className="muted"> now in {x.section}</small>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="form-foot">
        <span className="muted grow">{plural(on.size, 'student')}</span>
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            if (await run(() => save([...on]), 'Students saved')) onDone();
          }}
        >
          Save students
        </button>
      </div>
    </>
  );
}
