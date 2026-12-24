import { useState } from 'react';
import { Link } from 'react-router-dom';
import { plural, useLoad } from '../api.js';
import { Empty, Load, Mark } from '../ui.jsx';
import { useUser } from '../session.jsx';
import { SectionSwitch } from '../sections.jsx';

/** The sections of a course that this person sees, side by side, with their students below. */
export default function Sections({ course }) {
  const s = useLoad(`/courses/${course.id}/batches`),
    admin = useUser().role === 'admin';
  const [at, setAt] = useState('');
  return (
    <Load state={s} what="the sections">
      {({ batches, students }) => {
        const list = students.filter((x) => !at || String(x.batch_id) === at),
          name = Object.fromEntries(batches.map((b) => [b.id, b.name]));
        return (
          <>
            <section>
              <h2>{plural(batches.length, 'section')}</h2>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Section</th>
                      <th>Instructor</th>
                      <th className="n">Students</th>
                      <th className="n">Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {batches.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <b>{b.name}</b>
                        </td>
                        <td>{b.teacher ?? <span className="fail">Nobody yet</span>}</td>
                        <td className="n">{b.students}</td>
                        <td className="n">
                          <Mark pct={b.average} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted">
                {admin && course.department_id ? (
                  <>
                    Sections and their instructors are set on the{' '}
                    <Link to={`/departments/${course.department_id}`}>department page</Link>.
                  </>
                ) : (
                  'The department admin decides who is in a section and who teaches it.'
                )}
              </p>
            </section>
            <section>
              <div className="head-row">
                <h2>Students</h2>
                {batches.length > 1 && <SectionSwitch list={batches} value={at} onChange={setAt} />}
              </div>
              {list.length ? (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Roll no.</th>
                        <th>Name</th>
                        <th>Section</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((x) => (
                        <tr key={x.id}>
                          <td className="code">{x.roll_no}</td>
                          <td>
                            <Link to={`/courses/${course.id}/students/${x.id}`}>{x.name}</Link>
                          </td>
                          <td>{name[x.batch_id] ?? '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>Nobody here.</Empty>
              )}
            </section>
          </>
        );
      }}
    </Load>
  );
}
