import { ZodError } from 'zod';
import { ingestPositions, MAX_BATCH } from '@/server/fleet/tracking';
import { UserError } from '@/server/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 256 * 1024;

/**
 * Vehicle trackers report here.
 *   POST /api/fleet/device   x-api-key: <tracker key>
 *   { "device": "T-1001", "at": "2026-10-27T08:15:30+03:00", "lat": -1.2864, "lon": 36.8219, "speedKmh": 42, "heading": 90, "ignition": true }
 * or up to 500 fixes at once, for a tracker that stored them while it had no signal:
 *   { "device": "T-1001", "positions": [ { "at": "...", "lat": ..., "lon": ... }, ... ] }
 * `at` is an ISO time, or seconds or milliseconds since 1970; left out it means now. Fixes already received are ignored, not doubled.
 */
export async function POST(req: Request) {
  const key = req.headers.get('x-api-key');
  if (!key) return Response.json({ error: 'Missing x-api-key header.' }, { status: 401 });
  const text = await req.text().catch(() => '');
  if (text.length > MAX_BYTES) return Response.json({ error: `Too much data in one request. Send at most ${MAX_BATCH} positions.` }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return Response.json({ error: 'Send JSON.' }, { status: 400 }); }
  try {
    return Response.json({ ok: true, ...(await ingestPositions(key, body)) });
  } catch (e) {
    if (e instanceof ZodError) return Response.json({ error: 'Invalid position.', issues: e.issues.slice(0, 10).map((i) => `${i.path.join('.') || 'body'}: ${i.message}`) }, { status: 400 });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.message.startsWith('Unknown') ? 401 : 400 });
    console.error('[tracker]', e);
    return Response.json({ error: 'Server error.' }, { status: 500 });
  }
}
