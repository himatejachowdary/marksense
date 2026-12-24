import { api, useLoad } from '../api.js';
import { useAction } from '../ui.jsx';

/** Weekly goal: one bubble per day, filled when there was real study. */
export function Goal() {
  const s = useLoad('/me/growth');
  const [run, busy] = useAction();
  if (!s.data) return null;
  const { goal, this_week: n } = s.data;
  return (
    <div className="goal">
      <div className="goal-row" role="img" aria-label={`${n} of ${goal} study days this week`}>
        {Array.from({ length: Math.max(goal, n) }, (_, i) => (
          <span key={i} className={`bubble ${i < n ? 'on' : ''}`} />
        ))}
      </div>
      <p>{n >= goal ? 'Goal reached this week.' : `${n} of ${goal} study days this week.`}</p>
      <label className="filter">
        <span>Goal</span>
        <select
          value={goal}
          disabled={busy}
          onChange={async (e) => {
            if (
              await run(() => api('/me/goal', { method: 'PUT', body: { days: Number(e.target.value) } }), 'Goal saved')
            )
              s.reload();
          }}
        >
          {[1, 2, 3, 4, 5, 6, 7].map((d) => (
            <option key={d} value={d}>
              {d === 1 ? '1 day' : `${d} days`} a week
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
export function Growth({ course }) {
  const s = useLoad('/me/growth');
  if (!s.data) return null;
  const rows = s.data.compare.filter((r) => !course || r.code === course);
  return (
    <div className="split even">
      <section>
        <h2>You and the class</h2>
        {rows.length ? (
          <>
            <p className="legend">
              <span>
                <i className="you" />
                You
              </span>
              <span>
                <i className="class" />
                Class average
              </span>
            </p>
            <ul className="compare">
              {rows.map((r) => (
                <li key={r.code + r.topic}>
                  <span>
                    {r.topic}
                    <small>{r.code}</small>
                  </span>
                  <span
                    className="track"
                    role="img"
                    aria-label={`${r.topic}: you ${r.mine}%, class ${r.class}%`}
                    title={`You ${r.mine}%, class ${r.class}%`}
                  >
                    <em style={{ left: `${Math.min(r.mine, r.class)}%`, width: `${Math.abs(r.mine - r.class)}%` }} />
                    <i className="class" style={{ left: `${r.class}%` }} />
                    <i className="you" style={{ left: `${r.mine}%` }} />
                  </span>
                  <b>
                    {r.mine >= r.class ? '+' : '−'}
                    {Math.abs(r.mine - r.class)}
                  </b>
                </li>
              ))}
            </ul>
            <p className="hint">
              Averages of released tests, in points. Shown only when at least five classmates sat them.
            </p>
          </>
        ) : (
          <p className="muted">Appears once five classmates have released results in the same topics.</p>
        )}
      </section>
      <section>
        <h2>Badges</h2>
        <ul className="badges">
          {s.data.badges.map((b) => (
            <li key={b.title} className={b.earned ? 'earned' : ''}>
              <span className={`bubble ${b.earned ? 'on' : ''}`} aria-hidden="true" />
              <div>
                <b>{b.title}</b>
                <small>{b.how}</small>
              </div>
              <span>{b.earned ? 'Earned' : `${b.have} of ${b.need}`}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
