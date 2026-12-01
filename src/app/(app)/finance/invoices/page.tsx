import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { invoicesList, invoicesSummary } from '@/server/lists';
import type { SearchParams } from '@/lib/list-params';
import Link from 'next/link';
import { PageHeader, Ledger, Panel } from '@/components/page';
import { FormDialog } from '@/components/quick-form';
import { draftSummary, monthLabel } from '@/server/finance/drafts';
import { DataTable } from '@/components/data-table';
import { ActionButton } from '@/components/quick-form';
import { approveInvoicesAction, remindOverdueAction } from '@/app/actions/business';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Invoices' };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const u = await requireCan('finance:read');
  const [list, s, drafts] = await Promise.all([invoicesList(u, await searchParams), invoicesSummary(u), draftSummary(u)]);
  const canSend = can(u.role, 'finance:write');
  return (
    <>
      <PageHeader title="Invoices" description="Client invoices, licence fees, EPR fees and penalties issued by your organisation. Overdue clients are reminded automatically after 7, 14 and 30 days."
        actions={can(u.role, 'marketing:manage') && s.lateN > 0 && <ActionButton action={remindOverdueAction} values={{}} size="md">Text overdue clients</ActionButton>} />
      {drafts.n > 0 && (
        <Panel className="mt-6 border-warn/50 bg-warn/5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg">{drafts.n} draft invoice{drafts.n === 1 ? '' : 's'} {drafts.period ? `for ${monthLabel(drafts.period)} ` : ''}waiting for review</h2>
              <p className="text-sm text-muted">{fmtKes(drafts.total)} in total. Clients cannot see drafts and nothing is in the books until you approve. Open one to change or discard it.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-sm font-medium hover:bg-sunken" href="/finance/invoices?f_status=draft">Show the drafts</Link>
              {canSend && <FormDialog trigger={`Approve and send all ${drafts.n}`} icon={false} buttonVariant="primary" title={`Approve and send ${drafts.n} invoice${drafts.n === 1 ? '' : 's'}?`} description={`Each draft is given its invoice number, posted to the books and sent to its client: by email with the PDF attached where there is an address, by text where there is only a phone number, and in the client portal. Total ${fmtKes(drafts.total)}. This cannot be undone; a wrong invoice would have to be voided.`} action={approveInvoicesAction} fields={[]} submit={`Approve and send ${drafts.n}`} />}
            </div>
          </div>
        </Panel>
      )}
      <Ledger items={[{ label: 'Invoiced this month', value: fmtKes(s.month) }, { label: 'Open', value: fmtKes(s.open), tone: 'primary' }, { label: 'Overdue', value: fmtKes(s.late), tone: s.lateN ? 'danger' : undefined, note: `${s.lateN} invoice${s.lateN === 1 ? '' : 's'}` }, { label: 'Collected', value: fmtKes(s.paid), tone: 'ok' }]} />
      <div className="mt-8"><DataTable server={list.state} rows={list.rows} searchPlaceholder="Search number or client" filters={[{ key: 'status', label: 'Status' }, { key: 'kind', label: 'Type' }]} rowHref="/finance/invoices/{id}"
        columns={[{ key: 'number', header: 'Invoice', format: 'code' }, { key: 'billToName', header: 'Billed to' }, { key: 'kind', header: 'Type', hideBelow: 'lg' }, { key: 'issueDate', header: 'Issued', format: 'date', hideBelow: 'sm' }, { key: 'dueDate', header: 'Due', format: 'date', hideBelow: 'lg' }, { key: 'total', header: 'Total', format: 'kes', align: 'right', total: true }, { key: 'owed', header: 'Balance', format: 'kes', align: 'right', total: true }, { key: 'displayStatus', header: 'Status', format: 'status' }]}
        empty="No invoices yet. Monthly drafts are prepared on the 1st, or from the Clients page." /></div>
    </>
  );
}
