// npm run blank -- part of the build online. Prepares an empty database as a file. Starting from it takes half the memory of
// making a new one, and the free server has only 512 MB.
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { BLANK, SMALL } from './db.js';

const lite = new PGlite({ startParams: [...PGlite.defaultStartParams, ...SMALL] });
await lite.waitReady;
const file = await lite.dumpDataDir('gzip');
fs.mkdirSync('.data', { recursive: true });
fs.writeFileSync(BLANK, Buffer.from(await file.arrayBuffer()));
await lite.close();
console.log(`Empty database prepared (${Math.round(file.size / 1e5) / 10} MB).`);
