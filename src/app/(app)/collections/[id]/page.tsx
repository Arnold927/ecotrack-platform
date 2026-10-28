import { notFound } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { pickupCheckFor } from '@/server/fleet/tracking';
import { PICKUP_TONE, pickupDetail } from '@/components/pickup-checks';
import { PICKUP_LABEL } from '@/domain/tracking';
import { Badge } from '@/components/ui/badge';
import { getCollection } from '@/server/queries/chain';
import { collectionRibbon } from '@/server/chain/view';
import { PageHeader, Panel, KeyValue, Section } from '@/components/page';
import { ChainRibbon } from '@/components/chain-ribbon';
import { StatusBadge, StreamTag } from '@/components/ui/badge';
import { MapView } from '@/components/map';
import { TagCard } from './tag-card';
import { fmtDateTime, kgText } from '@/lib/utils';
import Link from 'next/link';

export const metadata = { title: 'Pickup' };

export default async function CollectionDetail({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('collections:read');
  const { id } = await params;
  const r = await getCollection(u, id);
  if (!r) notFound();
  const c = r.c;
  const [manifest] = c.manifestId ? await db.select().from(t.manifests).where(eq(t.manifests.id, c.manifestId)) : [];
  const check = can(u.role, 'fleet:read') ? await pickupCheckFor(u, id).catch(() => null) : null;
  const batches = c.manifestId ? await db.select().from(t.processingBatches).where(eq(t.processingBatches.manifestId, c.manifestId)) : [];
  return (
    <>
      <PageHeader back={{ href: '/collections', label: 'Collections' }} title={c.code} description={`${kgText(c.weightKg)} of ${c.stream} waste from ${c.sourceName ?? 'an unnamed source'}`} actions={<StatusBadge status={c.status} />} />
      <Panel><ChainRibbon steps={collectionRibbon(c, manifest ?? null, batches)} /></Panel>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-6">
          <Panel>
            <KeyValue cols={2} items={[
              { label: 'Stream', value: <StreamTag stream={c.stream} /> }, { label: 'Material', value: c.material },
              { label: 'Weight', value: kgText(c.weightKg) }, { label: 'Collected', value: fmtDateTime(c.collectedAt) },
              { label: 'Collector', value: r.collector }, { label: 'Vehicle', value: r.vehicle },
              { label: 'Client', value: r.client }, { label: 'Operator', value: r.operator },
              { label: 'Manifest', value: manifest ? <Link href={`/manifests/${manifest.id}`} className="text-primary underline dark:text-ink">{manifest.code}</Link> : 'Not yet on a manifest' },
              { label: 'Synced', value: fmtDateTime(c.syncedAt) },
              { label: 'Location accuracy', value: c.accuracyM != null ? `${Math.round(c.accuracyM)} m` : null }, { label: 'Notes', value: c.notes },
            ]} />
          </Panel>
          {check && check.status !== 'no_vehicle' && (
            <Section title="Where the vehicle was" description="The vehicle recorded on this pickup, checked against its own tracker or the driver's phone.">
              <Panel className="grid gap-2 text-sm">
                <p className="flex flex-wrap items-center gap-2"><Badge tone={PICKUP_TONE[check.status]}>{PICKUP_LABEL[check.status]}</Badge><span>{check.reg}</span></p>
                <p className="text-muted">{pickupDetail(check)}</p>
                {check.vehicleLat != null && check.vehicleLon != null && c.lat != null && c.lon != null && (
                  <MapView height={240} markers={[{ lat: c.lat, lon: c.lon, label: 'Pickup', sub: 'Where it was recorded', color: 'hsl(var(--primary))' }, { lat: check.vehicleLat, lon: check.vehicleLon, label: check.reg ?? 'Vehicle', sub: 'Nearest recorded position', color: 'hsl(var(--warn))' }]} />)}
                <Link href={`/fleet/${check.vehicleId}/track?date=${new Date(c.collectedAt).toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' })}`} className="text-primary underline dark:text-ink">Replay the vehicle&apos;s day</Link>
              </Panel>
            </Section>)}
          {c.lat != null && c.lon != null ? <Section title="Where it was collected"><MapView markers={[{ lat: c.lat, lon: c.lon, label: c.code, sub: r.client ?? undefined }]} height={280} /></Section> : null}
        </div>
        <TagCard token={c.tagToken} stream={c.stream} kg={c.weightKg} source={c.sourceName ?? ''} at={c.collectedAt.toISOString()} />
      </div>
    </>
  );
}
