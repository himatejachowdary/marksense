import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

export const Avatar = ({ name }) => (
  <span className="avatar" aria-hidden="true">
    {name
      .split(' ')
      .map((w) => w[0])
      .slice(0, 2)
      .join('')}
  </span>
);
/** The top of each role's first page: one sentence about today, and the thing to do next. */
export function Home({ page, title, sub, children }) {
  useEffect(() => {
    document.title = `${page} · Marksense`;
  }, [page]);
  return (
    <header className="home">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      {children}
    </header>
  );
}
/** Headline figures. Each is [value, label, tone?]. */
export const Stats = ({ items }) => (
  <dl className="stats">
    {items.map(([value, label, tone]) => (
      <div key={label} className={tone || ''}>
        <dd>{value}</dd>
        <dt>{label}</dt>
      </div>
    ))}
  </dl>
);

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }) {
  const [t, set] = useState(null);
  const area = useRef();
  // An open dialog covers everything else. As a popover the message goes on top of it.
  useEffect(() => {
    const el = area.current;
    if (el.matches(':popover-open')) el.hidePopover();
    if (t) el.showPopover();
  }, [t]);
  // Either a text, or { text, label, act } for a message with a button.
  const show = useCallback(
    (message, bad = false) => set({ ...(message?.text ? message : { text: message }), bad, key: Math.random() }),
    [],
  );
  useEffect(() => {
    if (!t) return;
    const x = setTimeout(() => set(null), t.label ? 10_000 : t.bad ? 7000 : 3500);
    return () => clearTimeout(x);
  }, [t]);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toast-area" ref={area} popover="manual" role="status" aria-live="polite">
        {t && (
          <div key={t.key} className={`toast ${t.bad ? 'bad' : ''}`}>
            <span>{t.text}</span>
            {t.label && (
              <button
                className="toast-act"
                onClick={() => {
                  t.act();
                  set(null);
                }}
              >
                {t.label}
              </button>
            )}
            <button onClick={() => set(null)} aria-label="Dismiss message">
              ×
            </button>
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  );
}
/** Wraps an action: blocks double clicks, reports the outcome. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, done) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn(),
        text = typeof done === 'function' ? done(r) : done;
      if (text) toast(text);
      return r ?? true;
    } catch (e) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
}

export function Load({ state, children, what = 'this page' }) {
  if ([403, 404].includes(state.error?.status))
    return (
      <div className="notice bad">
        <p>
          <strong>
            {state.error.status === 404 ? 'This does not exist, or not for you.' : 'You cannot open this.'}
          </strong>{' '}
          {what[0].toUpperCase() + what.slice(1)} could not be shown. It may have been deleted, or it belongs to another
          class.
        </p>
        <Link className="btn" to="/">
          Go to the start page
        </Link>
      </div>
    );
  if (state.error)
    return (
      <div className="notice bad">
        <p>
          <strong>Could not load {what}.</strong> {state.error.message}
        </p>
        <button className="btn" onClick={state.reload}>
          Try again
        </button>
      </div>
    );
  if (!state.data)
    return (
      <div className="bones" role="status">
        <span className="sr">Loading {what}…</span>
        <i />
        <i />
        <i />
        <i />
      </div>
    );
  return children(state.data);
}
export function Title({ children, back, sub, actions }) {
  useEffect(() => {
    document.title = `${typeof children === 'string' ? children : 'Marksense'} · Marksense`;
  }, [children]);
  return (
    <header className="title">
      {back && (
        <Link className="back" to={back[0]}>
          ← {back[1]}
        </Link>
      )}
      <div className="title-row">
        <div>
          <h1>{children}</h1>
          {sub && <p className="muted">{sub}</p>}
        </div>
        {actions && <div className="actions">{actions}</div>}
      </div>
    </header>
  );
}
export const Empty = ({ children, action }) => (
  <div className="empty">
    <p>{children}</p>
    {action}
  </div>
);

export function Modal({ title, onClose, children, wide, className = '' }) {
  const ref = useRef();
  const titleId = useId();
  // With a mouse, a form starts in its first field. On a phone that would open the keyboard over the form.
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    if (matchMedia('(hover: hover)').matches) d.querySelector('.field input:enabled')?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`${wide ? 'wide' : ''} ${className}`.trim()}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function ConfirmButton({ children, title, text, yes, danger, onYes, className = 'btn', disabled }) {
  const [open, setOpen] = useState(false);
  const [run, busy] = useAction();
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <p>{text}</p>
          <div className="form-foot">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${danger ? 'danger' : 'primary'}`}
              disabled={busy}
              onClick={async () => {
                await run(onYes);
                setOpen(false);
              }}
            >
              {yes}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}
export function Tabs({ items, value, onChange }) {
  return (
    <nav
      className="tabs"
      aria-label="Sections"
      ref={(el) => {
        const on = el?.querySelector('[aria-current]');
        if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 24;
      }}
    >
      {items.map(([k, label, n]) => (
        <button key={k} aria-current={value === k ? 'page' : undefined} onClick={() => onChange(k)}>
          {label}
          {n ? <span className="count">{n}</span> : null}
        </button>
      ))}
    </nav>
  );
}
const PHASE = { draft: 'Draft', scheduled: 'Scheduled', open: 'Open', closed: 'Closed' };
export const Phase = ({ a }) => (
  <span className={`tag ${a.phase}`}>{a.phase === 'closed' && a.released ? 'Results out' : PHASE[a.phase]}</span>
);
export const Outcome = ({ passed }) => <span className={passed ? 'pass' : 'fail'}>{passed ? '✓ Pass' : '✗ Fail'}</span>;
/** A mark as a teacher would write it: under 50 gets circled in red. */
export const Mark = ({ pct, suffix = '%' }) =>
  pct == null ? (
    <span className="muted" title="No answers yet">
      –
    </span>
  ) : (
    <span className={`mark ${pct < 50 ? 'low' : ''}`}>
      {Math.round(pct * 10) / 10}
      {suffix}
      {pct < 50 && <span className="sr"> (below 50)</span>}
    </span>
  );

/** Levels in the style of mastery learning. They are read from the percentage, nothing is stored. */
const LEVELS = [
  [90, 'Mastered', 4],
  [70, 'Proficient', 3],
  [50, 'Familiar', 2],
  [0, 'Needs work', 1],
];
export function Level({ pct }) {
  const [, name, n] = LEVELS.find(([min]) => pct >= min);
  return (
    <span className={`level l${n}`}>
      <span aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <i key={i} className={i <= n ? 'on' : ''} />
        ))}
      </span>
      {name}
    </span>
  );
}
/** Twelve weeks of study days, one square per day. */
export function StudyDays({ study }) {
  const by = Object.fromEntries(study.days.map((d) => [d.day, d.n]));
  const today = Date.parse(study.today),
    weekday = (new Date(today).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 77 + weekday + 1 }, (_, i) => new Date(today - (76 + weekday + 1 - i) * 864e5));
  const active = cells.filter((d) => by[d.toISOString().slice(0, 10)]).length;
  return (
    <figure className="days">
      <div role="img" aria-label={`Studied on ${active} of the last ${cells.length} days`}>
        {cells.map((d) => {
          const k = d.toISOString().slice(0, 10),
            n = by[k] ?? 0;
          return (
            <span
              key={k}
              className={`d${Math.min(3, Math.ceil(n / 2))}`}
              title={`${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${n ? `${n} ${n === 1 ? 'activity' : 'activities'}` : 'no study'}`}
            />
          );
        })}
      </div>
      <figcaption>
        Studied on {active} of the last {cells.length} days. Assessments, practice and new reading count.
      </figcaption>
    </figure>
  );
}
/** Topic percentages as bars. The line at 50 is where recommendations begin. */
export function TopicBars({ rows, linkFor }) {
  return (
    <div className="bars">
      <div className="bars-scale" aria-hidden="true">
        <span />
        <span className="scale">
          <i style={{ left: 0 }}>0</i>
          <i style={{ left: '50%' }}>50</i>
          <i style={{ left: '100%' }}>100</i>
        </span>
        <span />
      </div>
      {rows.map((r) => (
        <div className="bar-row" key={r.topic_id} title={`${r.topic}: ${r.earned} of ${r.marks} marks`}>
          <span className="bar-label">
            {linkFor ? <Link to={linkFor(r)}>{r.topic}</Link> : r.topic}
            {r.code && <small>{r.code}</small>}
            <Level pct={r.pct} />
          </span>
          <span className="bar-track">
            <span className={`bar-fill ${r.pct < 50 ? 'low' : ''}`} style={{ width: `${Math.max(r.pct, 0.8)}%` }} />
          </span>
          <span className="bar-value">
            <Mark pct={r.pct} />
            <small>
              {r.earned}/{r.marks}
            </small>
          </span>
        </div>
      ))}
    </div>
  );
}
/** Results over time. The table beside it holds the same numbers. */
export function Trend({ results }) {
  const [on, setOn] = useState(null);
  if (results.length < 2) return null;
  const W = 520,
    H = 190,
    L = 34,
    R = 14,
    T = 14,
    B = 26;
  const x = (i) => L + (i * (W - L - R)) / (results.length - 1);
  const y = (p) => T + ((100 - p) * (H - T - B)) / 100;
  const pts = results.map((r, i) => [x(i), y(r.pct)]);
  return (
    <figure className="trend">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Scores over time, from ${results[0].pct}% to ${results.at(-1).pct}%`}
      >
        {[0, 50, 100].map((g) => (
          <g key={g}>
            <line x1={L} x2={W - R} y1={y(g)} y2={y(g)} className={g === 50 ? 'grid mid' : 'grid'} />
            <text x={L - 7} y={y(g) + 4} textAnchor="end">
              {g}
            </text>
          </g>
        ))}
        <polyline points={pts.map((p) => p.join()).join(' ')} className="line" />
        {pts.map(([a, b], i) => (
          <g key={i} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)}>
            <circle cx={a} cy={b} r="16" fill="transparent" />
            <circle cx={a} cy={b} r={on === i ? 6 : 4.5} className="dot" />
          </g>
        ))}
        <text x={x(0)} y={H - 6}>
          {new Date(results[0].submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </text>
        <text x={W - R} y={H - 6} textAnchor="end">
          {new Date(results.at(-1).submitted_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
        </text>
      </svg>
      <figcaption>
        {on == null
          ? 'Percentage in each released assessment, oldest first'
          : `${results[on].title}: ${results[on].pct}%`}
      </figcaption>
    </figure>
  );
}
export function Bands({ bands }) {
  const max = Math.max(...bands, 1);
  return (
    <figure className="bands">
      <div
        className="cols"
        role="img"
        aria-label={`Results by score band: ${bands.map((n, i) => `${i * 10} to ${i * 10 + 10}: ${n}`).join(', ')}`}
      >
        {bands.map((n, i) => (
          <div key={i} title={`${i * 10}–${i === 9 ? 100 : i * 10 + 9}%: ${n}`}>
            <b>{n || ''}</b>
            <span style={{ height: `${(n / max) * 84}px` }} />
            <i>{i * 10}</i>
          </div>
        ))}
      </div>
      <figcaption>Number of results in each ten-point band</figcaption>
    </figure>
  );
}

/** For the few places where somebody has to wait for the first answer: signing in and opening the demo. */
export function Waking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, []);
  return slow ? (
    <span className="waking" role="status">
      Getting everything ready. The first time can take up to a minute.
    </span>
  ) : null;
}
