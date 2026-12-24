import crypto from 'node:crypto';
import { many, one, tx } from './db.js';
import { publish } from './live.js';
import { likeness, partsOf, runSet, runsOf, wordsOf, RUN } from './likeness.js';
import { mailReady, sendAll } from './mail.js';

// Finds written work that two or more students handed in with the same text, the same file or the same link.
// Like integrity.js it only points at something. A teacher reads both and decides.

const asked = (a) => new Set([a.body, ...a.questions.map((q) => q.text)].flatMap((x) => runsOf(wordsOf(x))));

/**
 * The same work set for several sections in one go is several rows. Their students are compared with each other
 * too.
 */
const SAME_WORK =
  '(a.course_id, a.title, a.created_at) = (select course_id, title, created_at from assignments where id=$1)';
const cleanLink = (l) =>
  (l ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/[/#?]+$/, '');
const sum = (b) => (b ? crypto.createHash('sha1').update(b).digest('hex') : null);

/**
 * Looks at one new hand-in. Earlier findings about its old version go away. Tells the teachers and the admins
 * what it found.
 */
export async function lookForCopies(submissionId) {
  const mine = await one(
    `
      select s.*, u.name, a.course_id, a.batch_id, a.title, a.body as task, a.questions
      from submissions s
      join assignments a on a.id=s.assignment_id
      join users u on u.id=s.student_id
      where s.id=$1
    `,
    [submissionId],
  );
  if (!mine) return [];
  const others = await many(
    `
      select s.*, u.name, a.batch_id
      from submissions s
      join assignments a on a.id=s.assignment_id
      join users u on u.id=s.student_id
      where ${SAME_WORK} and s.id<>$2 and s.student_id<>$3
    `,
    [mine.assignment_id, mine.id, mine.student_id],
  );
  const known = asked({ body: mine.task, questions: mine.questions }),
    runs = runSet(mine, known),
    file = sum(mine.file_data),
    link = cleanLink(mine.link),
    found = [];
  for (const o of others) {
    const pct = likeness(runs, runSet(o, known));
    if (file && file === sum(o.file_data)) found.push({ o, pct: 100, why: 'file' });
    else if (link && link === cleanLink(o.link)) found.push({ o, pct: 100, why: 'link' });
    else if (pct) found.push({ o, pct, why: 'text' });
  }
  const first = await tx(async (c) => {
    await c.query('delete from work_matches where a=$1 or b=$1', [mine.id]);
    const before = await one(
      `
        select 1
        from work_matches m
        join submissions s on s.id=m.a
        join assignments a on a.id=s.assignment_id
        where ${SAME_WORK}
        limit 1
      `,
      [mine.assignment_id],
      c,
    );
    for (const { o, pct, why } of found)
      await c.query('insert into work_matches (a, b, pct, why) values ($1,$2,$3,$4)', [
        Math.min(mine.id, o.id),
        Math.max(mine.id, o.id),
        pct,
        why,
      ]);
    return !before;
  });
  if (!found.length) return found;
  found.sort((x, y) => y.pct - x.pct);
  const top = found[0],
    more = found.length - 1;
  const text = `${mine.name} handed in the same ${top.why === 'text' ? 'answers' : top.why} as ${top.o.name}${more ? ` and ${more} more` : ''}${top.why === 'text' ? `, ${top.pct}% alike` : ''}`;
  const batches = [...new Set([mine.batch_id, ...found.map((f) => f.o.batch_id)])];
  for (const b of batches)
    publish('work', {
      course: mine.course_id,
      batches: [b],
      to: 'staff',
      title: mine.title,
      text,
      url: `/assignments/${b === mine.batch_id ? mine.assignment_id : found.find((f) => f.o.batch_id === b).o.assignment_id}`,
    });
  // One email for each piece of written work, not one for every student in it.
  if (first && mailReady())
    many(
      `
        select u.id, u.email, u.code_email, u.demo, u.shared
        from users u
        where u.active and u.role <> 'student' and not u.mail_off and not u.demo and not u.shared
          and (
            u.role='admin' and whole_course(u.id, $1)
              or exists (select 1 from unnest($2::int[]) b where teaches_in(u.id, $1, b))
          )
      `,
      [mine.course_id, batches],
    )
      .then((list) =>
        sendAll(list, {
          subject: `Same work handed in: ${mine.title}`,
          lines: [`${text}.`, 'This can have an innocent reason. Please read both before you decide.'],
          button: ['Compare them', `/assignments/${mine.assignment_id}`],
          optional: true,
        }),
      )
      .catch((e) => console.error('email:', e.message));
  return found;
}

/** The findings of one piece of written work, or of all of a person's courses. A name is always shown; the work of a
 * student from somebody else's section is not. `alias` m has one row for each pair. */
export const matchesFor = (uid, { assignment = null, open = false } = {}) =>
  many(
    `
      select m.id, m.pct, m.why, m.found_at, m.decision, m.note, m.decided_at, d.name as decided_by,
        x.assignment_id, w.title, w.course_id, c.code,
        json_build_object(
          'submission', x.id, 'student_id', u.id, 'name', u.name, 'roll_no', u.roll_no, 'section', bx.name,
            'at', x.submitted_at, 'mine', sees_seat($1, w.course_id, u.id)
        ) as a,
        json_build_object(
          'submission', y.id, 'student_id', v.id, 'name', v.name, 'roll_no', v.roll_no, 'section', bz.name,
            'at', y.submitted_at, 'mine', sees_seat($1, w.course_id, v.id)
        ) as b
      from work_matches m
      join submissions x on x.id=m.a
      join submissions y on y.id=m.b
      join users u on u.id=x.student_id
      join users v on v.id=y.student_id
      join assignments w on w.id=x.assignment_id
      join assignments z on z.id=y.assignment_id
      join courses c on c.id=w.course_id and not c.archived
      left join batches bx on bx.id=w.batch_id
      left join batches bz on bz.id=z.batch_id
      left join users d on d.id=m.decided_by
      where ($2::int is null or $2 in (w.id, z.id)) and (not $3::boolean or m.decision is null)
        and sees_course($1, w.course_id)
        and (sees_seat($1, w.course_id, u.id) or sees_seat($1, w.course_id, v.id))
      order by (m.decision is not null), m.pct desc, m.id
    `,
    [uid, assignment, open],
  );

/** Both texts, cut into pieces that say whether the other one has them too. */
export async function sideBySide(m) {
  const [x, y] = await Promise.all(
    [m.a.submission, m.b.submission].map((n) => one('select * from submissions where id=$1', [n])),
  );
  const work = await one('select body, questions from assignments where id=$1', [m.assignment_id]),
    known = asked(work);
  const sets = [runSet(x, known), runSet(y, known)];
  const cut = (text, other) => {
    const words = wordsOf(text),
      runs = runsOf(words),
      hit = new Uint8Array(words.length);
    runs.forEach((r, i) => {
      if (other.has(r)) hit.fill(1, i, i + RUN);
    });
    const out = [];
    let from = 0;
    for (let i = 0; i < words.length;) {
      if (!hit[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < words.length && hit[j + 1]) j++;
      if (words[i].at > from) out.push({ t: text.slice(from, words[i].at) });
      out.push({ t: text.slice(words[i].at, words[j].to), same: true });
      from = words[j].to;
      i = j + 1;
    }
    if (from < text.length) out.push({ t: text.slice(from) });
    return out;
  };
  const side = (who, s, other) => ({
    ...who,
    parts: who.mine ? partsOf(s).map((p) => ({ name: p.name, pieces: cut(p.text.slice(0, 40_000), other) })) : null,
    link: who.mine ? s.link : null,
    file_name: who.mine ? s.file_name : null,
    marked: s.marked_at !== null,
  });
  return { ...m, a: side(m.a, x, sets[1]), b: side(m.b, y, sets[0]) };
}
