import { useEffect, useState } from 'react';
import { post, useLoad } from '../api.js';
import { Empty, Load, Title } from '../ui.jsx';
import { NoticeRow } from '../topbar.jsx';

const GROUPS = [
  ['', 'All', () => true],
  ['new', 'New', (n) => n.unread],
  ['tests', 'Assessments and results', (n) => ['result', 'test', 'review', 'flag'].includes(n.kind)],
  ['class', 'Classes and written work', (n) => ['class', 'work'].includes(n.kind)],
  ['courses', 'Courses', (n) => ['material', 'news', 'doubt'].includes(n.kind)],
  ['people', 'People', (n) => ['person', 'privacy'].includes(n.kind)],
];
const dayName = (at) => {
  const d = new Date(at),
    t = new Date(),
    y = new Date(t - 864e5);
  return d.toDateString() === t.toDateString()
    ? 'Today'
    : d.toDateString() === y.toDateString()
      ? 'Yesterday'
      : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
};
export default function Notifications() {
  const s = useLoad('/me/notifications');
  const [show, setShow] = useState('');
  // They count as read once the page is left, so the marks stay visible while reading.
  useEffect(
    () => () => {
      post('/me/notifications/seen').catch(() => {});
    },
    [],
  );
  return (
    <>
      <Title sub="The last 30 days. New ones arrive here by themselves.">Notifications</Title>
      <Load state={s} what="your notifications">
        {({ list }) => {
          const groups = GROUPS.map(([k, l, f]) => [k, l, list.filter(f)]).filter(([k, , x]) => !k || x.length),
            shown = groups.find(([k]) => k === show)?.[2] ?? list;
          return (
            <>
              <div className="chips" role="group" aria-label="Show">
                {groups.map(([k, l, x]) => (
                  <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>
                    {l} <span>{x.length}</span>
                  </button>
                ))}
              </div>
              {shown.length ? (
                Object.entries(Object.groupBy(shown, (n) => dayName(n.at))).map(([d, x]) => (
                  <section key={d}>
                    <h2>{d}</h2>
                    <ul className="notices">
                      {x.map((n) => (
                        <NoticeRow key={n.kind + n.to + n.at} n={n} />
                      ))}
                    </ul>
                  </section>
                ))
              ) : (
                <Empty>Nothing in the last 30 days.</Empty>
              )}
            </>
          );
        }}
      </Load>
    </>
  );
}
