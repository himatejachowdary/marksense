import './local.js';
import app from './app.js';
import { close, init } from './db.js';
import { watchClock } from './live.js';
import { storeOn } from './store.js';

const port = process.argv[2] || process.env.PORT || 4000;
// Online the port opens first, because the host waits for it, and a failed start (Firestore not reachable) is tried again.
if (!storeOn()) await init();
app.listen(port, () => console.log(`Marksense server on http://localhost:${port}`));
for (let ok = false; storeOn() && !ok;) {
  try { await init(); ok = true; console.log('All data is loaded from Firestore.'); }
  catch (e) { console.error('Not ready yet:', e.message); await new Promise((r) => setTimeout(r, 15_000)); }
}
watchClock();
// The host stops the server before a new version, and when nobody has visited for a while. What is not saved yet is saved now.
if (storeOn()) process.on('SIGTERM', () => close().catch(() => {}).finally(() => process.exit(0)));
