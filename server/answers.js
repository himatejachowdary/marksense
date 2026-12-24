// What a question can ask for, in one place: one right option, several right options, or a number.
export const LETTERS = 'ABCDEF';
const say = (n) => String(Math.round(n * 1e6) / 1e6);

/** The right answer in words, for emails, spreadsheets and the AI. */
export function answerText(q) {
  if (q.kind === 'number') return say(q.key.value) + (q.key.within ? ` ± ${say(q.key.within)}` : '');
  return (q.kind === 'multi' ? q.key : [q.correct]).map((i) => q.options[i]).join('; ');
}
/** As a column of a spreadsheet: "B", "A, C" or "3.5 ± 0.1". readKey understands the same. */
export const keyText = (q) =>
  q.kind === 'number' ? answerText(q) : (q.kind === 'multi' ? q.key : [q.correct]).map((i) => LETTERS[i]).join(', ');
export function readKey(text, options) {
  const s = String(text ?? '').trim();
  if (!options.length) {
    const m = s.match(/^(-?\d+(?:\.\d+)?)(?:\s*(?:±|\+\/?-)\s*(\d+(?:\.\d+)?))?$/);
    return {
      kind: 'number',
      options,
      correct: null,
      key: m ? { value: Number(m[1]), within: Number(m[2] ?? 0) } : null,
    };
  }
  const at = [
    ...new Set(
      s
        .toUpperCase()
        .split(/\s*(?:,|;|&|\band\b|\s)\s*/i)
        .filter(Boolean),
    ),
  ].map((x) => (x.length === 1 ? LETTERS.indexOf(x) : -1));
  if (at.length < 2) return { kind: 'single', options, correct: at[0] ?? -1, key: null };
  return { kind: 'multi', options, correct: null, key: at.includes(-1) ? null : at };
}
/** What a student sent, checked against the question and put in one shape. Nothing chosen is null. */
export function readReply(q, { chosen = null, reply = null }) {
  const n = q.options.length,
    no = { chosen: null, reply: null };
  if (q.kind === 'single')
    return chosen === null
      ? no
      : Number.isInteger(chosen) && chosen >= 0 && chosen < n
        ? { chosen, reply: null }
        : undefined;
  if (reply === null || (Array.isArray(reply) && !reply.length)) return no;
  if (q.kind === 'number')
    return typeof reply === 'number' && Number.isFinite(reply) ? { chosen: null, reply } : undefined;
  return Array.isArray(reply) && reply.every((i) => Number.isInteger(i) && i >= 0 && i < n)
    ? { chosen: null, reply: [...new Set(reply)].sort((a, b) => a - b) }
    : undefined;
}
/** SQL: was anything answered? `x` is the row of answers. */
export const ANSWERED = (x) => `(${x}.chosen is not null or ${x}.reply is not null)`;
