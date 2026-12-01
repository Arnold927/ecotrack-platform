import { notFound } from 'next/navigation';
import { appUrl } from '@/server/app-url';
import { desc, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { PageHeader, Panel, Section, KeyValue, Ledger, ScrollX } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { Qr } from '@/components/qr';
import { FormDialog, QuickForm } from '@/components/quick-form';
import { MpesaPay } from '@/components/mpesa-pay';
import { recordPaymentAction } from '@/app/actions/epr';
import { mpesaReady } from '@/server/integrations/mpesa';
import { simulateMpesaAction, startMpesaAction, checkMpesaAction, voidInvoiceAction, approveInvoicesAction, editDraftAction, discardDraftAction, resendInvoiceAction } from '@/app/actions/business';
import { ActionButton } from '@/components/quick-form';
import { fmtDate, fmtDateTime, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Invoice' };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('finance:read');
  const { id } = await params;
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, id));
  if (!inv || (u.role !== 'platform_admin' && inv.orgId !== u.orgId)) notFound();
  const [pays, client] = await Promise.all([
    db.select().from(t.payments).where(eq(t.payments.invoiceId, id)).orderBy(desc(t.payments.createdAt)),
    inv.clientId ? db.select().from(t.clients).where(eq(t.clients.id, inv.clientId)).then((r) => r[0]) : Promise.resolve(undefined),
  ]);
  const owed = Math.round((inv.total - inv.amountPaid) * 100) / 100;
  const open = ['sent', 'partially_paid'].includes(inv.status) && owed > 0;
  const base = appUrl();
  const isDraft = inv.status === 'draft';
  const canWrite = can(u.role, 'finance:write');
  const line = inv.lines[0];
  return (
    <>
      <PageHeader back={{ href: '/finance/invoices', label: 'All invoices' }} title={isDraft ? 'Draft invoice' : `Invoice ${inv.number}`} description={<span className="inline-flex items-center gap-2">{inv.billToName} <StatusBadge status={inv.status} /></span>}
        actions={<>
          {isDraft && canWrite && <>
            <FormDialog trigger="Edit draft" icon={false} title="Edit draft" description="Change what the client will be billed. The draft has not been sent." action={editDraftAction} hidden={{ invoiceId: inv.id }} submit="Save draft" cols={2} resetOnSuccess={false}
              fields={[{ name: 'description', label: 'Description', value: line?.description ?? '', span: 2 }, { name: 'qty', label: 'Quantity', type: 'number', value: line?.qty ?? 1 }, { name: 'unitPrice', label: 'Unit price (KES, before VAT)', type: 'number', value: line?.unitPrice ?? 0 }, { name: 'dueInDays', label: 'Payment due after (days)', type: 'number', value: Math.max(0, Math.round((Date.parse(inv.dueDate) - Date.parse(inv.issueDate)) / 864e5)), hint: 'Counted from the day you approve it.' }]} />
            <FormDialog trigger="Discard" icon={false} buttonVariant="danger" title="Discard this draft?" description="It will not be sent and will not be made again for that month. Use this for a client who should not be billed." action={discardDraftAction} hidden={{ invoiceId: inv.id }} submit="Discard draft" fields={[{ name: 'reason', label: 'Why is it being discarded?', required: true }]} />
            <FormDialog trigger="Approve and send" icon={false} buttonVariant="primary" title={`Approve and send to ${inv.billToName}?`} description={`It is given its invoice number, posted to the books and sent: by email with the PDF if the client has an address, by text if only a phone number, and in their portal. ${fmtKes(inv.total)} including VAT. This cannot be undone.`} action={approveInvoicesAction} hidden={{ invoiceId: inv.id }} fields={[]} submit="Approve and send" />
          </>}
          {inv.kind === 'client' && ['sent', 'partially_paid'].includes(inv.status) && canWrite && <ActionButton action={resendInvoiceAction} values={{ invoiceId: inv.id }} size="md">Send again</ActionButton>}
          <a className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-sm font-medium hover:bg-sunken" href={`/api/pdf/invoice/${inv.id}`}>Download PDF</a>
          {can(u.role, 'finance:approve') && open && inv.amountPaid === 0 && <FormDialog trigger="Void invoice" icon={false} buttonVariant="danger" title={`Void ${inv.number}`} description="This reverses the ledger entry. It cannot be undone." action={voidInvoiceAction} hidden={{ invoiceId: inv.id }} submit="Void invoice" variant="danger" fields={[{ name: 'reason', label: 'Reason', type: 'textarea', rows: 2 }]} />}
        </>} />
      <Ledger items={[{ label: 'Total', value: fmtKes(inv.total), note: `incl. VAT ${inv.taxRatePct}%` }, { label: 'Paid', value: fmtKes(inv.amountPaid), tone: 'ok' }, { label: 'Balance', value: fmtKes(owed), tone: owed > 0 ? 'primary' : undefined }, isDraft ? { label: 'Payment terms', value: `${Math.max(0, Math.round((Date.parse(inv.dueDate) - Date.parse(inv.issueDate)) / 864e5))} days`, note: 'from the day it is approved' } : { label: 'Due', value: fmtDate(inv.dueDate) }]} />
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel padded={false}>
          <ScrollX label="Invoice lines"><table className="w-full min-w-[22rem] text-sm"><thead><tr className="border-b border-line-strong bg-sunken/60 text-left text-muted"><th className="px-4 py-2 font-semibold">Description</th><th className="px-4 py-2 text-right font-semibold">Qty</th><th className="px-4 py-2 text-right font-semibold">Unit price</th><th className="px-4 py-2 text-right font-semibold">Amount</th></tr></thead>
            <tbody>{inv.lines.map((l, i) => <tr key={i} className="border-b border-line"><td className="px-4 py-2.5">{l.description}</td><td className="num px-4 py-2.5 text-right">{l.qty}</td><td className="num px-4 py-2.5 text-right">{fmtKes(l.unitPrice)}</td><td className="num px-4 py-2.5 text-right">{fmtKes(l.qty * l.unitPrice)}</td></tr>)}
              <tr><td colSpan={3} className="px-4 py-2 text-right text-muted">Subtotal</td><td className="num px-4 py-2 text-right">{fmtKes(inv.subtotal)}</td></tr>
              <tr><td colSpan={3} className="px-4 py-2 text-right text-muted">VAT {inv.taxRatePct}%</td><td className="num px-4 py-2 text-right">{fmtKes(inv.tax)}</td></tr>
              <tr className="border-t-2 border-ink/80 font-bold"><td colSpan={3} className="px-4 py-2.5 text-right">Total</td><td className="num px-4 py-2.5 text-right">{fmtKes(inv.total)}</td></tr></tbody></table></ScrollX>
        </Panel>
        <Panel className="grid content-start justify-items-start gap-3">{isDraft ? <p className="text-sm text-muted">This is a draft ({inv.number}). It has no invoice number yet, is not in the books, and the client cannot see it. It gets a number and a verification code when you approve it.</p> : <><Qr value={`${base}/verify/${inv.verifyToken}`} size={120} /><p className="text-sm text-muted">Anyone with this code can check the invoice is genuine and whether it has been paid.</p></>}
          <KeyValue cols={1} items={[{ label: isDraft ? 'Prepared' : 'Issued', value: fmtDate(inv.issueDate) }, { label: 'Type', value: <span className="first-letter:uppercase">{inv.kind.replace('_', ' ')}</span> }, ...(client ? [{ label: 'Client', value: <a className="underline" href={`/clients/${client.id}`}>{client.name}</a> }] : []), ...(inv.notes ? [{ label: 'Notes', value: inv.notes }] : [])]} /></Panel>
      </div>
      {open && can(u.role, 'finance:write') && (
        <Section title="Receive payment">
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel><h3 className="mb-3 text-base">M-Pesa prompt</h3><MpesaPay invoiceId={inv.id} owed={fmtKes(owed)} defaultPhone={client?.contactPhone ?? ''} start={startMpesaAction} simulate={simulateMpesaAction} check={checkMpesaAction} canSimulate={process.env.NODE_ENV !== 'production'} unavailable={(await mpesaReady(inv.orgId)) ? undefined : 'M-Pesa prompts are not switched on yet. Use "Record money already received" when a customer pays, and the payment is recorded here.'} /></Panel>
            <Panel><h3 className="mb-3 text-base">Record money already received</h3>
              <QuickForm action={recordPaymentAction} submit="Record payment" cols={2} fields={[{ name: 'invoiceId', label: 'Invoice', type: 'hidden', value: inv.id }, { name: 'amount', label: 'Amount (KES)', type: 'number', value: owed }, { name: 'method', label: 'Method', type: 'select', required: true, value: 'bank', options: [{ value: 'bank', label: 'Bank transfer' }, { value: 'mpesa', label: 'M-Pesa (already received)' }, { value: 'cash', label: 'Cash' }, { value: 'cheque', label: 'Cheque' }] }, { name: 'reference', label: 'Reference', span: 2 }]} /></Panel>
          </div>
        </Section>)}
      {!isDraft && <Section title="Payments">
        {pays.length ? <Panel padded={false}><ul className="divide-y divide-line">{pays.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><div><p className="font-medium">{fmtKes(p.amount)} by {p.method}{p.mpesaReceipt ? ` · ${p.mpesaReceipt}` : p.reference ? ` · ${p.reference}` : ''}</p><p className="text-muted">{fmtDateTime(p.completedAt ?? p.createdAt)}{p.failureReason ? ` · ${p.failureReason}` : ''}</p></div><StatusBadge status={p.status} /></li>))}</ul></Panel>
          : <p className="text-sm text-muted">No payments yet.</p>}
      </Section>}
    </>
  );
}
