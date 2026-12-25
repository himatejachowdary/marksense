import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, plural, post, useLoad } from '../api.js';
import { ConfirmButton, Empty, Load, Modal, useAction } from '../ui.jsx';
import { yearName } from '../years.jsx';

/**
 * One table for a year: its subjects, and who teaches each to every section. Above it, how many classes each
 * instructor has; choosing a name marks their places in the table.
 */
export function TeachingBoard({ d, year, here, teachers, reload }) {
  const [run, busy] = useAction();
  const [marked, setMarked] = useState(null);
  const cell = (c, x) => d.teaching.find((t) => t.course_id === c.id && t.section_id === x.id);
  const subjects = d.courses.filter((c) => c.year === year || here.some((x) => cell(c, x)));
  const nameOf = (id) => d.faculty.find((f) => f.id === id)?.name;
  const load = new Map(d.faculty.map((f) => [f.id, d.teaching.filter((t) => t.instructor_id === f.id).length]));
  const most = Math.max(1, ...load.values());
  const put = (c, x, instructor_id) =>
    api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'PUT', body: { instructor_id } });
  // A subject goes to the sections that have students; a year with none yet takes it in every section.
  const filled = here.filter((x) => x.students);
  const sectionsFor = (c) => (filled.length ? here.filter((x) => x.students || cell(c, x)) : here);

  const set = (c, x, v) =>
    run(
      () =>
        v === 'none'
          ? api(`/admin/sections/${x.id}/subjects/${c.id}`, { method: 'DELETE' })
          : put(c, x, v ? Number(v) : null),
      v === 'none'
        ? `${x.name} no longer takes ${c.title}`
        : `${c.title}, ${x.name}: ${nameOf(Number(v)) ?? 'no instructor yet'}`,
    ).then(reload);

  const setAllSections = (c, v) => {
    const to = sectionsFor(c);
    return run(
      async () => {
        for (const x of to) await put(c, x, v);
      },
      `${c.title}: ${nameOf(v)} in ${plural(to.length, 'section')}`,
    ).then(reload);
  };

  // Each empty place goes to whoever already teaches that subject here, else to whoever has the fewest classes.
  const plan = () => {
    const count = new Map(load),
      out = [];
    for (const c of subjects) {
      const own = new Set(
        d.teaching.filter((t) => t.course_id === c.id && t.instructor_id).map((t) => t.instructor_id),
      );
      for (const x of sectionsFor(c)) {
        if (cell(c, x)?.active) continue;
        const known = teachers.filter((f) => own.has(f.id));
        const who = [...(known.length ? known : teachers)].sort((a, b) => count.get(a.id) - count.get(b.id))[0];
        if (!who) return out;
        count.set(who.id, count.get(who.id) + 1);
        own.add(who.id);
        out.push({ c, x, who });
      }
    }
    return out;
  };
  const empty = plan();

  return (
    <section className="board">
      <div className="head-row">
        <h2>Who teaches what in the {yearName(year)}</h2>
        {empty.length > 0 && (
          <ConfirmButton
            className="btn small primary"
            title={`Fill ${plural(empty.length, 'empty place')}?`}
            text={`${empty.map((p) => `${p.c.code} ${p.x.name}: ${p.who.name}`).join('; ')}. You can change any of them afterwards.`}
            yes="Fill them"
            onYes={async () => {
              for (const p of empty) await put(p.c, p.x, p.who.id);
              reload();
            }}
          >
            Fill empty places ({empty.length})
          </ConfirmButton>
        )}
      </div>
      {teachers.length > 0 && subjects.length > 0 && (
        <div className="load-strip" role="group" aria-label="Classes of each instructor. Choose a name to see them.">
          {teachers.map((f) => (
            <button key={f.id} aria-pressed={marked === f.id} onClick={() => setMarked(marked === f.id ? null : f.id)}>
              <b>{f.name}</b>
              <small>{plural(load.get(f.id), 'class', 'classes')}</small>
              <i style={{ width: `${(load.get(f.id) / most) * 100}%` }} />
            </button>
          ))}
        </div>
      )}
      {!subjects.length ? (
        <Empty>No subject in the {yearName(year)} yet. Add the first one.</Empty>
      ) : (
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
                {here.length > 1 && <th>All sections</th>}
              </tr>
            </thead>
            <tbody>
              {subjects.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    <Link to={`/courses/${c.id}`}>{c.title}</Link>
                    <small className="code">{c.code}</small>
                  </th>
                  {here.map((x) => {
                    const t = cell(c, x);
                    const state = !t ? 'off' : t.active ? '' : 'todo';
                    return (
                      <td key={x.id} className={`${state}${marked && t?.instructor_id === marked ? ' marked' : ''}`}>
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
                  {here.length > 1 && (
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
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">
        Choosing an instructor enrols the students of that section, and only this instructor sees their work.
      </p>
    </section>
  );
}

/** Several subjects of one year at once, from a CSV file or pasted lines: code, title, description. */
export function SubjectsCsv({ department_id, year, onClose, onDone }) {
  const [text, setText] = useState('');
  const [problems, setProblems] = useState([]);
  const [run, busy] = useAction();
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.split(',').map((v) => v.trim()))
    .filter(([code, title]) => code && title && code.toLowerCase() !== 'code');
  const add = () =>
    run(
      async () => {
        const bad = [];
        for (const [code, title, ...rest] of rows) {
          try {
            await post('/admin/courses', { code, title, description: rest.join(', '), department_id, year });
          } catch (e) {
            bad.push(`${code}: ${e.message}`);
          }
        }
        if (bad.length) setProblems(bad);
        else onDone();
        return rows.length - bad.length;
      },
      (n) => `${plural(n, 'subject')} added`,
    );
  return (
    <Modal title={`Subjects of the ${yearName(year)} from CSV`} onClose={problems.length ? onDone : onClose}>
      <p className="muted">One subject on each line: code, title. A description may follow.</p>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="CSV file of subjects"
        onChange={(e) => e.target.files[0]?.text().then(setText)}
      />
      <textarea
        rows={7}
        aria-label="Subjects, one on each line"
        placeholder={'DS401, Machine Learning\nDS402, Cloud Computing'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {problems.length > 0 && (
        <ul className="fail">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className="form-foot">
        <button type="button" className="btn" onClick={problems.length ? onDone : onClose}>
          Close
        </button>
        <button type="button" className="btn primary" disabled={busy || !rows.length} onClick={add}>
          Add {plural(rows.length, 'subject')}
        </button>
      </div>
    </Modal>
  );
}

/** Everybody of one year on the page itself, section by section, with one search box for all of them. */
export function YearStudents({ department, sections, year }) {
  const [search, setSearch] = useState('');
  const s = useLoad(`/admin/users?role=student&status=active&department=${department}`);
  const q = search.trim().toLowerCase();
  return (
    <section className="year-students" ref={show}>
      <div className="head-row">
        <h2>Students of the {yearName(year)}</h2>
        <input
          type="search"
          aria-label="Search these students"
          placeholder="Name or roll number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Load state={s} what="the students">
        {(people) => (
          <div className="roster">
            {sections.map((x) => {
              const all = people.filter((u) => u.section_id === x.id);
              const found = all.filter((u) => `${u.name} ${u.roll_no}`.toLowerCase().includes(q));
              return (
                <div key={x.id}>
                  <h3>
                    {x.name} <small>{plural(all.length, 'student')}</small>
                  </h3>
                  {found.length ? (
                    <ol>
                      {found.map((u) => (
                        <li key={u.id}>
                          <Link to={`/people/${u.id}`}>{u.name}</Link>
                          <small className="code">{u.roll_no}</small>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="muted">{q && all.length ? 'Nobody by that search' : 'No students yet'}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Load>
    </section>
  );
}
const show = (el) => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
