import { getUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { loadBranding } from '@/server/env/branding';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** A consultancy's own logo, for the preview on its branding page. */
export async function GET() {
  const u = await getUser();
  if (!u || !u.orgId || !can(u.role, 'consultancy:manage') || u.role !== 'consultant') return new Response('Not found', { status: 404 });
  const b = await loadBranding(u.orgId);
  if (!b.logo || !b.mime) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(b.logo), { headers: { 'content-type': b.mime, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}
