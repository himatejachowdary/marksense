import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, date, plural, useLoad } from '../api.js';
import { Empty, Field, Load, Modal, Title, useAction } from '../ui.jsx';
import { useUser } from '../session.jsx';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOURS = ['9:30', '10:20', '11:20', '12:10', '1:40', '2:30', '3:20'];

/** The week: students see their section, teachers their own hours, admins set the hours of a section. */
export function Timetable() {
  const me = useUser(),
    admin = me.role === 'admin';
  const [section, setSection] = useState('');
  const [edit, setEdit] = useState(null);
  const s = useLoad(`/timetable${section ? `?section=${section}` : ''}`);
  return (
    <>
      <Title
        sub={
          admin
            ? 'Choose a section, then an hour.'
            : me.role === 'instructor'
              ? 'The hours you teach.'
              : 'The week of your section.'
        }
      >
        Timetable
      </Title>
      <Load state={s} what="the timetable">
        {(d) => {
          const at = (day, period) => d.slots.filter((x) => x.day === day && x.period === period);
          return (
            <>
              {admin && (
                <div className="filters">
                  <label className="filter">
                    <span>Section</span>
                    <select value={d.section ?? ''} onChange={(e) => setSection(e.target.value)}>
                      {d.sections.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.department}, {x.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {!admin && !d.slots.length ? (
                <Empty>No hours have been set yet.</Empty>
              ) : (
                <div className="scroll">
                  <table className="hours">
                    <thead>
                      <tr>
                        <th>Day</th>
                        {HOURS.map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {DAYS.map((name, i) => (
                        <tr key={name}>
                          <th scope="row">{name}</th>
                          {HOURS.map((h, j) => {
                            const here = at(i + 1, j + 1);
                            const body = here.map((x) => (
                              <span key={x.id}>
                                <b>{x.code}</b>
                                <small>
                                  {me.role === 'instructor' ? x.section : (x.teacher ?? 'No teacher yet')}
                                  {x.room && `, ${x.room}`}
                                </small>
                              </span>
                            ));
                            return (
                              <td key={h} className={here.length ? 'taken' : ''}>
                                {admin ? (
                                  <button
                                    aria-label={`${name}, ${h}: ${here[0]?.title ?? 'free'}`}
                                    onClick={() => setEdit({ day: i + 1, period: j + 1, now: here[0] })}
                                  >
                                    {here.length ? body : '+'}
                                  </button>
                                ) : (
                                  body
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {edit && (
                <HourForm
                  d={d}
                  hour={edit}
                  onClose={() => setEdit(null)}
                  onDone={() => {
                    setEdit(null);
                    s.reload();
                  }}
                />
              )}
            </>
          );
        }}
      </Load>
    </>
  );
}

function HourForm({ d, hour, onClose, onDone }) {
  const [course, setCourse] = useState(hour.now?.course_id ?? ''),
    [room, setRoom] = useState(hour.now?.room ?? '');
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    const body = { day: hour.day, period: hour.period, course_id: Number(course) || null, room };
    if (await run(() => api(`/admin/timetable/${d.section}`, { method: 'PUT', body }), 'Timetable saved')) onDone();
  };
  return (
    <Modal title={`${DAYS[hour.day - 1]}, ${HOURS[hour.period - 1]}`} onClose={onClose}>
      <form onSubmit={save}>
        <Field label="Subject" hint={d.subjects.length ? undefined : 'This section takes no subject yet.'}>
          <select value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="">Free hour</option>
            {d.subjects.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.title}
                {c.teacher && `, ${c.teacher}`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Room">
          <input value={room} maxLength={40} onChange={(e) => setRoom(e.target.value)} />
        </Field>
        <div className="form-foot">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Students rate their courses. Staff see averages and comments, never who wrote them. */
export function Feedback() {
  const me = useUser(),
    student = me.role === 'student';
  const s = useLoad('/feedback');
  return (
    <>
      <Title
        sub={
          student
            ? 'Your teacher sees what you write, not that it was you.'
            : 'Shown once three students have answered. No names are kept with it on any page.'
        }
      >
        Course feedback
      </Title>
      <Load state={s} what="the feedback">
        {(list) =>
          !list.length ? (
            <Empty>No course yet.</Empty>
          ) : (
            list.map((c) =>
              student ? (
                <Rate key={c.id} c={c} onSaved={s.reload} />
              ) : (
                <section key={c.id}>
                  <div className="head-row">
                    <h2>
                      {c.code} {c.title}
                    </h2>
                    <b className="figure">{c.rating == null ? '–' : `${c.rating} of 5`}</b>
                  </div>
                  <p className="muted">
                    {c.teacher ?? 'No teacher yet'}. {plural(c.answers, 'answer')}.
                  </p>
                  {c.comments.length > 0 && (
                    <ul className="list">
                      {c.comments.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ),
            )
          )
        }
      </Load>
    </>
  );
}

function Rate({ c, onSaved }) {
  const [rating, setRating] = useState(c.rating ?? 0),
    [comment, setComment] = useState(c.comment ?? '');
  const [run, busy] = useAction();
  const save = async (e) => {
    e.preventDefault();
    if (await run(() => api(`/feedback/${c.id}`, { method: 'PUT', body: { rating, comment } }), 'Thank you')) onSaved();
  };
  return (
    <section>
      <h2>
        {c.code} {c.title}
      </h2>
      <p className="muted">{c.teacher}</p>
      <form onSubmit={save}>
        <div className="rating" role="radiogroup" aria-label={`Rating of ${c.title}, 1 to 5`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button type="button" key={n} role="radio" aria-checked={rating === n} onClick={() => setRating(n)}>
              {n}
            </button>
          ))}
          <small className="muted">1 is poor, 5 is very good</small>
        </div>
        <textarea
          rows={2}
          maxLength={500}
          aria-label="Comment"
          placeholder="What helps, what could be better (optional)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
        <button className="btn small primary" disabled={busy || !rating}>
          {c.rating ? 'Change' : 'Send'}
        </button>
      </form>
    </section>
  );
}

/** Paper is white, whatever the screen shows. */
const printLight = () => {
  const page = document.documentElement,
    was = page.dataset.theme;
  page.dataset.theme = 'light';
  window.print();
  page.dataset.theme = was;
};

/** One student on one page, to print or to save as a PDF. */
export function ReportCard() {
  const { id } = useParams();
  const s = useLoad(`/report-card/${id}`);
  return (
    <Load state={s} what="the report">
      {(u) => {
        const average = u.results.length
          ? Math.round(u.results.reduce((n, r) => n + r.pct, 0) / u.results.length)
          : null;
        return (
          <article className="report-card">
            <Title
              sub={[u.roll_no, u.department, u.section].filter(Boolean).join(', ')}
              actions={
                <button className="btn primary" onClick={printLight}>
                  Save as PDF
                </button>
              }
            >
              {u.name}
            </Title>
            <p>
              Progress report, {date(new Date())}. Average in released assessments:{' '}
              <b>{average == null ? 'none yet' : `${average}%`}</b>.
            </p>
            <section>
              <h2>Marks</h2>
              <table>
                <thead>
                  <tr>
                    <th>Assessment</th>
                    <th>Date</th>
                    <th className="n">Score</th>
                    <th className="n">%</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {u.results.map((r) => (
                    <tr key={r.attempt_id}>
                      <td>
                        {r.code} {r.title}
                      </td>
                      <td>{date(r.submitted_at)}</td>
                      <td className="n">
                        {r.score}/{r.max_score}
                      </td>
                      <td className="n">{r.pct}</td>
                      <td>{r.passed ? 'Passed' : 'Not passed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section>
              <h2>Attendance</h2>
              {u.attendance.length ? (
                <ul className="list">
                  {u.attendance.map((a) => (
                    <li key={a.code}>
                      <div>
                        {a.code} {a.title}
                      </div>
                      <b className="right">
                        {a.came} of {plural(a.held, 'class', 'classes')}
                      </b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No class register yet.</p>
              )}
            </section>
            <section>
              <h2>Topics below 50%</h2>
              {u.weak.length ? (
                <ul className="list">
                  {u.weak.map((w) => (
                    <li key={w.topic_id}>
                      <div>
                        {w.topic}
                        <small>
                          {w.code} {w.course}
                        </small>
                      </div>
                      <b className="right">{w.pct}%</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">None.</p>
              )}
            </section>
            <p className="no-print">
              <Link to="/">Back to the start page</Link>
            </p>
          </article>
        );
      }}
    </Load>
  );
}
