import { useState } from 'react';
import { Link } from 'react-router-dom';
import { plural } from './api.js';

export const Meter = ({ pct, label, wide }) => (
  <span className={`meter ${wide ? 'wide' : ''}`} role="img" aria-label={label ?? `${pct ?? 0}%`}>
    <i style={{ width: `${pct ?? 0}%` }} />
  </span>
);
const day = (d, o = { day: 'numeric', month: 'short' }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' });

/** One column per day. The number under the pointer is written in the caption. */
export function DayColumns({ days, value, what, many }) {
  const [on, setOn] = useState(null);
  const max = Math.max(...days.map((d) => d[value]), 1),
    d = days[on ?? days.length - 1];
  return (
    <figure className="day-cols">
      <div
        className="cols"
        role="img"
        aria-label={days.map((x) => `${day(x.day)}: ${x[value]}`).join(', ')}
        onMouseLeave={() => setOn(null)}
      >
        {days.map((x, i) => (
          <div key={x.day} onMouseEnter={() => setOn(i)} className={on === i ? 'on' : ''}>
            <b>{x[value] === max || i === days.length - 1 ? x[value] : ''}</b>
            <span style={{ height: `${Math.max(2, (x[value] / max) * 96)}px` }} />
            <i>{i % 3 === 1 || i === days.length - 1 ? day(x.day, { day: 'numeric' }) : ''}</i>
          </div>
        ))}
      </div>
      <figcaption>
        {on == null ? 'Today' : day(d.day, { weekday: 'long', day: 'numeric', month: 'short' })}:{' '}
        {plural(d[value], what, many)}
      </figcaption>
    </figure>
  );
}
/** Lowest to highest mark of a test as a line, with the average as a dot and the pass mark as a tick. */
export const Spread = ({ t }) =>
  t.average == null ? (
    <span className="muted">No papers yet</span>
  ) : (
    <span
      className="spread"
      role="img"
      aria-label={`From ${t.lowest}% to ${t.highest}%, average ${t.average}%, pass mark ${t.pass_pct}%`}
      title={`Lowest ${t.lowest}%, average ${t.average}%, highest ${t.highest}%. Pass mark ${t.pass_pct}%`}
    >
      <i style={{ left: `${t.lowest}%`, width: `${t.highest - t.lowest}%` }} />
      <u style={{ left: `${t.pass_pct}%` }} />
      <b style={{ left: `${t.average}%` }} />
    </span>
  );
/** Minutes used against the mark, one dot per paper. */
export function TimeAndMarks({ papers, minutes, link }) {
  const [on, setOn] = useState(null);
  const W = 520,
    H = 250,
    L = 40,
    R = 14,
    T = 12,
    B = 40,
    x = (s) => L + Math.min(1, s / 60 / minutes) * (W - L - R),
    y = (p) => T + ((100 - p) * (H - T - B)) / 100;
  const p = papers.find((q) => q.attempt_id === on);
  return (
    <figure className="trend">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Minutes used and percentage for each paper. The Students tab has the same numbers."
      >
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 50 ? 'grid mid' : 'grid'} />
            <text x={L - 7} y={y(g) + 4} textAnchor="end">
              {g}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((k) => (
          <text key={k} x={L + k * (W - L - R)} y={H - 20} textAnchor={k === 1 ? 'end' : k ? 'middle' : 'start'}>
            {Math.round(k * minutes)} min
          </text>
        ))}
        {papers.map((q) => (
          <g key={q.attempt_id} onMouseEnter={() => setOn(q.attempt_id)} onMouseLeave={() => setOn(null)}>
            <circle cx={x(q.seconds)} cy={y(q.pct)} r="14" fill="transparent" />
            <circle
              cx={x(q.seconds)}
              cy={y(q.pct)}
              r={on === q.attempt_id ? 7 : 5}
              className={`dot ${q.level === 2 && !q.review ? 'low' : ''}`}
            />
          </g>
        ))}
      </svg>
      <figcaption>
        {p ? (
          <>
            {p.name}: {p.pct}% in {Math.round(p.seconds / 60)} minutes
            {link && (
              <>
                {' '}
                <Link to={link(p)}>Open</Link>
              </>
            )}
          </>
        ) : (
          'Each dot is one paper: minutes used across, percentage up. Red dots are waiting for a check.'
        )}
      </figcaption>
    </figure>
  );
}
/** The last fourteen days of one student. */
export const Fortnight = ({ days }) => (
  <span
    className="fortnight"
    role="img"
    aria-label={`Studied on ${days.filter(Boolean).length} of the last 14 days`}
    title={`Studied on ${days.filter(Boolean).length} of the last 14 days`}
  >
    {days.map((n, i) => (
      <i key={i} className={n ? 'on' : ''} />
    ))}
  </span>
);
