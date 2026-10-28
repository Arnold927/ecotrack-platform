import { requireCan } from '@/server/auth/session';
import { auditList } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { QuickForm } from '@/components/quick-form';
import { verifyChainAction } from '@/app/actions/admin';

export const metadata = { title: 'Audit trail' };

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('audit:read');
  const d = await auditList(u, await searchParams);
  return (
    <>
      <PageHeader title="Audit trail" description="Every sensitive action: who did it, when, and to what. Each entry is chained to the one before it, so an entry that is changed or removed breaks the chain and shows up when you verify."
        actions={<QuickForm action={verifyChainAction} fields={[]} submit="Verify the trail" pending="Checking" variant="secondary" className="[&>div]:m-0" />} />
      <Ledger items={[{ label: 'Entries in your scope', value: d.state.unfiltered.toLocaleString('en-KE') }, { label: 'Matching', value: d.state.total.toLocaleString('en-KE'), note: 'Most recent first' }]} />
      <Section><DataTable server={d.state} rows={d.rows} searchPlaceholder="Search by person, action or record" filters={[{ key: 'entity', label: 'Record type' }]}
        columns={[{ key: 'ts', header: 'When', format: 'datetime' }, { key: 'who', header: 'Who', hideBelow: 'sm' }, { key: 'action', header: 'Action', format: 'code' }, { key: 'detail', header: 'Detail', hideBelow: 'lg' }, { key: 'hash', header: 'Fingerprint', format: 'code', hideBelow: 'lg' }]} empty="No entries yet." /></Section>
    </>
  );
}
