// npm run db:reset -- drops everything and loads fresh demo data.
import './local.js';
import fs from 'node:fs';
import { init, close } from './db.js';

if (process.env.FIRESTORE === 'on') {
  console.error('This command is for a local database. To renew the data online, see docs/DEPLOY.md.');
  process.exit(1);
}
if (process.env.DATABASE_URL) {
  if (!process.argv.includes('--yes')) {
    console.error('This erases every table in DATABASE_URL. Run again with:  npm run db:reset -- --yes');
    process.exit(1);
  }
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  await c.query('drop schema public cascade; create schema public;');
  await c.end();
} else if (process.env.PGLITE_DIR) {
  fs.rmSync(process.env.PGLITE_DIR, { recursive: true, force: true });
}
await init();
await close();
console.log('Database rebuilt with demo data.');
