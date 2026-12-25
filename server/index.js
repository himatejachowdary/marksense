import './local.js';
import app from './app.js';
import { close, demoOn, init } from './db.js';
import { watchClock } from './live.js';
import { storeOn } from './store.js';
import { remindDue } from './reminders.js';

const online = storeOn() || demoOn();
const port = process.argv[2] || process.env.PORT || 4000;
// Online the port opens first, because the host waits for it, and a failed start (Firestore not reachable) is
// tried again.
if (!online) await init();
app.listen(port, () => console.log(`Marksense server on http://localhost:${port}`));
for (let ok = false; online && !ok;) {
  try {
    await init();
    ok = true;
    console.log(demoOn() ? 'The sample college is ready.' : 'All data is loaded from Firestore.');
  } catch (e) {
    console.error('Not ready yet:', e.message);
    await new Promise((r) => setTimeout(r, 15_000));
  }
}
watchClock();
const remind = () => remindDue().catch((e) => console.error('reminders failed:', e.message));
setTimeout(remind, 60_000).unref();
setInterval(remind, 10 * 60_000).unref();
// The host stops the server before a new version, and when nobody has visited for a while. What is not saved
// yet is saved now.
if (storeOn())
  process.on('SIGTERM', () =>
    close()
      .catch(() => {})
      .finally(() => process.exit(0)),
  );
