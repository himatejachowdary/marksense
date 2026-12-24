import crypto from 'node:crypto';
import { one } from './db.js';
import { fail } from './http.js';

// Every attempt to sign in is noted: to show people where they are signed in, and to slow down guessing.
// The address is stored only as a hash, because people also type addresses that are not in Marksense.
const hash = (email) => crypto.createHash('sha256').update(email).digest('hex');
const MOST = 10;

/** Ten wrong tries in fifteen minutes close an address for a while, whichever server or network they come from. */
export async function notGuessing(email, user) {
  if (user?.shared) return; // demo passwords are public, and a visitor must not be able to close them for others
  const { n } = await one(
    `select count(*)::int as n from sign_ins where email_hash=$1 and not ok and at > now() - interval '15 minutes'
    and at > coalesce((select max(at) from sign_ins where email_hash=$1 and ok), '-infinity')`,
    [hash(email)],
  );
  if (n >= MOST) fail(429, 'Too many wrong tries for this address. Wait fifteen minutes, or reset the password.');
}
export function device(ua = '') {
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Another program';
  const system = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iPhone or iPad'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS/.test(ua)
          ? 'Mac'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  return system ? `${browser} on ${system}` : browser;
}
export async function note(req, email, userId, ok) {
  await one(
    `
      with old as (delete from sign_ins where at < now() - interval '90 days')
      insert into sign_ins (user_id, email_hash, ok, device)
      values ($1,$2,$3,$4)
      returning id
    `,
    [userId ?? null, hash(email), ok, device(req.get('user-agent'))],
  );
}
