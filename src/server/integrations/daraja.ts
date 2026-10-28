import 'server-only';

/**
 * Small, dependency-free pieces of the Safaricom Daraja API that more than one module needs.
 * Contract (Safaricom Daraja, M-Pesa Express): OAuth token with Basic auth, then JSON posts with a bearer token.
 */
/** MPESA_BASE_URL exists so tests, or a proxy you run, can stand in for Safaricom. */
export const darajaBase = (env: string | undefined) => process.env.MPESA_BASE_URL ?? (env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke');

/** Timestamp in the form Daraja expects, YYYYMMDDHHmmss, in Nairobi time (UTC+3, no daylight saving). */
export function darajaTimestamp(now = new Date()): string {
  const d = new Date(now.getTime() + 3 * 3600e3);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export const darajaPassword = (shortcode: string, passkey: string, timestamp: string) => Buffer.from(shortcode + passkey + timestamp).toString('base64');

/**
 * Safaricom limits AccountReference to 12 alphanumeric characters. Invoice numbers like INV-2026-00019 are 14 characters with
 * hyphens, so dropping the hyphens (INV202600019, 12) keeps every character that makes the number unique.
 */
export function accountReference(invoiceNumber: string): string {
  const compact = invoiceNumber.replace(/[^A-Za-z0-9]/g, '');
  return compact.length <= 12 ? compact : compact.slice(0, 3) + compact.slice(-9);
}

/** Tokens last about an hour (3599 seconds). Reuse them instead of asking for one on every payment. */
const tokens = new Map<string, { token: string; expires: number }>();

export async function darajaToken(env: string | undefined, key: string, secret: string, fetcher: typeof fetch = fetch): Promise<string> {
  const cacheKey = `${env ?? 'sandbox'}:${key}`;
  const hit = tokens.get(cacheKey);
  if (hit && hit.expires > Date.now() + 60_000) return hit.token;
  const res = await fetcher(`${darajaBase(env)}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: 'Basic ' + Buffer.from(`${key}:${secret}`).toString('base64') }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) { tokens.delete(cacheKey); throw new Error(res.status === 400 || res.status === 401 ? 'Safaricom rejected the consumer key and secret' : `Safaricom token request failed (HTTP ${res.status})`); }
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: string | number };
  if (!j.access_token) throw new Error('Safaricom did not return an access token');
  tokens.set(cacheKey, { token: j.access_token, expires: Date.now() + (Number(j.expires_in) || 3599) * 1000 });
  return j.access_token;
}

export const forgetDarajaTokens = () => tokens.clear();
