import { and, desc, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { requireCan } from '@/server/auth/session';
import { CollectScreen } from './collect-screen';

export const metadata = { title: 'Collect' };

export default async function CollectPage() {
  const user = await requireCan('collections:write');
  const [clients, vehicles, recent] = await Promise.all([
    db.select({ id: t.clients.id, name: t.clients.name, location: t.clients.location }).from(t.clients).where(and(eq(t.clients.orgId, user.orgId!), eq(t.clients.status, 'active'))).orderBy(t.clients.name),
    db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(and(eq(t.vehicles.orgId, user.orgId!), eq(t.vehicles.status, 'active'))),
    db.select({ id: t.collections.id, code: t.collections.code, stream: t.collections.stream, kg: t.collections.weightKg, source: t.collections.sourceName, at: t.collections.collectedAt, tag: t.collections.tagToken })
      .from(t.collections).where(and(eq(t.collections.orgId, user.orgId!), eq(t.collections.collectorId, user.id))).orderBy(desc(t.collections.collectedAt)).limit(8),
  ]);
  return <CollectScreen clients={clients} vehicles={vehicles} recent={recent.map((r) => ({ ...r, at: r.at.toISOString() }))} collector={user.name} />;
}
