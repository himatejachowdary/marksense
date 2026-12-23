import crypto from 'node:crypto';

// Live updates through Firebase Realtime Database. PostgreSQL stays the only place where data is kept: what goes through
// here is one short note per person, "a result is out, look again", which the next note overwrites.
// Every person has an own line with an address nobody can guess. database.rules.json lets anyone who knows
// the address read it, and only this server's Firebase account write to it.
const env = process.env;
export const signalReady = () => Boolean(env.FIREBASE_DATABASE_URL && env.FIREBASE_API_KEY && env.FIREBASE_SERVER_EMAIL && env.FIREBASE_SERVER_PASSWORD);
const root = () => env.FIREBASE_DATABASE_URL.replace(/\/$/, '');
const line = (uid, version) => crypto.createHmac('sha256', env.JWT_SECRET || 'local-development-only').update(`live:${uid}:${version}`).digest('base64url');
/** The address changes when somebody ends all other sessions, so an old device hears nothing more. */
export const lineFor = (u) => (signalReady() ? `${root()}/live/${line(u.id, u.token_version)}.json` : null);

let session = null; // { token, until }
async function token() {
  if (session?.until > Date.now()) return session.token;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.FIREBASE_API_KEY}`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ email: env.FIREBASE_SERVER_EMAIL, password: env.FIREBASE_SERVER_PASSWORD, returnSecureToken: true }) });
  if (!res.ok) throw new Error(`Firebase refused the server account (${res.status})`);
  session = { token: (await res.json()).idToken, until: Date.now() + 50 * 60_000 };
  return session.token;
}
/** notes: [[user, note], …]. All of them go out in one request. */
export async function signal(notes) {
  if (!notes.length) return;
  const at = Date.now(), body = Object.fromEntries(notes.map(([u, n]) => [line(u.id, u.token_version), { at, kind: n.kind, title: n.title ?? null, text: n.text ?? null, url: n.url ?? null }]));
  const res = await fetch(`${root()}/live.json?print=silent&auth=${await token()}`, { method: 'PATCH', body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  if (!res.ok) { session = null; throw new Error(`Realtime Database answered ${res.status}`); }
}
