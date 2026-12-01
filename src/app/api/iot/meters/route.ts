import { ingestMeterReading } from '@/server/env/data';
import { UserError } from '@/server/errors';
import { ZodError } from 'zod';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Utility and sub-meters (or their data loggers) report here.
 *   A meter that shows a running total:  POST /api/iot/meters  x-api-key: <meter key>  { "code": "EL-01", "reading": 12840.5, "at": "2026-11-01T06:00:00Z" }
 *   A meter that reports an amount:      { "code": "WT-01", "quantity": 420, "from": "2026-10-01", "to": "2026-10-31" }
 * The first reading of a running-total meter only sets the starting point. Use is counted from the next one.
 */
export async function POST(req: Request) {
  const key = req.headers.get('x-api-key');
  if (!key) return Response.json({ error: 'Missing x-api-key header.' }, { status: 401 });
  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: 'Send JSON.' }, { status: 400 }); }
  try {
    const r = await ingestMeterReading(key, body);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof ZodError) return Response.json({ error: 'Invalid reading.', issues: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }, { status: 400 });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.message.startsWith('Unknown') ? 401 : 400 });
    console.error('[iot-meters]', e);
    return Response.json({ error: 'Server error.' }, { status: 500 });
  }
}
