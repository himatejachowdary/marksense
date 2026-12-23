import { useCallback, useEffect, useRef, useState } from 'react';

// The website can live at another address than the API (Firebase Hosting and Render). VITE_API_URL is set in that build only.
// There the session is kept here and sent as a header; everywhere else it is a cookie that scripts cannot read.
const AWAY = import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? '';
const session = () => (AWAY ? localStorage.getItem('session') : null);
export const forget = () => localStorage.removeItem('session');
export const apart = Boolean(AWAY);
/** A visitor who is not signed in need not wait for a server that sleeps. This only wakes it up, in the background. */
export const stranger = () => { if (!AWAY || session()) return false; fetch(`${AWAY}/api/health`, { mode: 'no-cors' }).catch(() => {}); return true; };

export async function api(path, { method = 'GET', body, headers } = {}) {
  const form = body instanceof FormData;
  let res;
  try {
    res = await fetch(`${AWAY}/api${path}`, { method, body: form ? body : body && JSON.stringify(body), headers: { ...(body && !form && { 'content-type': 'application/json' }), ...(session() && { authorization: `Bearer ${session()}` }), ...headers } });
    const fresh = AWAY && res.headers.get('x-session'); if (fresh) localStorage.setItem('session', fresh);
  } catch {
    throw Object.assign(new Error('Cannot reach the server. Check your connection and try again.'), { offline: true });
  }
  const data = await res.json().catch(() => null);
  if (method !== 'GET') epoch++;
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/me' && path !== '/auth/login') window.dispatchEvent(new CustomEvent('session-ended', { detail: data?.need }));
    throw Object.assign(new Error(data?.error || 'The server did not answer properly. Please try again.'), { status: res.status, need: data?.need });
  }
  return data;
}
// Several parts of a page often ask for the same thing in the same moment. They share one request, but never one that
// began before the last change: every change and every live message begins a new epoch.
let epoch = 0;
const flying = new Map();
window.addEventListener('live', () => { epoch++; });
function shared(path) {
  const key = `${epoch} ${path}`;
  if (!flying.has(key)) flying.set(key, api(path).finally(() => flying.delete(key)));
  return flying.get(key);
}
/** The live line of our own server, for a website at another address. */
export const liveLine = async () => `${AWAY}/api/live?ticket=${(await api('/ticket', { method: 'POST', body: { path: '/api/live' } })).ticket}`;
/** Links to files. A browser sends no header with those, so each click gets a ticket that opens this one file for a minute. */
if (AWAY) document.addEventListener('click', async (e) => {
  const a = e.target.closest?.('a[href^="/api/"]'); if (!a) return;
  e.preventDefault();
  const path = a.getAttribute('href'), page = a.target === '_blank' ? window.open('', '_blank') : window;
  try { const { ticket } = await api('/ticket', { method: 'POST', body: { path } }); page.location.href = `${AWAY}${path}${path.includes('?') ? '&' : '?'}ticket=${ticket}`; }
  catch { if (page !== window) page.close(); }
});
export const post = (p, body = {}) => api(p, { method: 'POST', body });

/**
 * Loads a path and ignores answers that arrive after the path has changed.
 * It asks again when live.jsx hears that something changed, while the old data stays on screen.
 * Without a path it waits. `of` is the path the data belongs to, because the old data stays while the next one is on its way.
 * live: false keeps still (a quiz in progress). progress: true also follows every saved answer (the live view).
 */
export function useLoad(path, { live = true, progress = false } = {}) {
  const [state, set] = useState({ data: null, error: null, loading: true });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    if (!path) return set({ data: null, error: null, loading: false });
    set((s) => ({ ...s, loading: true }));
    try { const data = await shared(path); if (mine === latest.current) set({ data, error: null, loading: false, of: path }); }
    catch (error) { if (mine === latest.current) set((s) => (s.data && !(error.status < 500) ? { ...s, loading: false } : { data: null, error, loading: false })); }
  }, [path]);
  useEffect(() => { reload(); return () => { latest.current++; }; }, [reload]);
  useEffect(() => {
    if (!live) return;
    let timer = null;
    // A short random wait: a whole class should not ask for its results in the same millisecond. Pages nobody looks at come last.
    const soon = () => { timer ??= setTimeout(() => { timer = null; reload(); }, document.hidden ? 500 + Math.random() * 1500 : 30 + Math.random() * 170); };
    const heard = (e) => { if (e.detail.kind !== 'progress' || progress) soon(); };
    window.addEventListener('live', heard);
    return () => { clearTimeout(timer); window.removeEventListener('live', heard); };
  }, [reload, live, progress]);
  return { ...state, reload };
}
export function useDebounced(value, ms = 250) {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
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
  return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : m < 24 * 60 ? `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : dateTime(v);
}
/** A random mark for this browser. The server uses it only to see that a paper was opened on a second device. */
export const device = () => { let d = localStorage.getItem('device'); if (!d) localStorage.setItem('device', d = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`); return d; };
export const num = (n) => (n == null ? '–' : Number.isInteger(n) ? n : Number(n.toFixed(2)));
export const LETTERS = ['A', 'B', 'C', 'D'];
/** A date as a datetime-local field wants it, and back. */
export const forInput = (v) => { const d = new Date(v); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
export const timeOnly = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
