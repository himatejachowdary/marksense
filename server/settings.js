import { many, one } from './db.js';
import { useKey } from './ai.js';
import { seal, unseal } from './twostep.js';

// The AI key can be set on the System page, so nobody has to open the settings of the server for it. It is
// stored encrypted and never leaves again: the page only gets the last four characters. A key in the server's
// settings works as before.
let loaded;
export const loadSettings = () =>
  (loaded ??= one("select value from settings where id='ai_key'")
    .then((s) => {
      if (s)
        try {
          useKey(unseal(s.value));
        } catch {
          console.error(
            'The stored AI key cannot be read, because JWT_SECRET has changed. Enter it again on the System page.',
          );
        }
    })
    .catch((e) => {
      loaded = null;
      throw e;
    }));

export async function keepKey(key, userId) {
  await one(
    `
      insert into settings (id, value, hint, changed_by)
      values ('ai_key',$1,$2,$3)
      on conflict (id) do update set value=excluded.value, hint=excluded.hint, changed_by=excluded.changed_by,
        changed_at=now()
      returning id
    `,
    [seal(key), key.slice(-4), userId],
  );
  useKey(key);
}
export async function dropKey() {
  await many("delete from settings where id='ai_key'");
  useKey(null);
}
export const keyInfo = () =>
  one(
    `
      select s.hint, s.changed_at, u.name as by
      from settings s
      left join users u on u.id=s.changed_by
      where s.id='ai_key'
    `,
  );
