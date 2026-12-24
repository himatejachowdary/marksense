// Every department has four years, and every year has the same five sections. An admin can add more, rename or
// delete them.
export const SECTIONS = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Sigma'];
export const yearName = (y) => `${y}${{ 1: 'st', 2: 'nd', 3: 'rd' }[y] ?? 'th'} year`;
/**
 * Reads what a person writes in a spreadsheet: 1, 1st, I, first, "First year". Returns null when it is none of
 * them.
 */
export function yearOf(text) {
  const w = String(text ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s*years?$/, '')
      .replace(/^years?\s*/, ''),
    at = (list) => list.indexOf(w) + 1;
  return (
    at(['first', 'second', 'third', 'fourth', 'fifth', 'sixth']) ||
    at(['i', 'ii', 'iii', 'iv', 'v', 'vi']) ||
    Number(/^([1-6])(st|nd|rd|th)?$/.exec(w)?.[1]) ||
    null
  );
}
/**
 * Gives the usual sections to departments that never had them. Once for each department, so a section deleted
 * later stays away.
 */
export async function usualSections(c) {
  await c.query(
    `
      insert into sections (department_id, name, year)
      select d.id, n.name, y
      from departments d
      cross join generate_series(1, 4) y
      cross join unnest($1::text[]) with ordinality n(name, at)
      where not d.usual_sections
        and not exists (
          select 1 from sections s where s.department_id=d.id and s.year=y and lower(s.name)=lower(n.name)
        )
      order by d.id, y, n.at
    `,
    [SECTIONS],
  );
  await c.query('update departments set usual_sections=true where not usual_sections');
}
