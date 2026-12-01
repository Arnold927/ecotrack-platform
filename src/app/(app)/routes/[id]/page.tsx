import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { routeDetail } from '@/server/fleet/routes';
import { GOALS } from '@/domain/routing';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { MapView } from '@/components/map';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { PositionReporter } from '@/components/position-reporter';
import { cancelRouteAction, completeStopAction, reoptimiseAction, startRouteAction } from '@/app/actions/fleet';
import { fmtDate, fmtDateTime, kgText } from '@/lib/utils';

export const metadata = { title: 'Route' };

export default async function RoutePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('routes:read');
  const { id } = await params;
  const d = await routeDetail(u, id);
  if (!d) notFound();
  const { r, stops, depot } = d;
  const canWrite = can(u.role, 'fleet:write');
  const mayRun = canWrite || r.driverId === u.id;
  const line: [number, number][] = [...(depot ? [[depot.lat, depot.lon] as [number, number]] : []), ...stops.map((s) => [s.lat, s.lon] as [number, number]), ...(depot ? [[depot.lat, depot.lon] as [number, number]] : [])];
  const done = stops.filter((s) => s.status === 'done').length;
  const next = stops.find((s) => s.status === 'pending');
  return (
    <>
      {r.status === 'in_progress' && r.driverId === u.id && <PositionReporter />}
      <PageHeader back={{ href: '/routes', label: 'All routes' }} title={r.name} description={<span className="inline-flex flex-wrap items-center gap-2">{r.code} · {fmtDate(r.plannedFor)} · {d.vehicle?.reg ?? 'No vehicle'} · {d.driver ?? 'No driver yet'} <StatusBadge status={r.status} /></span>}
        actions={<>
          {mayRun && r.status === 'planned' && <ActionButton action={startRouteAction} values={{ routeId: r.id }} variant="primary" size="md">Start route</ActionButton>}
          {canWrite && r.status === 'planned' && <FormDialog trigger="Re-order stops" icon={false} title="Re-order stops" description="Choose what matters most. The stops are re-ordered and the distance recalculated." action={reoptimiseAction} hidden={{ routeId: r.id }} submit="Re-order" fields={[{ name: 'goal', label: 'Order stops for', type: 'select', required: true, value: r.goal, options: Object.entries(GOALS).map(([k, g]) => ({ value: k, label: `${g.label}. ${g.hint}` })) }]} />}
          {canWrite && ['planned', 'in_progress'].includes(r.status) && <ActionButton action={cancelRouteAction} values={{ routeId: r.id }} size="md">Cancel route</ActionButton>}
        </>} />
      <Ledger items={[{ label: 'Distance', value: String(r.distanceKm ?? 0), unit: 'km', note: d.savedKm > 0 ? `${d.savedKm} km saved by ordering` : undefined, tone: d.savedKm > 0 ? 'ok' : undefined }, { label: 'Estimated time', value: String(Math.round(((r.durationMin ?? 0) / 60) * 10) / 10), unit: 'hours' }, { label: 'Stops done', value: `${done}/${stops.length}` }, { label: 'Expected load', value: kgText(d.estTotalKg), note: d.vehicle ? `of ${kgText(d.vehicle.capacityKg)}` : undefined }]} />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel padded={false} className="overflow-hidden"><MapView height={420} route={line} markers={[...(depot ? [{ lat: depot.lat, lon: depot.lon, label: 'Depot', color: 'hsl(var(--ink))' }] : []), ...stops.map((s) => ({ lat: s.lat, lon: s.lon, label: `${s.seq}. ${s.label}`, sub: s.status === 'done' ? 'Done' : kgText(s.estKg), color: s.status === 'done' ? 'hsl(var(--ok))' : s.status === 'skipped' ? 'hsl(var(--faint))' : 'hsl(var(--primary))' })), ...(d.vehicle?.lat != null ? [{ lat: d.vehicle.lat, lon: d.vehicle.lon!, label: d.vehicle.reg, sub: `Seen ${fmtDateTime(d.vehicle.lastSeenAt)}`, color: 'hsl(var(--amber))' }] : [])]} /></Panel>
        <Section title="Stops" className="mt-0">
          <ol className="grid gap-2">{stops.map((s) => (
            <li key={s.id} className={`rounded-md border p-3 text-sm ${next?.id === s.id && r.status === 'in_progress' ? 'border-primary bg-primary-soft/50' : 'border-line bg-surface'}`}>
              <div className="flex items-start justify-between gap-2"><div><p className="font-medium"><span className="num mr-1.5 text-muted">{s.seq}.</span>{s.label}</p><p className="text-muted">About {kgText(s.estKg)}{s.etaAt ? ` · arrive ${new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(s.etaAt)}` : ''}</p></div><StatusBadge status={s.status === 'pending' ? 'planned' : s.status === 'skipped' ? 'cancelled' : 'done'} /></div>
              <div className="mt-2 flex flex-wrap gap-2"><a className="text-primary underline dark:text-ink" href={`https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`} target="_blank" rel="noreferrer">Directions</a>
                {mayRun && r.status === 'in_progress' && s.status === 'pending' && <><ActionButton action={completeStopAction} values={{ stopId: s.id, routeId: r.id, outcome: 'done' }} variant="primary">Mark done</ActionButton><ActionButton action={completeStopAction} values={{ stopId: s.id, routeId: r.id, outcome: 'skipped' }}>Skip</ActionButton></>}</div>
            </li>))}</ol>
        </Section>
      </div>
    </>
  );
}
