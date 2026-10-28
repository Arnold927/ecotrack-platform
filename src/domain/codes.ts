import { randomBytes } from 'node:crypto';

// No I, L, O, U, 0, 1: codes get read aloud and copied from paper tags.
const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export function randomCode(len: number): string {
  const b = randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHABET[b[i] % ALPHABET.length];
  return s;
}

const ymd = (d: Date) => d.toISOString().slice(2, 10).replace(/-/g, '');

export const collectionCode = (d: Date) => `COL-${ymd(d)}-${randomCode(4)}`;
export const manifestCode = (d: Date) => `MAN-${ymd(d)}-${randomCode(4)}`;
export const batchCode = (d: Date) => `BAT-${ymd(d)}-${randomCode(4)}`;
export const ticketNo = (d: Date) => `WB-${ymd(d)}-${randomCode(4)}`;
export const invoiceCode = (d: Date, n: number) => `INV-${d.getUTCFullYear()}-${String(n).padStart(5, '0')}`;
/** Printed on the QR tag. Long enough to be unguessable, short enough for a small label. */
export const tagToken = () => 'T' + randomCode(9);
/** Public verification links. */
export const verifyToken = () => randomBytes(16).toString('base64url');

/** Dated reference codes for regulator and citizen records. */
export const datedCode = (prefix: string, d: Date) => `${prefix}-${ymd(d)}-${randomCode(4)}`;
