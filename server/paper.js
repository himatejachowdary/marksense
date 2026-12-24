/**
 * Reads a question paper as teachers type it in Word:
 *
 *   1. Which key identifies a row?
 *   A) Primary key   B) Foreign key   C) Index   D) View
 *   Answer: A
 *   Explanation: ...
 *
 * Options may share a line or have their own, the right one may be marked with * instead of an answer line, and the
 * answers may stand together at the end ("Answers: 1-B, 2-C"). "Topic:" and "Level:" hold until the next one.
 */
const START = /^(?:q(?:uestion)?\s*\.?\s*)?(\d{1,3})\s*[.):](?:\s+|(?=\D))(\S.*)$/i;
const BARE = /^q(?:uestion)?\s*[.):]\s*(\S.*)$/i;
const OPTION = /^(\*\s*)?[([]?([a-f])[)\].:]\s*(\S.*)$/i;
const ANSWER =
  /^(?:the\s+)?(?:correct\s+)?(?:ans(?:wer)?|option|key|correct)(?:\s+is\s+|\s*[:.=\-–]+\s*|\s+(?=[([]?[a-d][)\].]?$))[([]?([a-f])(?:[)\].,:\s–-].*)?$/i;
const SEVERAL =
  // Answers: A, C
  /^(?:correct\s+)?(?:ans(?:wer)?s?|options?|key)\s*[:=\-–]\s*([([]?[a-f][)\]]?(?:\s*(?:,|&|and)\s*[([]?[a-f][)\]]?)+)\s*\.?$/i;
// no options: Answer: 3.5 ± 0.1
const NUMBER = /^(?:correct\s+)?ans(?:wer)?\s*[:=]\s*(-?\d+(?:\.\d+)?(?:\s*(?:±|\+\/?-)\s*\d+(?:\.\d+)?)?)\s*$/i;
const KEY = /^ans(?:wer)?s?(?:\s+key)?\s*[:\-–]?\s*((?:\d{1,3}\s*[-–.):]?\s*[([]?[a-d][)\]]?[\s,;]*)+)$/i;
const WHY = /^(?:explanation|explain|reason|solution|why)\s*[:.\-–]\s*(.*)$/i;
const TOPIC = /^(?:topic|unit|chapter)\s*[:\-–]\s*(\S.*)$/i;
const LEVEL = /^(?:level|difficulty)\s*[:\-–]\s*(easy|medium|hard)\s*$/i;

/** "A) one  B) two  C) three  D) four" in one line. Anything else comes back as it was. */
function options(line) {
  const cuts = [];
  let from = 0;
  for (const letter of 'abcdef') {
    const m = new RegExp(`(^|\\s)(\\*\\s*)?[(\\[]?${letter}[)\\].:]\\s*(?=\\S)`, 'i').exec(line.slice(from));
    if (!m) break;
    cuts.push(from + m.index + m[1].length);
    from += m.index + m[0].length;
  }
  return cuts.length > 1 && cuts[0] === 0 ? cuts.map((c, i) => line.slice(c, cuts[i + 1]).trim()) : [line];
}

export function parsePaper(text) {
  const out = [],
    byNumber = new Map();
  let q = null,
    topic = '',
    level = '',
    part = null,
    gap = false,
    code = false;
  const begin = (line, n, words) => {
    q = { line, n, text: words, options: [], answer: '', explanation: '', topic, difficulty: level };
    out.push(q);
    if (n) byNumber.set(n, q);
    part = 'text';
  };
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/),
    lastTicks = lines.findLastIndex((l) => l.includes('```'));
  lines.forEach((raw, i) => {
    if (code) {
      q.text += `\n${raw.slice(0, 2000).trimEnd()}`;
      if (raw.includes('```')) code = false;
      return;
    } // inside ``` the spaces matter
    // Long gaps and endless lines are cut short: the patterns above would need minutes for them.
    const row = raw
      .slice(0, 20_000)
      .replace(/[\u00a0\t]+/g, ' ')
      .replace(/\s{9,}/g, ' '.repeat(8))
      .trim();
    if (!row) {
      gap = true;
      return;
    }
    const fresh = gap;
    gap = false;
    const m = (re) => row.match(re);
    let x;
    if ((x = m(KEY))) {
      for (const [, n, l] of x[1].matchAll(/(\d{1,3})\s*[-–.):]?\s*[([]?([a-d])/gi)) {
        const hit = byNumber.get(Number(n));
        if (hit) hit.answer = l;
      }
      part = null;
      return;
    }
    if ((x = m(LEVEL))) {
      level = x[1].toLowerCase();
      if (q && !(fresh && (q.options.length || q.answer))) q.difficulty = level;
      gap = true;
      return;
    }
    if ((x = m(TOPIC)) && (!q || q.options.length || q.answer)) {
      topic = x[1].trim();
      if (q && !fresh) q.topic = topic;
      gap = true;
      return;
    }
    if (q?.options.length && (x = m(SEVERAL))) {
      q.answer = x[1].replace(/[()[\]]/g, '');
      part = null;
      return;
    }
    if (q?.options.length && (x = m(ANSWER))) {
      q.answer = x[1];
      part = null;
      return;
    }
    if (q && !q.options.length && (x = m(NUMBER))) {
      q.answer = x[1];
      part = null;
      return;
    }
    if (q && (q.options.length || q.answer) && (x = m(WHY))) {
      q.explanation = x[1].trim();
      part = 'explanation';
      return;
    }
    if (q && !(q.answer && !q.options.length) && q.options.length < 6 && OPTION.test(row)) {
      for (const piece of options(row)) {
        const [, star, letter, words] = piece.match(OPTION) ?? [];
        if (!words || 'abcdef'.indexOf(letter.toLowerCase()) !== q.options.length) {
          if (q.options.length) q.options[q.options.length - 1] += ` ${piece}`;
          else q.text += `\n${piece}`;
          continue;
        }
        const mark = /\s*(?:\*|✓|✔|\((?:correct|right|ans(?:wer)?)\))\s*$/i;
        if (star || mark.test(words)) q.answer += `${q.answer && ', '}${letter}`;
        q.options.push(words.replace(mark, '').trim());
      }
      part = 'option';
      return;
    }
    code = i < lastTicks && row.split('```').length % 2 === 0 && (!q || part === 'text' || START.test(row));
    if ((x = m(START)) && (!q || q.options.length || q.answer || Number(x[1]) === q.n + 1))
      return begin(i + 1, Number(x[1]), x[2].trim());
    if ((x = m(BARE)) && (!q || q.options.length || q.answer)) return begin(i + 1, 0, x[1].trim());
    if (!q || (fresh && (q.options.length >= 2 || q.answer))) return begin(i + 1, 0, row);
    if (part === 'option') q.options[q.options.length - 1] += ` ${row}`;
    else if (part === 'explanation') q.explanation += ` ${row}`;
    else if (part === 'text') q.text += `\n${row}`;
  });
  return out;
}
