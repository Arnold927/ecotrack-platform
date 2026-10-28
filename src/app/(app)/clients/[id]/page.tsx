import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { clientDetail, SEGMENTS } from '@/server/business/clients';
import { PageHeader, Ledger, Section, Panel, KeyValue } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { StreamBar } from '@/components/streams';
import { StatusBadge } from '@/components/ui/badge';
import { FormDialog, ActionButton } from '@/components/quick-form';
import { createInvoiceAction, grantPortalAction, setClientStatusAction, updateClientAction } from '@/app/actions/business';
import { fmtDateTime, fmtKes, kgText } from '@/lib/utils';
import type { StreamKey } from '@/lib/utils';

export const metadata = { title: 'Client' };

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('clients:read');
  const { id } = await params;
  const d = await clientDetail(u, id);
  if (!d) notFound();
  const { client: c } = d;
  const canWrite = can(u.role, 'clients:write');
  const owed = d.invoices.filter((i) => ['sent', 'partially_paid'].includes(i.status)).reduce((a, i) => a + i.total - i.amountPaid, 0);
  const totalKg = d.collections.reduce((a, x) => a + x.weightKg, 0);
  const seg = SEGMENTS.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }));
  return (
    <>
      <PageHeader back={{ href: '/clients', label: 'All clients' }} title={c.name} description={<span className="inline-flex items-center gap-2">{c.location ?? 'No location'} <StatusBadge status={c.status} /></span>}
        actions={canWrite && <>
          {can(u.role, 'finance:write') && <FormDialog trigger="Create invoice" title={`Invoice ${c.name}`} description="For work outside the monthly plan. VAT is added." action={createInvoiceAction} hidden={{ clientId: c.id }} submit="Issue invoice" fields={[{ name: 'description', label: 'What is being billed', span: 2 }, { name: 'qty', label: 'Quantity', type: 'number', value: 1 }, { name: 'unitPrice', label: 'Unit price (KES)', type: 'number' }, { name: 'dueInDays', label: 'Due in (days)', type: 'number', value: 14 }]} />}
          <FormDialog trigger="Edit" icon={false} title="Edit client" action={updateClientAction} hidden={{ id: c.id }} submit="Save" resetOnSuccess={false} fields={[{ name: 'name', label: 'Client name', value: c.name, span: 2 }, { name: 'segment', label: 'Segment', type: 'select', required: true, options: seg, value: c.segment }, { name: 'planId', label: 'Service plan', type: 'select', value: c.planId ?? '', options: d.plans.map((p) => ({ value: p.id, label: `${p.name} · ${fmtKes(p.priceKes)}` })) }, { name: 'location', label: 'Location', value: c.location ?? '' }, { name: 'contactName', label: 'Contact person', value: c.contactName ?? '' }, { name: 'contactPhone', label: 'Contact phone', type: 'tel', value: c.contactPhone ?? '' }, { name: 'contactEmail', label: 'Contact email', type: 'email', value: c.contactEmail ?? '' }, { name: 'lat', label: 'Latitude', type: 'number', value: c.lat ?? '' }, { name: 'lon', label: 'Longitude', type: 'number', value: c.lon ?? '' }, { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes ?? '' }]} />
          {c.status === 'active' ? <ActionButton action={setClientStatusAction} values={{ id: c.id, status: 'paused' }}>Pause service</ActionButton> : <ActionButton action={setClientStatusAction} values={{ id: c.id, status: 'active' }} variant="primary">Resume service</ActionButton>}
        </>} />
      <Ledger items={[{ label: 'Plan', value: d.plan?.name ?? 'None', note: d.plan ? `${fmtKes(d.plan.priceKes)} ${d.plan.billing}` : undefined }, { label: 'Collected', value: kgText(totalKg), note: `${d.collections.length} recent pickups` }, { label: 'Outstanding', value: fmtKes(owed), tone: 'primary' }, { label: 'Loyalty points', value: String(c.loyaltyPoints) }]} />
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel><KeyValue cols={2} items={[{ label: 'Segment', value: c.segment }, { label: 'Contact', value: c.contactName }, { label: 'Phone', value: c.contactPhone }, { label: 'Email', value: c.contactEmail }, { label: 'Notes', value: c.notes }]} />
          {d.byStream.length > 0 && <div className="mt-5"><p className="mb-2 text-sm text-muted">What they put out</p><StreamBar data={d.byStream.map((s) => ({ stream: s.stream as StreamKey, kg: s.kg }))} /></div>}</Panel>
        <Panel>
          <h2 className="text-xl">Client portal</h2>
          {d.portal ? <p className="mt-1 text-sm text-muted">Signs in as {d.portal.email}. {d.portal.lastLoginAt ? `Last seen ${fmtDateTime(d.portal.lastLoginAt)}.` : 'Has not signed in yet.'}</p>
            : <><p className="mt-1 text-sm text-muted">Give the client a sign-in to see pickups, pay invoices and download their impact report.</p>
              {canWrite && can(u.role, 'users:manage') ? <div className="mt-3"><FormDialog trigger="Create portal sign-in" icon={false} size="sm" title="Create portal sign-in" action={grantPortalAction} hidden={{ clientId: c.id }} submit="Create sign-in" fields={[{ name: 'email', label: 'Email', type: 'email', value: c.contactEmail ?? '' }, { name: 'password', label: 'Temporary password', type: 'text', hint: 'At least 10 characters. Ask the client to change it after signing in.' }]} /></div> : <p className="mt-2 text-sm text-muted">An administrator can create the sign-in.</p>}</>}
        </Panel>
      </div>
      <Section title="Invoices"><DataTable pageSize={8} rowHref="/finance/invoices/{id}" columns={[{ key: 'number', header: 'Invoice', format: 'code' }, { key: 'issueDate', header: 'Issued', format: 'date' }, { key: 'dueDate', header: 'Due', format: 'date', hideBelow: 'sm' }, { key: 'total', header: 'Total', format: 'kes', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]} rows={d.invoices} empty="No invoices yet." /></Section>
      <Section title="Recent pickups"><DataTable dateKey="collectedAt" dateLabel="Collected" pageSize={8} rowHref="/collections/{id}" columns={[{ key: 'code', header: 'Pickup', format: 'code' }, { key: 'collectedAt', header: 'When', format: 'datetime' }, { key: 'stream', header: 'Stream', format: 'stream' }, { key: 'weightKg', header: 'Weight', format: 'kg', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]} rows={d.collections} empty="No pickups recorded for this client." /></Section>
    </>
  );
}
