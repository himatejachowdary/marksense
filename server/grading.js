import { many, one, tx } from './db.js';

/** After any change, exactly one paper per student and test counts: the best one that was not cancelled. */
export async function recount(c, assessmentId, studentId) {
  const best = await one(
    `select id from attempts where assessment_id=$1 and student_id=$2 and not voided
    order by (submitted_at is not null) desc, pct desc nulls last, id limit 1`,
    [assessmentId, studentId],
    c,
  );
  await c.query(
    'update attempts set counts=false where assessment_id=$1 and student_id=$2 and counts and id is distinct from $3',
    [assessmentId, studentId, best?.id ?? null],
  );
  if (best) await c.query('update attempts set counts=true where id=$1 and not counts', [best.id]);
}

/**
 * Grades and closes one attempt. Safe to call twice: the row lock plus the submitted_at check mean only the
 * first caller grades it. Returns true if this call did the submission.
 */
export async function finalize(attemptId, { auto }) {
  return tx(async (c) => {
    const a = await one(
      `
        select t.id, t.student_id, t.submitted_at, t.deadline_at, s.pass_pct, s.negative_pct, s.partial,
          s.id as assessment_id
        from attempts t
        join assessments s on s.id = t.assessment_id
        where t.id = $1 for update of t
      `,
      [attemptId],
      c,
    );
    if (!a || a.submitted_at) return false;

    await c.query(
      `
        update answers an
        set is_correct = is_right(q.kind, q.correct, q.key, an.chosen, an.reply),
          marks_awarded = case
            when an.chosen is null and an.reply is null then 0
            when is_right(q.kind, q.correct, q.key, an.chosen, an.reply) then aq.marks
            when $4 and share_right(q.kind, q.key, an.reply) > 0
              then aq.marks * share_right(q.kind, q.key, an.reply)
            else -aq.marks * $2::float8 / 100
          end
        from questions q, assessment_questions aq
        where an.attempt_id = $1 and q.id = an.question_id and aq.question_id = q.id and aq.assessment_id = $3
      `,
      [a.id, a.negative_pct, a.assessment_id, a.partial],
    );

    await c.query(
      `
        with sums as (
          select greatest(
            0, coalesce((select sum(marks_awarded) from answers where attempt_id = $1), 0)
          ) as score,
            (
              select sum(aq.marks)
              from answers an
              join assessment_questions aq on aq.question_id = an.question_id and aq.assessment_id = $2
              where an.attempt_id = $1
            )::float8 as total
        )
        update attempts
        set score = sums.score, max_score = sums.total,
          pct = round((100 * sums.score / sums.total)::numeric, 1)::float8,
          passed = 100 * sums.score / sums.total >= $3::int, submitted_at = least(now(), deadline_at),
          auto_submitted = $4
        from sums
        where id = $1
      `,
      [a.id, a.assessment_id, a.pass_pct, auto],
    );
    await recount(c, a.assessment_id, a.student_id);
    return true;
  });
}

/** Submits every attempt whose time ran out while the student was away. */
export async function sweepExpired() {
  const rows = await many('select id from attempts where submitted_at is null and deadline_at <= now()');
  for (const r of rows) await finalize(r.id, { auto: true });
}
