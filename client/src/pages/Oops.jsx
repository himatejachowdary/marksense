import { Component, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { dropCopies, useServer, waitingSince } from '../api.js';
import { Logo } from '../session.jsx';

// Every page for when something is missing or went wrong, in one place.
const KINDS = {
  404: ['Page not found', 'There is nothing at this address. The link may be old, or a letter is missing.'],
  403: [
    'This page is not for your role',
    'It exists, but your account cannot open it. If you need it, ask your college admin.',
  ],
  500: ['Something broke on this page', 'It is our mistake, not yours. What you saved before is safe.'],
  offline: ['No answer from the server', 'Check your connection. The page tries again by itself every few seconds.'],
  inactive: [
    'Your account was switched off',
    'A college admin switched it off, so you were signed out. Your marks and records are kept. If this is a mistake, talk to your admin.',
  ],
};
/** public: with the logo and the full page, for people who are not signed in. */
export function Oops({ kind = 404, children, full }) {
  const [title, text] = KINDS[kind];
  useEffect(() => {
    document.title = `${title} · Marksense`;
  }, [title]);
  const body = (
    <section className="oops" role={kind === 'inactive' || kind === 'offline' ? 'alert' : undefined}>
      {Number(kind) > 0 && (
        <p className="oops-code" aria-hidden="true">
          {kind}
        </p>
      )}
      <h1>{title}</h1>
      <p>{text}</p>
      <div className="actions">
        {children ?? (
          <>
            <Link className="btn primary" to="/">
              Go to the start page
            </Link>
            <button type="button" className="btn" onClick={() => window.history.back()}>
              Go back
            </button>
          </>
        )}
      </div>
    </section>
  );
  return full ? (
    <main className="oops-full">
      <p>
        <a href="/" aria-label="Marksense home">
          <Logo />
        </a>
      </p>
      {body}
    </main>
  ) : (
    body
  );
}
/** Addresses that exist for somebody. Anything else is a wrong address. */
const REAL =
  /^\/(courses|classes|assignments|materials|tests|progress|exam|results|practice|review|assessments|papers|reports|checks|people|departments|manage-courses|activity|bin|system|notifications|calendar|account|doubts|login)(\/|$)/;
export const exists = (path) => REAL.test(path);

/**
 * Every address without a page of its own: the sign-in page for visitors, 403 for another role, 404 for a wrong
 * address.
 */
export function Elsewhere({ login }) {
  const known = exists(useLocation().pathname);
  return login ? known ? login : <Oops full /> : <Oops kind={known ? 403 : 404} />;
}

/** A mistake while drawing a page must not leave a white screen. */
export class Safety extends Component {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  /** The reason can be a copy this browser kept. Without it, the page gets one more try by itself. */
  componentDidCatch() {
    dropCopies();
    if (this.again !== this.props.at) {
      this.again = this.props.at;
      this.setState({ broken: false });
    }
  }
  componentDidUpdate(old) {
    if (this.state.broken && old.at !== this.props.at) this.setState({ broken: false });
  }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <Oops kind={500} full={this.props.full}>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Load the page again
        </button>
        <a className="btn" href="/">
          Go to the start page
        </a>
      </Oops>
    );
  }
}
/**
 * Assessments run live on the server. If it is still starting when somebody opens them, the page says so in its
 * middle. No other page mentions it.
 */
export function Starting() {
  return useServer() === 'waking' ? <Countdown /> : null;
}
// A sleeping free server is usually up within this many seconds. It is an estimate, and the words say so.
const USUAL = 45;
function Countdown() {
  const passed = () => Math.round((Date.now() - waitingSince()) / 1000);
  const [gone, setGone] = useState(passed);
  useEffect(() => {
    const t = setInterval(() => setGone(passed()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = USUAL - gone;
  return (
    <div className="starting no-print" role="status">
      <span className="spin" aria-hidden="true" />
      <b>Loading live assessments</b>
      <p aria-live="off">
        {left > 0 ? `Ready in about ${left} ${left === 1 ? 'second' : 'seconds'}` : 'Almost ready, a few more seconds'}
      </p>
      <progress max={USUAL} value={Math.min(gone, USUAL - 2)} aria-label="Loading" />
    </div>
  );
}
/** Says in one line why nothing new arrives. */
export function OfflineBar() {
  const [off, setOff] = useState(!navigator.onLine),
    server = useServer();
  useEffect(() => {
    const look = () => setOff(!navigator.onLine);
    window.addEventListener('online', look);
    window.addEventListener('offline', look);
    return () => {
      window.removeEventListener('online', look);
      window.removeEventListener('offline', look);
    };
  }, []);
  const again = () => window.dispatchEvent(new CustomEvent('live', { detail: { kind: 'refresh' } }));
  if (off)
    return (
      <p className="offline-bar no-print" role="status">
        You are offline. This page shows what was loaded before.
      </p>
    );
  if (server === 'down')
    return (
      <p className="offline-bar no-print" role="status">
        New numbers cannot be loaded at the moment. This page shows what you saw last.{' '}
        <button type="button" className="link-btn" onClick={again}>
          Try again
        </button>
      </p>
    );
  return null;
}
