import { z } from 'zod';
import { one } from './db.js';

export class HttpError extends Error {
  constructor(status, message, need) {
    super(message);
    this.status = status;
    this.need = need;
  }
}
/** `need` tells the sign-in page what to ask for next: 'consent' or 'code'. */
export const fail = (status, message, need) => {
  throw new HttpError(status, message, need);
};

/** Validates input and turns zod's report into one readable sentence. */
export function check(schema, data) {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const i = r.error.issues[0];
  fail(400, i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message);
}
export const id = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : fail(404, 'Not found');
};
export const text = (max, min = 1) => z.string().trim().min(min, 'cannot be empty').max(max);

/**
 * The single gate for course data. A main admin sees all courses, a department admin those of the department,
 * teachers what they teach, students only active courses they are enrolled in (see sees_course in schema.js).
 * Everyone else gets a 404, so the API never confirms that a course exists. `whole` is true for people who see
 * every section; `batches` are the sections this person sees.
 */
export async function courseFor(user, courseId, { write = false } = {}) {
  const c = await one(
    `
      select c.*, teachers_of($3, c.id) as instructor_name, whole_course($3, c.id) as whole,
        d.name as department,
        coalesce(
          (
            select json_agg(
              json_build_object(
                'id', b.id, 'name', b.name, 'students',
                  (select count(*)::int from enrollments n where n.batch_id=b.id)
              )
              order by b.name, b.id
            )
            from batches b
            where b.course_id = c.id and sees_batch($3, c.id, b.id)
          ),
            '[]'
        ) as batches
      from courses c
      left join departments d on d.id = c.department_id
      where c.id = $1 and sees_course($3, c.id) and ($2 <> 'student' or not c.archived)
    `,
    [id(courseId), user.role, user.id],
  );
  if (!c || (write && user.role === 'student')) fail(404, 'Course not found');
  user.seenCourse = c.id; // tells live.js whose pages to refresh after a change
  if (write && c.archived) fail(409, 'This course is archived. Ask an admin to restore it before making changes.');
  return c;
}

/** Is this student sitting a test of this course right now? Then nobody and nothing in the app answers questions. */
export const sitting = async (user, courseId) =>
  user.role === 'student' &&
  Boolean(
    await one(
      `
        select 1
        from attempts t
        join assessments a on a.id=t.assessment_id
        where t.student_id=$1 and a.course_id=$2 and t.submitted_at is null and t.deadline_at > now()
      `,
      [user.id, courseId],
    ),
  );

export const BatchIds = z.array(z.number().int()).max(50).default([]);
/**
 * The sections something new is for. Teachers can choose only sections they teach, and must choose one. [null]
 * means everyone in the course, which needs a view of the whole course.
 */
export function targets(course, batchIds) {
  const ids = [...new Set(batchIds)],
    own = new Set(course.batches.map((b) => b.id));
  if (ids.some((b) => !own.has(b))) fail(400, 'Choose a section that you teach in this course.');
  if (ids.length) return ids;
  if (!course.whole && course.batches.length) {
    if (course.batches.length === 1) return [course.batches[0].id];
    fail(400, 'Choose at least one section.');
  }
  return [null];
}
