import { createHmac, randomBytes } from 'node:crypto';

/**
 * Time-based one-time codes (RFC 6238) as used by Google Authenticator, Microsoft Authenticator, Authy, 1Password and others:
 * 6 digits, a new code every 30 seconds, HMAC-SHA1 over the secret.
 */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch); if (i < 0) throw new Error('Not a valid secret');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32Encode(randomBytes(20)); // 160 bits, the size RFC 4226 recommends

/** The code for one 30-second step. */
export function codeAt(secret: string, step: number, digits = 6): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** digits).padStart(digits, '0');
}

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

/**
 * Checks a typed code. Allows one step either side so a phone clock that is a little off still works.
 * Returns the step that matched, or null. A step at or before `lastUsed` is refused, so a code seen once cannot be used again.
 */
export function checkCode(secret: string, typed: string, lastUsed: number | null, now = Date.now()): number | null {
  const code = typed.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const cur = stepAt(now);
  let hit: number | null = null;
  for (const step of [cur - 1, cur, cur + 1]) {
    // Compare every candidate so the time taken does not show which one was close.
    if (codeAt(secret, step) === code && (lastUsed == null || step > lastUsed)) hit = step;
  }
  return hit;
}

export function otpauthUri(secret: string, account: string, issuer = 'EcoImpact'): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

/** Ten single-use backup codes for a lost phone, e.g. K7QD2-M9XPA. No look-alike letters, so they can be copied from paper. */
const RC = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const b = randomBytes(10); let s = '';
    for (let i = 0; i < 10; i++) s += RC[b[i] % RC.length];
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
/** What was typed, tidied so "k7qd2 m9xpa" matches K7QD2-M9XPA. */
export const normaliseRecovery = (s: string) => {
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : null;
};
