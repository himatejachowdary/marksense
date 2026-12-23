import './local.js';
import app from './app.js';
import { init } from './db.js';
import { watchClock } from './live.js';

const port = process.argv[2] || process.env.PORT || 4000;
await init();
watchClock();
app.listen(port, () => console.log(`Marksense server on http://localhost:${port}`));
