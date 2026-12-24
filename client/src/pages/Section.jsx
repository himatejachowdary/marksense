import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, plural, useLoad } from '../api.js';
import { Avatar, ConfirmButton, Empty, Load, Title } from '../ui.jsx';
import { useUser } from '../session.jsx';
import { yearName } from '../years.jsx';
import { FirstAccess, PersonForm, status, useAccess } from './Admin.jsx';
import { Fill, SectionForm } from './Departments.jsx';
import Import from './Import.jsx';

/** One section of one year: its students, and three ways to add more of them. */
export default function SectionPage() {
  const { id, sid } = useParams(),
    go = useNavigate(),
    me = useUser();
  const d = useLoad(`/admin/departments/${id}`),
    people = useLoad(`/admin/users?role=student&section=${sid}`);
  const [open, setOpen] = useState(null),
    [who, setWho] = useState(null);
  const done = () => {
    setOpen(null);
    setWho(null);
    d.reload();
    people.reload();
  };
  return (
    <Load state={d} what="this section">
      {(dep) => {
        const x = dep.sections.find((s) => String(s.id) === sid);
        if (!x)
          return (
            <>
              <Title back={[`/departments/${id}`, dep.name]}>Section not found</Title>
              <Empty>It may have been deleted.</Empty>
            </>
          );
        const taught = dep.teaching.filter((t) => t.section_id === x.id),
          label = `${x.name}, ${yearName(x.year)}`;
        return (
          <>
            <Title
              back={[`/departments/${id}?year=${x.year}`, `${dep.name}, ${yearName(x.year)}`]}
              sub={`${yearName(x.year)} of ${dep.name}. ${plural(x.students, 'student')}, ${plural(taught.length, 'subject')}.`}
              actions={
                <>
                  <button className="btn" onClick={() => setOpen('edit')}>
                    Edit
                  </button>
                  {!x.students && !taught.length && (
                    <ConfirmButton
                      className="btn danger-text"
                      danger
                      title={`Delete section ${label}?`}
                      text="It has no students and no subjects."
                      yes="Delete section"
                      onYes={async () => {
                        await api(`/admin/sections/${x.id}`, { method: 'DELETE' });
                        go(`/departments/${id}?year=${x.year}`);
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  )}
                </>
              }
            >
              {x.name}
            </Title>
            <section>
              <div className="head-row">
                <h2>Students</h2>
                <div className="actions">
                  {x.students > 0 && (
                    <a className="btn" href={`/api/admin/sections/${x.id}/students?format=csv`}>
                      Download CSV
                    </a>
                  )}
                  <button className="btn" onClick={() => setOpen('fill')}>
                    Choose from the department
                  </button>
                  <button
                    className="btn"
                    onClick={() => setWho({ role: 'student', department_id: dep.id, year: x.year, section_id: x.id })}
                  >
                    Add one student
                  </button>
                  <button className="btn primary" onClick={() => setOpen('csv')}>
                    Upload CSV
                  </button>
                </div>
              </div>
              <Load state={people} what="the students">
                {(list) =>
                  list.length ? (
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Roll no.</th>
                            <th>Name</th>
                            <th>Email</th>
                            <th>Status</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {list.map((u) => (
                            <tr key={u.id} className={u.active ? '' : 'off'}>
                              <td className="code">{u.roll_no ?? '–'}</td>
                              <td>
                                <div className="person">
                                  <Avatar name={u.name} />
                                  <span>
                                    <Link to={`/people/${u.id}`}>
                                      <b>{u.name}</b>
                                    </Link>
                                  </span>
                                </div>
                              </td>
                              <td>{u.email}</td>
                              <td>{status(u)}</td>
                              <td className="n">
                                <button className="btn small" onClick={() => setWho(u)}>
                                  Edit
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty>
                      Nobody is in {label} yet. Upload a CSV file with the columns name, email and roll_no, and all of
                      them are added to this section only.
                    </Empty>
                  )
                }
              </Load>
            </section>
            <section>
              <div className="head-row">
                <h2>Subjects and instructors</h2>
                <Link to={`/departments/${id}?year=${x.year}`}>Change</Link>
              </div>
              {taught.length ? (
                <ul className="list">
                  {taught.map((t) => {
                    const c = dep.courses.find((k) => k.id === t.course_id);
                    return (
                      c && (
                        <li key={t.id}>
                          <div>
                            <Link to={`/courses/${c.id}`}>{c.title}</Link>
                            <small className="code">{c.code}</small>
                          </div>
                          <span className="right">
                            {t.active ? t.teacher : <span className="fail">No instructor</span>}
                          </span>
                        </li>
                      )
                    );
                  })}
                </ul>
              ) : (
                <Empty>No subject yet. Choose an instructor for each subject on the page of the department.</Empty>
              )}
            </section>
            {open === 'edit' && <SectionForm d={dep} x={x} onClose={() => setOpen(null)} onDone={done} />}
            {open === 'fill' && <Fill x={x} onClose={() => setOpen(null)} onDone={done} />}
            {open === 'csv' && (
              <Upload x={x} label={label} shared={me.shared} onClose={() => setOpen(null)} onDone={done} />
            )}
            {who && <PersonForm u={who} onClose={() => setWho(null)} onDone={done} />}
          </>
        );
      }}
    </Load>
  );
}
/** The file needs no year, department or section: it was opened from this one. */
export function Upload({ x, label, onClose, onDone }) {
  const access = useAccess();
  return (
    <Import
      into={label}
      title={`Upload students to ${label}`}
      path="/admin/users/import"
      word="student"
      columns="name, email, roll_no"
      body={{ section_id: x.id, ...access.body }}
      blocked={!access.ready}
      onClose={onClose}
      onDone={onDone}
      sample={'name,email,roll_no\nAnanya Bose,ananya@example.com,26DS001\nSuresh Pillai,suresh@example.com,26DS002'}
      extra={<FirstAccess {...access} />}
    />
  );
}
