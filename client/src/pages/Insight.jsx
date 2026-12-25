import { Link } from 'react-router-dom';
import { dateTime, plural, useLoad } from '../api.js';

/** Of everybody's finished assessments, the share that reached the pass mark, course by course. */
export function PassChart({ rows }) {
  const sat = rows.reduce((n, c) => n + c.sat, 0),
    passed = rows.reduce((n, c) => n + c.passed, 0);
  if (!sat) return null;
  return (
    <section>
      <h2>Pass rate</h2>
      <p>
        <b className="figure">{Math.round((100 * passed) / sat)}%</b>{' '}
        <span className="muted">
          {passed} of {plural(sat, 'finished assessment')} reached the pass mark
        </span>
      </p>
      <ul className="hbars">
        {rows
          .filter((c) => c.sat)
          .map((c) => {
            const pct = Math.round((100 * c.passed) / c.sat);
            return (
              <li key={c.id}>
                <Link to={`/courses/${c.id}`}>
                  {c.code} {c.title}
                </Link>
                <span className="gauge">
                  <i style={{ width: `${pct}%` }} />
                </span>
                <b>{pct}%</b>
              </li>
            );
          })}
      </ul>
    </section>
  );
}

// July to December is the odd semester of an academic year, January to June the even one.
const semester = (at) => {
  const d = new Date(at),
    y = d.getFullYear(),
    odd = d.getMonth() >= 6;
  return { key: y * 2 + (odd ? 1 : 0), name: `${odd ? 'Jul to Dec' : 'Jan to Jun'} ${y}` };
};

/** The average of each semester, oldest first. */
export function SemesterChart({ results }) {
  const groups = new Map();
  for (const r of results) {
    const s = semester(r.submitted_at);
    const g = groups.get(s.key) ?? { ...s, sum: 0, n: 0 };
    g.sum += r.pct;
    g.n++;
    groups.set(s.key, g);
  }
  const list = [...groups.values()].sort((a, b) => a.key - b.key);
  return (
    <section>
      <h2>Semester by semester</h2>
      <ol className="columns">
        {list.map((g) => {
          const pct = Math.round(g.sum / g.n);
          return (
            <li key={g.key}>
              <b>{pct}%</b>
              <span className="gauge">
                <i style={{ height: `${pct}%` }} />
              </span>
              <span>{g.name}</span>
              <small>{plural(g.n, 'assessment')}</small>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const SOON = 3 * 24 * 3600 * 1000;
/** What closes in the next three days and has not been done. */
export function DueSoon() {
  const s = useLoad('/me/calendar');
  const now = Date.now();
  const due = (s.data ?? []).filter(
    (x) => (x.type === 'closes' || x.type === 'due') && !x.done && new Date(x.at) > now && new Date(x.at) - now < SOON,
  );
  if (!due.length) return null;
  return (
    <div className="notice due-soon" role="status">
      <div>
        <b>Closing soon</b>
        <ul>
          {due.map((x) => (
            <li key={`${x.type}-${x.id}`}>
              <Link to={x.type === 'due' ? `/assignments/${x.id}` : '/assessments'}>{x.title}</Link>{' '}
              <span>
                {x.code}, {dateTime(x.at)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <Link className="btn" to="/calendar">
        Open calendar
      </Link>
    </div>
  );
}
