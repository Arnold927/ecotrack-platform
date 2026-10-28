import { getUser } from '@/server/auth/session';
import { updatePosition } from '@/server/fleet/vehicles';
import { UserError } from '@/server/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { headers: { 'cache-control': 'no-store' } };

/** A driver's phone reports its position while the route page is open. */
export async function POST(req: Request) {
  const u = await getUser();
  if (!u) return Response.json({ error: 'Sign in.' }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { lat?: number; lon?: number } | null;
  if (typeof b?.lat !== 'number' || typeof b?.lon !== 'number' || !Number.isFinite(b.lat) || !Number.isFinite(b.lon)) return Response.json({ error: 'Send lat and lon as numbers.' }, { status: 400 });
  if (Math.abs(b.lat) > 90 || Math.abs(b.lon) > 180) return Response.json({ error: 'That position is not on Earth. Latitude is -90 to 90 and longitude -180 to 180.' }, { status: 400 });
  try { return Response.json({ ok: await updatePosition(u, { lat: b.lat, lon: b.lon }) }, NO_STORE); }
  catch (e) { return Response.json({ error: e instanceof UserError ? e.message : 'Server error.' }, { status: e instanceof UserError ? 403 : 500 }); }
}
