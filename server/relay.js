import crypto from 'node:crypto';
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { aiReady, chat } from './ai.js';
import { init } from './db.js';
import { check, fail } from './http.js';
import { loadSettings } from './settings.js';

/**
 * AI for the public demo. The demo is a server of its own, which anybody may use, so it does not get the AI
 * key. It asks here, in the same form as any other AI service (AI_BASE_URL), and this server adds the key. Both
 * know RELAY_PASS, which Render makes up by itself. The limit for a day leaves enough of Google's free requests
 * for the real college.
 */
const same = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash('sha256').update(a).digest(),
    crypto.createHash('sha256').update(b).digest(),
  );
const Picture = z.object({
  type: z.literal('image_url'),
  image_url: z.object({
    url: z
      .string()
      .regex(/^data:image\/(png|jpeg|webp);base64,/)
      .max(6_000_000),
  }),
});
const Ask = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user']),
        content: z.union([
          z.string().max(200_000),
          z.array(z.union([z.object({ type: z.literal('text'), text: z.string().max(200_000) }), Picture])).max(3),
        ]),
      }),
    )
    .min(1)
    .max(4),
  response_format: z.unknown().optional(),
});

const r = Router();
r.post(
  '/relay/chat/completions',
  (req, _res, next) => {
    const pass = process.env.RELAY_PASS;
    if (!pass) fail(404, 'Not found');
    if (!same(req.get('authorization') ?? '', `Bearer ${pass}`))
      fail(401, 'Only the demo of this college may ask here.');
    next();
  },
  rateLimit({
    windowMs: 24 * 3600_000,
    limit: Number(process.env.RELAY_DAILY_LIMIT || 200),
    keyGenerator: () => 'demo',
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'The demo has used its AI requests for today.' },
  }),
  express.json({ limit: '7mb' }),
  async (req, res) => {
    const b = check(Ask, req.body);
    await init();
    await loadSettings();
    if (!aiReady()) fail(503, 'No AI key is set.');
    let got;
    try {
      got = await chat(b.messages, { json: Boolean(b.response_format), soon: 7000 });
    } catch (e) {
      console.error('relay:', e.message);
      fail(502, 'The AI service did not answer.');
    }
    res.json({ model: got.model, choices: [{ message: { role: 'assistant', content: got.text } }] });
  },
);
export default r;
