import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

/** Genera un token aleatorio seguro (para invitaciones). */
export function generateToken() {
  return randomBytes(32).toString('base64url');
}

/** Hash SHA-256 hex (para guardar tokens hasheados en BD). */
export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

/** Comparación en tiempo constante. */
export function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
