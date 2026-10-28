import { requireCan } from '@/server/auth/session';
import { portalPickups } from '@/server/portal';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { cancelPickupAction, requestPickupAction } from '@/app/actions/work';
import { fmtDate, STREAM_LABEL } from '@/lib/utils';
import { CalendarClock } from 'lucide-react';

export const metadata = { title: 'Pickups' };

export default async function PortalPickups() {
  const u = await requireCan('portal:client');
  const d = await portalPickups(u);
  if (!d) return <EmptyState icon={CalendarClock} title="Not linked to a client yet" />;
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="Pickups" description="Ask for an extra pickup and see everything we have collected from you. Each pickup has a tag you can scan to follow it to the recycler."
        actions={<FormDialog trigger="Request a pickup" title="Request a pickup" description="We will confirm the date once it is on a route." action={requestPickupAction} submit="Send request" fields={[{ name: 'preferredDate', label: 'Preferred day', type: 'date', value: tomorrow }, { name: 'stream', label: 'What is it', type: 'select', required: true, value: 'general', options: Object.entries(STREAM_LABEL).map(([value, label]) => ({ value, label })) }, { name: 'estKg', label: 'Roughly how many kg', type: 'number' }, { name: 'note', label: 'Anything we should know', type: 'textarea', rows: 3 }]} />} />
      {d.requests.length > 0 && <Section title="Your requests"><Panel padded={false}><ul className="divide-y divide-line text-sm">{d.requests.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span>{STREAM_LABEL[r.stream as keyof typeof STREAM_LABEL]} on {fmtDate(r.preferredDate)}{r.estKg ? `, about ${r.estKg} kg` : ''}{r.note ? <span className="text-muted"> · {r.note}</span> : null}</span>
          <span className="inline-flex items-center gap-2"><StatusBadge status={r.status === 'requested' ? 'pending' : r.status} />{r.status === 'requested' && <ActionButton action={cancelPickupAction} values={{ id: r.id }}>Cancel</ActionButton>}</span></li>))}</ul></Panel></Section>}
      <Section title="Collected from you">
        <DataTable dateKey="at" dateLabel="When" rowHref="/verify/{id}" defaultSort={{ key: 'at', dir: 'desc' }} pageSize={15} columns={[{ key: 'code', header: 'Pickup', format: 'code' }, { key: 'at', header: 'When', format: 'datetime' }, { key: 'stream', header: 'Waste', format: 'stream' }, { key: 'kg', header: 'Weight', format: 'kg', align: 'right' }, { key: 'status', header: 'Status', format: 'status', hideBelow: 'sm' }]} rows={d.history.map((h) => ({ ...h, id: h.tag }))} empty="Nothing has been collected yet." />
        <p className="mt-2 text-sm text-muted">Choose a pickup to see its public record and follow it to the recycler.</p>
      </Section>
    </>
  );
}
