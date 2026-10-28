import { requireCan } from '@/server/auth/session';
import { collectionsList, collectionsSummary } from '@/server/lists';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { StreamBar } from '@/components/streams';
import { Button } from '@/components/ui/button';
import { fmtDec, fmtInt, fmtKg, type StreamKey } from '@/lib/utils';
import Link from 'next/link';
import { can } from '@/server/rbac';
import type { SearchParams } from '@/lib/list-params';

export const metadata = { title: 'Collections' };

export default async function CollectionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('collections:read');
  const [list, s] = await Promise.all([collectionsList(u, await searchParams), collectionsSummary(u)]);
  const byStream = (['recyclable', 'organic', 'general', 'hazardous', 'ewaste'] as StreamKey[]).map((k) => ({ stream: k, kg: s.byStream.find((x) => x.stream === k)?.kg ?? 0 }));
  const kg = fmtKg(s.kg);
  const canSeeManifests = can(u.role, 'manifests:read');
  return (
    <>
      <PageHeader title="Collections" description="Every pickup, with who collected it, where, and what became of it."
        actions={can(u.role, 'collections:write') ? <Button asChild variant="action"><Link href="/collect">Record a pickup</Link></Button> : undefined} />
      <Ledger items={[
        { label: 'Pickups', value: fmtInt(s.n) },
        { label: 'Collected', value: kg.value, unit: kg.unit },
        { label: 'Sent for recovery', value: s.kg ? fmtDec((s.diverted / s.kg) * 100, 0) : '0', unit: '%', note: 'everything except general waste' },
        { label: 'Not yet on a manifest', value: fmtInt(s.open), tone: s.open ? 'warn' : undefined },
        { label: 'Sources', value: fmtInt(s.sources) },
      ]} />
      <Section title="By stream"><StreamBar data={byStream} /></Section>
      <Section title="All pickups">
        <DataTable server={list.state} rows={list.rows} rowHref="/collections/{id}" searchPlaceholder="Search code, source or collector"
          filters={[{ key: 'stream', label: 'Stream' }, { key: 'status', label: 'Status' }]}
          columns={[
            { key: 'code', header: 'Code', format: 'code' },
            { key: 'collectedAt', header: 'Collected', format: 'datetime' },
            { key: 'stream', header: 'Stream', format: 'stream' },
            { key: 'source', header: 'Source' },
            { key: 'weightKg', header: 'Weight', format: 'kg', align: 'right', total: true },
            { key: 'collector', header: 'Collector', hideBelow: 'lg' },
            { key: 'status', header: 'Status', format: 'status' },
            { key: 'manifestCode', header: 'Manifest', href: canSeeManifests ? '/manifests/{manifestId}' : undefined, hideBelow: 'lg' },
          ]}
          empty="No pickups recorded yet." />
      </Section>
    </>
  );
}
