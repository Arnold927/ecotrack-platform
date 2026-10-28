import Link from 'next/link';
import { Car } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { fleetOverview } from '@/server/fleet/vehicles';
import { PageHeader, Ledger, Section, EmptyState } from '@/components/page';
import { StatusBadge, Badge } from '@/components/ui/badge';
import { FilteredList } from '@/components/filtered-list';
import { FormDialog } from '@/components/quick-form';
import { createVehicleAction, logExpenseAction } from '@/app/actions/fleet';
import { fmtDate, fmtInt, fmtKes, kgText } from '@/lib/utils';

export const metadata = { title: 'Vehicles' };
const TYPES = [{ value: 'truck', label: 'Truck' }, { value: 'pickup', label: 'Pickup' }, { value: 'van', label: 'Van' }, { value: 'tuk_tuk', label: 'Tuk-tuk' }, { value: 'cart', label: 'Handcart' }];

export default async function FleetPage() {
  const u = await requireCan('fleet:read');
  const fleet = await fleetOverview(u);
  const canWrite = can(u.role, 'fleet:write');
  const flagged = fleet.filter((f) => f.worst !== 'ok');
  const expenseFields = [{ name: 'vehicleId', label: 'Vehicle', type: 'select' as const, required: true, options: fleet.map((f) => ({ value: f.v.id, label: f.v.reg })) }, { name: 'type', label: 'Type', type: 'select' as const, required: true, value: 'fuel', options: [{ value: 'fuel', label: 'Fuel' }, { value: 'maintenance', label: 'Maintenance' }, { value: 'insurance', label: 'Insurance' }, { value: 'other', label: 'Other' }] }, { name: 'amountKes', label: 'Amount (KES)', type: 'number' as const }, { name: 'spentOn', label: 'Date', type: 'date' as const, value: new Date().toISOString().slice(0, 10) }, { name: 'litres', label: 'Litres', type: 'number' as const, hint: 'For fuel.' }, { name: 'odometerKm', label: 'Odometer (km)', type: 'number' as const }, { name: 'note', label: 'Note', span: 2 as const }];
  return (
    <>
      <PageHeader title="Vehicles" description="Every vehicle, its permits and insurance, and what it costs to run. Expired papers and failed inspections take a vehicle out of service planning."
        actions={canWrite && <>
          <FormDialog trigger="Log a cost" icon={false} title="Log a vehicle cost" description="Fuel at the pump, a repair, a fine. It posts to the books as an expense paid from cash." action={logExpenseAction} submit="Save cost" fields={expenseFields} />
          <FormDialog trigger="Add vehicle" title="Add a vehicle" action={createVehicleAction} submit="Add vehicle" fields={[{ name: 'reg', label: 'Registration', placeholder: 'KDK 482T' }, { name: 'type', label: 'Type', type: 'select', required: true, value: 'truck', options: TYPES }, { name: 'make', label: 'Make' }, { name: 'model', label: 'Model' }, { name: 'capacityKg', label: 'Capacity (kg)', type: 'number' }, { name: 'nemaPermitNo', label: 'NEMA vehicle permit no.' }, { name: 'nemaPermitExpiry', label: 'Permit expires', type: 'date' }, { name: 'inspectionExpiry', label: 'Inspection expires', type: 'date' }, { name: 'insuranceExpiry', label: 'Insurance expires', type: 'date' }]} />
        </>} />
      <Ledger items={[{ label: 'Vehicles', value: String(fleet.length) }, { label: 'Available', value: String(fleet.filter((f) => f.v.status === 'active' && f.worst !== 'expired').length), tone: 'ok' }, { label: 'Papers expiring or expired', value: String(flagged.length), tone: 'warn' }, { label: 'Running cost, last 90 days', value: fmtKes(fleet.reduce((a, f) => a + f.cost90, 0)) }]} />
      <Section title="Fleet">
        <FilteredList noun="vehicle" placeholder="Search registration, make or model"
          facets={[{ key: 'status', label: 'Status' }, { key: 'papers', label: 'Papers', labels: { ok: 'All valid', soon: 'Expiring soon', expired: 'Expired' }, order: ['expired', 'soon', 'ok'] }]}
          sorts={[{ key: 'reg', label: 'Registration', dir: 'asc' }, { key: 'papers', label: 'Papers needing attention', dir: 'desc' }, { key: 'cost', label: 'Highest running cost', dir: 'desc' }, { key: 'odo', label: 'Highest mileage', dir: 'desc' }]}
          empty={<EmptyState icon={Car} title="No vehicles yet" description="Add your first vehicle to plan routes and track costs." />}
          items={fleet.map(({ v, expiries, cost90, lastInspection, worst }) => ({ key: v.id, text: `${v.reg} ${v.make ?? ''} ${v.model ?? ''} ${v.type} ${v.status}`, facets: { status: v.status, papers: worst }, sort: { reg: v.reg, cost: cost90, odo: v.odometerKm, papers: worst === 'expired' ? 2 : worst === 'soon' ? 1 : 0 }, node: (
          <Link key={v.id} href={`/fleet/${v.id}`} className="block rounded-md border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-primary-soft/40">
            <div className="flex items-start justify-between gap-2"><div><h3 className="text-lg tracking-wide">{v.reg}</h3><p className="text-sm text-muted">{[v.make, v.model].filter(Boolean).join(' ') || v.type} · {kgText(v.capacityKg)}</p></div><StatusBadge status={v.status} /></div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm"><dt className="text-muted">Odometer</dt><dd className="num text-right">{fmtInt(v.odometerKm)} km</dd><dt className="text-muted">Cost, 90 days</dt><dd className="num text-right">{fmtKes(cost90)}</dd><dt className="text-muted">Last inspection</dt><dd className="text-right">{lastInspection ? (lastInspection.passed ? 'Passed' : 'Failed') : 'None'}</dd></dl>
            <div className="mt-3 flex flex-wrap gap-1.5">{expiries.filter((e) => e.state !== 'ok').map((e) => <Badge key={e.what} tone={e.state === 'expired' ? 'danger' : 'warn'}>{e.what} {e.state === 'expired' ? 'expired' : `ends ${fmtDate(e.date)}`}</Badge>)}{!expiries.some((e) => e.state !== 'ok') && <Badge tone="ok">Papers valid</Badge>}</div>
          </Link>) }))} />
      </Section>
    </>
  );
}
