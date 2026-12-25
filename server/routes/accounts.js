import crypto from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { many, one, log, tx } from '../db.js';
import { WEB, allow, endSession, startSession, userById } from '../auth.js';
import { human, siteKey } from '../captcha.js';
import { classesOf, mailReady, mailbox, newDevice, sendAll, sendMail, tellPerson } from '../mail.js';
import { publish, sendAway } from '../live.js';
import { check, fail, id, text } from '../http.js';
import { changePassword, checkPassword, firebaseReady, sendPasswordEmail, userFor, newAccount } from '../firebase.js';
import { parseTable, toCsv } from '../csv.js';
import { PROGRESS, SITTERS } from '../analytics.js';
import { departmentOf } from '../scope.js';
import { fullName, sectionFor, syncStudents } from './college.js';
import { yearName, yearOf } from '../years.js';
import { matchesFor } from '../alike.js';
import { flagged } from '../integrity.js';
import { hashCode, matchCode, newSecret, recoveryCodes, seal, unseal } from '../twostep.js';
import { device, note, notGuessing } from '../signins.js';

const open = Router();
const closed = Router();
const signIn = async (res, u, remember) => {
  if (!u.active) fail(403, 'This account is deactivated. Contact your admin.');
  startSession(res, u, remember);
  res.json(pub(await userById(u.id)));
};
const pub = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  roll_no: u.roll_no,
  shared: u.shared,
  must_change_password: u.must_change_password,
  department: u.department_id ? { id: u.department_id, code: u.department_code, name: u.department } : null,
  section: u.section ?? null,
  main: u.role === 'admin' && !u.department_id,
});

const loginLimit = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many failed sign-ins. Wait ten minutes and try again.' },
});
// Compared against when the email is unknown, so both cases take the same time.
const DUMMY = bcrypt.hashSync('nobody', 10);

const Password = z
  .string()
  .min(8, 'needs at least 8 characters')
  .max(72, 'can have at most 72 characters')
  .refine(
    (v) => !/^(.)\1+$|^(admin|password|welcome|student|teacher|qwerty|marksense|rollbook|abcd|1234)[\W\d]*$/i.test(v),
    'is one of the first that somebody would guess',
  );
const Email = z.string().trim().toLowerCase().max(200);
const home = (req) => `${WEB ?? `${req.protocol}://${req.get('host')}`}/login`;

// Codes by email: six digits, good for ten minutes and five tries, stored only as a hash.
const hidden = (e) => e.replace(/^(.)[^@]*/, '$1•••');
async function mailCode(u, to) {
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  // A second click within 45 seconds sends nothing new: the first email is still on its way.
  if (
    !(await one(
      `
        update users
        set mail_code=$2, mail_to=$3, mail_tries=0, mail_at=now()
        where id=$1
          and (
            mail_at is null or mail_at < now() - interval '45 seconds' or mail_to is distinct from $3
              or mail_code is null
          )
        returning id
      `,
      [u.id, hashCode(`${u.id}X${code}`), to],
    ))
  )
    return;
  try {
    await sendMail({
      to,
      subject: `${code} is your Marksense code`,
      big: code,
      lines: [
        'It works for ten minutes, and only once.',
        'If you did not ask for it, somebody may know your password. Change it, and do not pass this code on.',
      ],
    });
  } catch (e) {
    console.error('code email:', e.message);
    await one('update users set mail_code=null where id=$1 returning id', [u.id]);
    fail(503, 'The email could not be sent. Try again in a minute, or use a recovery code.', 'code');
  }
}
async function mailStep(u, code, { recovery = true } = {}) {
  const to = u.code_email ?? mailbox(u);
  if (!code) {
    await mailCode(u, to);
    fail(428, `We sent a six-digit code to ${hidden(to)}.`, 'code');
  }
  const hash = hashCode(`${u.id}X${code}`);
  // Counting and comparing happen in one statement, so many guesses at once do not get more than five tries.
  const ok = await one(
    `
      update users
      set mail_tries=mail_tries+1, mail_code=case when mail_code=$2 then null else mail_code end
      from (select id, mail_code as was from users where id=$1 for update) o
      where users.id=o.id and mail_tries < 5 and mail_at > now() - interval '10 minutes'
      returning o.was=$2 as ok
    `,
    [u.id, hash],
  );
  if (ok?.ok) return;
  if (
    recovery &&
    (await one(
      `
        update users
        set recovery_codes=array_remove(recovery_codes, $2)
        where id=$1 and $2 = any(recovery_codes)
        returning id
      `,
      [u.id, hashCode(code)],
    ))
  )
    return;
  fail(401, 'This code is not right, or it is too old. Ask for a new one.');
}
/** The second step. A code from the app works once; so does each recovery code. */
// admins always confirm by email, unless they use an app
const adminRule = (u) => u.role === 'admin' && !u.totp_on && mailReady() && Boolean(mailbox(u));
async function secondStep(u, code) {
  if (!u.totp_on && ((u.mail_on && mailReady()) || adminRule(u))) return mailStep(u, code);
  if (!u.totp_on) return;
  if (!code) fail(428, 'Enter the code from your authenticator app.', 'code');
  const step = matchCode(unseal(u.totp_secret), code.replace(/\s/g, ''), Number(u.totp_step));
  // The conditions in the updates make a code single-use even when two requests arrive together.
  const used = step
    ? await one('update users set totp_step=$2 where id=$1 and totp_step < $2 returning id', [u.id, step])
    : await one(
        `
          update users
          set recovery_codes=array_remove(recovery_codes, $2)
          where id=$1 and $2 = any(recovery_codes)
          returning id
        `,
        [u.id, hashCode(code)],
      );
  if (!used) fail(401, 'This code is not right, or it was used before. Wait for the next one.');
}
async function whoIs(b, u) {
  // Accounts with a password of our own: demo accounts, and people whose first password an admin has set.
  if (u?.password_hash || !firebaseReady()) {
    const ok = await bcrypt.compare(b.password, u?.password_hash ?? DUMMY);
    if (!u?.password_hash || !ok) fail(401, 'Email or password is incorrect.');
    return u;
  }
  return userFor(await checkPassword(b.email, b.password), { consent: b.consent });
}
open.post('/auth/login', loginLimit, async (req, res) => {
  const b = check(
    z.object({
      email: Email,
      password: z.string().max(200),
      consent: z.boolean().default(false),
      remember: z.boolean().default(false),
      code: z.string().trim().max(20).optional(),
      captcha: z.string().max(5000).optional(),
    }),
    req.body,
  );
  await human(b.captcha, 'login');
  const u = await one('select * from users where email = $1', [b.email]);
  await notGuessing(b.email, u);
  let who;
  try {
    who = await whoIs(b, u);
    if (who.active) await secondStep(who, b.code);
  } catch (e) {
    if (e.status === 401) await note(req, b.email, u?.id, false);
    throw e;
  }
  if (who.active) {
    await newDevice(who, device(req.get('user-agent'))).catch((e) => console.error('email:', e.message));
    await note(req, b.email, who.id, true);
  }
  await signIn(res, who, b.remember);
});
open.get('/auth/config', (_req, res) =>
  res.json({ captcha: siteKey(), email: firebaseReady() || mailReady(), contact: process.env.CONTACT_EMAIL || null }),
);

const forgotLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Wait fifteen minutes and try again.' },
});
const hashLink = (t) => crypto.createHash('sha256').update(t).digest('hex');
/**
 * Emails a link that lets this person choose a password. It works once, for an hour or, as an invitation, for a
 * week.
 */
async function sendLink(u, invitation) {
  const to = mailbox(u);
  if (!to) fail(400, 'This person has no mailbox. Set a first password instead.');
  const token = crypto.randomBytes(32).toString('base64url');
  const set = await one(
    `
      update users
      set reset_hash=$2, reset_until=now() + $3::interval, reset_sent=case when $4 then null else now() end
      where id=$1 and ($4::boolean or reset_sent is null or reset_sent < now() - interval '1 minute')
      returning id
    `,
    [u.id, hashLink(token), invitation ? '7 days' : '1 hour', invitation],
  );
  if (!set) return;
  const classes = invitation ? await classesOf(u.id) : [];
  // The secret is behind the #, so it never reaches a server log.
  const button = [invitation ? 'Choose my password' : 'Choose a new password', `/set-password#${token}`];
  try {
    await sendMail(
      invitation
        ? {
            to,
            subject: 'Your Marksense account is ready',
            lines: [
              `Hello ${u.name}, your college added you to Marksense as ${{ admin: 'an admin', instructor: 'an instructor', student: 'a student' }[u.role]}.`,
              ...(classes.length ? [`Your classes:\n${classes.join('\n')}`] : []),
              `Choose a password, then sign in with ${u.email}. The link works for seven days.`,
            ],
            button,
          }
        : {
            to,
            subject: 'Choose a new password',
            lines: [
              `Somebody asked for a new password for ${u.email}. The link works once, for one hour.`,
              'If it was not you, ignore this email. Your password stays as it is.',
            ],
            button,
          },
    );
  } catch (e) {
    console.error('email:', e.message);
    await one('update users set reset_hash=null, reset_sent=null where id=$1 returning id', [u.id]);
    fail(502, 'The email could not be sent. Try again in a minute.');
  }
}
/**
 * Where a chosen password is kept: with Firebase Authentication. Our own server keeps a hash only for addresses
 * without a mailbox of their own (demo accounts, an invented admin address), because Firebase sends its reset
 * emails to that address. After "forgot password" the hash is here too: Firebase lets nobody but the account's
 * owner replace a password it already has, and we have confirmed the owner by our own email.
 */
async function keepPassword(u, password) {
  const uid =
    firebaseReady() && mailbox({ ...u, code_email: null }) === u.email ? await newAccount(u.email, password) : null;
  return uid ? [null, uid] : [await bcrypt.hash(password, 10), null];
}
open.post('/auth/set-password', loginLimit, async (req, res) => {
  const b = check(
      z.object({ token: z.string().min(20).max(100), password: Password, consent: z.boolean().default(false) }),
      req.body,
    ),
    key = hashLink(b.token);
  const u = await one('select * from users where reset_hash=$1 and reset_until > now() and active', [key]);
  if (!u) fail(410, 'This link was already used, or it is too old.', 'link');
  if (!u.consent_at && !b.consent) fail(428, 'Please read and accept the privacy notice.', 'consent');
  const done = await one(
    `
      update users
      set password_hash=$3, firebase_uid=$4, must_change_password=false,
        consent_at=coalesce(consent_at, now()), reset_hash=null, reset_until=null,
        token_version=token_version+1
      where id=$1 and reset_hash=$2
      returning id
    `,
    [u.id, key, ...(await keepPassword(u, b.password))],
  );
  if (!done) fail(410, 'This link was already used, or it is too old.', 'link');
  await one(
    `
    with gone as (delete from sign_ins where user_id=$1 and not ok) select 1
  `,
    [u.id],
  ); // earlier wrong tries no longer block the address
  await log(u.id, 'password.change');
  sendAway(u);
  if (u.password_hash || u.firebase_uid) changedMail(u);
  res.json({ email: u.email });
});
const changedMail = (u) =>
  tellPerson(u, {
    subject: 'Your password was changed',
    lines: [
      `The password for ${u.email} was changed just now, and other devices are signed out.`,
      'If it was not you, choose a new one at once and tell your admin.',
    ],
    button: ['Choose a new password', '/forgot-password'],
  });
/** The answer is the same whether or not the address is known, so nobody can use this to look people up. */
open.post('/auth/forgot', forgotLimit, async (req, res) => {
  const { email, captcha } = check(z.object({ email: Email, captcha: z.string().max(5000).optional() }), req.body);
  await human(captcha, 'forgot');
  const u = await one('select * from users where email=$1 and active', [email]);
  // Not awaited: a slower answer would give away that the address exists. Our own email comes first: Firebase's
  // comes from an address that mailboxes tend to file under spam. Without our mail service Firebase writes, but
  // never to an invented admin address, which may belong to a stranger.
  if (u && !u.shared && mailReady() && mailbox(u))
    sendLink(u).then(
      () => console.log('reset email: handed to Brevo'),
      (e) => console.error('reset email:', e.message),
    );
  else if (u && !u.password_hash && !u.linked_uid && firebaseReady())
    await sendPasswordEmail(email, home(req)).catch((e) => console.error('reset email:', e.code ?? e.message));
  res.json({ ok: true });
});
open.post('/auth/logout', async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});
closed.get('/auth/me', (req, res) => res.json(pub(req.user)));

const notShared = (u) => {
  if (u.shared) fail(409, 'This is a shared demo account, so its sign-in cannot be changed.');
};
/** Ends every session of this person, then starts a fresh one here. */
async function onlyThisDevice(res, uid) {
  sendAway(await one('select id, token_version from users where id=$1', [uid]));
  startSession(res, await one('update users set token_version=token_version+1 where id=$1 returning *', [uid]));
}
closed.post('/me/password', loginLimit, async (req, res) => {
  const b = check(
    z.object({ current: z.string().max(200), next: Password, consent: z.boolean().default(false) }),
    req.body,
  );
  const u = await one('select * from users where id=$1', [req.user.id]);
  notShared(u);
  if (!u.consent_at && !b.consent) fail(428, 'Please read and accept the privacy notice.', 'consent');
  if (b.current === b.next) fail(400, 'Choose a password that differs from the current one.');
  if (u.password_hash) {
    if (!(await bcrypt.compare(b.current, u.password_hash))) fail(400, 'The current password is not correct.');
    await one(
      'update users set password_hash=$2, firebase_uid=$3, must_change_password=false where id=$1 returning id',
      [u.id, ...(await keepPassword(u, b.next))],
    );
  } else {
    const who = await checkPassword(u.email, b.current).catch((e) =>
      fail(e.status === 401 ? 400 : e.status, e.status === 401 ? 'The current password is not correct.' : e.message),
    );
    await changePassword(who.idToken, b.next);
  }
  await one('update users set consent_at=coalesce(consent_at, now()) where id=$1 returning id', [u.id]);
  await onlyThisDevice(res, u.id);
  changedMail(u);
  await log(u.id, 'password.change');
  res.json({ ok: true });
});
// ---- two-step sign-in and recent sign-ins ----
closed.get('/me/security', async (req, res) => {
  const u = await one(
    `
      select id, email, role, demo, shared, totp_on, mail_on, code_email, mail_off,
        cardinality(recovery_codes) as codes_left
      from users
      where id=$1
    `,
    [req.user.id],
  );
  // On a shared demo account the list would show other visitors.
  const list = req.user.shared
    ? []
    : await many('select ok, device, at from sign_ins where user_id=$1 order by id desc limit 12', [req.user.id]);
  res.json({
    totp_on: u.totp_on,
    mail_on: u.mail_on,
    codes_left: u.codes_left,
    mail_off: u.mail_off,
    by_rule: !u.mail_on && adminRule(u),
    mailbox: mailReady() ? mailbox(u) : null,
    can_mail: mailReady(),
    sign_ins: list,
  });
});
closed.post('/me/two-step/start', async (req, res) => {
  notShared(req.user);
  const secret = newSecret();
  if (
    !(await one(
      'update users set totp_secret=$2, totp_step=0 where id=$1 and not totp_on and not mail_on returning id',
      [req.user.id, seal(secret)],
    ))
  )
    fail(409, 'Two-step sign-in is already on.');
  res.json({
    secret,
    uri: `otpauth://totp/Marksense:${encodeURIComponent(req.user.email)}?secret=${secret}&issuer=Marksense`,
  });
});
const Code = z.object({ code: z.string().trim().min(1, 'cannot be empty').max(20) });
closed.post('/me/two-step/confirm', loginLimit, async (req, res) => {
  const { code } = check(Code, req.body);
  const u = await one('select * from users where id=$1', [req.user.id]);
  if (u.totp_on || !u.totp_secret) fail(409, 'Start the set-up again.');
  const step = matchCode(unseal(u.totp_secret), code.replace(/\s/g, ''));
  if (!step) fail(400, 'This code does not match. Check that the clock on your phone is right.');
  const codes = recoveryCodes();
  await one('update users set totp_on=true, totp_step=$2, recovery_codes=$3 where id=$1 returning id', [
    u.id,
    step,
    codes.map(hashCode),
  ]);
  await onlyThisDevice(res, u.id);
  await log(u.id, 'twostep.on');
  res.json({ codes });
});
/** By email: the code is sent to the address first, so nobody can lock themselves out with a wrong one. */
closed.post('/me/two-step/email', loginLimit, async (req, res) => {
  notShared(req.user);
  if (!mailReady()) fail(409, 'Codes by email are not set up on this server.');
  const { email } = check(z.object({ email: Email }), req.body);
  const u = await one('select * from users where id=$1', [req.user.id]);
  if (u.totp_on || u.mail_on) fail(409, 'Two-step sign-in is already on.');
  await mailCode(u, email);
  res.json({ sent: email });
});
closed.post('/me/two-step/email/confirm', loginLimit, async (req, res) => {
  const { code } = check(Code, req.body);
  const u = await one('select * from users where id=$1', [req.user.id]);
  if (u.totp_on || u.mail_on || !u.mail_to) fail(409, 'Start the set-up again.');
  await mailStep(u, code, { recovery: false }).catch((e) => fail(e.status === 401 ? 400 : e.status, e.message));
  const codes = recoveryCodes();
  await one('update users set mail_on=true, code_email=mail_to, recovery_codes=$2 where id=$1 returning id', [
    u.id,
    codes.map(hashCode),
  ]);
  await onlyThisDevice(res, u.id);
  await log(u.id, 'twostep.on');
  res.json({ codes });
});
closed.post('/me/mail', async (req, res) => {
  const { on } = check(z.object({ on: z.boolean() }), req.body);
  await one('update users set mail_off=not $2 where id=$1 returning id', [req.user.id, on]);
  res.json({ ok: true });
});
closed.post('/me/two-step/send', loginLimit, async (req, res) => {
  const u = await one('select * from users where id=$1', [req.user.id]);
  if (u.mail_on) await mailCode(u, u.code_email);
  res.json({ ok: true });
});
closed.post('/me/two-step/off', loginLimit, async (req, res) => {
  const { code } = check(Code, req.body);
  const u = await one('select * from users where id=$1', [req.user.id]);
  if (!u.totp_on && !u.mail_on) fail(409, 'Two-step sign-in is already off.');
  await secondStep(u, code).catch((e) => fail(e.status === 401 ? 400 : e.status, e.message));
  await one(
    `
      update users
      set totp_on=false, mail_on=false, code_email=null, mail_code=null, totp_secret=null, recovery_codes='{}'
      where id=$1
      returning id
    `,
    [u.id],
  );
  await log(u.id, 'twostep.off');
  res.json({ ok: true });
});
closed.post('/me/sign-out-others', async (req, res) => {
  notShared(req.user);
  await onlyThisDevice(res, req.user.id);
  res.json({ ok: true });
});

// ---- admin ----
const admin = allow('admin');
/**
 * The password of the demo admin is public. So that account can see and manage only fictional people and those
 * it added itself, cannot touch admins, and cannot make this server send emails. A department admin reaches the
 * people of that department only (see sees_person in schema.js).
 */
const reachable = async (req, u) => {
  if (!u || !(await one('select 1 where sees_person($1,$2)', [req.user.id, u.id]))) fail(404, 'User not found');
  if (u.role === 'admin' && u.id !== req.user.id && (req.user.shared || req.user.department_id))
    fail(
      403,
      req.user.shared ? 'The demo admin cannot change other admins.' : 'Only a main admin can change other admins.',
    );
  return u;
};
const demoLimits = (req, { role, emails }) => {
  if (role === 'admin' && req.user.department_id) fail(403, 'Only a main admin can add admins.');
  if (!req.user.shared) return;
  if (role === 'admin') fail(403, 'The demo admin cannot add admins.');
  if (emails) fail(403, 'The demo admin cannot send emails. Give them a first password.');
};
closed.get('/admin/overview', admin, async (req, res) => {
  const D = departmentOf(req),
    p = [req.user.id, D];
  const people = 'sees_person($1, u.id) and ($2=0 or u.department_id=$2)',
    ours = 'sees_course($1, c.id) and ($2=0 or c.department_id=$2) and not c.archived';
  const counts = await one(
    `select
    (select count(*)::int from users u where role='student' and active and ${people}) as students,
    (select count(*)::int from users u where active and is_teacher(u.id) and ${people}) as instructors,
    (select count(*)::int from courses c where ${ours}) as courses,
    -- the ones with students
    (
      select count(*)::int
      from sections x
      where ($2=0 or x.department_id=$2)
        and exists (select 1 from users u where u.section_id=x.id and u.active)
    ) as sections,
    (
      select count(*)::int
      from attempts t
      join assessments a on a.id=t.assessment_id
      join courses c on c.id=a.course_id
      where t.submitted_at is not null and ${ours}
    ) as submissions`,
    p,
  );
  // A course needs a teacher for the whole of it, or one for each of its sections.
  const attention = (
    await many(
      `
        select c.id, c.code, c.title, c.department_id,
          not exists (select 1 from users u where u.id=c.instructor_id and u.active)
            and not exists (select 1 from batches b where b.course_id=c.id) as no_instructor,
          (
            select string_agg(b.name, ', ' order by b.name)
            from batches b
            left join users u on u.id=b.instructor_id
            where b.course_id=c.id and not coalesce(u.active, false)
          ) as no_teacher,
          not exists (select 1 from enrollments e where e.course_id = c.id) as no_students
        from courses c
        where ${ours}
        order by c.code
      `,
      p,
    )
  ).filter((c) => c.no_instructor || c.no_teacher || c.no_students);
  const activity = await many(
    `
      select a.*, u.name, u.role
      from activity a
      join users u on u.id = a.user_id
      where ${people}
      order by a.id desc
      limit 12
    `,
    p,
  );
  const today = await one(
    `
      select (
        select count(distinct a.user_id)::int
        from activity a
        join users u on u.id=a.user_id
        where ${people}
          and (a.created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date
      ) as active,
        (
          select count(*)::int
          from attempts t
          join assessments a on a.id=t.assessment_id
          join courses c on c.id=a.course_id
          where t.submitted_at is null and t.deadline_at > now() and ${ours}
        ) as writing,
        (
          select count(*)::int
          from questions q
          join courses c on c.id=q.course_id
          where q.status='pending' and ${ours}
        ) as pending,
        (
          select count(*)::int from users u where u.deletion_requested_at is not null and ${people}
        ) as deletions,
        (
          select count(*)::int
          from users u
          where u.role='student' and u.active and u.section_id is null and u.department_id is not null
            and ${people}
        ) as unplaced,
        (
          select count(*)::int
          from doubts d
          join courses c on c.id=d.course_id
          where d.accepted_reply is null and ${ours}
        ) as doubts
    `,
    p,
  );
  // An admin can teach as well. These are the classes of the person who is looking, not of the department.
  const teaching = await many(
    `
      select c.id, c.code, c.title, b.id as batch_id, b.name as section,
        (
          select count(*)::int from enrollments e where e.course_id=c.id and (b.id is null or e.batch_id=b.id)
        ) as students,
        (
          select min(k.starts_at)
          from class_sessions k
          where k.course_id=c.id and (b.id is null or k.batch_id is null or k.batch_id=b.id)
            and k.starts_at > now()
        ) as next_class,
        (
          select count(*)::int
          from submissions s
          join assignments a on a.id=s.assignment_id
          join enrollments e on e.course_id=a.course_id and e.student_id=s.student_id
          where a.course_id=c.id and s.marked_at is null and (b.id is null or e.batch_id=b.id)
        ) as to_mark
      from courses c
      left join batches b on b.course_id=c.id and b.instructor_id=$1
      where (c.instructor_id=$1 or b.id is not null) and not c.archived
      order by c.code, b.name
    `,
    [req.user.id],
  );
  const days = await many(
    `
      with mine as (select u.id from users u where u.role='student' and ${people}),
        done as (
          select student_id, (submitted_at at time zone 'Asia/Kolkata')::date as d, 1 as paper
          from attempts
          where submitted_at > now() - interval '15 days'
          union all select student_id, (created_at at time zone 'Asia/Kolkata')::date, 0
          from practice_answers
          where created_at > now() - interval '15 days'
          union all select student_id, (first_opened at time zone 'Asia/Kolkata')::date, 0
          from material_views
          where first_opened > now() - interval '15 days'
        )
      select to_char(g, 'YYYY-MM-DD') as day, coalesce(sum(x.paper),0)::int as papers,
        count(distinct x.student_id)::int as students
      from generate_series(
        (now() at time zone 'Asia/Kolkata')::date - 13, (now() at time zone 'Asia/Kolkata')::date,
          interval '1 day'
      ) g
      left join (select * from done where student_id in (select id from mine)) x on x.d=g::date
      group by g
      order by g
    `,
    p,
  );
  const live = await many(
    `
      select s.id, s.title, c.code, s.closes_at,
        (
          select string_agg(b.name, ', ' order by b.name)
          from assessment_batches x
          join batches b on b.id=x.batch_id
          where x.assessment_id=s.id
        ) as sections,
        ${SITTERS(1)} as students,
        (
          select count(*)::int
          from attempts t
          where t.assessment_id=s.id and t.counts and t.submitted_at is not null
        ) as done,
        (
          select count(*)::int from attempts t where t.assessment_id=s.id and t.submitted_at is null
        ) as writing
      from assessment_state s
      join courses c on c.id=s.course_id
      where s.phase='open' and ${ours}
      order by s.closes_at, s.id
      limit 8
    `,
    p,
  );
  const release = await many(
    `
      select s.id, s.title, c.code,
        (
          select string_agg(b.name, ', ' order by b.name)
          from assessment_batches x
          join batches b on b.id=x.batch_id
          where x.assessment_id=s.id
        ) as sections
      from assessment_state s
      join courses c on c.id=s.course_id
      where s.phase='closed' and not s.released and ${ours}
      order by s.closes_at
      limit 5
    `,
    p,
  );
  const checked = await many(
    `
      select s.id
      from assessment_state s
      join courses c on c.id=s.course_id
      where s.phase in ('open','closed') and s.closes_at > now() - interval '60 days' and ${ours}
    `,
    p,
  );
  const papers = Object.values(
    await flagged(
      checked.map((x) => x.id),
      req.user.id,
    ),
  ).reduce((n, x) => n + x, 0);
  const health = await many(
    `
      select c.id, c.code, c.title, d.code as department, teachers_of($1, c.id) as instructor,
        (select count(*)::int from enrollments e where e.course_id=c.id) as students,
        ${PROGRESS(1)} as progress,
        (
          select count(*)::int
          from attempts t
          join assessments a on a.id=t.assessment_id
          where a.course_id=c.id and t.counts and t.submitted_at is not null
        ) as sat,
        (
          select count(*)::int
          from attempts t
          join assessments a on a.id=t.assessment_id
          where a.course_id=c.id and t.counts and t.submitted_at is not null and t.pct >= a.pass_pct
        ) as passed,
        (
          select round(avg(t.pct)::numeric,1)::float8
          from attempts t
          join assessments a on a.id=t.assessment_id
          where a.course_id=c.id and t.counts and t.submitted_at is not null
        ) as average
      from courses c
      left join departments d on d.id=c.department_id
      where ${ours}
      order by c.code
    `,
    p,
  );
  res.json({
    counts,
    teaching,
    attention,
    activity,
    today: { ...today, papers, copies: (await matchesFor(req.user.id, { open: true })).length },
    days,
    live,
    release,
    health,
  });
});
/** The whole log, for finding out who did what. `before` is the last id already shown. */
const AREAS = {
  tests: ['assessment.', 'attempt.', 'paper.'],
  people: ['user.', 'password.', 'twostep.', 'privacy.'],
  college: ['department.', 'section.'],
  content: ['course.', 'material.', 'question.', 'announcement', 'poll.', 'bin.'],
  class: ['class.', 'work.'],
  ai: ['ai.', 'settings.'],
};
closed.get('/admin/activity', admin, async (req, res) => {
  const q = check(
    z.object({
      role: z.enum(['', 'admin', 'instructor', 'student']).default(''),
      area: z.enum(['', ...Object.keys(AREAS)]).default(''),
      search: z.string().trim().max(100).default(''),
      day: z.union([z.literal(''), z.iso.date()]).default(''),
      before: z.coerce
        .number()
        .int()
        .min(0)
        .max(2 ** 31 - 1)
        .default(0),
      department: z.string().max(12).default(''),
      format: z.enum(['json', 'csv']).default('json'),
    }),
    req.query,
  );
  const rows = await many(
    `
      select a.id, a.action, a.detail, a.created_at, u.name, u.role, u.roll_no
      from activity a
      join users u on u.id=a.user_id
      where sees_person($1, u.id) and ($8=0 or u.department_id=$8) and ($2='' or u.role=$2)
        and ($3::text[] is null or a.action like any($3))
        and (
          $4='' or u.name ilike '%'||$4||'%' or u.roll_no ilike '%'||$4||'%' or a.detail ilike '%'||$4||'%'
        )
        and ($5='' or (a.created_at at time zone 'Asia/Kolkata')::date = nullif($5,'')::date)
        and ($6=0 or a.id < $6)
      order by a.id desc
      limit $7
    `,
    [
      req.user.id,
      q.role,
      q.area ? AREAS[q.area].map((x) => `${x}%`) : null,
      q.search,
      q.day,
      q.before,
      q.format === 'csv' ? 5000 : 51,
      departmentOf(req),
    ],
  );
  if (q.format === 'csv')
    return res
      .set('Content-Disposition', 'attachment; filename="marksense-activity.csv"')
      .type('text/csv')
      .send(
        toCsv([
          ['When (UTC)', 'Person', 'Role', 'Action', 'Detail'],
          ...rows.map((a) => [a.created_at.toISOString(), a.name ?? 'Removed user', a.role ?? '', a.action, a.detail]),
        ]),
      );
  res.json({ list: rows.slice(0, 50), more: rows.length > 50 });
});

closed.get('/admin/users', admin, async (req, res) => {
  // `instructor` also finds the admins who teach; `staff` is everyone who may be given a class.
  const q = check(
    z.object({
      role: z.enum(['', 'admin', 'instructor', 'student', 'staff']).default(''),
      status: z.enum(['', 'active', 'inactive']).default(''),
      search: z.string().trim().max(100).default(''),
      section: z.string().max(12).default(''),
    }),
    req.query,
  );
  res.json(
    await many(
      `
        select u.id, u.name, u.email, u.role, u.roll_no, u.active, u.created_at, u.deletion_requested_at,
          u.shared, u.extra_time_pct, u.invited_at, u.department_id, u.section_id, d.code as department_code,
          d.name as department, s.name as section, s.year,
          case
            when u.firebase_uid is not null then 'firebase'
            when u.password_hash is not null then 'local'
            else 'invited'
          end as sign_in,
          case
            when u.role='student' then (select count(*)::int from enrollments e where e.student_id = u.id)
            else (select count(*)::int from courses c where teaches_in(u.id, c.id) and not c.archived)
          end as course_count,
          case
            when u.role <> 'student'
              then (
                select string_agg(c.code || coalesce(' ' || b.name, ''), ', ' order by c.code, b.name)
                from courses c
                left join batches b on b.course_id=c.id and b.instructor_id=u.id
                where (c.instructor_id=u.id or b.id is not null) and not c.archived
              )
          end as teaches
        from users u
        left join departments d on d.id=u.department_id
        left join sections s on s.id=u.section_id
        where (
          $1='' or role=$1 or ($1='instructor' and role='admin' and is_teacher(u.id))
            or ($1='staff' and role <> 'student')
        )
          and ($2='' or active = ($2='active')) and sees_person($4, u.id) and ($5=0 or u.department_id=$5)
          and ($6='' or u.section_id::text=$6 or ($6='none' and u.section_id is null))
          and u.email not like 'removed-%@invalid'
          and ($3='' or u.name ilike '%'||$3||'%' or email ilike '%'||$3||'%' or roll_no ilike '%'||$3||'%')
        order by role, u.department_id nulls first, s.year, section_order(s.name), u.roll_no, u.name
      `,
      [q.role, q.status, q.search, req.user.id, departmentOf(req), q.section],
    ),
  );
});

const UserIn = z.object({
  name: text(100),
  email: z.email('is not a valid email').trim().toLowerCase().max(200),
  role: z.enum(['admin', 'instructor', 'student']),
  roll_no: z
    .string()
    .trim()
    .max(30)
    .nullish()
    .transform((v) => v || null),
  extra_time_pct: z.number().int().min(0).max(100).optional(),
  department_id: z.number().int().nullish(),
  section_id: z.number().int().nullish(),
});
/**
 * Where a person belongs. A department admin adds people to their own department only; a section decides the
 * department by itself.
 */
async function placeOf(req, { role, department_id, section_id }) {
  const own = req.user.department_id;
  if (own && department_id && department_id !== own) fail(403, 'You can add people to your own department only.');
  const s =
    role === 'student' && section_id
      ? ((await one('select * from sections where id=$1', [section_id])) ?? fail(400, 'Choose a section.'))
      : null;
  const dept = own ?? department_id ?? s?.department_id ?? null;
  if (s && s.department_id !== dept) fail(400, 'This section belongs to another department.');
  if (dept && !(await one('select 1 from departments where id=$1', [dept]))) fail(400, 'Choose a department.');
  return { department_id: dept, section_id: s?.id ?? null };
}
/** With a password: they sign in with it once and must then replace it. Without: they choose one through the email. */
const NewUser = UserIn.extend({
  password: Password.optional(),
  course_ids: z.array(z.number().int()).max(50).default([]),
});

async function addUser(b, c) {
  const u = await one(
    `
      insert into users (
        name,email,role,roll_no,password_hash,must_change_password,extra_time_pct,demo,department_id,
          section_id
      )
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      returning *
    `,
    [
      b.name,
      b.email,
      b.role,
      b.role === 'student' ? b.roll_no : null,
      b.hash ?? null,
      Boolean(b.hash),
      b.extra_time_pct ?? 0,
      Boolean(b.demo),
      b.department_id ?? null,
      b.section_id ?? null,
    ],
    c,
  );
  // Courses with sections take their students and teachers from the sections, so these two lines are for the others.
  const plain = `
      id = any($2::int[]) and not archived and whole_course($3, id)
        and not exists (select 1 from batches b where b.course_id=courses.id)
    `;
  if (b.role === 'student') {
    await c.query(`insert into enrollments select id, $1 from courses where ${plain}`, [u.id, b.course_ids, b.by]);
    await syncStudents(c, [u.id]);
  }
  if (b.role === 'instructor')
    await c.query(`update courses set instructor_id=$1 where ${plain}`, [u.id, b.course_ids, b.by]);
  return u;
}
/** Returns null when the email went out, or the reason why it did not. The person exists either way. */
async function invite(req, u) {
  try {
    if (mailReady()) await sendLink(await one('select * from users where id=$1', [u.id]), true);
    else await sendPasswordEmail(u.email, home(req));
    await one('update users set invited_at=now() where id=$1 returning id', [u.id]);
    return null;
  } catch (e) {
    return e.message;
  }
}
const needEmail = () => {
  if (!firebaseReady() && !mailReady())
    fail(400, 'Invitation emails are not set up on this server. Set a first password instead.');
};

/** With a first password nothing secret is emailed: only that the account exists, and who has the password. */
const tellMade = (list) =>
  sendAll(
    list.map((u) => ({ ...u, code_email: null })),
    {
      subject: 'Your Marksense account is ready',
      lines: [
        'Your college added you to Marksense. Your admin gives you a first password. Sign in with this email address, and choose your own password there.',
      ],
      button: ['Sign in', '/login'],
    },
  );
closed.post('/admin/users', admin, async (req, res) => {
  const { password, ...b } = check(NewUser, req.body);
  if (b.role === 'student' && !b.roll_no) fail(400, 'Students need a roll number.');
  demoLimits(req, { role: b.role, emails: !password });
  if (!password) needEmail();
  const hash = password && (await bcrypt.hash(password, 10));
  const place = await placeOf(req, b);
  const u = await tx((c) => addUser({ ...b, ...place, by: req.user.id, hash, demo: req.user.shared }, c));
  await log(req.user.id, 'user.create', `Added ${b.role} ${b.name}`);
  const problem = password ? null : await invite(req, u);
  if (password) tellMade([u]);
  res.status(201).json({ ...pub(u), invited: !password && !problem, problem });
});

/** Column names as people write them in their own spreadsheets. */
const ALSO = {
  name: ['student_name', 'full_name'],
  email: ['e_mail', 'email_id', 'email_address', 'mail'],
  roll_no: ['roll_no_', 'roll', 'rollno', 'roll_number', 'reg_no', 'registration_number', 'hall_ticket_no'],
};
/**
 * Many people at once, from a spreadsheet. Either every row is fine and all are added, or nothing changes. With
 * section_id the file is for that section: everybody in it is a student there, and a row for another section is
 * refused.
 */
closed.post('/admin/users/import', admin, async (req, res) => {
  const b = check(
    z.object({
      text: z.string().min(1, 'Paste at least one row.').max(200_000),
      password: Password.optional(),
      section_id: z.number().int().optional(),
      dry_run: z.boolean().default(false),
    }),
    req.body,
  );
  const only = b.section_id ? await sectionFor(req.user, b.section_id) : null;
  if (!b.dry_run) {
    demoLimits(req, { emails: !b.password });
    if (!b.password) needEmail();
  }
  const { names, rows } = parseTable(b.text);
  for (const [n, list] of Object.entries(ALSO)) {
    const other = names.includes(n) ? null : list.find((x) => names.includes(x));
    if (other) {
      names.push(n);
      rows.forEach((r) => {
        r[n] = r[other];
      });
    }
  }
  for (const n of ['name', 'email', only ? 'roll_no' : 'role'])
    if (!names.includes(n)) fail(400, `The first row must name the columns. "${n}" is missing.`);
  if (!rows.length) fail(400, 'There are no rows under the column names.');
  const most = b.password || b.dry_run ? 500 : 100;
  if (rows.length > most)
    fail(
      400,
      b.password || b.dry_run
        ? 'Import at most 500 people at a time.'
        : 'At most 100 people can get an email in one step. Hand them a first password, or make two files.',
    );
  const courses = await many(
    `
      select id, code, exists (select 1 from batches b where b.course_id=courses.id) as sectioned
      from courses
      where not archived and whole_course($1, id)
    `,
    [req.user.id],
  );
  const sections = await many(
    `
      select s.id, s.name, s.year, s.department_id
      from sections s
      join departments d on d.id=s.department_id
      where $1::int is null or d.id=$1::int
    `,
    [req.user.department_id],
  );
  const departments = await many('select id, code from departments where $1::int is null or id=$1::int', [
    req.user.department_id,
  ]);
  const taken = await many('select email, roll_no from users');
  const emails = new Set(taken.map((x) => x.email)),
    rolls = new Set(taken.map((x) => x.roll_no).filter(Boolean));
  const problems = [],
    people = [];
  for (const { line, ...r } of rows) {
    const bad = (m) => problems.push({ line, message: m });
    const p = UserIn.safeParse({
      ...r,
      role: r.role?.toLowerCase() || (only ? 'student' : ''),
      extra_time_pct: undefined,
      department_id: undefined,
      section_id: undefined,
    });
    if (!p.success) {
      const i = p.error.issues[0];
      bad(`${i.path[0]}: ${i.path[0] === 'role' ? 'use student, instructor or admin' : i.message}`);
      continue;
    }
    const u = p.data;
    if (only && u.role !== 'student') {
      bad('only students can be in this list');
      continue;
    }
    if ((req.user.shared || req.user.department_id) && u.role === 'admin') {
      bad('only a main admin of your college can add admins');
      continue;
    }
    const code = (r.department ?? '').trim().toUpperCase(),
      dept = code ? departments.find((d) => d.code === code)?.id : (only?.department_id ?? req.user.department_id);
    if (code && !dept) bad(`there is no department ${code}`);
    const word = (r.section ?? '').trim(),
      year = yearOf(r.year),
      fits = word
        ? sections.filter(
            (x) =>
              x.name.toLowerCase() === word.toLowerCase() && x.department_id === dept && (!year || x.year === year),
          )
        : [];
    const section = only ?? (fits.length === 1 ? fits[0] : null);
    if (r.year && !year) bad(`"${r.year}" is not a year. Write 1, 2, 3 or 4`);
    else if (only) {
      if (
        (code && dept !== only.department_id) ||
        (year && year !== only.year) ||
        (word && word.toLowerCase() !== only.name.toLowerCase())
      )
        bad(`this row is for another section. The list is for ${fullName(only)}`);
    } else if (word && !dept) bad('name the department of this section (column "department")');
    else if (word && !fits.length)
      bad(`there is no section ${word} in ${year ? `the ${yearName(year)} of ` : ''}this department`);
    else if (fits.length > 1)
      bad(`${fits[0].name} is a section of ${fits.length} years here. Add the year (column "year")`);
    if (u.role === 'student' && !u.roll_no) bad('students need a roll number (column "roll_no")');
    if (emails.has(u.email)) bad(`${u.email} is already in use`);
    emails.add(u.email);
    if (u.role === 'student' && u.roll_no && rolls.has(u.roll_no)) bad(`roll number ${u.roll_no} is already in use`);
    if (u.roll_no) rolls.add(u.roll_no);
    const codes = (r.courses ?? '')
      .split(/[;|]/)
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean);
    const found = codes.map((k) => courses.find((x) => x.code === k)?.id);
    codes.forEach((k, i) => {
      if (!found[i]) bad(`there is no course ${k}`);
      else if (courses.find((x) => x.code === k).sectioned)
        bad(
          `${k} is taught to sections, so use the column "section" for students and choose teachers on the Departments page`,
        );
    });
    people.push({
      ...u,
      department_id: dept ?? null,
      section_id: u.role === 'student' ? (section?.id ?? null) : null,
      course_ids: found.filter(Boolean),
    });
  }
  if (problems.length || b.dry_run)
    return res.json({
      added: 0,
      ready: problems.length ? 0 : people.length,
      problems: problems.slice(0, 50),
      people: problems.length
        ? []
        : people.slice(0, 5).map((p) => ({ name: p.name, email: p.email, roll_no: p.roll_no })),
    });
  const hash = b.password && (await bcrypt.hash(b.password, 10));
  const made = await tx(async (c) => {
    const out = [];
    for (const p of people) out.push(await addUser({ ...p, by: req.user.id, hash, demo: req.user.shared }, c));
    return out;
  });
  await log(
    req.user.id,
    'user.import',
    only ? `Added ${made.length} students to ${fullName(only)}` : `Added ${made.length} people from a list`,
  );
  let failed = 0;
  if (b.password) tellMade(made);
  if (!b.password)
    for (let i = 0; i < made.length; i += 5)
      failed += (await Promise.all(made.slice(i, i + 5).map((u) => invite(req, u)))).filter(Boolean).length;
  res.status(201).json({ added: made.length, ready: 0, problems: [], not_sent: failed });
});

/** Invitation again, or a password reset, depending on how this person signs in. */
closed.post('/admin/users/:id/reset', admin, async (req, res) => {
  const { password } = check(z.object({ password: Password.optional() }), req.body);
  const u = await one('select * from users where id=$1', [id(req.params.id)]);
  await reachable(req, u);
  notShared(u);
  demoLimits(req, { emails: !password });
  if (!u.active) fail(409, 'Reactivate this account first.');
  if (password) {
    if (u.id === req.user.id) fail(409, 'Change your own password under Account.');
    await one(
      `
        update users
        set password_hash=$2, must_change_password=true, firebase_uid=null, totp_on=false, totp_secret=null,
          mail_on=false, code_email=null, reset_hash=null, recovery_codes='{}', token_version=token_version+1
        where id=$1
        returning id
      `,
      [u.id, await bcrypt.hash(password, 10)],
    );
    sendAway(u);
    changedMail({ ...u, code_email: null });
  } else {
    needEmail();
    if (mailReady())
      await one(
        `
      update users set code_email=null, mail_on=false where id=$1 returning id
    `,
        [u.id],
      ); // a lost mailbox must not get the link
    const problem = await invite(req, u);
    if (problem) fail(502, problem);
    sendAway(u);
    // With our own link the old password works until a new one is chosen. With Firebase's, its link decides
    // from now on.
    if (mailReady())
      await one(
        `
          update users
          set totp_on=false, totp_secret=null, recovery_codes='{}', token_version=token_version+$2::int
          where id=$1
          returning id
        `,
        [u.id, u.id === req.user.id ? 0 : 1],
      );
    else
      // Clearing the old connection also repairs a lost Firebase account.
      await one(
        `
          update users
          set password_hash=null, must_change_password=false, firebase_uid=null, totp_on=false,
            totp_secret=null, recovery_codes='{}', token_version=token_version+$2::int
          where id=$1
          returning id
        `,
        [u.id, u.id === req.user.id ? 0 : 1],
      );
  }
  await log(req.user.id, 'password.reset', `For ${u.name}`);
  res.json({ ok: true, emailed: !password });
});

closed.patch('/admin/users/:id', admin, async (req, res) => {
  const b = check(UserIn.partial().extend({ active: z.boolean().optional() }), req.body);
  const u = await one('select * from users where id=$1', [id(req.params.id)]);
  await reachable(req, u);
  if (u.id === req.user.id && b.active === false) fail(409, 'You cannot deactivate your own account.');
  const role = b.role ?? u.role,
    email = b.email ?? u.email;
  if (role !== u.role) demoLimits(req, { role });
  if (u.shared && (b.active === false || role !== u.role || email !== u.email)) notShared(u);
  if (role !== u.role) {
    if (u.id === req.user.id) fail(409, 'You cannot change your own role.');
    b.section_id = null;
    if (await one('select 1 from attempts where student_id=$1 limit 1', [u.id]))
      fail(409, 'This person already has test results, so the role cannot change.');
    // Instructors and admins both teach, so between those two the classes stay.
    if (
      role === 'student' &&
      (await one(
        'select 1 from courses where instructor_id=$1 union all select 1 from batches where instructor_id=$1 limit 1',
        [u.id],
      ))
    )
      fail(409, 'This person still teaches. Give their classes to somebody else first.');
    await one('with gone as (delete from enrollments where student_id=$1) select 1', [u.id]);
  }
  if (role === 'student' && 'roll_no' in b && !b.roll_no) fail(400, 'Students need a roll number.');
  const moving = ['department_id', 'section_id'].some((k) => k in b && (b[k] ?? null) !== u[k]);
  if (moving && u.role === 'admin' && (req.user.department_id || u.id === req.user.id))
    fail(403, 'Only another main admin can change this.');
  if (moving && u.shared) fail(409, 'A shared demo account stays in its department.');
  // A new department without a new section means: no section yet.
  const place = moving
    ? await placeOf(req, {
        role,
        department_id: b.department_id === undefined ? u.department_id : b.department_id,
        section_id:
          b.section_id === undefined
            ? b.department_id === undefined || b.department_id === u.department_id
              ? u.section_id
              : null
            : b.section_id,
      })
    : u;
  // A main admin reaches every department, everyone else teaches in their own.
  const everywhere = role === 'admin' && !place.department_id;
  if (
    moving &&
    !everywhere &&
    place.department_id !== u.department_id &&
    (await one(
      `
        select 1
        from batches b
        join courses c on c.id=b.course_id
        where b.instructor_id=$1 and c.department_id is distinct from $2
        limit 1
      `,
      [u.id, place.department_id],
    ))
  )
    fail(409, 'This teacher still has sections in another department. Give those to somebody else first.');
  // A new address has to be confirmed again, so the old Firebase connection ends and a new invitation goes out.
  const moved = email !== u.email && !u.password_hash;
  if (moved) {
    demoLimits(req, { emails: true });
    needEmail();
  }
  await one(
    `
      update users
      set name=$2, email=$3, roll_no=$4, active=$5, role=$6, extra_time_pct=$7,
        firebase_uid = case when $8::boolean then null else firebase_uid end,
        token_version = token_version + $9::int
      where id=$1
      returning id
    `,
    [
      u.id,
      b.name ?? u.name,
      email,
      role === 'student' ? (b.roll_no ?? u.roll_no) : null,
      b.active ?? u.active,
      role,
      b.extra_time_pct ?? u.extra_time_pct,
      moved,
      b.active === false || moved ? 1 : 0,
    ],
  );
  if (moving)
    await tx(async (c) => {
      await c.query('update users set department_id=$2, section_id=$3 where id=$1', [
        u.id,
        place.department_id,
        place.section_id,
      ]);
      if (role === 'student') await syncStudents(c, [u.id]);
    });
  if (b.active === false && u.active) {
    sendAway(u);
    tellPerson(u, {
      subject: 'Your account was switched off',
      lines: [
        'An admin switched off your Marksense account. Your marks and records are kept.',
        'If this is a mistake, talk to your college admin.',
      ],
    });
  } else publish('you', { to: { user: u.id } });
  if (b.active && !u.active)
    tellPerson(u, {
      subject: 'Your account is active again',
      lines: ['You can sign in again with your old password.'],
      button: ['Sign in', '/login'],
    });
  if (email !== u.email)
    tellPerson(u, {
      subject: 'The email of your account was changed',
      lines: [
        `An admin changed your sign-in address to ${email}.`,
        'If you did not expect this, talk to your college admin.',
      ],
    });
  await log(
    req.user.id,
    'user.update',
    b.active === undefined ? `Edited ${u.name}` : `${b.active ? 'Reactivated' : 'Deactivated'} ${u.name}`,
  );
  res.json({ ok: true, problem: moved ? await invite(req, { ...u, email }) : null, invited: moved });
});

/** Fulfils a deletion request: personal data goes, marks stay but no longer point to a person. */
closed.post('/admin/users/:id/erase', admin, async (req, res) => {
  const u = await one('select * from users where id=$1', [id(req.params.id)]);
  await reachable(req, u);
  if (u.id === req.user.id) fail(409, 'You cannot erase your own account.');
  // An admin who did not ask for it is switched off, not deleted: the college must not lose a head by one click.
  if (u.role === 'admin' && !u.deletion_requested_at) fail(409, 'Admins are deactivated, not deleted.');
  if (u.shared) notShared(u);
  await tx(async (c) => {
    for (const t of [
      'practice_answers',
      'material_views',
      'study_plans',
      'enrollments',
      'material_notes',
      'question_reports',
      'attendance',
      'submissions',
      'poll_votes',
      'feedback',
      'reminders',
    ])
      await c.query(`delete from ${t} where student_id=$1`, [u.id]);
    await c.query('delete from moves where user_id=$1', [u.id]);
    await c.query('update attempts set marks_note=null where student_id=$1', [u.id]);
    await c.query("update activity set detail='' where user_id=$1", [u.id]);
    await c.query("update activity set detail='A person' where detail like '%' || $1 || '%'", [u.name]);
    await c.query('delete from attempt_events where attempt_id in (select id from attempts where student_id=$1)', [
      u.id,
    ]);
    await c.query('update attempts set device=null, review_note=null where student_id=$1', [u.id]);
    await c.query('delete from extra_attempts where student_id=$1', [u.id]);
    await c.query('delete from certificates where attempt_id in (select id from attempts where student_id=$1)', [u.id]);
    await c.query('delete from sign_ins where user_id=$1', [u.id]);
    await c.query('delete from doubts where author_id=$1', [u.id]);
    await c.query('delete from doubt_replies where author_id=$1', [u.id]);
    await c.query('update courses set instructor_id=null where instructor_id=$1', [u.id]);
    await c.query('update batches set instructor_id=null where instructor_id=$1', [u.id]);
    await c.query(
      `
        update users
        set name='Removed user', email='removed-' || id || '@invalid', code_email=null, mail_to=null,
          reset_hash=null, mail_on=false, roll_no=null, password_hash=null, firebase_uid=null, totp_on=false,
          totp_secret=null, recovery_codes='{}', active=false, deletion_requested_at=null,
          department_id=case when role='admin' then department_id end, section_id=null,
          token_version=token_version+1
        where id=$1
      `,
      [u.id],
    );
    await log(req.user.id, 'user.erase', 'A person was deleted', c);
  });
  sendAway(u);
  res.json({ ok: true });
});

const MoveIn = z.object({
  section_id: z.number().int().optional(),
  department_id: z.number().int().optional(),
  reason: text(300),
});
const placeName = async (c, { department_id, section_id }) =>
  (
    await c.query(
      `
        select concat_ws(', ', (select name from departments where id=$1), section_name($2)) as name
      `,
      [department_id, section_id],
    )
  ).rows[0].name || 'No department';
/**
 * A student goes to another section (of any year), a teacher to another department. The reason is kept with it.
 * A teacher leaves the classes of the old department behind: those places wait for somebody else.
 */
closed.post('/admin/users/:id/transfer', admin, async (req, res) => {
  const u = await one('select * from users where id=$1', [id(req.params.id)]);
  await reachable(req, u);
  const b = check(MoveIn, req.body);
  if (u.shared) fail(409, 'A shared demo account stays in its department.');
  if (u.role === 'admin') fail(409, 'Admins are moved with Edit.');
  if (u.role === 'student' && !b.section_id) fail(400, 'Choose a section.');
  if (u.role === 'instructor') {
    if (req.user.department_id) fail(403, 'Only a main admin can move a teacher to another department.');
    if (!b.department_id) fail(400, 'Choose a department.');
  }
  const place = await placeOf(req, {
    role: u.role,
    department_id: u.role === 'student' ? undefined : b.department_id,
    section_id: b.section_id,
  });
  if (place.department_id === u.department_id && place.section_id === u.section_id)
    fail(409, 'This person is already there.');
  const left = await tx(async (c) => {
    const from = await placeName(c, u),
      to = await placeName(c, place);
    let classes = 0;
    if (u.role === 'instructor')
      for (const table of ['batches', 'courses']) {
        const where =
          table === 'batches'
            ? 'instructor_id=$1 and course_id in (select id from courses where department_id is distinct from $2)'
            : 'instructor_id=$1 and department_id is distinct from $2';
        const r = await c.query(`update ${table} set instructor_id=null where ${where} returning id`, [
          u.id,
          place.department_id,
        ]);
        if (table === 'batches') classes = r.rows.length;
      }
    await c.query('update users set department_id=$2, section_id=$3 where id=$1', [
      u.id,
      place.department_id,
      place.section_id,
    ]);
    if (u.role === 'student') await syncStudents(c, [u.id]);
    await c.query('insert into moves (user_id, from_place, to_place, reason, by_id) values ($1,$2,$3,$4,$5)', [
      u.id,
      from,
      to,
      b.reason,
      req.user.id,
    ]);
    await log(req.user.id, 'user.transfer', `${u.name}: ${from} to ${to}. ${b.reason}`, c);
    return classes;
  });
  publish('you', { to: { user: u.id } });
  res.json({ ok: true, left });
});

closed.get('/admin/users/:id/moves', admin, async (req, res) => {
  const u = await one('select * from users where id=$1', [id(req.params.id)]);
  await reachable(req, u);
  res.json(
    await many(
      `
        select m.id, m.from_place, m.to_place, m.reason, m.at, a.name as by
        from moves m
        left join users a on a.id=m.by_id
        where m.user_id=$1
        order by m.id desc
      `,
      [u.id],
    ),
  );
});

const CourseIn = z.object({
  code: text(20).transform((s) => s.toUpperCase()),
  title: text(150),
  description: z.string().trim().max(2000).default(''),
  instructor_id: z.number().int().nullable().default(null),
  department_id: z.number().int().nullable().default(null),
  year: z.number().int().min(1).max(6).nullable().default(null),
});
const courseDepartment = async (req, d) => {
  if (req.user.department_id) return req.user.department_id;
  if (d && !(await one('select 1 from departments where id=$1', [d]))) fail(400, 'Choose a department.');
  return d;
};
const courseHere = async (req, cid) =>
  (await one('select * from courses where id=$1 and whole_course($2, id)', [id(cid), req.user.id])) ??
  fail(404, 'Course not found');
const mustBeInstructor = async (req, uid) => {
  if (
    uid &&
    !(await one("select 1 from users where id=$1 and role <> 'student' and active and sees_person($2, id)", [
      uid,
      req.user.id,
    ]))
  )
    fail(400, 'Choose an active instructor.');
};
closed.post('/admin/courses', admin, async (req, res) => {
  const b = check(CourseIn, req.body);
  await mustBeInstructor(req, b.instructor_id);
  const c = await one(
    `
      insert into courses (code,title,description,instructor_id,department_id,year)
      values ($1,$2,$3,$4,$5,$6)
      returning *
    `,
    [b.code, b.title, b.description, b.instructor_id, await courseDepartment(req, b.department_id), b.year],
  );
  await log(req.user.id, 'course.create', `Created ${c.code} ${c.title}`);
  res.status(201).json(c);
});
closed.patch('/admin/courses/:id', admin, async (req, res) => {
  const c = await courseHere(req, req.params.id);
  const b = check(
    z
      .object({
        code: text(20).transform((s) => s.toUpperCase()),
        title: text(150),
        description: z.string().trim().max(2000),
        instructor_id: z.number().int().nullable(),
        department_id: z.number().int().nullable(),
        year: z.number().int().min(1).max(6).nullable(),
        archived: z.boolean(),
      })
      .partial(),
    req.body,
  );
  if ('department_id' in b && b.department_id !== c.department_id) {
    if (req.user.department_id) fail(403, 'Only a main admin can move a course to another department.');
    if (await one('select 1 from batches where course_id=$1 limit 1', [c.id]))
      fail(409, 'This course is taught to sections of its department, so it cannot move.');
    await courseDepartment(req, b.department_id);
  }
  if (b.instructor_id !== undefined && b.instructor_id !== c.instructor_id)
    await mustBeInstructor(req, b.instructor_id);
  const n = { ...c, ...b };
  await one(
    `
      update courses
      set code=$2,title=$3,description=$4,instructor_id=$5,archived=$6,department_id=$7,year=$8
      where id=$1
      returning id
    `,
    [c.id, n.code, n.title, n.description, n.instructor_id, n.archived, n.department_id, n.year],
  );
  await log(
    req.user.id,
    'course.update',
    b.archived === undefined ? `Edited ${n.code}` : `${b.archived ? 'Archived' : 'Restored'} ${n.code}`,
  );
  res.json({ ok: true });
});
closed.get('/admin/courses/:id/enrollments', admin, async (req, res) => {
  const c = await courseHere(req, req.params.id);
  res.json(
    await many(
      `select u.id, u.name, u.roll_no, e.student_id is not null as enrolled
    from users u left join enrollments e on e.student_id = u.id and e.course_id = $1
    where u.role='student' and sees_person($2, u.id) and (u.active or e.student_id is not null) order by u.roll_no`,
      [c.id, req.user.id],
    ),
  );
});
closed.put('/admin/courses/:id/enrollments', admin, async (req, res) => {
  const { student_ids } = check(z.object({ student_ids: z.array(z.number().int()).max(5000) }), req.body);
  const c = await courseHere(req, req.params.id);
  if (await one('select 1 from batches where course_id=$1 limit 1', [c.id]))
    fail(409, 'This course is taught to sections. Add the students to a section, and they join by themselves.');
  await tx(async (t) => {
    await t.query(
      `
        delete from enrollments
        where course_id=$1 and not (student_id = any($2::int[])) and sees_person($3, student_id)
      `,
      [c.id, student_ids, req.user.id],
    );
    await t.query(
      `
        insert into enrollments
        select $1::int, id
        from users
        where role='student' and id = any($2::int[]) and sees_person($3, id)
        on conflict do nothing
      `,
      [c.id, student_ids, req.user.id],
    );
    await log(req.user.id, 'course.enroll', `${c.code} now has ${student_ids.length} students`, t);
  });
  res.json({ ok: true });
});
export default { open, closed };
