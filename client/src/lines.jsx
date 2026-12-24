import { useState } from 'react';

// The sample class drawn as thin lines: one line is one student, one column is one topic.
// The line nearest to the pointer turns black and says what it shows.
const TOPICS = ['Data types', 'Functions', 'Joins', 'Normal forms', 'Indexing', 'Transactions'];
const CLASS = {
  Divya: [88, 80, 84, 75, 41, 63],
  Rahul: [71, 52, 62, 58, 38, 55],
  Fatima: [92, 85, 67, 78, 74, 82],
  Karthik: [54, 61, 48, 57, 63, 77],
  Meera: [66, 74, 58, 49, 45, 69],
  Joel: [60, 43, 71, 66, 52, 48],
  Zoya: [79, 69, 90, 83, 58, 72],
  Arjun: [84, 91, 76, 88, 81, 93],
  Sneha: [73, 64, 53, 70, 47, 60],
  Vikram: [47, 36, 42, 34, 29, 44],
  Ananya: [95, 88, 94, 91, 66, 86],
  Imran: [58, 77, 80, 62, 55, 39],
};
const NAMES = Object.keys(CLASS),
  W = 320,
  H = 200,
  L = 4,
  R = 4,
  T = 10,
  B = 14;
const x = (i) => L + (i * (W - L - R)) / (TOPICS.length - 1),
  y = (v) => T + ((100 - v) * (H - T - B)) / 80;
const path = (m) =>
  m
    .map((v, i) => {
      if (!i) return `M${x(0)} ${y(v)}`;
      const mid = (x(i) + x(i - 1)) / 2;
      return `C${mid} ${y(m[i - 1])} ${mid} ${y(v)} ${x(i)} ${y(v)}`;
    })
    .join('');

export default function ClassLines() {
  const [on, setOn] = useState('Divya');
  const marks = CLASS[on],
    low = Math.min(...marks),
    topic = TOPICS[marks.indexOf(low)];
  const near = (e) => {
    const b = e.currentTarget.getBoundingClientRect(),
      px = ((e.clientX - b.left) * W) / b.width,
      py = ((e.clientY - b.top) * H) / b.height;
    const at = Math.min(TOPICS.length - 1.001, Math.max(0, ((px - L) * (TOPICS.length - 1)) / (W - L - R))),
      i = Math.floor(at),
      t = at - i,
      s = t * t * (3 - 2 * t);
    setOn(
      NAMES.reduce(
        (best, n) => {
          const d = Math.abs(y(CLASS[n][i] + (CLASS[n][i + 1] - CLASS[n][i]) * s) - py);
          return d < best[1] ? [n, d] : best;
        },
        ['', Infinity],
      )[0],
    );
  };
  const keys = (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (d) {
      e.preventDefault();
      setOn(NAMES[(NAMES.indexOf(on) + d + NAMES.length) % NAMES.length]);
    }
  };
  return (
    <figure className="class-lines">
      <figcaption aria-live="polite">
        <b>{on}</b>
        <i className={`pin ${low < 50 ? '' : 'grey'}`}>
          {topic} {low}%
        </i>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        tabIndex={0}
        role="img"
        aria-label={`Marks of ${NAMES.length} sample students in ${TOPICS.length} topics. Use the arrow keys to go from student to student.`}
        onPointerMove={near}
        onPointerDown={near}
        onKeyDown={keys}
      >
        <line x1="0" x2={W} y1={y(50)} y2={y(50)} className="fifty" />
        {NAMES.map((n) => (
          <path key={n} d={path(CLASS[n])} />
        ))}
        <path d={path(marks)} className="on" />
      </svg>
      <div className="line-topics" aria-hidden="true">
        <span>first topic</span>
        <span>last topic</span>
      </div>
    </figure>
  );
}
