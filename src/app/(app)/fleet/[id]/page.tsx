import Link from 'next/link';
import { MapPinned } from 'lucide-react';
import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { vehicleDetail } from '@/server/fleet/vehicles';
import { vehicleTrackers, nairobiToday } from '@/server/fleet/tracking';
import { INSPECTION_ITEMS } from '@/domain/routing';
import { PageHeader, Ledger, Section, Panel, KeyValue } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { StatusBadge, Badge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { RotateKeyButton, SecretFormDialog } from '@/components/secret-reveal';
import { buttonVariants } from '@/components/ui/button';
import { addDeviceAction, inspectionAction, logExpenseAction, removeDeviceAction, rotateDeviceKeyAction, setDeviceStatusAction, updateVehicleAction } from '@/app/actions/fleet';
import { fmtDate, fmtDateTime, fmtInt, fmtKes, kgText, timeAgo } from '@/lib/utils';

export const metadata = { title: 'Vehicle' };

export default async function VehiclePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('fleet:read');
  const { id } = await params;
  const d = await vehicleDetail(u, id);
  if (!d) notFound();
  const { v } = d;
  const trackers = await vehicleTrackers(u, id);
  const canWrite = can(u.role, 'fleet:write');
  const canInspect = ['waste_collector', 'fleet_manager', 'administrator', 'platform_admin'].includes(u.role);
  return (
    <>
      <PageHeader back={{ href: '/fleet', label: 'All vehicles' }} title={v.reg} description={<span className="inline-flex items-center gap-2">{[v.make, v.model].filter(Boolean).join(' ') || v.type} <StatusBadge status={v.status} /></span>}
        actions={<>
          <Link href={`/fleet/${v.id}/track?date=${nairobiToday()}`} className={buttonVariants({ variant: 'secondary' })}><MapPinned className="size-4" aria-hidden /> Today's track</Link>
          {canInspect && <FormDialog trigger="Start inspection" icon={false} title={`Inspect ${v.reg}`} description="Tick what is in good order. Leave a box clear if something is wrong; a failed safety item takes the vehicle off the road." action={inspectionAction} hidden={{ vehicleId: v.id }} submit="Submit inspection" fields={[...INSPECTION_ITEMS.map((i) => ({ name: `i_${i.key}`, label: i.label + (i.critical ? ' (safety)' : ''), type: 'checkbox' as const, value: 1 })), { name: 'notes', label: 'What is wrong?', type: 'textarea' as const, hint: 'Required if a safety item fails.' }]} />}
          {canWrite && <FormDialog trigger="Log a cost" icon={false} title="Log a cost" action={logExpenseAction} hidden={{ vehicleId: v.id }} submit="Save cost" fields={[{ name: 'type', label: 'Type', type: 'select', required: true, value: 'fuel', options: [{ value: 'fuel', label: 'Fuel' }, { value: 'maintenance', label: 'Maintenance' }, { value: 'insurance', label: 'Insurance' }, { value: 'other', label: 'Other' }] }, { name: 'amountKes', label: 'Amount (KES)', type: 'number' }, { name: 'spentOn', label: 'Date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { name: 'litres', label: 'Litres', type: 'number' }, { name: 'odometerKm', label: 'Odometer (km)', type: 'number' }, { name: 'note', label: 'Note', span: 2 }]} />}
          {canWrite && <FormDialog trigger="Edit" icon={false} title={`Edit ${v.reg}`} action={updateVehicleAction} hidden={{ id: v.id }} resetOnSuccess={false} submit="Save" fields={[{ name: 'reg', label: 'Registration', value: v.reg }, { name: 'type', label: 'Type', type: 'select', required: true, value: v.type, options: [{ value: 'truck', label: 'Truck' }, { value: 'pickup', label: 'Pickup' }, { value: 'van', label: 'Van' }, { value: 'tuk_tuk', label: 'Tuk-tuk' }, { value: 'cart', label: 'Handcart' }] }, { name: 'status', label: 'Status', type: 'select', required: true, value: v.status, options: [{ value: 'active', label: 'Active' }, { value: 'maintenance', label: 'In maintenance' }, { value: 'retired', label: 'Retired' }] }, { name: 'capacityKg', label: 'Capacity (kg)', type: 'number', value: v.capacityKg }, { name: 'make', label: 'Make', value: v.make ?? '' }, { name: 'model', label: 'Model', value: v.model ?? '' }, { name: 'nemaPermitNo', label: 'NEMA permit no.', value: v.nemaPermitNo ?? '' }, { name: 'nemaPermitExpiry', label: 'Permit expires', type: 'date', value: v.nemaPermitExpiry ?? '' }, { name: 'inspectionExpiry', label: 'Inspection expires', type: 'date', value: v.inspectionExpiry ?? '' }, { name: 'insuranceExpiry', label: 'Insurance expires', type: 'date', value: v.insuranceExpiry ?? '' }]} />}
        </>} />
      <Ledger items={[{ label: 'Odometer', value: fmtInt(v.odometerKm), unit: 'km' }, { label: 'Capacity', value: kgText(v.capacityKg) }, { label: 'Fuel economy', value: d.kmPerLitre ? String(d.kmPerLitre) : '–', unit: d.kmPerLitre ? 'km per litre' : undefined, note: d.kmPerLitre ? undefined : 'Needs two fuel logs with odometer' }, { label: 'Total recorded costs', value: fmtKes(d.total) }]} />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="mb-3 text-xl">Papers</h2>
          <ul className="grid gap-2 text-sm">{d.expiries.length ? d.expiries.map((e) => <li key={e.what} className="flex items-center justify-between gap-2"><span>{e.what}</span><span className="inline-flex items-center gap-2">{fmtDate(e.date)} <Badge tone={e.state === 'expired' ? 'danger' : e.state === 'soon' ? 'warn' : 'ok'}>{e.state === 'expired' ? `Expired ${-e.days} days ago` : e.state === 'soon' ? `${e.days} days left` : 'Valid'}</Badge></span></li>) : <li className="text-muted">No dates recorded yet.</li>}</ul>
          <div className="mt-4"><KeyValue cols={2} items={[{ label: 'NEMA permit', value: v.nemaPermitNo }, { label: 'Last seen', value: v.lastSeenAt ? fmtDateTime(v.lastSeenAt) : 'No position yet' }]} /></div></Panel>
        <Panel><h2 className="mb-3 text-xl">Recent inspections</h2>
          {d.inspections.length ? <ul className="divide-y divide-line text-sm">{d.inspections.map(({ i, driver }) => <li key={i.id} className="flex items-start justify-between gap-3 py-2"><div><p>{fmtDateTime(i.createdAt)} · {driver ?? 'Unknown'}</p>{i.notes && <p className="text-muted">{i.notes}</p>}</div><StatusBadge status={i.passed ? 'passed' : 'failed'} /></li>)}</ul> : <p className="text-sm text-muted">No inspections yet.</p>}</Panel>
      </div>
      <Section title="Tracker" description="A tracker fitted to the vehicle reports its position to EcoImpact. Without one, the driver's phone reports while the route page is open.">
        <Panel className="grid gap-3 text-sm">
          <p className="text-muted">{trackers?.lastFix ? `Last position ${timeAgo(trackers.lastFix.at)}, from ${trackers.lastFix.source === 'device' ? 'a tracker' : "the driver's phone"}. ${trackers.fixesToday} position${trackers.fixesToday === 1 ? '' : 's'} today.` : 'No position has been received yet.'}</p>
          {trackers && trackers.devices.length > 0 && <ul className="divide-y divide-line rounded-md border border-line">{trackers.devices.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2"><span className="num font-semibold">{x.code}</span><Badge tone={x.status === 'active' ? 'ok' : 'neutral'}>{x.status === 'active' ? 'On' : 'Switched off'}</Badge><span className="text-muted">{x.lastSeenAt ? `reported ${timeAgo(x.lastSeenAt)}` : 'has not reported yet'}</span></div>
              {canWrite && <div className="flex flex-wrap gap-2">
                <RotateKeyButton action={rotateDeviceKeyAction} id={x.id} usage="tracker">New key</RotateKeyButton>
                <ActionButton action={setDeviceStatusAction} values={{ id: x.id, vehicleId: v.id, status: x.status === 'active' ? 'revoked' : 'active' }}>{x.status === 'active' ? 'Switch off' : 'Switch on'}</ActionButton>
                <ActionButton action={removeDeviceAction} values={{ id: x.id, vehicleId: v.id }}>Remove</ActionButton>
              </div>}
            </li>))}</ul>}
          {canWrite && <div><SecretFormDialog trigger="Add a tracker" usage="tracker" title={`Add a tracker to ${v.reg}`} description="You will get a key to set in the tracker or its provider's platform. It is shown once." action={addDeviceAction} submit="Add tracker" hidden={{ vehicleId: v.id }} fields={[{ name: 'code', label: 'Tracker number', hint: 'The number the tracker sends as its own, such as its terminal number or IMEI.', placeholder: 'T-1001', span: 2 }]} /></div>}
        </Panel>
      </Section>
      <Section title="Costs"><DataTable pageSize={10} defaultSort={{ key: 'spentOn', dir: 'desc' }} columns={[{ key: 'spentOn', header: 'Date', format: 'date' }, { key: 'type', header: 'Type' }, { key: 'amountKes', header: 'Amount', format: 'kes', align: 'right' }, { key: 'litres', header: 'Litres', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'odometerKm', header: 'Odometer', format: 'int', align: 'right', hideBelow: 'md' }, { key: 'note', header: 'Note', hideBelow: 'lg' }]} rows={d.expenses} empty="No costs recorded." /></Section>
      <Section title="Routes"><DataTable pageSize={6} rowHref="/routes/{id}" columns={[{ key: 'code', header: 'Route', format: 'code' }, { key: 'name', header: 'Name' }, { key: 'plannedFor', header: 'Date', format: 'date' }, { key: 'distanceKm', header: 'Distance', format: 'dec', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]} rows={d.routes} empty="This vehicle has not been on a route yet." /></Section>
    </>
  );
}
