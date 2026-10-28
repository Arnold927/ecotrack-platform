import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { batchesList, batchesSummary } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { fmtDec, fmtInt, fmtKg } from '@/lib/utils';

export const metadata = { title: 'Processing' };

export default async function ProcessingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('processing:read');
  const [list, s] = await Promise.all([batchesList(u, await searchParams), batchesSummary(u)]);
  const diversion = s.received ? ((s.received - s.residue) / s.received) * 100 : 0;
  const awaiting = s.awaiting;
  const out = fmtKg(s.output);
  const co2 = s.co2e;
  return (
    <>
      <PageHeader title="Processing" description={u.role === 'producer' ? 'Verified recovery only. Unverified batches are not shown.' : 'What happened to each load after it was weighed in, and the independent check that confirms it.'}
        actions={can(u.role, 'processing:write') ? <Button asChild variant="action"><Link href="/processing/new">Record processing</Link></Button> : undefined} />
      <Ledger items={[
        { label: 'Verified batches', value: fmtInt(s.verified), tone: 'ok' },
        { label: 'Recovered', value: out.value, unit: out.unit, note: 'verified output' },
        { label: 'Diverted from disposal', value: fmtDec(diversion, 0), unit: '%' },
        { label: 'Emissions avoided', value: fmtDec(co2 / 1000, 1), unit: 't CO₂e' },
        { label: can(u.role, 'processing:verify') ? 'Waiting for you to verify' : 'Waiting for verification', value: fmtInt(awaiting), tone: awaiting ? 'warn' : undefined },
      ]} />
      <Section title="Batches">
        <DataTable server={list.state} rows={list.rows} rowHref="/processing/{id}" searchPlaceholder="Search batch, material or facility"
          filters={[{ key: 'status', label: 'Status' }, { key: 'stream', label: 'Stream' }]}
          columns={[
            { key: 'code', header: 'Batch', format: 'code' }, { key: 'processedAt', header: 'Processed', format: 'datetime', hideBelow: 'lg' },
            { key: 'material', header: 'Material', sub: 'method' }, { key: 'facility', header: 'Facility', hideBelow: 'lg' },
            { key: 'receivedKg', header: 'Received', format: 'kg', align: 'right', hideBelow: 'lg' }, { key: 'outputKg', header: 'Recovered', format: 'kg', align: 'right', total: true },
            { key: 'diversionRate', header: 'Diverted', format: 'pct', align: 'right' }, { key: 'ecoGrade', header: 'Grade' }, { key: 'status', header: 'Status', format: 'status' },
          ]}
          empty="No processing recorded yet." />
      </Section>
    </>
  );
}
