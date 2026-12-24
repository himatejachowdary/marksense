import { many, one } from './db.js';
import { WEB } from './auth.js';

// All emails except Firebase's own. They go out through Brevo's web API: free hosts such as Render block the
// usual mail ports. Without BREVO_API_KEY and MAIL_FROM nothing here is sent, and invitations and password
// links come from Firebase (firebase.js).
export const mailReady = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);
const api = () =>
  (process.env.NODE_ENV !== 'production' && process.env.BREVO_TEST_URL) || 'https://api.brevo.com/v3/smtp/email';
/** Links in emails never use the address of the request: whoever asks for a reset could put any address there. */
export const site = () =>
  WEB ??
  process.env.RENDER_EXTERNAL_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : 'http://localhost:5173');

/**
 * Where this person's email goes. Fictional people have no mailbox. The admin from the settings may have an
 * invented address, so that mail goes to the sender's own.
 */
export function mailbox(u) {
  if (u.demo || u.shared) return null;
  if (u.code_email) return u.code_email;
  if (u.email === process.env.ADMIN_EMAIL?.trim().toLowerCase()) return process.env.MAIL_FROM || null;
  return /(\.(test|example|invalid|localhost)|@invalid)$/i.test(u.email) ? null : u.email;
}
const safe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** One plain layout for every email. lines: paragraphs. big: a code. button: [label, path]. */
function layout({ title, lines, big, button, optional }) {
  const url = button && site() + button[1],
    foot = optional
      ? `You get this because you are in this course. Turn course emails off under Account: ${site()}/account`
      : 'This is about the security of your account, so it is always sent.';
  return {
    textContent: [
      title,
      ...(big ? [big] : []),
      ...lines,
      ...(url ? [`${button[0]}: ${url}`] : []),
      `Marksense\n${foot}`,
    ].join('\n\n'),
    htmlContent: `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef7ee;font-family:Arial,Helvetica,sans-serif;color:#10240f"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#ffffff;border:1px solid #cfe3cf;border-radius:10px"><tr><td style="padding:18px 28px;border-bottom:1px solid #dfeadf;font-size:16px;font-weight:bold;color:#032304">Marksense</td></tr><tr><td style="padding:26px 28px"><h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:#032304">${safe(title)}</h1>${big ? `<p style="margin:0 0 16px;font-family:Consolas,Menlo,monospace;font-size:32px;letter-spacing:6px;color:#032304">${safe(big)}</p>` : ''}${lines.map((l) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${safe(l).replace(/\n/g, '<br>')}</p>`).join('')}${url ? `<p style="margin:20px 0 6px"><a href="${safe(url)}" style="display:inline-block;background:#032304;color:#b9ffbd;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 20px;border-radius:7px">${safe(button[0])}</a></p>` : ''}</td></tr><tr><td style="padding:14px 28px;border-top:1px solid #dfeadf;font-size:12px;line-height:1.5;color:#52645a">${safe(foot)}</td></tr></table></td></tr></table></body></html>`,
  };
}
async function brevo(body) {
  const res = await fetch(api(), {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'Marksense', email: process.env.MAIL_FROM }, ...body }),
  });
  if (!res.ok) {
    const why = await res.json().catch(() => ({}));
    throw new Error(`Brevo answered ${res.status} ${why.code ?? ''} ${String(why.message ?? '').slice(0, 160)}`);
  }
}
/** One email, for example a code. Throws when it could not be handed over. */
export const sendMail = ({ to, subject, ...letter }) =>
  brevo({ to: [{ email: to }], subject, ...layout({ title: subject, ...letter }) });
/**
 * The same letter to many people. Nobody sees the other addresses. A failure is logged and never stops what
 * caused it.
 */
export async function sendAll(people, { subject, ...letter }) {
  const to = [...new Set(people.map(mailbox).filter(Boolean))];
  if (!to.length || !mailReady()) return;
  try {
    for (let i = 0; i < to.length; i += 500)
      await brevo({
        subject,
        ...layout({ title: subject, ...letter }),
        messageVersions: to.slice(i, i + 500).map((email) => ({ to: [{ email }] })),
      });
  } catch (e) {
    console.error('email:', e.message);
  }
}
/** News about the account itself: always sent, whatever the person chose for course emails. */
export const tellPerson = (u, letter) => sendAll([u], letter);

/**
 * After an admin changed something: who is new in a course, and which instructor has a new class? Each is told
 * once.
 */
export async function tellSeats() {
  const seats = await many(`
      with fresh as (
        update enrollments set told=true where not told returning course_id, student_id, batch_id
      )
      select u.id, u.email, u.code_email, u.demo, u.shared,
        not u.demo and not u.shared and not u.mail_off
          and coalesce(u.invited_at < now() - interval '2 minutes', true) as mail,
        json_agg(
          c.title || ' (' || c.code || ')' || coalesce(', section ' || b.name, '') || coalesce(
            ', with ' || teachers_of(u.id, c.id), ''
          )
          order by c.title
        ) as classes
      from fresh f
      join users u on u.id=f.student_id
      join courses c on c.id=f.course_id
      left join batches b on b.id=f.batch_id
      where u.active
      group by u.id
    `);
  const desks = await many(`
      with a as (
        update batches
        set told_to=instructor_id
        where instructor_id is distinct from told_to
        returning course_id, instructor_id, name
      ),
        b as (
          update courses
          set told_to=instructor_id
          where instructor_id is distinct from told_to
          returning id, instructor_id
        ),
        fresh as (
          select course_id, instructor_id, name from a union all select id, instructor_id, null from b
        )
      select u.id, u.email, u.code_email, u.demo, u.shared,
        not u.demo and not u.shared and not u.mail_off
          and coalesce(u.invited_at < now() - interval '2 minutes', true) as mail,
        json_agg(
          c.title || ' (' || c.code || ')' || coalesce(', section ' || f.name, '') order by c.title
        ) as classes
      from fresh f
      join users u on u.id=f.instructor_id
      join courses c on c.id=f.course_id
      where u.active
      group by u.id
    `);
  const notes = [];
  for (const [list, text] of [
    [seats, 'You were added to'],
    [desks, 'You now teach'],
  ])
    for (const u of list) {
      const n = u.classes.length;
      notes.push({
        id: u.id,
        title: n === 1 ? u.classes[0].split(' (')[0] : `${n} courses`,
        text: text === 'You now teach' ? 'you teach this now' : 'you were added',
        url: '/courses',
      });
      if (u.mail)
        sendAll([u], {
          subject: n === 1 ? `${text} ${u.classes[0].split(' (')[0]}` : `${text} ${n} classes`,
          lines: [u.classes.join('\n'), 'Materials, classes and tests are waiting on your start page.'],
          button: ['Open Marksense', '/courses'],
          optional: true,
        });
    }
  return notes;
}
export const classesOf = async (uid) =>
  (
    await many(
      `
        select c.title || ' (' || c.code || ')' || coalesce(', section ' || b.name, '') as t
        from enrollments e
        join courses c on c.id=e.course_id
        left join batches b on b.id=e.batch_id
        where e.student_id=$1
        union all select c.title || ' (' || c.code || ')'
        from courses c
        where c.instructor_id=$1
      `,
      [uid],
    )
  ).map((x) => x.t);
/** Is this a device the person has not used before? Then they hear about it, because it may be somebody else. */
export async function newDevice(u, device) {
  const x = await one(
    `
      select count(*)::int as before, count(*) filter (where device=$2)::int as same
      from sign_ins
      where user_id=$1 and ok
    `,
    [u.id, device],
  );
  if (x.before && !x.same)
    await tellPerson(u, {
      subject: 'New sign-in to your account',
      lines: [
        `Somebody signed in from ${device}, a device you had not used before.`,
        'Was it you? Then there is nothing to do. If not, change your password now. That signs out every other device.',
      ],
      button: ['Check my account', '/account'],
    });
}
