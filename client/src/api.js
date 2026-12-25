import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// The website can live at another address than the API (Firebase Hosting and Render). VITE_API_URL is set in
// that build only. There the session is kept here and sent as a header; everywhere else it is a cookie that
// scripts cannot read. The public demo has an address and a server of its own, so nobody's sign-in at the real
// college is touched by it.
const DEMO = { site: 'https://marksense-demo.web.app', api: 'https://marksense-demo.onrender.com' };
export const demoSite = window.location.hostname.startsWith('marksense-demo');
export const demoHere = demoSite || import.meta.env.DEV; // a local copy has the sample college too
export const demoUrl = demoHere ? '/demo' : `${DEMO.site}/demo`,
  mainSite = 'https://marksense.web.app';
const AWAY = window.location.origin === DEMO.site ? DEMO.api : (import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? '');
/** Its server sleeps as well. It starts while somebody reads the front page. */
export const wakeDemo = () => {
  if (apart && !demoHere) fetch(`${DEMO.api}/api/health`, { mode: 'no-cors' }).catch(() => {});
};
/** The session, unless its time is over: then nobody has to wait for the server to hear that. */
const session = () => {
  const t = AWAY ? localStorage.getItem('session') : null;
  try {
    if (t && JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 < Date.now()) {
      forget();
      return null;
    }
  } catch {
    /* the server decides */
  }
  return t;
};
export const apart = Boolean(AWAY);

// ---- what this browser saw last ----
// The first page behind every menu entry is kept here, so that it opens at once, also while the server is still
// asleep. The new
// answer replaces it. Signing out deletes it all. Marks and answers of students, papers and whatever looks
// suspicious are never
// written down: those pages are remembered only until this tab is closed.
const KEEP =
  /^\/(me\/(dashboard|tests|calendar|notifications|account|security|growth)|today|teach\/dashboard|courses(\?(brief=yes|search=(&archived=&department=)?))?|classes|assessments|assignments|auth\/config|admin\/(overview\?department=|departments|system|bin|users\?status=&search=&department=&section=&role=\w+|activity\?role=&area=&day=&search=)|reports\/tests\?course=&search=&from=&to=)$/;
const TAB =
  /^\/(checks|reports\/\w+(\?|$)|courses\/\d+$|admin\/departments\/\d+$|admin\/users\/\d+\/profile$|admin\/users\?role=student&section=\d+$)/;
// A copy counts only for the version of the website that made it: a new version may expect other fields.
const MADE_BY = import.meta.env.VITE_BUILD ?? 'dev',
  WEEK = 7 * 864e5,
  DAY = 864e5,
  seen = new Map();
const keptFor = (path) => (/^\/admin\/(users|activity|bin)/.test(path) ? DAY : WEEK); // names of other people: a day
function recall(path) {
  if (!path) return null;
  if (seen.has(path)) return seen.get(path);
  if (!KEEP.test(path)) return null;
  try {
    const x = JSON.parse(localStorage.getItem(`seen ${path}`));
    return x && x.by === MADE_BY && Date.now() - x.at < keptFor(path) ? x.data : null;
  } catch {
    return null;
  }
}
function keep(path, data) {
  const disk = KEEP.test(path);
  if (!lastUser() || !(disk || TAB.test(path))) return;
  seen.set(path, data);
  if (disk)
    try {
      localStorage.setItem(`seen ${path}`, JSON.stringify({ at: Date.now(), by: MADE_BY, data }));
    } catch {
      /* storage full or switched off */
    }
}
/** After a mistake on a page: it should not start from the same copy again. */
export function dropCopies() {
  seen.clear();
  for (const k of Object.keys(localStorage)) if (k.startsWith('seen ')) localStorage.removeItem(k);
}
export const lastUser = () => {
  try {
    return JSON.parse(localStorage.getItem('who'));
  } catch {
    return null;
  }
};
export const keepUser = (u) => {
  try {
    if (lastUser()?.id !== u.id) forgetSeen();
    localStorage.setItem('who', JSON.stringify(u));
  } catch {
    /* as above */
  }
};
function forgetSeen() {
  seen.clear();
  for (const k of Object.keys(localStorage)) if (k === 'who' || k.startsWith('seen ')) localStorage.removeItem(k);
}
export const forget = () => {
  localStorage.removeItem('session');
  forgetSeen();
};

// ---- a server that sleeps ----
// The free server stops after a quiet quarter of an hour and needs up to a minute to start. It is woken when
// somebody opens the
// website, and stays awake while somebody uses it. No page waits for it. Requests wait here until it answers,
// so none is lost and
// no change is sent twice.
let heard = 0,
  waking = null,
  server = 'awake', // awake, waking, down
  asked = 0; // when the wait began
const listeners = new Set();
const now = (state) => {
  if (server !== state) {
    server = state;
    listeners.forEach((f) => f());
  }
};
export const waitingSince = () => asked;
export const useServer = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => server,
  );
const unreachable = () =>
  Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { offline: true });
export function wake() {
  if (!AWAY || Date.now() - heard < 10 * 60_000) return Promise.resolve();
  if (!navigator.onLine) return Promise.reject(unreachable());
  waking ??= (async () => {
    let gone = 0;
    asked = Date.now();
    const slow = setTimeout(() => now('waking'), 1500),
      end = Date.now() + 150_000;
    try {
      for (;;) {
        const res = await fetch(`${AWAY}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) }).catch(
          () => null,
        );
        if (res && res.status < 500) {
          heard = Date.now();
          return now('awake');
        }
        // Asleep, or is this device offline? The host answers for a sleeping server, but without the header
        // that lets us read it. Our own answer cannot be read this way either, so only the second time in a row
        // counts.
        gone =
          !res &&
          !(await fetch(`${AWAY}/api/health`, {
            mode: 'no-cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(20_000),
          }).then(
            () => true,
            (e) => e.name === 'TimeoutError',
          ))
            ? gone + 1
            : 0;
        if (gone === 2) {
          now('awake');
          throw unreachable();
        }
        if (Date.now() > end) {
          now('down');
          throw unreachable();
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    } finally {
      clearTimeout(slow);
      waking = null;
    }
  })();
  return waking;
}
/** A visitor who is not signed in need not wait for a server that sleeps. This only wakes it up, in the background. */
export const stranger = () => {
  if (!AWAY || session()) return false;
  wake().catch(() => {});
  return true;
};

// Whoever works in this tab keeps the server awake. A tab that nobody touched for half an hour does not.
if (AWAY) {
  let used = Date.now();
  const look = () => {
    if (!document.hidden && session() && Date.now() - used < 30 * 60_000) wake().catch(() => {});
  };
  const touched = () => {
    const rested = Date.now() - used > 60_000;
    used = Date.now();
    if (rested) look();
  };
  for (const e of ['pointerdown', 'keydown', 'pointermove', 'visibilitychange'])
    document.addEventListener(e, touched, { passive: true });
  setInterval(look, 60_000);
}

/**
 * An answer that comes in parts, one JSON object a line: each goes to `onPart` at once, and the last one is
 * returned.
 */
async function follow(res, onPart) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '',
    last = null,
    refused = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n');
      rest = lines.pop();
      for (const l of lines)
        if (l) {
          last = JSON.parse(l);
          if (last.error) refused = last.error;
          else if (!last.done) onPart(last);
        }
    }
  } catch {
    heard = 0;
  }
  if (refused) throw new Error(refused);
  if (!last?.done) throw new Error('The connection was interrupted, so the rest is missing. What you see is kept.');
  return last;
}
/** twice: this change may be sent again when no answer came, because doing it two times does no harm. */
export async function api(path, { method = 'GET', body, headers, twice = method === 'GET', onPart } = {}) {
  const form = body instanceof FormData,
    mine = session();
  let res;
  try {
    for (let again = 0; ; again++) {
      await wake();
      res = await fetch(`${AWAY}/api${path}`, {
        method,
        body: form ? body : body && JSON.stringify(body),
        headers: {
          ...(body && !form && { 'content-type': 'application/json' }),
          ...(mine && { authorization: `Bearer ${mine}` }),
          ...(onPart && { accept: 'application/x-ndjson, application/json' }),
          ...headers,
        },
      }).catch((e) => {
        if (!AWAY || again === 3 || !twice) throw e;
      });
      // Nothing back: it fell asleep or was replaced by a new version in this very moment. Reading again is
      // harmless; most changes are not repeated.
      if (res && (!AWAY || again === 3 || !twice || ![502, 503, 504].includes(res.status))) break;
      heard = 0;
      await new Promise((r) => setTimeout(r, 500 * again));
    }
    if (res.status < 500) heard = Date.now();
    const fresh = AWAY && res.headers.get('x-session');
    if (fresh && session() === mine) localStorage.setItem('session', fresh);
  } catch {
    heard = 0;
    throw unreachable();
  }
  if (onPart && res.ok && /ndjson/.test(res.headers.get('content-type') ?? ''))
    return follow(res, onPart).finally(() => {
      epoch++;
    });
  const data = await res.json().catch(() => null);
  if (method !== 'GET') epoch++;
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/me' && path !== '/auth/login' && session() === mine)
      window.dispatchEvent(new CustomEvent('session-ended', { detail: data?.need }));
    throw Object.assign(new Error(data?.error || 'The server did not answer properly. Please try again.'), {
      status: res.status,
      need: data?.need,
    });
  }
  if (method === 'GET') keep(path, data);
  return data;
}
// Several parts of a page often ask for the same thing in the same moment. They share one request, but never one that
// began before the last change: every change and every live message begins a new epoch.
let epoch = 0;
const flying = new Map();
window.addEventListener('live', () => {
  epoch++;
});
function shared(path) {
  const key = `${epoch} ${path}`;
  if (!flying.has(key))
    flying.set(
      key,
      api(path).finally(() => flying.delete(key)),
    );
  return flying.get(key);
}
/** Fetches pages before somebody clicks on them, one after the other, so that they open at once. */
export async function ahead(paths, stop) {
  for (const p of paths) {
    if (stop()) return;
    if (!seen.has(p)) await shared(p).catch(() => {});
  }
}
/** The live line of our own server, for a website at another address. */
export const liveLine = async () =>
  `${AWAY}/api/live?ticket=${(await api('/ticket', { method: 'POST', body: { path: '/api/live' } })).ticket}`;
/**
 * Links to files. A browser sends no header with those, so each click gets a ticket that opens this one file
 * for a minute.
 */
if (AWAY)
  document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('a[href^="/api/"]');
    if (!a) return;
    e.preventDefault();
    const path = a.getAttribute('href'),
      page = a.target === '_blank' ? window.open('', '_blank') : window;
    try {
      const { ticket } = await api('/ticket', { method: 'POST', body: { path } });
      page.location.href = `${AWAY}${path}${path.includes('?') ? '&' : '?'}ticket=${ticket}`;
    } catch {
      if (page !== window) page.close();
    }
  });
export const post = (p, body = {}, more) => api(p, { method: 'POST', body, ...more });

/**
 * Loads a path and ignores answers that arrive after the path has changed. It asks again when live.jsx hears
 * that something changed, while the old data stays on screen. It begins with what this browser saw last, if
 * that is kept. Without a path it waits. `old` says that this is still the kept copy. `of` is the path the data
 * belongs to, because the old data stays while the next one is on its way. live: false keeps still (a quiz in
 * progress). progress: true also follows every saved answer (the live view).
 */
export function useLoad(path, { live = true, progress = false } = {}) {
  const [state, set] = useState(() => {
    const old = recall(path);
    return { data: old, error: null, loading: true, ...(old && { of: path, old: true }) };
  });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    if (!path) return set({ data: null, error: null, loading: false });
    set((s) => ({ ...s, loading: true }));
    try {
      const data = await shared(path);
      if (mine === latest.current) set({ data, error: null, loading: false, of: path });
    } catch (error) {
      if (mine === latest.current)
        set((s) =>
          s.data && !(error.status < 500) ? { ...s, loading: false } : { data: null, error, loading: false },
        );
    }
  }, [path]);
  // Another choice in a filter or a tab: what is known about it comes first here as well.
  useEffect(() => {
    const old = recall(path);
    if (old) set({ data: old, error: null, loading: true, of: path, old: true });
    reload();
    return () => {
      latest.current++;
    };
  }, [reload]);
  useEffect(() => {
    if (!live) return;
    let timer = null;
    // A short random wait: a whole class should not ask for its results in the same millisecond. Pages nobody
    // looks at come last.
    const soon = () => {
      timer ??= setTimeout(
        () => {
          timer = null;
          reload();
        },
        document.hidden ? 500 + Math.random() * 1500 : 30 + Math.random() * 170,
      );
    };
    const heard = (e) => {
      if (e.detail.kind !== 'progress' || progress) soon();
    };
    window.addEventListener('live', heard);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('live', heard);
    };
  }, [reload, live, progress]);
  return { ...state, reload };
}
export function useDebounced(value, ms = 250) {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const D = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const DT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const date = (v) => D.format(new Date(v));
export const dateTime = (v) => DT.format(new Date(v));
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
/** "in 3 h 20 min", for things that end or begin soon; otherwise the date. */
export function when(v, now = Date.now()) {
  const m = Math.ceil((new Date(v) - now) / 60_000);
  return m <= 0
    ? 'now'
    : m < 60
      ? `in ${m} min`
      : m < 24 * 60
        ? `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
        : dateTime(v);
}
/** A random mark for this browser. The server uses it only to see that a paper was opened on a second device. */
export const device = () => {
  let d = localStorage.getItem('device');
  if (!d)
    localStorage.setItem(
      'device',
      (d = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(36).padStart(2, '0')).join('')),
    );
  return d;
};
export const num = (n) => (n == null ? '–' : Number.isInteger(n) ? n : Number(n.toFixed(2)));
export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** A date as a datetime-local field wants it, and back. */
export const forInput = (v) => {
  const d = new Date(v);
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
export const timeOnly = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
