// npm run blank -- part of the build online. Prepares the database as a file. Starting from it takes half the
// memory of making a new one, and the free server has only 512 MB. The public demo (DEMO=on) gets the sample
// college with it, because making that takes a minute on a free server.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { BLANK, SAMPLE, SMALL, demoOn } from './db.js';
import { SCHEMA, UPGRADE } from './schema.js';
import { seedDemo } from './seed.js';

const lite = new PGlite({ startParams: [...PGlite.defaultStartParams, ...SMALL] });
await lite.waitReady;
if (demoOn()) {
  await lite.exec(SCHEMA);
  await lite.exec(UPGRADE);
  await lite.transaction((c) => seedDemo(c));
  await lite.exec('checkpoint');
}
const file = await lite.dumpDataDir('gzip');
fs.mkdirSync('.data', { recursive: true });
fs.writeFileSync(demoOn() ? SAMPLE : BLANK, Buffer.from(await file.arrayBuffer()));
await lite.close();
console.log(`${demoOn() ? 'Sample' : 'Empty'} database prepared (${Math.round(file.size / 1e5) / 10} MB).`);
