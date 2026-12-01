import Link from 'next/link';
import { Receipt } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { payableInvoices } from '@/server/finance/payable';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { StatusBadge } from '@/components/ui/badge';
import { MpesaPay } from '@/components/mpesa-pay';
import { mpesaReady, MPESA_OFF } from '@/server/integrations/mpesa';
import { simulateMpesaAction, startMpesaAction, checkMpesaAction } from '@/app/actions/business';
import { fmtDate, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Invoices to pay' };

export default async function FeesPage() {
  const u = await requireCan('fees:read');
  const rows = await payableInvoices(u);
  const open = rows.filter((r) => r.owed > 0);
  const late = open.filter((r) => r.display === 'overdue');
  const ready = new Map<string, boolean>();
  for (const r of open) if (!ready.has(r.orgId)) ready.set(r.orgId, await mpesaReady(r.orgId));
  const owed = open.reduce((a, r) => a + r.owed, 0);
  return (
    <>
      <PageHeader title="Invoices to pay" description="Fees, penalties and orders other organisations have invoiced you for: licence fees, EPR fees, enforcement penalties, marketplace orders and recovery credits." />
      <Ledger items={[{ label: 'To pay', value: fmtKes(owed), tone: owed ? 'warn' : 'ok' }, { label: 'Open invoices', value: String(open.length) }, { label: 'Overdue', value: String(late.length), tone: late.length ? 'danger' : undefined }, { label: 'Paid', value: fmtKes(rows.reduce((a, r) => a + r.amountPaid, 0)), tone: 'ok' }]} />
      {open.length > 0 && (
        <Section title="Ready to pay">
          <div className="grid gap-4 lg:grid-cols-2">
            {open.map((r) => (
              <Panel key={r.id}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{r.number}</p>
                    <p className="text-sm text-muted">{r.kindLabel} from {r.issuer}</p>
                    <p className="text-sm text-muted">Issued {fmtDate(r.issueDate)} · due {fmtDate(r.dueDate)}</p>
                  </div>
                  <StatusBadge status={r.display} />
                </div>
                <p className="mb-3 text-2xl font-bold">{fmtKes(r.owed)}</p>
                <MpesaPay invoiceId={r.id} owed={fmtKes(r.owed)} defaultPhone="" start={startMpesaAction} simulate={simulateMpesaAction} check={checkMpesaAction} canSimulate={process.env.NODE_ENV !== 'production'} unavailable={ready.get(r.orgId) ? undefined : MPESA_OFF} />
                <p className="mt-3 text-sm"><a className="text-primary underline dark:text-ink" href={`/api/pdf/invoice/${r.id}`}>Download the invoice (PDF)</a></p>
              </Panel>
            ))}
          </div>
        </Section>
      )}
      <Section title="All invoices">
        <FilteredList list noun="invoice" pageSize={10} className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface text-sm" placeholder="Search invoice number or issuer"
          facets={[{ key: 'status', label: 'Status' }, { key: 'kind', label: 'Type' }]} sorts={[{ key: 'recent', label: 'Newest first', dir: 'desc' }, { key: 'amount', label: 'Largest first', dir: 'desc' }, { key: 'owed', label: 'Most owed', dir: 'desc' }]}
          empty={<EmptyState icon={Receipt} title="Nothing has been invoiced to you" description="Licence fees, EPR fees, penalties and marketplace orders appear here when another organisation invoices yours." />}
          items={rows.map((r) => ({
            key: r.id, text: `${r.number} ${r.issuer} ${r.kindLabel} ${r.display}`, facets: { status: r.display, kind: r.kindLabel }, sort: { recent: r.issueDate, amount: r.total, owed: r.owed },
            node: (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span><span className="font-medium">{r.number}</span><span className="text-muted"> · {r.kindLabel} · {r.issuer} · {fmtDate(r.issueDate)} · {fmtKes(r.total)}</span></span>
                <span className="inline-flex items-center gap-3"><StatusBadge status={r.display} /><a className="text-primary underline dark:text-ink" href={`/api/pdf/invoice/${r.id}`}>PDF</a><Link className="text-primary underline dark:text-ink" href={`/verify/${r.verifyToken}`}>Check</Link></span>
              </li>
            ),
          }))} />
      </Section>
    </>
  );
}
