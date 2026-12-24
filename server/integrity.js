import { ANSWERED } from './answers.js';
import { many } from './db.js';

// Signs that a paper deserves a second look. Each one has an innocent explanation too,
// so Marksense only points: a person reads the paper and decides.
export const EVENTS = ['left', 'fullscreen', 'copy', 'paste', 'print'];
const time = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/**
 * attempt id -> { level: 0 nothing, 1 worth a look, 2 look closely, signs: [text] } for all handed-in papers of
 * these tests.
 */
export async function checkPapers(assessmentIds) {
  const out = new Map();
  if (!assessmentIds.length) return out;
  const papers = await many(
    `
      select t.id, t.assessment_id, t.student_id, t.focus_losses, t.pct, t.review, t.submitted_at, u.name,
        extract(epoch from t.submitted_at - t.started_at)::int as used,
        jsonb_array_length(t.layout) as questions
      from attempts t
      join users u on u.id=t.student_id
      where t.assessment_id = any($1::int[]) and t.submitted_at is not null
    `,
    [assessmentIds],
  );
  const events = await many(
    `
      select e.attempt_id, e.kind, count(*)::int as n, coalesce(sum(e.seconds),0)::int as seconds
      from attempt_events e
      join attempts t on t.id=e.attempt_id
      where t.assessment_id = any($1::int[])
      group by e.attempt_id, e.kind
    `,
    [assessmentIds],
  );
  const wrong = await many(
    `
      select an.attempt_id, an.question_id, coalesce(an.chosen::text, an.reply::text) as given
      from answers an
      join attempts t on t.id=an.attempt_id
      where t.assessment_id = any($1::int[]) and t.submitted_at is not null and ${ANSWERED('an')}
        and not an.is_correct
    `,
    [assessmentIds],
  );
  const ev = {},
    slips = {};
  for (const e of events) (ev[e.attempt_id] ??= {})[e.kind] = e;
  for (const w of wrong) (slips[w.attempt_id] ??= new Map()).set(w.question_id, w.given);

  for (const p of papers) {
    const e = ev[p.id] ?? {},
      signs = [];
    let weight = 0;
    const add = (w, text) => {
      weight += w;
      signs.push(text);
    };
    if (p.focus_losses)
      add(
        p.focus_losses >= 3 || e.left?.seconds >= 60 ? 2 : 1,
        `Left the page ${times(p.focus_losses)}${e.left?.seconds ? `, ${time(e.left.seconds)} in all` : ''}`,
      );
    if (e.device) add(2, `Opened on another device or browser (${times(e.device.n)})`);
    if (e.fullscreen) add(1, `Left full screen ${times(e.fullscreen.n)}`);
    if (e.copy || e.paste || e.print)
      add(1, `Tried to copy, paste or print ${times((e.copy?.n ?? 0) + (e.paste?.n ?? 0) + (e.print?.n ?? 0))}`);
    if (p.used < p.questions * 5 && p.pct >= 60) add(2, `${Math.round(p.pct)}% in only ${time(p.used)}`);
    out.set(p.id, { weight, signs, review: p.review, paper: p });
  }
  // The same wrong options on the same questions. Right answers are alike for everyone, so they prove nothing.
  for (let i = 0; i < papers.length; i++)
    for (let j = i + 1; j < papers.length; j++) {
      const a = papers[i],
        b = papers[j],
        x = slips[a.id],
        y = slips[b.id];
      if (a.assessment_id !== b.assessment_id || a.student_id === b.student_id || !x || !y) continue;
      let same = 0;
      for (const [q, c] of x) if (y.get(q) === c) same++;
      if (same < 4 || same < 0.8 * Math.max(x.size, y.size)) continue;
      for (const [one, other] of [
        [a, b],
        [b, a],
      ]) {
        const r = out.get(one.id);
        r.weight += 3;
        r.signs.push(`Same ${same} wrong answers as ${other.name}`);
      }
    }
  for (const r of out.values()) {
    r.level = r.weight >= 3 ? 2 : r.weight ? 1 : 0;
    delete r.weight;
  }
  return out;
}
/**
 * Papers nobody has looked at yet and that need a close look, per test, among the students this person sees: {
 * test id: { n, at } }.
 */
export async function oddPapers(assessmentIds, uid) {
  const out = {};
  const seen = new Set(
    (
      await many(
        `
          select t.id
          from attempts t
          join assessments a on a.id=t.assessment_id
          where a.id = any($1::int[]) and sees_seat($2, a.course_id, t.student_id)
        `,
        [assessmentIds, uid],
      )
    ).map((x) => x.id),
  );
  for (const r of (await checkPapers(assessmentIds)).values())
    if (r.level === 2 && !r.review && seen.has(r.paper.id)) {
      const o = (out[r.paper.assessment_id] ??= { n: 0, at: r.paper.submitted_at });
      o.n++;
      if (r.paper.submitted_at > o.at) o.at = r.paper.submitted_at;
    }
  return out;
}
export const flagged = async (ids, uid) =>
  Object.fromEntries(Object.entries(await oddPapers(ids, uid)).map(([k, x]) => [k, x.n]));
