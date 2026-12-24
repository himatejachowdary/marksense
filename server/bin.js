import { fail } from './http.js';
import { many, one, tx } from './db.js';

// Deleting a material or an announcement moves the whole row, file included, into the bin.
const TABLE = { material: ['materials', 'title'], announcement: ['announcements', 'left(body, 80)'] };

export const toBin = (kind, rowId, userId) =>
  tx(async (c) => {
    const [table, title] = TABLE[kind];
    await c.query(
      `
        insert into bin (kind, course_id, title, data, deleted_by)
        select $1, course_id, ${title}, to_jsonb(x), $3
        from ${table} x
        where id=$2
      `,
      [kind, rowId, userId],
    );
    await c.query(`delete from ${table} where id=$1`, [rowId]);
  });
export const listBin = (uid) =>
  many(
    `
      select b.id, b.kind, b.title, b.deleted_at, c.code, u.name as by
      from bin b
      join courses c on c.id=b.course_id
      left join users u on u.id=b.deleted_by
      where sees_course($1, c.id)
      order by b.id desc
      limit 300
    `,
    [uid],
  );
export const fromBin = (binId, uid) =>
  tx(async (c) => {
    const b = await one('delete from bin where id=$1 and sees_course($2, course_id) returning *', [binId, uid], c);
    if (!b) fail(404, 'This is no longer in the bin.');
    // What it pointed to may be gone by now.
    if (b.kind === 'material' && !(await one('select 1 from topics where id=$1', [b.data.topic_id], c)))
      b.data.topic_id = null;
    if (b.kind === 'announcement' && !(await one('select 1 from users where id=$1', [b.data.author_id], c)))
      b.data.author_id = null;
    const [table] = TABLE[b.kind];
    await c.query(`insert into ${table} select * from jsonb_populate_record(null::${table}, $1::jsonb)`, [
      JSON.stringify(b.data),
    ]);
    return b;
  });
