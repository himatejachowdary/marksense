import crypto from 'node:crypto';
import { one } from './db.js';
import { HttpError, fail } from './http.js';

// All contact with Firebase Authentication is in this file. The browser never talks to Firebase:
// it talks to our API, and our API uses Firebase's REST interface.
// Firebase keeps the passwords and sends the emails. Our database decides who may come in, and as what.
const emulator = () => process.env.NODE_ENV !== 'production' && process.env.FIREBASE_AUTH_EMULATOR_HOST;
const base = () => (emulator() ? `http://${emulator()}/` : 'https://') + 'identitytoolkit.googleapis.com/v1/accounts';
export const firebaseReady = () => Boolean(process.env.FIREBASE_API_KEY);

const MEANING = {
  INVALID_LOGIN_CREDENTIALS: [401, 'Email or password is incorrect.'],
  EMAIL_NOT_FOUND: [401, 'Email or password is incorrect.'],
  INVALID_PASSWORD: [401, 'Email or password is incorrect.'],
  USER_DISABLED: [403, 'This account is disabled. Contact your admin.'],
  TOO_MANY_ATTEMPTS_TRY_LATER: [429, 'Too many attempts. Wait a few minutes and try again.'],
  RESET_PASSWORD_EXCEED_LIMIT: [429, 'Too many reset emails. Wait a while and try again.'],
  QUOTA_EXCEEDED: [429, 'No more emails can be sent today. Try again tomorrow, or set a password yourself.'],
  INVALID_EMAIL: [400, 'This email address is not valid.'],
  WEAK_PASSWORD: [400, 'Choose a longer password.'],
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: [400, 'Choose a stronger password.'],
};
async function call(action, body) {
  let res;
  try {
    res = await fetch(`${base()}:${action}?key=${process.env.FIREBASE_API_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    fail(503, 'The sign-in service did not answer. Please try again in a minute.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const code = String(data.error?.message ?? res.status).split(' ')[0];
  if (!MEANING[code] && code !== 'EMAIL_EXISTS') console.error(`Firebase ${action}: ${code}`);
  const [status, message] = MEANING[code] ?? [503, 'The sign-in service is not available. Please try again later.'];
  throw Object.assign(new HttpError(status, message), { code });
}

/** Checks a password with Firebase and returns who it belongs to. */
export async function checkPassword(email, password) {
  const { idToken } = await call('signInWithPassword', { email, password, returnSecureToken: true });
  const {
    users: [u],
  } = await call('lookup', { idToken });
  return { uid: u.localId, email: u.email.toLowerCase(), verified: Boolean(u.emailVerified), idToken };
}
export const changePassword = (idToken, password) => call('update', { idToken, password, returnSecureToken: false });

/**
 * Gives a new password to somebody whose address we have confirmed ourselves. Null when Firebase already knows
 * the address: it may be a stranger's account.
 */
export async function newAccount(email, password) {
  try {
    return (await call('signUp', { email, password, returnSecureToken: true })).localId;
  } catch (e) {
    if (e.code === 'EMAIL_EXISTS') return null;
    throw e;
  }
}

/**
 * Sends the email with which somebody chooses a password. Used for invitations and for "forgot password". The
 * Firebase account is made here if it does not exist, with a random password nobody knows.
 */
export async function sendPasswordEmail(email, returnTo) {
  try {
    await call('signUp', { email, password: crypto.randomBytes(30).toString('base64url'), returnSecureToken: false });
  } catch (e) {
    if (e.code !== 'EMAIL_EXISTS') throw e;
  }
  const ask = { requestType: 'PASSWORD_RESET', email };
  try {
    await call('sendOobCode', { ...ask, continueUrl: returnTo });
  } catch (e) {
    // The link back to this site works only for addresses on Firebase's list of authorised domains.
    if (!/CONTINUE_URI|DOMAIN/.test(e.code ?? '')) throw e;
    await call('sendOobCode', ask);
  }
}

/**
 * Turns a Firebase identity into one of our users. Nobody is ever created here: an admin adds people first. A
 * new address must be confirmed. Otherwise anyone could register an instructor's email with Firebase and
 * receive that instructor's account. Opening the password email confirms it.
 */
export async function userFor({ uid, email, verified }, { consent = false } = {}) {
  const known = await one('select * from users where firebase_uid=$1', [uid]);
  if (known) {
    if (known.consent_at) return known;
    if (!consent) fail(428, 'Please read and accept the privacy notice to finish.', 'consent');
    return one('update users set consent_at=now() where id=$1 returning *', [known.id]);
  }
  if (!verified)
    fail(
      403,
      'Open the link in your invitation email first. If you cannot find it, choose "Forgot password?" to get a new one.',
    );
  const invited = await one('select * from users where email=$1 and firebase_uid is null and password_hash is null', [
    email,
  ]);
  if (!invited) fail(403, 'There is no Marksense account for this email. Ask your admin to add you.');
  // First sign-in. Nothing more is stored about them until they have accepted the privacy notice.
  if (!invited.consent_at && !consent) fail(428, 'Please read and accept the privacy notice to finish.', 'consent');
  return one('update users set firebase_uid=$1, consent_at=coalesce(consent_at, now()) where id=$2 returning *', [
    uid,
    invited.id,
  ]);
}
