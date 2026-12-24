// Works out what somebody typed into the calculator of an exam. It reads the text itself, nothing is run as code.
export function calculate(input) {
  const s = input
      .replace(/[×x]/g, '*')
      .replace(/÷/g, '/')
      .replace(/[−–]/g, '-')
      .replace(/π/g, `(${Math.PI})`)
      .replace(/\s|,/g, ''),
    t = s.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[-+*/^()%√]/gi) ?? [];
  if (!t.length || t.join('') !== s) return null;
  let i = 0;
  const wrong = () => {
    throw new Error('not a sum');
  };
  const sum = () => {
    let x = product();
    while (t[i] === '+' || t[i] === '-') x = t[i++] === '+' ? x + product() : x - product();
    return x;
  };
  const product = () => {
    let x = signed();
    for (;;) {
      if (t[i] === '*') {
        i++;
        x *= signed();
      } else if (t[i] === '/') {
        i++;
        x /= signed();
      } else if (t[i] === '(' || t[i] === '√') x *= power();
      else return x;
    }
  };
  const signed = () => (t[i] === '-' ? (i++, -signed()) : t[i] === '+' ? (i++, signed()) : power());
  const power = () => {
    let x = atom();
    while (t[i] === '%') {
      i++;
      x /= 100;
    }
    return t[i] === '^' ? (i++, x ** signed()) : x;
  };
  const atom = () => {
    const a = t[i++];
    if (a === '(') {
      const x = sum();
      return t[i++] === ')' ? x : wrong();
    }
    if (a === '√') return Math.sqrt(atom());
    return a !== undefined && Number.isFinite(Number(a)) ? Number(a) : wrong();
  };
  try {
    const x = sum();
    return i === t.length && Number.isFinite(x) ? Number(x.toPrecision(12)) : null;
  } catch {
    return null;
  }
}
/** A number as people type it: "3.5", "-2", "1,250". Empty is null, anything else undefined. */
export function readNumber(text) {
  const s = text.trim().replace('−', '-');
  if (!s) return null;
  const plain = /^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s) ? s.replaceAll(',', '') : s;
  return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?$/i.test(plain) ? Number(plain) : undefined;
}
