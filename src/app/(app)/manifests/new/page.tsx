import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { requireCan } from '@/server/auth/session';
import { listUnmanifested } from '@/server/queries/chain';
import { PageHeader } from '@/components/page';
import { NewManifestForm } from './new-manifest-form';

export const metadata = { title: 'New manifest' };

export default async function NewManifestPage({ searchParams }: { searchParams: Promise<{ stream?: string }> }) {
  const u = await requireCan('manifests:write');
  const sp = await searchParams;
  const [pickups, facilities, vehicles, drivers] = await Promise.all([
    listUnmanifested(u),
    db.select({ id: t.facilities.id, name: t.facilities.name, type: t.facilities.type, accepts: t.facilities.accepts, org: t.organizations.name }).from(t.facilities).innerJoin(t.organizations, eq(t.organizations.id, t.facilities.orgId)).where(eq(t.facilities.status, 'operational')),
    db.select({ id: t.vehicles.id, reg: t.vehicles.reg, capacityKg: t.vehicles.capacityKg, permitExpiry: t.vehicles.nemaPermitExpiry }).from(t.vehicles).where(and(eq(t.vehicles.orgId, u.orgId!), eq(t.vehicles.status, 'active'))),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(eq(t.users.orgId, u.orgId!), eq(t.users.role, 'waste_collector'), eq(t.users.status, 'active'))),
  ]);
  return (
    <>
      <PageHeader back={{ href: '/manifests', label: 'Manifests' }} title="New manifest" description="Group pickups of one stream into a load, choose where it is going and sign for it as the carrier." />
      <NewManifestForm pickups={pickups.map((p) => ({ ...p, collectedAt: p.collectedAt.toISOString() }))} facilities={facilities} vehicles={vehicles} drivers={drivers} initialStream={sp.stream} meId={u.id} />
    </>
  );
}
