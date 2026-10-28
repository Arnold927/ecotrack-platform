import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { manifestsList, manifestsSummary } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import { can } from '@/server/rbac';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { fmtInt, fmtKg } from '@/lib/utils';

export const metadata = { title: 'Manifests' };

export default async function ManifestsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('manifests:read');
  const [list, sum] = await Promise.all([manifestsList(u, await searchParams), manifestsSummary(u)]);
  const count = sum.count;
  const drift = sum.declared ? ((sum.received - sum.declared) / sum.declared) * 100 : 0;
  const kg = fmtKg(sum.received);
  return (
    <>
      <PageHeader title="Manifests" description="The signed record of each load: who carried it, where it went and what the scale said when it arrived."
        actions={can(u.role, 'manifests:write') ? <Button asChild variant="action"><Link href="/manifests/new">New manifest</Link></Button> : undefined} />
      <Ledger items={[
        { label: 'On the road', value: fmtInt(count('in_transit')), tone: count('in_transit') ? 'primary' : undefined },
        { label: 'Delivered, awaiting verification', value: fmtInt(count('delivered')) },
        { label: 'Verified', value: fmtInt(count('verified')), tone: 'ok' },
        { label: 'Disputed', value: fmtInt(count('disputed')), tone: count('disputed') ? 'danger' : undefined },
        { label: 'Weighed in', value: kg.value, unit: kg.unit, note: `${drift >= 0 ? '+' : ''}${drift.toFixed(1)}% vs declared` },
      ]} />
      <Section title="All manifests">
        <DataTable server={list.state} rows={list.rows} rowHref="/manifests/{id}" searchPlaceholder="Search code, carrier or facility"
          filters={[{ key: 'status', label: 'Status' }, { key: 'stream', label: 'Stream' }]}
          columns={[
            { key: 'code', header: 'Manifest', format: 'code' },
            { key: 'createdAt', header: 'Created', format: 'datetime' },
            { key: 'stream', header: 'Stream', format: 'stream' },
            { key: 'carrier', header: 'Carrier', hideBelow: 'lg' },
            { key: 'destination', header: 'Destination', hideBelow: 'lg' },
            { key: 'declaredKg', header: 'Declared', format: 'kg', align: 'right' },
            { key: 'receivedKg', header: 'Weighed in', format: 'kg', align: 'right' },
            { key: 'status', header: 'Status', format: 'status' },
          ]}
          empty="No manifests yet." />
      </Section>
    </>
  );
}
