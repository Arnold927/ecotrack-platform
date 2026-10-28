import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { invoicesList, invoicesSummary } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import { PageHeader, Ledger } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { ActionButton } from '@/components/quick-form';
import { remindOverdueAction } from '@/app/actions/business';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Invoices' };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('finance:read');
  const [list, s] = await Promise.all([invoicesList(u, await searchParams), invoicesSummary(u)]);
  return (
    <>
      <PageHeader title="Invoices" description="Client invoices, licence fees, EPR fees and penalties issued by your organisation."
        actions={can(u.role, 'marketing:manage') && s.lateN > 0 && <ActionButton action={remindOverdueAction} values={{}} size="md">Text overdue clients</ActionButton>} />
      <Ledger items={[{ label: 'Invoiced this month', value: fmtKes(s.month) }, { label: 'Open', value: fmtKes(s.open), tone: 'primary' }, { label: 'Overdue', value: fmtKes(s.late), tone: s.lateN ? 'danger' : undefined, note: `${s.lateN} invoice${s.lateN === 1 ? '' : 's'}` }, { label: 'Collected', value: fmtKes(s.paid), tone: 'ok' }]} />
      <div className="mt-8"><DataTable server={list.state} rows={list.rows} searchPlaceholder="Search number or client" filters={[{ key: 'status', label: 'Status' }, { key: 'kind', label: 'Type' }]} rowHref="/finance/invoices/{id}"
        columns={[{ key: 'number', header: 'Invoice', format: 'code' }, { key: 'billToName', header: 'Billed to' }, { key: 'kind', header: 'Type', hideBelow: 'lg' }, { key: 'issueDate', header: 'Issued', format: 'date', hideBelow: 'sm' }, { key: 'dueDate', header: 'Due', format: 'date', hideBelow: 'lg' }, { key: 'total', header: 'Total', format: 'kes', align: 'right', total: true }, { key: 'owed', header: 'Balance', format: 'kes', align: 'right', total: true }, { key: 'displayStatus', header: 'Status', format: 'status' }]}
        empty="No invoices yet. Run monthly billing from the Clients page." /></div>
    </>
  );
}
