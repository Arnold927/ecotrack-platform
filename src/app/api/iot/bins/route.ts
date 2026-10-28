import { ingestReading } from '@/server/fleet/bins';
import { UserError } from '@/server/errors';
import { ZodError } from 'zod';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Smart-bin sensors report here.
 *   POST /api/iot/bins   x-api-key: <bin key>   { "code": "B-014", "fillPct": 72, "batteryPct": 88 }
 * Readings from the last 5 minutes onward are accepted; older timestamps are stored for the trend but do not change the current level.
 */
export async function POST(req: Request) {
  const key = req.headers.get('x-api-key');
  if (!key) return Response.json({ error: 'Missing x-api-key header.' }, { status: 401 });
  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: 'Send JSON.' }, { status: 400 }); }
  try {
    const r = await ingestReading(key, body);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof ZodError) return Response.json({ error: 'Invalid reading.', issues: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }, { status: 400 });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.message.startsWith('Unknown') ? 401 : 400 });
    console.error('[iot]', e);
    return Response.json({ error: 'Server error.' }, { status: 500 });
  }
}
