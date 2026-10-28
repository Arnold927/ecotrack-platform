import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { portalHome } from '@/server/portal';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { StreamBar } from '@/components/streams';
import { StreamTag, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { fmtDate, fmtDec, fmtKes, fmtKg, firstName, type StreamKey } from '@/lib/utils';
import { Home } from 'lucide-react';

export const metadata = { title: 'Your service' };

export default async function PortalHome() {
  const u = await requireCan('portal:client');
  const d = await portalHome(u);
  if (!d) return <><PageHeader title="Your service" /><EmptyState icon={Home} title="Your account is not linked to a client yet" description="Ask your service provider to link your sign-in to your client record." /></>;
  const kg = fmtKg(d.totalKg);
  return (
    <>
      <PageHeader title={`Hello, ${firstName(u.name)}`} description={`${d.me.c.name} · served by ${d.me.org}${d.me.plan ? ` · ${d.me.plan.name}` : ''}`}
        actions={<Button asChild variant="action" size="lg"><Link href="/portal/pickups">Request a pickup</Link></Button>} />
      <Ledger items={[
        { label: 'Next pickup', value: d.next ? fmtDate(d.next.date) : 'Not scheduled', note: d.next?.eta ? `About ${new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(d.next.eta)}` : d.requests.length ? `${d.requests.length} request${d.requests.length === 1 ? '' : 's'} waiting` : undefined, href: '/portal/pickups' },
        { label: 'To pay', value: fmtKes(d.owed), tone: d.lateInvoices ? 'danger' : d.owed ? 'warn' : 'ok', note: d.lateInvoices ? `${d.lateInvoices} overdue` : d.openInvoices ? `${d.openInvoices} open` : 'All paid', href: '/portal/invoices' },
        { label: 'Collected, 30 days', value: kg.value, unit: kg.unit, href: '/portal/impact' },
        { label: 'Sent for recovery', value: fmtDec(d.recoveryShare * 100, 0), unit: '%', tone: 'ok', href: '/portal/impact' },
      ]} />
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        <Section title="Last 30 days" className="mt-0"><StreamBar data={d.byStream as { stream: StreamKey; kg: number }[]} /></Section>
        <Section title="Recent pickups" className="mt-0"><Panel padded={false}>{d.recent.length ? <ul className="divide-y divide-line text-sm">{d.recent.map((r) => <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-2.5"><span className="inline-flex items-center gap-3"><StreamTag stream={r.stream as StreamKey} /><span className="num">{fmtKg(r.kg).value} {fmtKg(r.kg).unit}</span></span><span className="text-muted">{fmtDate(r.at)}</span></li>)}</ul> : <p className="px-4 py-6 text-sm text-muted">No pickups recorded yet.</p>}</Panel></Section>
      </div>
      {(d.requests.length > 0 || d.openTickets > 0) && <Section title="In progress"><Panel padded={false}><ul className="divide-y divide-line text-sm">
        {d.requests.map((r) => <li key={r.id} className="flex items-center justify-between gap-2 px-4 py-3"><span>Pickup requested for {fmtDate(r.preferredDate)}</span><StatusBadge status="pending" /></li>)}
        {d.openTickets > 0 && <li className="flex items-center justify-between gap-2 px-4 py-3"><Link className="text-primary underline dark:text-ink" href="/portal/support">{d.openTickets} support {d.openTickets === 1 ? 'ticket' : 'tickets'} open</Link></li>}
      </ul></Panel></Section>}
    </>
  );
}
