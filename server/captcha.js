import { fail } from './http.js';

// Fraud prevention at the door: Google reCAPTCHA v3 gives every sign-in a score from 0 (a script) to 1 (a
// person), without a puzzle. It is one of several measures. Wrong passwords are also counted per address
// (signins.js) and per network (accounts.js).
export const siteKey = () => (process.env.RECAPTCHA_SECRET && process.env.RECAPTCHA_SITE_KEY) || null;
const LOWEST = 0.3;
const url = () =>
  (process.env.NODE_ENV !== 'production' && process.env.RECAPTCHA_TEST_URL) ||
  'https://www.google.com/recaptcha/api/siteverify';

export async function human(token, action) {
  if (!siteKey()) return;
  if (!token)
    fail(
      400,
      'The check against automated sign-ins did not load. Refresh the page, or allow google.com in your blocker.',
    );
  let r;
  try {
    r = await (
      await fetch(url(), {
        method: 'POST',
        body: new URLSearchParams({ secret: process.env.RECAPTCHA_SECRET, response: token }),
        signal: AbortSignal.timeout(6000),
      })
    ).json();
  } catch (e) {
    return console.error('reCAPTCHA did not answer:', e.message);
  } // Google being down must not lock a whole college out; the other limits still hold
  if (!r.success) {
    console.error('reCAPTCHA:', r['error-codes']?.join(', '));
    fail(400, 'The security check has expired. Please try again.');
  }
  if (r.action !== action || r.score < LOWEST)
    fail(403, 'This looks like an automated sign-in, so it was stopped. Please try again in a minute.');
}
