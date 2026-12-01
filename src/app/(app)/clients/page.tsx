import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { clientsOverview, SEGMENTS } from '@/server/business/clients';
import { billingPeriod } from '@/domain/finance';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { createClientAction, runBillingAction, savePlanAction } from '@/app/actions/business';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Clients' };
const seg = SEGMENTS.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }));

export default async function ClientsPage() {
  const u = await requireCan('clients:read');
  const { rows, plans } = await clientsOverview(u);
  const active = rows.filter((r) => r.status === 'active');
  const canWrite = can(u.role, 'clients:write') && !!u.orgId, canBill = can(u.role, 'finance:write');
  const planOptions = plans.filter((p) => p.active).map((p) => ({ value: p.id, label: `${p.name} · ${fmtKes(p.priceKes)} ${p.billing}` }));
  const clientFields = [
    { name: 'name', label: 'Client name', span: 2 as const }, { name: 'segment', label: 'Segment', type: 'select' as const, required: true, options: seg, value: 'commercial' },
    { name: 'planId', label: 'Service plan', type: 'select' as const, options: planOptions }, { name: 'location', label: 'Location', placeholder: 'Nyali, Mombasa' },
    { name: 'contactName', label: 'Contact person' }, { name: 'contactPhone', label: 'Contact phone', type: 'tel' as const, placeholder: '0712 345 678' }, { name: 'contactEmail', label: 'Contact email', type: 'email' as const },
    { name: 'lat', label: 'Latitude', type: 'number' as const, hint: 'Optional. Used for route planning.' }, { name: 'lon', label: 'Longitude', type: 'number' as const },
  ];
  return (
    <>
      <PageHeader title="Clients" description="The estates, markets, schools and businesses you collect from, the plan each is on, and what they owe."
        actions={<>
          {canBill && <FormDialog trigger="Prepare monthly invoices" icon={false} title="Prepare monthly invoices" description="Prepares a draft invoice for every active client on a plan. Nothing is sent: finance reviews the drafts under Invoices, then approves and sends them. This also happens by itself on the 1st for the month just ended. Clients already billed are skipped, so it is safe to run twice." action={runBillingAction} submit="Prepare drafts" fields={[{ name: 'period', label: 'Month', type: 'text', value: billingPeriod(), hint: 'Format YYYY-MM. The month just ended by default.' }]} />}
          {canWrite && <FormDialog trigger="Add client" title="Add a client" action={createClientAction} submit="Add client" fields={clientFields} />}
        </>} />
      <Ledger items={[
        { label: 'Active clients', value: String(active.length) },
        { label: 'Monthly recurring revenue', value: fmtKes(active.reduce((a, r) => a + r.monthly, 0)) },
        { label: 'Outstanding', value: fmtKes(rows.reduce((a, r) => a + r.owed, 0)), tone: 'primary' },
        { label: 'Clients with late invoices', value: String(rows.filter((r) => r.late > 0).length), tone: 'warn' },
      ]} />
      <Section title="All clients">
        <DataTable exportName="clients" searchPlaceholder="Search clients" filters={[{ key: 'segment', label: 'Segment' }, { key: 'status', label: 'Status' }]} rowHref="/clients/{id}" defaultSort={{ key: 'name', dir: 'asc' }}
          columns={[{ key: 'name', header: 'Client', sub: 'location' }, { key: 'segment', header: 'Segment', hideBelow: 'md' }, { key: 'plan', header: 'Plan', hideBelow: 'sm' }, { key: 'kg', header: 'Collected', format: 'kg', align: 'right', hideBelow: 'lg' }, { key: 'owed', header: 'Owes', format: 'kes', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={rows} empty="No clients yet. Add the first one to start billing." />
      </Section>
      <Section title="Service plans" description="Prices are per client, per billing period, before VAT."
        actions={canWrite && <FormDialog trigger="New plan" title="New service plan" action={savePlanAction} submit="Save plan" fields={[{ name: 'name', label: 'Plan name' }, { name: 'segment', label: 'Segment', type: 'select', required: true, options: seg, value: 'commercial' }, { name: 'priceKes', label: 'Price (KES)', type: 'number' }, { name: 'billing', label: 'Billed', type: 'select', required: true, value: 'per month', options: [{ value: 'per month', label: 'Per month' }, { value: 'per pickup', label: 'Per pickup' }] }, { name: 'description', label: 'Description', type: 'textarea', rows: 2 }, { name: 'features', label: 'What is included', type: 'textarea', rows: 3, hint: 'One item per line.' }]} />}>
        {plans.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{plans.map((p) => (
          <Panel key={p.id} className="grid content-between gap-3">
            <div><div className="flex items-start justify-between gap-2"><h3 className="text-lg">{p.name}</h3>{!p.active && <StatusBadge status="closed" />}</div>
              <p className="num mt-1 text-2xl font-bold">{fmtKes(p.priceKes)}<span className="ml-1 text-sm font-medium text-muted">{p.billing}</span></p>
              <p className="mt-1 text-sm text-muted">{p.description}</p>
              <ul className="mt-2 grid gap-0.5 text-sm">{p.features.map((f) => <li key={f}>{f}</li>)}</ul></div>
            {canWrite && <FormDialog trigger="Edit plan" icon={false} size="sm" title={`Edit ${p.name}`} action={savePlanAction} submit="Save plan" hidden={{ id: p.id }} fields={[{ name: 'name', label: 'Plan name', value: p.name }, { name: 'segment', label: 'Segment', type: 'select', required: true, options: seg, value: p.segment }, { name: 'priceKes', label: 'Price (KES)', type: 'number', value: p.priceKes }, { name: 'billing', label: 'Billed', type: 'select', required: true, value: p.billing, options: [{ value: 'per month', label: 'Per month' }, { value: 'per pickup', label: 'Per pickup' }] }, { name: 'description', label: 'Description', type: 'textarea', rows: 2, value: p.description ?? '' }, { name: 'features', label: 'What is included', type: 'textarea', rows: 3, value: p.features.join('\n') }, { name: 'active', label: 'Available to new clients', type: 'select', required: true, value: String(p.active), options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] }]} />}
          </Panel>))}</div> : <EmptyState title="No plans yet" description="Create a plan so clients can be billed." />}
      </Section>
    </>
  );
}
