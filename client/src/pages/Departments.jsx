import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, plural, post, useLoad } from '../api.js';
import { ConfirmButton, Empty, Field, Load, Mark, Modal, Title, useAction } from '../ui.jsx';
import { useUser } from '../session.jsx';

/** Main admins only: the whole college on one page, department by department. */
export function Departments() {
  const me = useUser();
  const s = useLoad('/admin/departments');
  const [edit, setEdit] = useState(null);
  return <><Title sub="Each department has a head, sections and its own subjects. A head sees that department only." actions={<button className="btn primary" onClick={() => setEdit({})}>Add department</button>}>Departments</Title>
    <Load state={s} what="the departments">{({ departments, mains }) => { const heads = departments.flatMap((d) => d.heads);
      return <><section><h2>{plural(mains.length + heads.length, 'administrator')}</h2><ul className="admins">{mains.map((p) => <li key={p.id} className="main"><Link to={`/people/${p.id}`}>{p.name}</Link><small>Main admin, all departments</small></li>)}{departments.map((d) => d.heads.length ? d.heads.map((p) => <li key={p.id}><Link to={`/people/${p.id}`}>{p.name}</Link><small>{d.name}</small></li>) : <li key={d.id} className="open">{me.shared ? <b className="fail">No head yet</b> : <Link to={`/people?role=admin&add=1&department=${d.id}`}>Add a head</Link>}<small>{d.name}</small></li>)}</ul></section>
        {Object.entries(Object.groupBy(departments, (d) => d.school)).map(([school, list]) => <section key={school}><h2>{school}</h2><div className="scroll"><table><thead><tr><th>Department</th><th>Sections</th><th className="n">Instructors</th><th className="n">Students</th><th className="n">Courses</th><th className="n">Attendance</th><th className="n">Average</th></tr></thead><tbody>{list.map((d) => <tr key={d.id}><td><Link to={`/departments/${d.id}`}><b>{d.name}</b></Link><small>{d.no_teacher ? <span className="fail">{plural(d.no_teacher, 'subject')} without an instructor</span> : d.heads.map((h) => h.name).join(', ') || 'No head yet'}</small></td><td>{d.sections.map((x) => x.name).join(', ') || <span className="muted">None yet</span>}</td><td className="n">{d.faculty}</td><td className="n">{d.students}</td><td className="n">{d.courses}</td><td className="n">{d.attendance == null ? '–' : `${d.attendance}%`}</td><td className="n"><Mark pct={d.average} /></td></tr>)}</tbody></table></div></section>)}
        {!departments.length && <Empty>No department yet. Add the first one, then its sections, courses and people.</Empty>}</>; }}</Load>
    {edit && <DepartmentForm d={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); s.reload(); }} />}</>;
}
function DepartmentForm({ d, onClose, onDone }) {
  const [run, busy] = useAction();
  const save = async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); if (await run(() => (d.id ? api(`/admin/departments/${d.id}`, { method: 'PATCH', body: b }) : post('/admin/departments', b)), 'Department saved')) onDone(); };
  return <Modal title={d.id ? 'Change this department' : 'Add department'} onClose={onClose}><form onSubmit={save}><Field label="School"><input name="school" required maxLength={100} defaultValue={d.school} placeholder="School of Engineering" /></Field><Field label="Name"><input name="name" required maxLength={100} defaultValue={d.name} placeholder="CSE Data Science" /></Field><Field label="Short code"><input name="code" required maxLength={12} defaultValue={d.code} placeholder="DS" /></Field><div className="form-foot"><button className="btn primary" disabled={busy}>Save department</button><button type="button" className="link-btn" onClick={onClose}>Cancel</button></div></form></Modal>;
}

/** One department: a row for each subject, a column for each section, and in each cell the instructor. */
export function DepartmentPage() {
  const { id } = useParams();
  const me = useUser(), go = useNavigate();
  const s = useLoad(`/admin/departments/${id}`);
  const [edit, setEdit] = useState(null);
  const [section, setSection] = useState(null);
  const [fill, setFill] = useState(null);
  const [run, busy] = useAction();
  const done = () => { setEdit(null); setSection(null); setFill(null); s.reload(); };
  return <Load state={s} what="this department">{(d) => {
    // Admins may be given a class, but only those who have one are listed as instructors.
    const teachers = d.faculty.filter((f) => f.role === 'instructor' || d.teaching.some((t) => t.instructor_id === f.id));
    const cell = (c, x) => d.teaching.find((t) => t.course_id === c.id && t.section_id === x.id);
    const set = (c, x, v) => run(() => (v === 'none' ? api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'DELETE' }) : api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'PUT', body: { instructor_id: v ? Number(v) : null } })), v === 'none' ? `${x.name} no longer takes ${c.title}` : `${c.title}, ${x.name}: ${d.faculty.find((f) => f.id === Number(v))?.name ?? 'no instructor yet'}`).then(s.reload);
    const open = d.courses.reduce((n, c) => n + d.sections.filter((x) => { const t = cell(c, x); return t && !t.active; }).length, 0);
    return <><Title back={me.main ? ['/departments', 'Departments'] : null} sub={`${d.school}. ${d.heads.length ? `Headed by ${d.heads.map((h) => h.name).join(' and ')}.` : 'No head chosen yet.'}`} actions={<>{me.main && <button className="btn" onClick={() => setEdit(d)}>Edit</button>}{me.main && !d.sections.length && !d.courses.length && !d.heads.length && !teachers.length && !d.unplaced && <ConfirmButton className="btn danger-text" danger title={`Delete ${d.name}?`} text="It is empty, so nothing else is lost." yes="Delete department" onYes={async () => { await api(`/admin/departments/${d.id}`, { method: 'DELETE' }); go('/departments'); }}>Delete</ConfirmButton>}<button className="btn primary" onClick={() => setSection({ year: d.sections[0]?.year ?? 1 })}>Add section</button></>}>{d.name}</Title>
      {d.unplaced > 0 && <div className="notice"><p><b>{plural(d.unplaced, 'student')} without a section.</b> They have no subjects until you add them to one.</p><Link className="btn" to={`/people?role=student&department=${d.id}&section=none`}>See them</Link></div>}
      <section><h2>Who teaches what</h2><p className="muted">Choose an instructor for each subject and section. The students of the section are enrolled in the same step, and only this instructor sees their work.{open > 0 && <b className="fail"> {plural(open, 'place')} without an instructor.</b>}</p>
        {d.sections.length && d.courses.length ? <div className="scroll"><table className="teach-grid"><thead><tr><th>Subject</th>{d.sections.map((x) => <th key={x.id}><button onClick={() => setFill(x)}>{x.name}</button><small>{plural(x.students, 'student')}</small></th>)}</tr></thead><tbody>{d.courses.map((c) => <tr key={c.id}><th scope="row"><Link to={`/courses/${c.id}`}>{c.title}</Link><small className="code">{c.code}</small></th>{d.sections.map((x) => { const t = cell(c, x); return <td key={x.id} className={!t ? 'off' : t.active ? '' : 'todo'}><select aria-label={`${c.title}, ${x.name}`} disabled={busy} value={t ? t.instructor_id ?? '' : 'none'} onChange={(e) => set(c, x, e.target.value)}><option value="none">Not taught</option><option value="">Choose instructor</option>{d.faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.role === 'admin' && ' (admin)'}</option>)}{t?.instructor_id && !d.faculty.some((f) => f.id === t.instructor_id) && <option value={t.instructor_id}>{t.teacher}</option>}</select></td>; })}</tr>)}</tbody></table></div>
          : <Empty action={!d.courses.length && <Link className="btn" to="/manage-courses">Open courses</Link>}>{!d.sections.length ? 'Add a section first, such as Alpha.' : 'This department has no course yet.'}</Empty>}</section>
      <div className="split even"><section><h2>Sections</h2>{d.sections.length ? <ul className="list">{d.sections.map((x) => <li key={x.id}><div><b>{x.name}</b><small>Year {x.year}, {plural(x.students, 'student')}</small></div><span className="right"><button className="btn small" onClick={() => setFill(x)}>Students</button><button className="btn small" onClick={() => setSection(x)}>Edit</button>{!x.students && !d.teaching.some((t) => t.section_id === x.id) && <ConfirmButton className="btn small danger-text" danger title={`Delete section ${x.name}?`} text="It has no students and no subjects." yes="Delete section" onYes={async () => { await api(`/admin/sections/${x.id}`, { method: 'DELETE' }); s.reload(); }}>Delete</ConfirmButton>}</span></li>)}</ul> : <Empty>No sections yet.</Empty>}</section>
        <section><div className="head-row"><h2>Instructors</h2><Link to={`/people?role=instructor&add=1&department=${d.id}`}>Add</Link></div>{teachers.length ? <ul className="list">{teachers.map((f) => <li key={f.id}><div><Link to={`/people/${f.id}`}>{f.name}</Link><small>{f.role === 'admin' && 'Admin, teaches '}{d.teaching.filter((t) => t.instructor_id === f.id).map((t) => `${d.courses.find((c) => c.id === t.course_id)?.code ?? ''} ${d.sections.find((x) => x.id === t.section_id)?.name}`).join(', ') || 'Not teaching yet'}</small></div><span className="right">{plural(d.teaching.filter((t) => t.instructor_id === f.id).length, 'section')}</span></li>)}</ul> : <Empty>No instructors yet.</Empty>}</section></div>
      {edit && <DepartmentForm d={edit} onClose={() => setEdit(null)} onDone={done} />}{section && <SectionForm d={d} x={section} onClose={() => setSection(null)} onDone={done} />}{fill && <Fill x={fill} onClose={() => setFill(null)} onDone={done} />}</>;
  }}</Load>;
}
function SectionForm({ d, x, onClose, onDone }) {
  const [run, busy] = useAction();
  const save = async (e) => { e.preventDefault(); const b = { name: e.target.name.value, year: Number(e.target.year.value) }; if (await run(() => (x.id ? api(`/admin/sections/${x.id}`, { method: 'PATCH', body: b }) : post(`/admin/departments/${d.id}/sections`, b)), 'Section saved')) onDone(); };
  return <Modal title={x.id ? `Change ${x.name}` : 'Add section'} onClose={onClose}><form onSubmit={save}><Field label="Name"><input name="name" required maxLength={40} defaultValue={x.name} placeholder="Delta" /></Field><Field label="Year"><select name="year" defaultValue={x.year}>{[1, 2, 3, 4, 5, 6].map((y) => <option key={y}>{y}</option>)}</select></Field><div className="form-foot"><button className="btn primary" disabled={busy}>Save section</button><button type="button" className="link-btn" onClick={onClose}>Cancel</button></div></form></Modal>;
}
function Fill({ x, onClose, onDone }) {
  const s = useLoad(`/admin/sections/${x.id}/students`, { live: false });
  return <Modal title={`Students in ${x.name}`} onClose={onClose}><Load state={s} what="students">{(list) => <Choose list={list} save={(ids) => api(`/admin/sections/${x.id}/students`, { method: 'PUT', body: { student_ids: ids } })} here={x.name} note="They take every subject of this section. A student who moves keeps old marks." onClose={onClose} onDone={onDone} />}</Load></Modal>;
}
/** A list of students with a tick each. Used for sections, and for courses that have none. */
export function Choose({ list, save, here, note, onClose, onDone }) {
  const [on, setOn] = useState(() => new Set(list.filter((x) => x.enrolled).map((x) => x.id)));
  const [q, setQ] = useState('');
  const [run, busy] = useAction();
  const shown = list.filter((x) => `${x.name} ${x.roll_no}`.toLowerCase().includes(q.toLowerCase())), all = shown.length > 0 && shown.every((x) => on.has(x.id));
  const toggle = (ids, add) => { const n = new Set(on); ids.forEach((i) => (add ? n.add(i) : n.delete(i))); setOn(n); };
  return <>{note && <p className="muted">{note}</p>}<input type="search" placeholder="Search name or roll number" aria-label="Search students" value={q} onChange={(e) => setQ(e.target.value)} />
    <label className="check"><input type="checkbox" checked={all} onChange={() => toggle(shown.map((x) => x.id), !all)} />Select all shown</label>
    <ul className="enrol">{shown.map((x) => <li key={x.id}><label className="check"><input type="checkbox" checked={on.has(x.id)} onChange={(e) => toggle([x.id], e.target.checked)} /><span className="code">{x.roll_no}</span><span>{x.name}{x.section && x.section !== here && <small className="muted"> now in {x.section}</small>}</span></label></li>)}</ul>
    <div className="form-foot"><span className="muted grow">{plural(on.size, 'student')}</span><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => { if (await run(() => save([...on]), 'Students saved')) onDone(); }}>Save students</button></div></>;
}
