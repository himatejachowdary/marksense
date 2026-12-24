import { useState } from 'react';
import { plural } from './api.js';

/**
 * For whom something is: one tap takes a whole section with all of its students. Shows nothing when there is no
 * choice. The chosen ids go to the server as batch_ids; none means the whole course.
 */
export function useSections(course, start) {
  const list = course?.batches ?? [];
  const [ids, setIds] = useState(() => start ?? (list.length === 1 ? [list[0].id] : []));
  const students = list.filter((b) => ids.includes(b.id)).reduce((n, b) => n + b.students, 0);
  return { list, ids, setIds, students, ready: !list.length || ids.length > 0 };
}
export function SectionPicker({ s, label = 'For which section' }) {
  if (!s.list.length) return null;
  const all = s.ids.length === s.list.length;
  const toggle = (id) => s.setIds(s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id]);
  return (
    <fieldset className="for-sections">
      <legend>{label}</legend>
      <div>
        {s.list.map((b) => (
          <label key={b.id} className={s.ids.includes(b.id) ? 'on' : ''}>
            <input type="checkbox" checked={s.ids.includes(b.id)} onChange={() => toggle(b.id)} />
            <span>
              <b>{b.name}</b>
              <small>{plural(b.students, 'student')}</small>
            </span>
          </label>
        ))}
      </div>
      <p className="hint">
        {s.ids.length
          ? `${plural(s.students, 'student')} in ${plural(s.ids.length, 'section')}. `
          : 'Tap a section to take all of its students. '}
        {s.list.length > 1 && (
          <button type="button" className="link-btn" onClick={() => s.setIds(all ? [] : s.list.map((b) => b.id))}>
            {all ? 'Clear' : 'Take all sections'}
          </button>
        )}
      </p>
    </fieldset>
  );
}
/** Looks at one section at a time, or at all of them. */
export const SectionSwitch = ({ list, value, onChange }) => (
  <div className="seg" role="group" aria-label="Section">
    {[['', 'All'], ...list.map((b) => [String(b.id), b.name])].map(([k, l]) => (
      <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>
        {l}
      </button>
    ))}
  </div>
);
