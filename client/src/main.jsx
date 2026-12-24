import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/host-grotesk/index.css';
import '@fontsource-variable/azeret-mono/index.css';
import './styles.css';
import './public.css';
import { apart, api, demoHere, demoSite, demoUrl, forget, keepUser, lastUser, post, stranger } from './api.js';
import { Logo } from './session.jsx';
import { ToastHost, Waking } from './ui.jsx';
import { Elsewhere, Oops, Safety } from './pages/Oops.jsx';
import { SmoothScroll } from './scroll.jsx';
import Legal from './pages/Legal.jsx';
import Landing from './pages/Landing.jsx';
import Login, { FirstPassword, ForgotPassword, SetPassword } from './pages/Login.jsx';
import Demo from './pages/Demo.jsx';
import Verify from './pages/Certificate.jsx';

/**
 * After a new version is online, a page that was opened before asks for a file that is gone. Then it loads
 * itself again, once.
 */
const inside = () =>
  import('./inside.jsx').then(
    (m) => {
      sessionStorage.removeItem('again');
      return m;
    },
    (e) => {
      if (!navigator.onLine || sessionStorage.getItem('again')) throw e;
      sessionStorage.setItem('again', '1');
      window.location.reload();
      return new Promise(() => {});
    },
  );
const Inside = lazy(inside);
const Opening = () => (
  <main className="opening">
    <Logo />
    <p role="status">
      Opening your pages… <Waking />
    </p>
  </main>
);

const Away = ({ to }) => {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <Opening />;
};

document.documentElement.style.fontSize = localStorage.getItem('text-size') || '';
function App() {
  const [user, setUser] = useState(undefined);
  const know = (u) => {
    keepUser(u);
    setUser(u);
  };
  const [error, setError] = useState(null);
  const [off, setOff] = useState(false); // an admin switched this account off
  const [theme, setTheme] = useState(
    () => localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  // The public pages have one look; the choice of dark colours applies after signing in.
  useEffect(() => {
    document.documentElement.dataset.theme = user ? theme : 'light';
  }, [user, theme]);
  const chooseTheme = (t) => {
    localStorage.setItem('theme', t);
    setTheme(t);
  };
  // Somebody who was here before sees the app at once, with what this browser remembers. The server is asked
  // meanwhile, and while it starts nobody waits for it (api.js).
  const load = async () => {
    if (stranger()) return setUser(null);
    const before = lastUser();
    setError(null);
    setUser(before ?? undefined);
    for (let i = apart ? 30 : 0; ; i++) {
      try {
        return know(await api('/auth/me'));
      } catch (e) {
        if (e.status === 401) {
          forget();
          setOff(e.need === 'inactive');
          return setUser(null);
        }
        if (i === 30) return before ? undefined : setError(e);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  useEffect(() => {
    load();
    const ended = (e) => {
      forget();
      setOff(e.detail === 'inactive');
      setUser(null);
    };
    // An admin changed this person's name, role or section, or the name of the department: the menus follow.
    const changed = (e) => {
      if (['you', 'college'].includes(e.detail.kind)) api('/auth/me').then(know, () => {});
    };
    window.addEventListener('live', changed);
    window.addEventListener('session-ended', ended);
    return () => {
      window.removeEventListener('session-ended', ended);
      window.removeEventListener('live', changed);
    };
  }, []);
  // The part after signing in comes along quietly while somebody reads the front page or types a password.
  useEffect(() => {
    const t = setTimeout(() => inside().catch(() => {}), 1200);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(load, 8000);
    return () => clearTimeout(t);
  }, [error]);
  if (error)
    return (
      <BrowserRouter>
        <Oops kind="offline" full>
          <button className="btn primary" onClick={load}>
            Try again now
          </button>
        </Oops>
      </BrowserRouter>
    );
  if (user === undefined) return <Opening />;
  if (off)
    return (
      <BrowserRouter>
        <Oops kind="inactive" full>
          <button
            className="btn primary"
            onClick={() => {
              window.history.replaceState(null, '', '/login');
              setOff(false);
            }}
          >
            Sign in with another account
          </button>
        </Oops>
      </BrowserRouter>
    );
  if (!user)
    return (
      <BrowserRouter>
        <Routes>
          <Route path="/" element={demoSite ? <Demo onLogin={know} /> : <Landing />} />
          <Route path="/demo" element={demoHere ? <Demo onLogin={know} /> : <Away to={demoUrl} />} />
          {['privacy', 'terms', 'cookies'].map((p) => (
            <Route key={p} path={`/${p}`} element={<Legal page={p} />} />
          ))}
          <Route path="/verify" element={<Verify />} />
          <Route path="/verify/:code" element={<Verify />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/set-password" element={<SetPassword />} />
          <Route path="*" element={<Elsewhere login={<Login onLogin={know} />} />} />
        </Routes>
      </BrowserRouter>
    );
  // At another address the session ends by forgetting it here, so nobody waits for the server.
  const logout = async () => {
    const told = post('/auth/logout').catch(() => {});
    if (!apart) await told;
    forget();
    setUser(null);
    window.history.replaceState(null, '', '/');
  };
  // "Try demo" again, to look in as somebody else: the choice of roles, also for those who are signed in already.
  if (window.location.pathname === '/demo')
    return <BrowserRouter>{demoHere ? <Demo onLogin={know} /> : <Away to={demoUrl} />}</BrowserRouter>;
  if (user.must_change_password)
    return (
      <BrowserRouter>
        <FirstPassword onLogout={logout} onDone={async () => know(await api('/auth/me'))} />
      </BrowserRouter>
    );
  return (
    <Suspense fallback={<Opening />}>
      <Inside user={user} onLogout={logout} theme={theme} setTheme={chooseTheme} />
    </Suspense>
  );
}
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SmoothScroll />
    <ToastHost>
      <Safety full>
        <App />
      </Safety>
    </ToastHost>
  </StrictMode>,
);
