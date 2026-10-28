import { requireCan } from '@/server/auth/session';
import { listIncoming, listTickets } from '@/server/queries/chain';
import { PageHeader, Ledger, Section, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { fmtInt, fmtKg } from '@/lib/utils';
import { Scale } from 'lucide-react';

export const metadata = { title: 'Receiving' };

export default async function ReceivingPage() {
  const u = await requireCan('manifests:receive');
  const [incoming, tickets] = await Promise.all([listIncoming(u), listTickets(u)]);
  const incKg = incoming.reduce((a, r) => a + r.declaredKg, 0);
  const todayStart = new Date(); todayStart.setUTCHours(0, 0, 0, 0);
  const today = tickets.filter((x) => x.weighedAt >= todayStart);
  const net = fmtKg(tickets.reduce((a, x) => a + x.netKg, 0));
  const inc = fmtKg(incKg);
  return (
    <>
      <PageHeader title="Receiving" description="Loads on their way to your facilities, and the weighbridge tickets you have issued." />
      <Ledger items={[
        { label: 'Loads on the way', value: fmtInt(incoming.length), tone: incoming.length ? 'primary' : undefined },
        { label: 'Expected weight', value: inc.value, unit: inc.unit },
        { label: 'Weighed in today', value: fmtInt(today.length) },
        { label: 'Weighed in, all time', value: net.value, unit: net.unit, note: `${fmtInt(tickets.length)} tickets` },
      ]} />
      <Section title="Incoming loads" description="Open a load to weigh it in and sign for it.">
        {incoming.length === 0 ? <EmptyState icon={Scale} title="Nothing on the way" description="When a carrier dispatches a manifest to one of your facilities it appears here." /> : (
          <DataTable rowHref="/manifests/{id}" searchPlaceholder="Search manifest or carrier"
            columns={[{ key: 'code', header: 'Manifest', format: 'code' }, { key: 'dispatchedAt', header: 'Dispatched', format: 'datetime' }, { key: 'stream', header: 'Stream', format: 'stream' }, { key: 'carrier', header: 'Carrier' }, { key: 'vehicleReg', header: 'Vehicle', hideBelow: 'md', sub: 'driver' }, { key: 'destination', header: 'Facility', hideBelow: 'lg' }, { key: 'declaredKg', header: 'Declared', format: 'kg', align: 'right' }]}
            rows={incoming.map((r) => ({ ...r, dispatchedAt: r.dispatchedAt?.toISOString() ?? null }))} />
        )}
      </Section>
      <Section title="Weighbridge tickets">
        <DataTable dateKey="weighedAt" dateLabel="Weighed" exportName="weighbridge-tickets" defaultSort={{ key: 'weighedAt', dir: 'desc' }} searchPlaceholder="Search ticket or vehicle"
          columns={[{ key: 'ticketNo', header: 'Ticket', format: 'code' }, { key: 'weighedAt', header: 'Weighed', format: 'datetime' }, { key: 'vehicleReg', header: 'Vehicle' }, { key: 'wasteType', header: 'Stream', format: 'stream', hideBelow: 'md' }, { key: 'grossKg', header: 'Gross', format: 'kg', align: 'right', hideBelow: 'md' }, { key: 'tareKg', header: 'Tare', format: 'kg', align: 'right', hideBelow: 'md' }, { key: 'netKg', header: 'Net', format: 'kg', align: 'right', total: true }, { key: 'manifestCode', header: 'Manifest', href: '/manifests/{manifestId}', hideBelow: 'lg' }]}
          rows={tickets.map((x) => ({ ...x, weighedAt: x.weighedAt.toISOString() }))} />
      </Section>
    </>
  );
}
