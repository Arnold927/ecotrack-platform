import 'server-only';
import { headers } from 'next/headers';

/** The public address of this deployment, without a trailing slash. Links in emails, QR codes and M-Pesa callbacks start here. */
export function appUrl(): string {
  return (process.env.APP_URL ?? 'http://localhost:9002').replace(/\/+$/, '');
}

/**
 * Same as appUrl, but when APP_URL is not set it uses the address the browser used to reach the server,
 * so links in emails still work on a deployment that forgot to set it.
 */
export async function publicOrigin(): Promise<string> {
  if (process.env.APP_URL) return appUrl();
  try {
    const h = await headers();
    const host = h.get('x-forwarded-host') ?? h.get('host');
    if (host) return `${h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')}://${host}`;
  } catch { /* outside a request */ }
  return appUrl();
}
