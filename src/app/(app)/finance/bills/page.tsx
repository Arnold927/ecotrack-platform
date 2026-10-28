import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { billList, BILL_CATEGORIES } from '@/server/finance/bills';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { approveBillAction, createBillAction, payBillAction, rejectBillAction } from '@/app/actions/business';
import { fmtDate, fmtKes } from '@/lib/utils';
import { Receipt } from 'lucide-react';

export const metadata = { title: 'Bills' };

export default async function BillsPage() {
  const u = await requireCan('finance:read');
  const { bills, threshold, vehicles } = await billList(u);
  const waiting = bills.filter((b) => ['pending', 'approved_l1'].includes(b.status)), ready = bills.filter((b) => b.status === 'approved'), paid = bills.filter((b) => b.status === 'paid');
  const canReview = can(u.role, 'finance:review'), canPay = can(u.role, 'finance:write');
  return (
    <>
      <PageHeader title="Bills" description={`Supplier bills need approval before they are paid. The person who records a bill cannot approve it, and bills of ${fmtKes(threshold)} or more need two approvers.`}
        actions={canPay && <FormDialog trigger="Record a bill" title="Record a supplier bill" action={createBillAction} submit="Record bill" fields={[{ name: 'vendorName', label: 'Supplier', span: 2 }, { name: 'number', label: 'Supplier bill number' }, { name: 'category', label: 'Category', type: 'select', required: true, value: 'fuel', options: Object.entries(BILL_CATEGORIES).map(([k, [label]]) => ({ value: k, label })) }, { name: 'amount', label: 'Amount (KES)', type: 'number' }, { name: 'dueDate', label: 'Due date', type: 'date' }, { name: 'vehicleId', label: 'Vehicle', type: 'select', options: vehicles.map((v) => ({ value: v.id, label: v.reg })), hint: 'Optional. Adds the cost to the vehicle’s record.' }]} />} />
      <Ledger items={[{ label: 'Waiting for approval', value: String(waiting.length), tone: 'primary' }, { label: 'Ready to pay', value: fmtKes(ready.reduce((a, b) => a + b.amount, 0)) }, { label: 'Paid', value: fmtKes(paid.reduce((a, b) => a + b.amount, 0)), tone: 'ok' }]} />
      <Section title="Open bills">
        <FilteredList list noun="bill" className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface" placeholder="Search supplier or bill number"
          facets={[{ key: 'status', label: 'Status' }, { key: 'category', label: 'Category' }]}
          sorts={[{ key: 'due', label: 'Due soonest', dir: 'asc' }, { key: 'amount', label: 'Largest first', dir: 'desc' }, { key: 'vendor', label: 'Supplier', dir: 'asc' }]}
          empty={<EmptyState icon={Receipt} title="No open bills" description="Record a bill when a supplier invoices you." />}
          items={[...waiting, ...ready].map((b) => ({ key: b.id, text: `${b.vendorName} ${b.number} ${b.category}`, facets: { status: b.status, category: BILL_CATEGORIES[b.category as keyof typeof BILL_CATEGORIES]?.[0] ?? b.category }, sort: { due: b.dueDate, amount: b.amount, vendor: b.vendorName }, node: (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div><p className="font-medium">{b.vendorName} · {b.number}</p><p className="text-muted">{BILL_CATEGORIES[b.category as keyof typeof BILL_CATEGORIES]?.[0] ?? b.category} · due {fmtDate(b.dueDate)} · {b.approvals.length}/{b.required} approval{b.required === 1 ? '' : 's'}{b.approvals.length ? ` (${b.approvals.map((a) => a.name).join(', ')})` : ''}</p></div>
            <div className="flex flex-wrap items-center gap-2"><span className="num font-semibold">{fmtKes(b.amount)}</span><StatusBadge status={b.status} />
              {['pending', 'approved_l1'].includes(b.status) && canReview && b.createdBy !== u.id && !b.approvals.some((a) => a.by === u.id) && <ActionButton action={approveBillAction} values={{ billId: b.id }} variant="primary">Approve</ActionButton>}
              {b.status === 'pending' && canReview && b.createdBy !== u.id && <ActionButton action={rejectBillAction} values={{ billId: b.id }}>Reject</ActionButton>}
              {b.status === 'approved' && canPay && <FormDialog trigger="Pay" icon={false} size="sm" buttonVariant="primary" title={`Pay ${b.vendorName}`} description={`${fmtKes(b.amount)} for bill ${b.number}.`} action={payBillAction} hidden={{ billId: b.id }} submit="Record payment" fields={[{ name: 'method', label: 'Paid by', type: 'select', required: true, value: 'mpesa', options: [{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }] }, { name: 'reference', label: 'Reference' }]} />}
            </div></li>) }))} />
      </Section>
      {paid.length > 0 && <Section title="Paid"><FilteredList noun="bill" pageSize={10} className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface" placeholder="Search paid bills"
        sorts={[{ key: 'recent', label: 'Most recent', dir: 'desc' }, { key: 'amount', label: 'Largest first', dir: 'desc' }]}
        items={paid.map((b) => ({ key: b.id, text: `${b.vendorName} ${b.number}`, sort: { recent: b.dueDate, amount: b.amount }, node: <div className="flex items-center justify-between px-4 py-2.5 text-sm"><span>{b.vendorName} · {b.number}<span className="text-muted"> · due {fmtDate(b.dueDate)}</span></span><span className="num">{fmtKes(b.amount)}</span></div> }))} /></Section>}
    </>
  );
}
