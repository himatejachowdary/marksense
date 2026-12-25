import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  ChevronDown,
  FileText,
  Flag,
  Flame,
  LogOut,
  Megaphone,
  MessageCircleQuestion,
  Moon,
  Search,
  ShieldAlert,
  NotebookPen,
  Presentation,
  ShieldCheck,
  Sun,
  Timer,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { dateTime, plural, post, useDebounced, useLoad } from './api.js';
import { Avatar } from './ui.jsx';

const ICONS = {
  result: Trophy,
  test: Timer,
  material: FileText,
  news: Megaphone,
  review: BookOpen,
  privacy: ShieldAlert,
  doubt: MessageCircleQuestion,
  flag: Flag,
  person: UserPlus,
  class: Presentation,
  work: NotebookPen,
};
export const NoticeIcon = ({ kind }) => {
  const I = ICONS[kind] ?? Bell;
  return <I size={18} aria-hidden="true" />;
};

export default function Topbar({ user, theme, setTheme, onLogout }) {
  const [open, setOpen] = useState(false);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  useEffect(() => {
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div className="topbar">
      <button className="find" aria-label="Search everything" onClick={() => setOpen(true)}>
        <Search size={18} aria-hidden="true" />
        <span>Search courses, notes, assessments, people</span>
        <kbd>{mac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      {user.role === 'student' && <Streak />}
      <Notifications />
      <button
        className="theme-toggle"
        aria-label={theme === 'dark' ? 'Use light colours' : 'Use dark colours'}
        title={theme === 'dark' ? 'Light' : 'Dark'}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      >
        {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      </button>
      <AccountMenu user={user} theme={theme} setTheme={setTheme} onLogout={onLogout} />
      {open && <Finder onClose={() => setOpen(false)} />}
    </div>
  );
}
/** A button with a panel under it. Closes on Escape, on a click elsewhere, and when the page changes. */
function Pop({ label, className = 'round', face, onOpen, onClose, children }) {
  const [open, setOpen] = useState(false);
  const box = useRef(),
    { pathname, search } = useLocation();
  const shut = () => {
    setOpen(false);
    onClose?.();
  };
  useEffect(() => {
    setOpen(false);
  }, [pathname, search]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (e.key === 'Escape') {
        shut();
        box.current.querySelector('button').focus();
      } else if (e.type === 'pointerdown' && !box.current.contains(e.target)) shut();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  return (
    <div className="bell" ref={box}>
      <button
        className={className}
        aria-expanded={open}
        aria-label={label}
        onClick={() => {
          if (open) shut();
          else {
            setOpen(true);
            onOpen?.();
          }
        }}
      >
        {face(open)}
      </button>
      {open && (
        <div className="bell-list" data-lenis-prevent>
          {children}
        </div>
      )}
    </div>
  );
}
function AccountMenu({ user, theme, setTheme, onLogout }) {
  return (
    <Pop
      className="me"
      label={`Your account, ${user.name}`}
      face={() => (
        <>
          <Avatar name={user.name} />
          <ChevronDown size={17} aria-hidden="true" />
        </>
      )}
    >
      <div className="menu-head">
        <b>{user.name}</b>
        <span>{user.email}</span>
        <span>
          {
            { student: 'Student', instructor: 'Instructor', admin: user.main ? 'Main admin' : 'Department admin' }[
              user.role
            ]
          }
          {user.department && `, ${user.department.name}`}
          {user.section && ` ${user.section}`}
          {user.roll_no && `, ${user.roll_no}`}
        </span>
      </div>
      <ul className="menu">
        <li>
          <Link to="/account">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>Account, password and privacy</span>
          </Link>
        </li>
        <li>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            <span>{theme === 'dark' ? 'Use light colours' : 'Use dark colours'}</span>
          </button>
        </li>
        <li>
          <button onClick={onLogout}>
            <LogOut size={18} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </li>
      </ul>
    </Pop>
  );
}
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
export function StreakWeek({ study }) {
  const today = Date.parse(study.today),
    monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 864e5,
    have = new Set(study.days.map((d) => d.day));
  const days = WEEK.map((l, i) => {
    const d = monday + i * 864e5;
    return [l, have.has(new Date(d).toISOString().slice(0, 10)), d > today];
  });
  return (
    <p className="week" role="img" aria-label={`This week: ${days.filter((d) => d[1]).length} days with study`}>
      {days.map(([l, on, later], i) => (
        <span key={i} className={`bubble ${on ? 'on' : ''} ${later ? 'later' : ''}`}>
          {l}
        </span>
      ))}
    </p>
  );
}
export const StreakRules = () => (
  <>
    <p>A streak is the number of days in a row on which you studied. Any one of these counts:</p>
    <ul className="counts">
      <li>handing in an assessment</li>
      <li>answering a practice or review question</li>
      <li>opening a course material for the first time</li>
    </ul>
    <p className="muted">Signing in alone does not count. A day ends at midnight, India time.</p>
  </>
);
function Streak() {
  const { data } = useLoad('/me/dashboard');
  if (!data) return null;
  const { study } = data,
    done = study.days.at(-1)?.day === study.today;
  return (
    <Pop
      className="streak"
      label={`Study streak: ${plural(study.streak, 'day')}. What is this?`}
      face={() => (
        <>
          <Flame size={18} aria-hidden="true" />
          {study.streak}
          <span className="wide-only"> {study.streak === 1 ? 'day' : 'days'}</span>
        </>
      )}
    >
      <div className="streak-box">
        <h2>{study.streak ? `${plural(study.streak, 'day')} in a row` : 'No streak yet'}</h2>
        <StreakWeek study={study} />
        <p>
          <b>
            {done
              ? 'Today is done.'
              : study.streak
                ? 'Not today yet. One question keeps it going.'
                : 'One question today starts it.'}
          </b>
        </p>
        <StreakRules />
        {!done && (
          <Link className="btn primary" to="/review">
            Answer a question
          </Link>
        )}
      </div>
    </Pop>
  );
}
export const NoticeRow = ({ n }) => (
  <li className={n.unread ? 'new-row' : ''}>
    <Link to={n.to}>
      <NoticeIcon kind={n.kind} />
      <span>
        <b>{n.title}</b>
        {n.text}
        <small>{dateTime(n.at)}</small>
      </span>
    </Link>
  </li>
);
export function NoticeActions({ unread, any, reload }) {
  const run = (what) => (e) => {
    e.stopPropagation();
    post(`/me/notifications/${what}`)
      .then(reload)
      .catch(() => {});
  };
  if (!any) return null;
  return (
    <p className="notice-actions">
      <button type="button" className="btn small" disabled={!unread} onClick={run('seen')}>
        Read all
      </button>
      <button type="button" className="btn small" onClick={run('clear')}>
        Clear all
      </button>
    </p>
  );
}
function Notifications() {
  const s = useLoad('/me/notifications');
  const unread = s.data?.unread ?? 0,
    list = s.data?.list ?? [];
  const { pathname } = useLocation();
  useEffect(() => {
    s.reload();
  }, [pathname]);
  return (
    <Pop
      label={unread ? `Notifications, ${unread} new` : 'Notifications'}
      face={(open) => (
        <>
          <Bell size={20} />
          {unread > 0 && !open && <span className="dot-count">{unread > 9 ? '9+' : unread}</span>}
        </>
      )}
      onClose={s.reload}
    >
      <h2>Notifications</h2>
      <NoticeActions unread={unread} any={list.length > 0} reload={s.reload} />
      {list.length ? (
        <ul>
          {list.slice(0, 6).map((n) => (
            <NoticeRow key={n.kind + n.to + n.at} n={n} />
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing in the last 30 days.</p>
      )}
      <p className="see-all">
        <Link to="/notifications">See all{list.length > 6 && ` ${list.length}`}</Link>
      </p>
    </Pop>
  );
}
function Finder({ onClose }) {
  const go = useNavigate();
  const ref = useRef();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const s = useLoad(`/search?q=${encodeURIComponent(useDebounced(q.trim(), 180))}`, { live: false });
  const list = s.data ?? [];
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    setAt(0);
  }, [s.data]);
  const pick = (x) => {
    onClose();
    go(x.to);
  };
  const key = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAt((n) => Math.min(list.length - 1, n + 1));
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAt((n) => Math.max(0, n - 1));
    }
    if (e.key === 'Enter' && list[at]) pick(list[at]);
  };
  return (
    <dialog
      ref={ref}
      className="finder"
      aria-label="Search"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="finder-in">
        <div className="finder-box">
          <Search size={20} aria-hidden="true" />
          <input
            autoFocus
            aria-label="Search courses, materials, assessments"
            placeholder="Courses, materials, assessments…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={key}
            role="combobox"
            aria-expanded={list.length > 0}
            aria-controls="found"
            aria-activedescendant={list[at] ? `found-${at}` : undefined}
          />
          <button className="btn small" onClick={onClose}>
            Close
          </button>
        </div>
        <ul id="found" role="listbox">
          {list.map((x, i) => (
            <li
              key={x.to}
              id={`found-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseEnter={() => setAt(i)}
              onClick={() => pick(x)}
            >
              <span className="tag">{x.kind}</span>
              <b>{x.title}</b>
              <small>{x.note}</small>
            </li>
          ))}
        </ul>
        {q.trim().length < 2 ? (
          <p className="muted">Type at least two letters. The text inside notes is searched too.</p>
        ) : (
          !list.length && !s.loading && <p className="muted">Nothing found for “{q}”.</p>
        )}
      </div>
    </dialog>
  );
}
