import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { demoOn, init, one } from './db.js';
import { WEB, requireUser, ticketFor } from './auth.js';
import { check, fail } from './http.js';
import { lineFor } from './signal.js';
import * as store from './store.js';
import { z } from 'zod';
import { aiReady, aiLabel, wakeAi } from './ai.js';
import relay from './relay.js';
import { loadSettings } from './settings.js';
import accounts from './routes/accounts.js';
import courses from './routes/courses.js';
import questions from './routes/questions.js';
import assessments from './routes/assessments.js';
import student from './routes/student.js';
import reports from './routes/reports.js';
import me from './routes/me.js';
import teach from './routes/teach.js';
import classroom from './routes/classroom.js';
import college from './routes/college.js';
import campus from './routes/campus.js';
import insights from './routes/insights.js';
import { afterChange, openStream } from './live.js';
import community, { open as publicRoutes } from './routes/community.js';

const app = express();
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:'],
        'script-src': ["'self'", 'https://www.google.com/recaptcha/', 'https://www.gstatic.com/recaptcha/'],
        'frame-src': ['https://www.google.com/recaptcha/'],
        'connect-src': [
          "'self'",
          'https://www.google.com/recaptcha/',
          'https://*.firebasedatabase.app',
          'https://*.firebaseio.com',
        ],
        'upgrade-insecure-requests': null,
      },
    },
  }),
);
// The session cookie is not sent along by other sites (SameSite). This refuses their requests a second time.
app.use('/api', (req, res, next) => {
  if (!WEB || req.get('origin') !== WEB) return next();
  res.set({ 'Access-Control-Allow-Origin': WEB, Vary: 'Origin', 'Access-Control-Expose-Headers': 'X-Session' });
  if (req.method !== 'OPTIONS') return next();
  res
    .set({
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
      'Access-Control-Allow-Headers': 'authorization, content-type, x-device',
      'Access-Control-Max-Age': '7200',
    })
    .status(204)
    .end();
});
app.use('/api', (req, _res, next) => {
  if (
    !['GET', 'HEAD'].includes(req.method) &&
    req.get('sec-fetch-site') === 'cross-site' &&
    !(WEB && req.get('origin') === WEB)
  )
    fail(403, 'This request came from another site.');
  next();
});
app.use('/api', relay); // before the limit below, because a photo of a question paper may come along
app.use(express.json({ limit: '400kb' }));
app.use(cookieParser());

app.use('/api', async (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  await init();
  await loadSettings();
  next();
});
if (store.storeOn())
  app.use('/api', (req, res, next) => {
    if (store.state().stale)
      return res.status(503).json({ error: 'The server was just updated. Please try again in a few seconds.' });
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    // The answer waits until Firestore has the change. If Firestore is slow, it is saved a moment later.
    const end = res.end;
    res.end = (...a) => {
      Promise.race([store.save(), new Promise((r) => setTimeout(r, 6000))]).finally(() => end.apply(res, a));
      return res;
    };
    next();
  });
app.get('/api/health', async (_req, res) => {
  wakeAi();
  await one('select 1');
  if (store.state().stale) fail(503, 'Another server has taken over.');
  res.json({
    ok: true,
    data: demoOn() ? 'sample' : store.storeOn() ? 'firestore' : 'postgresql',
    ...(store.state().error && { not_saved: true }),
    ...(process.env.RENDER_GIT_COMMIT && { version: process.env.RENDER_GIT_COMMIT.slice(0, 7) }),
    ai: aiReady() ? aiLabel() : 'not configured',
  });
});
app.use('/api', accounts.open);
app.use('/api', publicRoutes);
app.use('/api', requireUser);
// Far more than a person can click, so that one account cannot keep the server busy for everybody. Visitors of
// the demo share accounts.
const perPerson = (limit, skip) =>
  rateLimit({
    windowMs: 60_000,
    limit,
    skip,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'That was very fast. Wait a minute and try again.' },
    keyGenerator: (req) => (req.user.shared ? `${req.user.id} ${ipKeyGenerator(req.ip)}` : String(req.user.id)),
  });
app.use(
  '/api',
  perPerson(900, () => false),
  perPerson(240, (req) => ['GET', 'HEAD'].includes(req.method)),
);
// Visitors of the demo share its accounts, and all of them share the free requests of the AI. So each visitor
// gets some.
const visitor = rateLimit({
  windowMs: 24 * 3600_000,
  limit: 40,
  skip: (req) => !req.user.shared,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'The demo allows 40 AI requests a day for each visitor. Try again tomorrow.' },
});
app.use('/api', (req, res, next) =>
  req.method === 'POST' &&
  /^\/(courses\/\d+\/(questions\/generate|ai\/\w+|assignments\/draft)|assessments\/\d+\/ai\/notes|materials\/\d+\/ask|topics\/\d+\/plan)\/?$/i.test(
    req.path,
  )
    ? visitor(req, res, next)
    : next(),
);
app.get('/api/live/line', (req, res) => res.json({ url: lineFor(req.user), now: Date.now() }));
app.get('/api/live', openStream);
app.post('/api/ticket', (req, res) => {
  const { path: to } = check(z.object({ path: z.string().startsWith('/api/').max(600) }), req.body);
  res.json({ ticket: ticketFor(req.user, to) });
});
app.use('/api', afterChange);
for (const r of [
  accounts.closed,
  courses,
  questions,
  assessments,
  student,
  reports,
  me,
  teach,
  community,
  classroom,
  insights,
  college,
  campus,
])
  app.use('/api', r);
app.use('/api', () => fail(404, 'Not found'));

// One server can serve the built React app too (Render, Railway, a VPS). Vercel serves it from its CDN.
const dist = path.resolve('client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*any}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  let { status, message } = err;
  if (err.code === '23505') {
    status = 409;
    message = 'That already exists. Use a different value.';
  }
  if (err.code === 'P0001') {
    status = 409;
    message = 'Only approved exam questions from this course can be used.';
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'Files can be at most 4 MB.';
  }
  if (err.name === 'MulterError' && !status) {
    status = 400;
    message = 'This upload is too large or not complete.';
  }
  if (typeof status === 'string') {
    status = 503;
    message = 'The data cannot be reached right now. Please try again in a minute.';
  } // Firestore names its errors, such as PERMISSION_DENIED
  if (!status || status >= 500) console.error(err);
  res
    .status(status || 500)
    .json({ error: status ? message : 'Something went wrong on our side. Please try again.', need: err.need });
});
export default app;
