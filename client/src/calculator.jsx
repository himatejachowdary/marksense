import { useState } from 'react';
import { calculate } from './calculate.js';

const KEYS = ['7', '8', '9', '÷', '(', '4', '5', '6', '×', ')', '1', '2', '3', '−', '^', '0', '.', '%', '+', '√'];
/** A calculator beside the paper, for tests whose teacher allows it. */
export function Calculator({ onClose }) {
  const [t, setT] = useState(''),
    [past, setPast] = useState([]),
    now = t && calculate(t);
  const equals = () => {
    if (now == null || now === '') return;
    setPast([[t, now], ...past].slice(0, 3));
    setT(String(now));
  };
  return (
    <section className="calc" aria-label="Calculator">
      <header>
        <b>Calculator</b>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the calculator">
          ×
        </button>
      </header>
      {past.length > 0 && (
        <ol>
          {[...past].reverse().map(([a, b], i) => (
            <li key={i}>
              <button type="button" onClick={() => setT(a)}>
                {a} = <b>{b}</b>
              </button>
            </li>
          ))}
        </ol>
      )}
      <input
        value={t}
        aria-label="Sum"
        inputMode="text"
        autoComplete="off"
        autoFocus
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === '=') {
            e.preventDefault();
            equals();
          }
        }}
      />
      <p role="status">{t ? (now == null ? '…' : `= ${now}`) : ' '}</p>
      <div>
        {KEYS.map((k) => (
          <button type="button" key={k} onClick={() => setT(t + k)}>
            {k}
          </button>
        ))}
        <button type="button" onClick={() => setT('')}>
          Clear
        </button>
        <button type="button" onClick={() => setT(t.slice(0, -1))} aria-label="Delete the last character">
          ⌫
        </button>
        <button type="button" className="eq" onClick={equals}>
          =
        </button>
      </div>
    </section>
  );
}
