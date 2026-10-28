const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

/** Same format the server issues: T plus nine characters with no look-alikes. */
export function newTagToken(): string {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return 'T' + Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
}

export const newClientRef = () => (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const tagUrl = (origin: string, token: string) => `${origin}/verify/${token}`;
