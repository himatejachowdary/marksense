import crypto from 'node:crypto';

// Two-step sign-in with any authenticator app (TOTP, RFC 6238: SHA-1, six digits, thirty seconds).
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const key = () =>
  crypto
    .createHash('sha256')
    .update(`two-step:${process.env.JWT_SECRET || 'local-development-only'}`)
    .digest();

export function newSecret() {
  return [...crypto.randomBytes(32)].map((b) => ABC[b % 32]).join('');
}
const bytes = (s) => {
  let bits = '';
  for (const ch of s) bits += ABC.indexOf(ch).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};

export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', bytes(secret)).update(msg).digest();
  const at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const stepNow = () => Math.floor(Date.now() / 30_000);
/**
 * Returns the time step the code belongs to, or null. One step either way forgives a slow clock. A step already
 * used is refused.
 */
export function matchCode(secret, code, lastStep = 0) {
  const now = stepNow();
  for (const s of [now, now - 1, now + 1])
    if (
      s > lastStep &&
      crypto.timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code.padEnd(6).slice(0, 6))) &&
      code.length === 6
    )
      return s;
  return null;
}

// The secret is stored encrypted, so a copy of the database alone is not enough to make codes.
export function seal(text) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function unseal(stored) {
  const b = Buffer.from(stored, 'base64'),
    d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export const hashCode = (c) =>
  crypto
    .createHash('sha256')
    .update(c.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .digest('hex');
export const recoveryCodes = () =>
  Array.from({ length: 8 }, () =>
    crypto
      .randomBytes(5)
      .toString('hex')
      .toUpperCase()
      .replace(/(.{5})/, '$1-'),
  );
