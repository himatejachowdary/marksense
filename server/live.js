import { many, one } from './db.js';
import { sweepExpired } from './grading.js';
import { signal, signalReady } from './signal.js';
import { mailReady, sendAll, tellSeats } from './mail.js';

// Live updates over one long HTTP response per open page (server-sent events).
// A message only says "something changed, look again" plus a title. The page then asks the normal API,
// so every access rule still applies and no mark ever travels through here.
//
// The list of open pages lives in this process. That suits one server (Render, a VPS, a laptop).
// With Firebase Realtime Database set up (signal.js) the same messages go through there instead: that also works with
// several servers, and when the website and the API have different addresses.
// With neither, /api/live answers 204 and pages look again every 20 seconds.
const pages = new Set();
export const openPages = () => pages.size;
const PING = 25_000,
  LIFE = 30 * 60_000; // reconnecting every half hour repeats the sign-in check

export function openStream(req, res) {
  if (process.env.VERCEL) return res.status(204).end();
  const page = { user: req.user.id, res };
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write('retry: 3000\nevent: ready\ndata: {}\n\n');
  pages.add(page);
  const ping = setInterval(() => res.write(': still here\n\n'), PING),
    end = setTimeout(() => res.end(), LIFE);
  res.on('close', () => {
    clearInterval(ping);
    clearTimeout(end);
    pages.delete(page);
  });
}

/**
 * kind: result, test, news, material, class, work, poll, clock, paper, progress, you, college or refresh.
 * Anything with a title shows a message on the page.
 * batches: only for these sections of the course.
 * to: 'all' (students and staff of the course), 'staff', or { user: id }. Without a course it reaches everyone
 * signed in.
 * mail: also email the students it is for: { subject, lines, button }.
 * by:   the person who did it. Their pages refresh too, but without the message.
 */
export async function publish(kind, { course, batches, to = 'all', by, title, text, url, mail } = {}) {
  if (mail && mailReady())
    many(
      `
        select u.id, u.email, u.code_email, u.demo, u.shared
        from users u
        where u.role='student' and u.active and not u.mail_off and not u.demo and not u.shared
          and ($1::int is null or u.id=$1)
          and case
            when $3::int[] is null then $2::int is null or sees_course(u.id, $2)
            else exists (select 1 from unnest($3::int[]) b where sees_batch(u.id, $2, b))
          end
      `,
      [to.user ?? null, course ?? null, batches?.[0] ? batches : null],
    )
      .then((list) => sendAll(list, { optional: true, ...mail }))
      .catch((e) => console.error('email:', e.message));
  const far = signalReady();
  if (!pages.size && !far) return;
  try {
    if (far)
      return await signal(
        (
          await many(
            `
              select u.id, u.token_version
              from users u
              where u.active and ($4::int is null or u.id = $4) and (u.role <> 'student' or $2::boolean)
                and case
                  when $1::int is null then true
                  when $3::int[] is null then sees_course(u.id, $1)
                  else exists (select 1 from unnest($3::int[]) b where sees_batch(u.id, $1, b))
                end
              limit 5000
            `,
            [course ?? null, to !== 'staff', batches?.[0] ? batches : null, to.user ?? null],
          )
        ).map((u) => [u, u.id === by ? { kind: 'refresh' } : { kind, title, text, url }]),
      );
    const ids = to.user
      ? [to.user]
      : course
        ? (
            await many(
              `
                select u.id
                from users u
                where u.id = any($4::int[]) and u.active and (u.role <> 'student' or $2::boolean)
                  and case
                    when $3::int[] is null then sees_course(u.id, $1)
                    else exists (select 1 from unnest($3::int[]) b where sees_batch(u.id, $1, b))
                  end
              `,
              [course, to === 'all', batches?.[0] ? batches : null, [...new Set([...pages].map((p) => p.user))]],
            )
          ).map((x) => x.id)
        : null;
    const who = ids && new Set(ids);
    for (const p of pages)
      if (!who || who.has(p.user)) {
        p.res.write(`data: ${JSON.stringify(p.user === by ? { kind: 'refresh' } : { kind, title, text, url })}\n\n`);
      }
  } catch (e) {
    console.error('live update failed:', e.message);
  } // never let a notice break the action itself
}
const last = new Map();
/**
 * For things that happen many times a minute, such as saved answers: at most one message every two seconds per
 * test.
 */
export function progress(assessmentId, course) {
  if ((!pages.size && !signalReady()) || last.has(assessmentId)) return;
  last.set(
    assessmentId,
    setTimeout(() => {
      last.delete(assessmentId);
      publish('progress', { course, to: 'staff' });
    }, 2000).unref(),
  );
}

/**
 * Different words for each person, all at once: [{ id, title, text, url }]. "you" also renews the name, section
 * and department in the menu.
 */
async function tellEach(list) {
  if (!list.length) return;
  const by = new Map(list.map((x) => [x.id, { kind: 'you', title: x.title, text: x.text, url: x.url }]));
  for (const p of pages) if (by.has(p.user)) p.res.write(`data: ${JSON.stringify(by.get(p.user))}\n\n`);
  if (signalReady())
    await signal(
      (await many('select id, token_version from users where active and id = any($1::int[])', [[...by.keys()]])).map(
        (u) => [u, by.get(u.id)],
      ),
    );
}

/** Tells every open page of one person that this session is over: account switched off, password changed elsewhere.
 * `u` is the row from before the change, because the address of the live line changes with it. */
export function sendAway(u) {
  setTimeout(async () => {
    for (const p of pages) if (p.user === u.id) p.res.write(`data: ${JSON.stringify({ kind: 'ended' })}\n\n`);
    if (signalReady())
      await signal([[u, { kind: 'ended' }]]).catch((e) => console.error('live update failed:', e.message));
  }, 1000).unref(); // the page that asked for it first stores its new session
}

/**
 * After any change made by staff, the pages it concerns look again. Student changes that others can see do the
 * same. What an admin changes can touch anybody, also people who just lost a course, so that goes to everyone.
 */
export function afterChange(req, res, next) {
  if (req.method === 'GET') return next();
  const fine = () => res.statusCode < 400 && req.user && !/\/(ask|note|progress|practice|draft)/.test(req.path);
  const college = () => req.path.startsWith('/admin') || (req.user.role === 'admin' && req.user.seenCourse);
  // The data has changed already when the answer is written. The notes go out then, not after the copy in
  // Firestore is ready.
  const end = res.end;
  res.end = (...a) => {
    if (fine()) {
      if (college()) publish('college');
      else if (req.user.seenCourse && (req.user.role !== 'student' || /^\/doubt|\/doubts/.test(req.path)))
        publish('refresh', { course: req.user.seenCourse });
    }
    return end.apply(res, a);
  };
  res.on('finish', () => {
    if (fine() && college())
      tellSeats()
        .then(tellEach)
        .catch((e) => console.error('new classes:', e.message));
  });
  next();
}

/** Opening and closing happen by the clock, not by a click, so somebody has to watch the clock. */
export function watchClock() {
  let from = null;
  const look = async () => {
    try {
      await sweepExpired();
      const { now } = await one('select now() as now');
      if (from && (pages.size || signalReady())) {
        const rows = await many(
          `
            select id, title, course_id, released,
              (
                select array_agg(batch_id) from assessment_batches x where x.assessment_id=assessment_state.id
              ) as batches,
              opens_at > $1 and opens_at <= $2 as opened, closes_at > $1 and closes_at <= $2 as closed
            from assessment_state
            where status='published'
              and ((opens_at > $1 and opens_at <= $2) or (closes_at > $1 and closes_at <= $2))
          `,
          [from, now],
        );
        for (const a of rows) {
          if (a.opened && !a.closed)
            await publish('test', {
              course: a.course_id,
              batches: a.batches,
              title: a.title,
              text: 'is open now',
              url: '/assessments',
            });
          if (a.closed)
            await publish(a.released ? 'result' : 'refresh', {
              course: a.course_id,
              batches: a.batches,
              title: a.title,
              text: 'results are out',
              url: '/assessments',
            });
        }
      }
      from = now;
    } catch (e) {
      console.error('clock check failed:', e.message);
    }
  };
  look();
  return setInterval(look, 5000).unref();
}
