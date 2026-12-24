import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { dateTime, timeOnly, useLoad } from '../api.js';
import { Empty, Load, Title } from '../ui.jsx';
import { useUser } from '../session.jsx';

const key = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const WORD = { opens: 'test opens', closes: 'test closes', due: 'due', class: 'class' };
export default function Calendar() {
  const s = useLoad('/me/calendar');
  const user = useUser();
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const move = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7)); // weeks begin on Monday
  const weeks = Math.ceil(
    (((month.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7,
  );
  const link = (e) =>
    e.type === 'class'
      ? '/classes'
      : e.type === 'due'
        ? `/assignments/${e.id}`
        : user.role === 'student'
          ? '/assessments'
          : `/assessments/${e.id}`;
  return (
    <>
      <Title
        sub="Classes, assessments and written work"
        actions={
          <>
            <a className="btn" href="/api/me/calendar.ics">
              Add to my calendar
            </a>
            <button className="round" onClick={() => move(-1)} aria-label="Previous month">
              <ChevronLeft size={20} />
            </button>
            <button
              className="btn"
              onClick={() => {
                const d = new Date();
                setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
              }}
            >
              Today
            </button>
            <button className="round" onClick={() => move(1)} aria-label="Next month">
              <ChevronRight size={20} />
            </button>
          </>
        }
      >
        Calendar
      </Title>
      <Load state={s} what="the calendar">
        {(list) => {
          const events = {};
          for (const e of list) (events[key(new Date(e.at))] ??= []).push(e);
          const coming = Object.values(events)
            .flat()
            .filter((e) => new Date(e.at) > new Date())
            .sort((a, b) => new Date(a.at) - new Date(b.at))
            .slice(0, 8);
          return (
            <div className="split cal-split">
              <section>
                <h2 aria-live="polite">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</h2>
                <div className="cal">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <b key={d}>{d}</b>
                  ))}
                  {Array.from({ length: weeks * 7 }, (_, i) => {
                    const d = new Date(start);
                    d.setDate(start.getDate() + i);
                    return (
                      <div
                        key={i}
                        className={`${d.getMonth() !== month.getMonth() ? 'out' : ''} ${key(d) === key(new Date()) ? 'today' : ''}`}
                      >
                        <span>{d.getDate()}</span>
                        {(events[key(d)] ?? []).slice(0, 4).map((e) => (
                          <Link
                            key={e.id + e.type}
                            to={link(e)}
                            className={e.type}
                            title={`${e.title}, ${WORD[e.type]} ${dateTime(e.at)}`}
                          >
                            {e.type === 'class' ? timeOnly(e.at).replace(':00', '') : WORD[e.type]} {e.code}
                          </Link>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </section>
              <aside>
                <section>
                  <h2>Coming up</h2>
                  {coming.length ? (
                    <ul className="list tight">
                      {coming.map((e) => (
                        <li key={e.id + e.type}>
                          <div>
                            <Link to={link(e)}>{e.title}</Link>
                            <small>
                              {WORD[e.type]} {dateTime(e.at)}
                              {e.done && ', handed in'}
                            </small>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty>No dates ahead.</Empty>
                  )}
                </section>
              </aside>
            </div>
          );
        }}
      </Load>
    </>
  );
}
