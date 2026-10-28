import { ilike, or } from 'drizzle-orm';
import { db, t } from '@/db';
import { getUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { chainScope, ownOrg, all } from '@/server/scope';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const u = await getUser();
  if (!u) return Response.json({ hits: [] }, { status: 401 });
  const q = new URL(req.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2) return Response.json({ hits: [] });
  const like = `%${q.replace(/[%_]/g, '\\$&')}%`;
  const hits: { kind: string; label: string; sub?: string; href: string }[] = [];

  if (can(u.role, 'manifests:read')) {
    const rows = await db.select({ id: t.manifests.id, code: t.manifests.code, stream: t.manifests.stream, kg: t.manifests.declaredKg })
      .from(t.manifests).where(all(or(ilike(t.manifests.code, like)), chainScope(u, t.manifests.orgId))).limit(5);
    for (const r of rows) hits.push({ kind: 'Manifest', label: r.code, sub: `${r.stream}, ${r.kg} kg`, href: `/manifests/${r.id}` });
  }
  if (can(u.role, 'collections:read')) {
    const rows = await db.select({ id: t.collections.id, code: t.collections.code, src: t.collections.sourceName })
      .from(t.collections).where(all(or(ilike(t.collections.code, like), ilike(t.collections.sourceName, like), ilike(t.collections.tagToken, like)), chainScope(u, t.collections.orgId))).limit(5);
    for (const r of rows) hits.push({ kind: 'Collection', label: r.code, sub: r.src ?? undefined, href: `/collections/${r.id}` });
  }
  if (can(u.role, 'clients:read')) {
    const rows = await db.select({ id: t.clients.id, name: t.clients.name, loc: t.clients.location })
      .from(t.clients).where(all(ilike(t.clients.name, like), ownOrg(u, t.clients.orgId))).limit(5);
    for (const r of rows) hits.push({ kind: 'Client', label: r.name, sub: r.loc ?? undefined, href: `/clients/${r.id}` });
  }
  if (can(u.role, 'facilities:read')) {
    const rows = await db.select({ id: t.facilities.id, name: t.facilities.name, type: t.facilities.type })
      .from(t.facilities).where(ilike(t.facilities.name, like)).limit(4);
    for (const r of rows) hits.push({ kind: 'Facility', label: r.name, sub: r.type, href: '/facilities' });
  }
  return Response.json({ hits }, { headers: { 'cache-control': 'private, no-store' } });
}
