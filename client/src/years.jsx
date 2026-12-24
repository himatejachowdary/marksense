/** Sections belong to a year of a department. Everything that shows or chooses a year is here. */
export const yearName = (y) => `${y}${{ 1: 'st', 2: 'nd', 3: 'rd' }[y] ?? 'th'} year`;
/** The four usual years, and a fifth or sixth when a department has sections there. */
export const yearsOf = (sections) => [...new Set([1, 2, 3, 4, ...sections.map((x) => x.year)])].sort((a, b) => a - b);
/** Options for a select, in groups such as "DS, 1st year". */
export const SectionOptions = ({ sections }) =>
  Object.entries(Object.groupBy(sections, (x) => `${x.code ? `${x.code}, ` : ''}${yearName(x.year)}`)).map(
    ([label, list]) => (
      <optgroup key={label} label={label}>
        {list.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </optgroup>
    ),
  );
