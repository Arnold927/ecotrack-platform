import { describe, it, expect } from 'vitest';
import { base32Encode, base32Decode, codeAt, checkCode, newSecret, otpauthUri, newRecoveryCodes, normaliseRecovery, stepAt } from '@/server/auth/totp';

// RFC 6238 appendix B, SHA-1, secret "12345678901234567890", 8 digits. We use 6, which is the last six of these.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const VECTORS: [number, string][] = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];

describe('one-time codes', () => {
  it('match the RFC 6238 test vectors', () => {
    for (const [sec, eight] of VECTORS) expect(codeAt(RFC_SECRET, stepAt(sec * 1000), 8)).toBe(eight);
    for (const [sec, eight] of VECTORS) expect(codeAt(RFC_SECRET, stepAt(sec * 1000))).toBe(eight.slice(-6));
  });
  it('base32 round-trips', () => {
    const s = newSecret(); expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s))).toBe(s);
    expect(base32Decode('GEZDGNBVGY3TQOJQ').toString()).toBe('1234567890');
  });
  it('accepts the current code and one step either side, nothing further', () => {
    const now = 1_700_000_000_000, cur = stepAt(now);
    expect(checkCode(RFC_SECRET, codeAt(RFC_SECRET, cur), null, now)).toBe(cur);
    expect(checkCode(RFC_SECRET, codeAt(RFC_SECRET, cur - 1), null, now)).toBe(cur - 1);
    expect(checkCode(RFC_SECRET, codeAt(RFC_SECRET, cur + 1), null, now)).toBe(cur + 1);
    expect(checkCode(RFC_SECRET, codeAt(RFC_SECRET, cur - 2), null, now)).toBeNull();
    expect(checkCode(RFC_SECRET, codeAt(RFC_SECRET, cur + 2), null, now)).toBeNull();
  });
  it('refuses a code that was already used, and one that is typed with spaces or the wrong length', () => {
    const now = 1_700_000_000_000, cur = stepAt(now);
    const c = codeAt(RFC_SECRET, cur);
    expect(checkCode(RFC_SECRET, c, cur, now)).toBeNull();
    expect(checkCode(RFC_SECRET, c, cur - 1, now)).toBe(cur);
    expect(checkCode(RFC_SECRET, `${c.slice(0, 3)} ${c.slice(3)}`, null, now)).toBe(cur);
    expect(checkCode(RFC_SECRET, c.slice(1), null, now)).toBeNull();
    expect(checkCode(RFC_SECRET, '', null, now)).toBeNull();
    expect(checkCode(RFC_SECRET, 'abcdef', null, now)).toBeNull();
  });
  it('builds a link authenticator apps understand', () => {
    const u = otpauthUri('ABCDEFGH', 'a@b.co');
    expect(u).toBe('otpauth://totp/EcoImpact%3Aa%40b.co?secret=ABCDEFGH&issuer=EcoImpact&algorithm=SHA1&digits=6&period=30');
  });
});

describe('recovery codes', () => {
  it('are ten, distinct, and typed back forgivingly', () => {
    const codes = newRecoveryCodes(); expect(codes).toHaveLength(10); expect(new Set(codes).size).toBe(10);
    for (const c of codes) { expect(c).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/); expect(normaliseRecovery(c.toLowerCase().replace('-', ' '))).toBe(c); }
    expect(normaliseRecovery('abc')).toBeNull();
  });
});
