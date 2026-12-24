import { useId, useState } from 'react';
import { LETTERS } from './api.js';
import { readNumber } from './calculate.js';

// A question asks for one option, for several options, or for a number. How each of them is shown and answered is
// written once here and used by the exam, the results, practice, and the pages of the teachers.
const list = (q) => q.options.map((o, i) => (typeof o === 'string' ? { key: i, text: o } : o));
export const rightOnes = (q) =>
  q.kind === 'number' ? [] : q.kind === 'multi' ? (q.key ?? []) : q.correct == null ? [] : [q.correct];
export const chosenOnes = (q) =>
  q.kind === 'number' ? [] : q.kind === 'multi' ? (q.reply ?? []) : q.chosen == null ? [] : [q.chosen];
export const isAnswered = (a) =>
  Boolean(a) && (a.chosen != null || (Array.isArray(a.reply) ? a.reply.length > 0 : a.reply != null));
const say = (n) => String(Number(Number(n).toFixed(6)));
export const numberText = (k) => (k ? `${say(k.value)}${Number(k.within) ? ` ± ${say(k.within)}` : ''}` : '');
export const rightText = (q) =>
  q.kind === 'number'
    ? numberText(q.key)
    : rightOnes(q)
        .map((i) => `${LETTERS[i]}. ${q.options[i]}`)
        .join('   ');

/**
 * The text of a question. `Code` between backticks and blocks between ``` keep their shape; the rest stays as
 * typed.
 */
export function Rich({ text }) {
  return (
    <span className="rich">
      {text
        .split(/(?:\n\s*)?(```[\s\S]*?```)(?:\s*\n)?|(`[^`\n]+`)/)
        .filter((p) => p !== undefined)
        .map((p, i) =>
          i % 2 === 0 ? (
            p
          ) : p.startsWith('```') ? (
            <code key={i} className="block">
              {p
                .slice(3, -3)
                .replace(/^\w*\n/, '')
                .replace(/\n$/, '')}
            </code>
          ) : (
            <code key={i}>{p.slice(1, -1)}</code>
          ),
        )}
    </span>
  );
}
/** One line of a question for lists: the same text without the marks around code. */
export const plain = (text) =>
  text
    .replace(/```\w*\n?/g, ' ')
    .replaceAll('`', '')
    .replace(/\s+/g, ' ')
    .trim();
export const Bubble = ({ q, i, on, className = '' }) => (
  <span className={`bubble ${q.kind === 'multi' ? 'box' : ''} ${on ? 'on' : ''} ${className}`}>{LETTERS[i]}</span>
);

/**
 * Where a student answers. `a` is { chosen, reply }. With `result` ({ correct, key }) the right answer is shown
 * and nothing can change.
 */
export function AnswerInput({ q, a, onChange, busy, result }) {
  if (q.kind === 'number')
    return (
      <NumberInput
        key={q.id}
        value={a?.reply ?? null}
        onChange={(reply) => onChange({ chosen: null, reply })}
        locked={busy || Boolean(result)}
      />
    );
  const multi = q.kind === 'multi',
    on = chosenOnes({ ...q, ...a }),
    right = result ? rightOnes({ ...q, ...result }) : [];
  const tap = (k) =>
    onChange(
      multi
        ? { chosen: null, reply: on.includes(k) ? on.filter((x) => x !== k) : [...on, k].sort((x, y) => x - y) }
        : { chosen: k, reply: null },
    );
  return (
    <>
      {multi && <p className="ask">Choose every option that is right.</p>}
      <div className="options" role={multi ? 'group' : 'radiogroup'} aria-label="Options">
        {list(q).map((o, i) => {
          const is = on.includes(o.key);
          return (
            <button
              key={o.key}
              type="button"
              role={multi ? 'checkbox' : 'radio'}
              aria-checked={is}
              disabled={busy || Boolean(result)}
              className={result ? (right.includes(o.key) ? 'right' : is ? 'wrong' : '') : is ? 'on' : ''}
              onClick={() => tap(o.key)}
            >
              <Bubble q={q} i={i} on={is} />
              <Rich text={o.text} />
            </button>
          );
        })}
      </div>
    </>
  );
}
function NumberInput({ value, onChange, locked }) {
  const [t, setT] = useState(value == null ? '' : say(value)),
    hint = useId(),
    bad = readNumber(t) === undefined;
  return (
    <label className="number-in">
      <span>Your answer</span>
      <input
        inputMode="decimal"
        autoComplete="off"
        value={t}
        disabled={locked}
        aria-invalid={bad}
        aria-describedby={hint}
        onChange={(e) => {
          setT(e.target.value);
          onChange(readNumber(e.target.value) ?? null);
        }}
      />
      <small id={hint} className={bad ? 'fail' : ''}>
        {bad
          ? 'This is not a number yet, so it is not saved. Write only the number, without a unit.'
          : 'Write only the number, without a unit.'}
      </small>
    </label>
  );
}

/** A question for staff, with the right answer marked. */
export function Key({ q, answers = true }) {
  if (q.kind === 'number')
    return (
      <p className="number-key">
        {answers ? (
          <>
            <span className="bubble on">=</span> <b>{numberText(q.key)}</b>
          </>
        ) : (
          <span className="muted">Students type a number.</span>
        )}
      </p>
    );
  const right = answers ? rightOnes(q) : [];
  return (
    <ol className="opts">
      {q.options.map((o, i) => (
        <li key={i} className={right.includes(i) ? 'right' : ''}>
          <Bubble q={q} i={i} on={right.includes(i)} />
          <Rich text={o} />
          {right.includes(i) && <span className="sr"> (right answer)</span>}
        </li>
      ))}
    </ol>
  );
}
