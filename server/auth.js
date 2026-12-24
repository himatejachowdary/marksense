import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { many, one } from './db.js';
import { fail } from './http.js';

const prod = process.env.NODE_ENV === 'production';
const secret = process.env.JWT_SECRET || (prod ? null : 'local-development-only');
if (!secret) throw new Error('JWT_SECRET must be set in production');

const COOKIE = 'marksense_session';
/**
 * The website may live at another address than this API (Firebase Hosting and Render). Then the session travels
 * in a header, because browsers block such cookies.
 */
export const WEB = process.env.WEB_ORIGIN?.replace(/\/$/, '') || null;
const fromWeb = (req) => Boolean(WEB) && req.get('origin') === WEB;
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: prod, path: '/' };

/**
 * `remember`: the browser keeps the sign-in for 30 days. Otherwise it ends with the browser, after 12 hours at
 * the latest.
 */
export function startSession(res, user, remember = false) {
  const token = jwt.sign({ sub: String(user.id), v: user.token_version, jti: crypto.randomUUID() }, secret, {
    expiresIn: remember ? '30d' : '12h',
  });
  if (fromWeb(res.req)) return res.set('X-Session', token);
  res.cookie(COOKIE, token, { ...cookieOptions, ...(remember && { maxAge: 30 * 864e5 }) });
}
const sent = (req) => req.get('authorization')?.match(/^Bearer (.+)$/)?.[1] ?? req.cookies[COOKIE];
/** Signing out ends the session itself, not only the copy in this browser. */
export async function endSession(req, res) {
  res.clearCookie(COOKIE, cookieOptions);
  let s;
  try {
    s = jwt.verify(sent(req), secret, { algorithms: ['HS256'] });
  } catch {
    return;
  } // it was over already
  if (s.path || !s.jti) return;
  await one(
    'insert into ended_sessions (id, until) values ($1, to_timestamp($2)) on conflict do nothing returning id',
    [s.jti, s.exp],
  );
  await many('delete from ended_sessions where until < now() returning id');
}

/** Everything the routes need to know about the person asking. An admin without a department is a main admin. */
export const userById = (uid) =>
  one(
    `
      select u.id, u.name, u.email, u.role, u.roll_no, u.active, u.shared, u.demo, u.must_change_password,
        u.token_version, u.department_id, d.code as department_code, d.name as department,
        section_name(u.section_id) as section
      from users u
      left join departments d on d.id = u.department_id
      where u.id = $1
    `,
    [uid],
  );

/** Reads the session cookie, then re-checks the account so deactivation takes effect at once. */
export async function requireUser(req, _res, next) {
  let claims;
  const { ticket } = req.query;
  try {
    claims = jwt.verify(ticket ? String(ticket) : sent(req), secret, { algorithms: ['HS256'] });
    // A ticket opens one file for one minute, and nothing else. A session is never accepted in an address.
    if (
      Boolean(ticket) !== Boolean(claims.path) ||
      (ticket && (req.method !== 'GET' || claims.path !== req.originalUrl.replace(/[?&]ticket=[^&]*$/, '')))
    )
      throw new Error('wrong ticket');
  } catch {
    fail(401, 'Please sign in.');
  }
  const user = await userById(Number(claims.sub));
  if (user && !user.active) fail(401, 'Your account was switched off by an admin.', 'inactive');
  if (
    !user ||
    user.token_version !== claims.v ||
    (claims.jti && (await one('select 1 from ended_sessions where id=$1', [claims.jti])))
  )
    fail(401, 'Your session has ended. Please sign in again.');
  // A password chosen by an admin opens only one door: the page where the person picks their own.
  if (user.must_change_password && !['/auth/me', '/me/password'].includes(req.path))
    fail(403, 'Choose your own password first.');
  req.user = user;
  next();
}
/** For links that open a file: the browser cannot add a header to those. */
export const ticketFor = (user, path) =>
  jwt.sign({ sub: String(user.id), v: user.token_version, path }, secret, { expiresIn: '60s' });
export const allow =
  (...roles) =>
  (req, _res, next) =>
    roles.includes(req.user.role) ? next() : fail(403, 'Your role does not have access to this.');
/** Things that concern the whole college, not one department. */
export const mainAdmin = (req, _res, next) =>
  req.user.role === 'admin' && !req.user.department_id ? next() : fail(403, 'Only a main admin can do this.');
