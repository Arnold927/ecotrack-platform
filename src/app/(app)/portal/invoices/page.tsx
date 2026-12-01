import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { portalInvoices } from '@/server/portal';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { MpesaPay } from '@/components/mpesa-pay';
import { mpesaReady, MPESA_OFF } from '@/server/integrations/mpesa';
import { simulateMpesaAction, startMpesaAction, checkMpesaAction } from '@/app/actions/business';
import { fmtDate, fmtKes } from '@/lib/utils';
import { Receipt } from 'lucide-react';

export const metadata = { title: 'Invoices' };

export default async function PortalInvoices() {
  const u = await requireCan('portal:client');
  const d = await portalInvoices(u);
  if (!d) return <EmptyState icon={Receipt} title="Not linked to a client yet" />;
  const open = d.rows.filter((r) => r.owed > 0);
  const ready = open.length ? await mpesaReady(open[0].orgId) : true;
  const owed = open.reduce((a, r) => a + r.owed, 0);
  return (
    <>
      <PageHeader title="Invoices" description={ready ? 'Pay by M-Pesa from here. Your payment is matched to the invoice straight away and you get a receipt.' : 'What you owe and what you have paid. Online M-Pesa payment is not switched on yet: use the payment details on the invoice, or contact the business that sent it.'} />
      <Ledger items={[{ label: 'To pay', value: fmtKes(owed), tone: owed ? 'warn' : 'ok' }, { label: 'Open invoices', value: String(open.length) }, { label: 'Paid this year', value: fmtKes(d.rows.filter((r) => r.issueDate.startsWith(String(new Date().getUTCFullYear()))).reduce((a, r) => a + r.amountPaid, 0)) }]} />
      {open.length > 0 && <Section title="Ready to pay"><div className="grid gap-4 lg:grid-cols-2">{open.map((r) => (
        <Panel key={r.id}><div className="mb-3 flex items-start justify-between gap-2"><div><p className="font-semibold">{r.number}</p><p className="text-sm text-muted">Issued {fmtDate(r.issueDate)} · due {fmtDate(r.dueDate)}</p></div><StatusBadge status={r.display} /></div>
          <p className="mb-3 text-2xl font-bold">{fmtKes(r.owed)}</p>
          <MpesaPay invoiceId={r.id} owed={fmtKes(r.owed)} defaultPhone={d.me.c.contactPhone ?? ''} start={startMpesaAction} simulate={simulateMpesaAction} check={checkMpesaAction} canSimulate={process.env.NODE_ENV !== 'production'} unavailable={ready ? undefined : MPESA_OFF} /></Panel>))}</div></Section>}
      <Section title="All invoices"><FilteredList list noun="invoice" pageSize={10} className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface text-sm" placeholder="Search invoice number"
        facets={[{ key: 'status', label: 'Status' }]} sorts={[{ key: 'recent', label: 'Newest first', dir: 'desc' }, { key: 'amount', label: 'Largest first', dir: 'desc' }, { key: 'owed', label: 'Most owed', dir: 'desc' }]}
        empty={<p className="rounded-md border border-line px-4 py-6 text-sm text-muted">No invoices yet.</p>}
        items={d.rows.map((r) => ({ key: r.id, text: `${r.number} ${r.display}`, facets: { status: r.display }, sort: { recent: r.issueDate, amount: r.total, owed: r.owed }, node: (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span><span className="font-medium">{r.number}</span><span className="text-muted"> · {fmtDate(r.issueDate)} · {fmtKes(r.total)}</span></span>
          <span className="inline-flex items-center gap-3"><StatusBadge status={r.display} /><a className="text-primary underline dark:text-ink" href={`/api/pdf/invoice/${r.id}`}>PDF</a><Link className="text-primary underline dark:text-ink" href={`/verify/${r.verifyToken}`}>Check</Link></span></li>) }))} /></Section>
    </>
  );
}
