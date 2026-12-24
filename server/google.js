import { WEB } from './auth.js';

// This server's own Firebase account, used for Firestore (store.js) and the Realtime Database (signal.js).
// The rules of both databases let only this account write, and nobody else read Firestore.
const env = process.env,
  testing = () => env.NODE_ENV !== 'production' && env.FIREBASE_AUTH_EMULATOR_HOST;

/** Fills in what is public anyway: Firebase Hosting serves the web configuration of the project to every visitor. */
export async function publicConfig() {
  if (env.FIREBASE_API_KEY || !WEB || env.FIRESTORE !== 'on') return;
  const res = await fetch(`${WEB}/__/firebase/init.json`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`The Firebase configuration could not be read (${res.status})`);
  const c = await res.json();
  env.FIREBASE_API_KEY = c.apiKey;
  env.FIREBASE_PROJECT_ID ??= c.projectId;
  env.FIREBASE_DATABASE_URL ??= c.databaseURL;
}
const ask = (action) =>
  fetch(
    `${testing() ? `http://${testing()}/` : 'https://'}identitytoolkit.googleapis.com/v1/accounts:${action}?key=${env.FIREBASE_API_KEY}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        email: env.FIREBASE_SERVER_EMAIL,
        password: env.FIREBASE_SERVER_PASSWORD,
        returnSecureToken: true,
      }),
    },
  );

export const serverAccount = () =>
  Boolean(env.FIREBASE_API_KEY && env.FIREBASE_SERVER_EMAIL && env.FIREBASE_SERVER_PASSWORD);
let session = null,
  asking = null; // { token, until }
export const forgetToken = () => {
  session = null;
};
export async function serverToken() {
  if (session?.until > Date.now()) return session.token;
  asking ??= (async () => {
    let res = await ask('signInWithPassword');
    // The very first start makes the account. It can do nothing until its id stands in the rules.
    if (res.status === 400) res = await ask('signUp');
    if (!res.ok) throw new Error(`Firebase refused the server account (${res.status})`);
    session = { token: (await res.json()).idToken, until: Date.now() + 50 * 60_000 };
    return session.token;
  })().finally(() => {
    asking = null;
  });
  return asking;
}
