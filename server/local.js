// Without a DATABASE_URL, keep the local database in a folder so it survives restarts.
import fs from 'node:fs';
import path from 'node:path';

if (!process.env.DATABASE_URL && process.env.FIRESTORE !== 'on' && process.env.DEMO !== 'on') {
  const dir = (process.env.PGLITE_DIR ??= '.data/pg');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  oneAtATime(`${dir}.lock`);
}

/**
 * PGlite does not notice a second program on the same folder, and two of them damage the data. So the second
 * one stops here.
 */
function oneAtATime(lock) {
  const take = () => fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });
  try {
    take();
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    const pid = Number(fs.readFileSync(lock, 'utf8'));
    if (alive(pid)) {
      console.error(
        `The local database is in use by another program (process ${pid}). Stop that one first, then try again.\nIf it is not Marksense, delete ${lock}.`,
      );
      process.exit(1);
    }
    fs.rmSync(lock);
    take(); // left behind by a program that was closed abruptly
  }
  process.on('exit', () => fs.rmSync(lock, { force: true }));
}
function alive(pid) {
  try {
    return Boolean(pid) && process.kill(pid, 0);
  } catch (e) {
    return e.code === 'EPERM';
  }
}
