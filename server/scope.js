import { fail } from './http.js';
import { one } from './db.js';

/**
 * Report filters name a whole course ("12") or one section of it ("b34"). Turns that into a course and a batch,
 * 0 for all sections.
 */
export async function picked(f) {
  if (!f.course.startsWith('b')) return { ...f, batch: 0 };
  const b =
    (await one('select id, course_id from batches where id::text=$1', [f.course.slice(1)])) ??
    fail(404, 'Section not found');
  return { ...f, course: String(b.course_id), batch: b.id };
}
/** The department an admin page is about. A department admin always gets their own; a main admin chooses, 0 for all. */
export const departmentOf = (req) => req.user.department_id ?? (Number(req.query.department) || 0);
