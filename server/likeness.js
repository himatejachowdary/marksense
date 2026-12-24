// How alike two texts are. No database in here, so the sample data can use it as well.
//
// Texts are compared in runs of three words. A run that also stands in the questions does not count. The score
// is the share of the shorter text that is found in the other one, so moving paragraphs around or adding some
// does not hide a copy.
export const RUN = 3;
const SHORT = 12,
  LONG = 30; // below 12 runs two honest answers can be equal; below 30 they have to be nearly equal
const enough = (n) => (n < SHORT ? 101 : n < LONG ? 90 : 60);

export const wordsOf = (text) =>
  [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0].toLowerCase(), at: m.index, to: m.index + m[0].length }));
export const runsOf = (words) =>
  words.slice(0, Math.max(0, words.length - RUN + 1)).map((_, i) =>
    words
      .slice(i, i + RUN)
      .map((x) => x.w)
      .join(' '),
  );
/** The parts of one hand-in, in the order a teacher reads them. */
export const partsOf = (s) =>
  [
    ...(s.answers ?? []).map((text, i) => ({ name: `Question ${i + 1}`, text })),
    { name: s.answers?.length ? 'Note' : 'Answer', text: s.body },
    { name: s.file_name ? `File: ${s.file_name}` : 'File', text: s.file_text },
  ].filter((p) => p.text?.trim());
export const runSet = (s, known) =>
  new Set(
    partsOf(s)
      .flatMap((p) => runsOf(wordsOf(p.text)))
      .filter((r) => !known.has(r)),
  );

/** Two sets of runs -> how much of the shorter one is in the other, in percent. 0 when it says nothing. */
export function likeness(x, y) {
  const [few, more] = x.size <= y.size ? [x, y] : [y, x];
  let same = 0;
  for (const r of few) if (more.has(r)) same++;
  const pct = few.size ? Math.round((100 * same) / few.size) : 0;
  return pct >= enough(few.size) ? pct : 0;
}
export const compareTexts = (a, b, question = '') => {
  const known = new Set(runsOf(wordsOf(question)));
  return likeness(runSet({ body: a }, known), runSet({ body: b }, known));
};
