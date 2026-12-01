import { getUser } from '@/server/auth/session';
import { navFor } from '@/lib/nav';
import { isFieldPath } from '@/lib/offline/pages';
import { myRoutes } from '@/server/fleet/routes';
import { can } from '@/server/rbac';

export const dynamic = 'force-dynamic';

/** The pages this person's phone should save ahead of time: their field menu items, plus their own routes for today and tomorrow. */
export async function GET() {
  const u = await getUser();
  if (!u) return Response.json({ pages: [] }, { status: 401, headers: { 'cache-control': 'no-store' } });
  const pages = navFor(u.role, u.orgType).flatMap((g) => g.items.map((i) => i.href)).filter(isFieldPath);
  pages.push('/help/field'); // the guide for working with no signal is most needed when there is none
  if (can(u.role, 'routes:read')) {
    try { for (const r of await myRoutes(u)) pages.push(`/routes/${r.id}`); } catch { /* the list is a convenience */ }
  }
  return Response.json({ pages: [...new Set(pages)].slice(0, 24) }, { headers: { 'cache-control': 'no-store' } });
}
