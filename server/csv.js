/** Reads CSV or text pasted from a spreadsheet (tabs). Handles quotes, commas and line breaks inside quotes. */
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const sep = src.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  const rows = [[]];
  let cell = '',
    quoted = false;
  const endCell = () => {
    rows.at(-1).push(cell.trim().replace(/^'(?=[=+\-@])/, ''));
    cell = '';
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (ch === sep) endCell();
    else if (ch === '\n') {
      endCell();
      rows.push([]);
    } else if (ch !== '\r') cell += ch;
  }
  endCell();
  return rows.filter((r) => r.some(Boolean));
}
/** First row holds the column names. Returns one object per row, with its line number for error messages. */
export function parseTable(text) {
  const [head = [], ...rows] = parseCsv(text);
  const names = head.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return {
    names,
    rows: rows.map((r, i) => ({ line: i + 2, ...Object.fromEntries(names.map((n, k) => [n, r[k] ?? ''])) })),
  };
}
/** Spreadsheets run cells that start with = + - @ as formulas, so those get a leading apostrophe. */
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
export const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
