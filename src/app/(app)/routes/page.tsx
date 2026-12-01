import { Route as RouteIcon } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { routesOverview, myRoutes } from '@/server/fleet/routes';
import { PageHeader, Ledger, Section, EmptyState, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { RoutePlanner } from '@/components/route-planner';
import { planRouteAction } from '@/app/actions/fleet';
import { fmtDate } from '@/lib/utils';
import Link from 'next/link';

export const metadata = { title: 'Routes' };

export default async function RoutesPage() {
  const u = await requireCan('routes:read');
  const [d, mine] = await Promise.all([routesOverview(u), myRoutes(u)]);
  const today = new Date().toISOString().slice(0, 10);
  const canWrite = can(u.role, 'fleet:write');
  const upcoming = d.routes.filter((r) => ['planned', 'in_progress'].includes(r.r.status));
  const done = d.routes.filter((r) => r.r.status === 'completed');
  const saved = done.concat(upcoming).reduce((a, r) => a + Math.max(0, (r.r.baselineKm ?? 0) - (r.r.distanceKm ?? 0)), 0);
  return (
    <>
      <PageHeader title="Routes" description="Plan the day: who drives which vehicle to which stops. EcoImpact orders the stops to cut kilometres and shows the saving."
        actions={canWrite && <RoutePlanner action={planRouteAction} today={today}
          vehicles={d.vehicles.filter((v) => v.status === 'active').map((v) => ({ id: v.id, label: `${v.reg} · ${v.cap.toLocaleString('en-KE')} kg` }))}
          drivers={d.drivers.map((x) => ({ id: x.id, label: x.name }))}
          clients={d.clients.filter((c) => c.lat != null).map((c) => ({ id: c.id, label: c.name }))}
          bins={d.bins.map((b) => ({ id: b.id, label: `${b.code}, ${b.location}`, sub: `${b.fill}% full` }))}
          requests={d.requests.map((r) => ({ id: r.q.id, label: `${r.client}, ${fmtDate(r.q.preferredDate)}`, sub: `${r.q.stream}${r.q.estKg ? `, about ${r.q.estKg} kg` : ''}${r.q.note ? `. ${r.q.note}` : ''}` }))} />} />
      {mine.length > 0 && u.role === 'waste_collector' && (
        <Section title="Your routes"><div className="grid gap-3 md:grid-cols-2">{mine.map((r) => (
          <Link key={r.id} href={`/routes/${r.id}`} className="block rounded-md border border-primary/40 bg-primary-soft/50 p-4 hover:bg-primary-soft"><p className="text-sm text-muted">{fmtDate(r.plannedFor)}</p><h3 className="text-lg">{r.name}</h3><p className="text-sm">{r.distanceKm} km · about {Math.round((r.durationMin ?? 0) / 6) / 10} hours · {r.status.replace('_', ' ')}</p></Link>))}</div></Section>)}
      <Ledger items={[{ label: 'Planned or running', value: String(upcoming.length) }, { label: 'Completed, 45 days', value: String(done.length), tone: 'ok' }, { label: 'Kilometres saved', value: String(Math.round(saved)), unit: 'km', note: 'Against visiting stops in the order they were picked' }, { label: 'Pickup requests waiting', value: String(d.requests.length), tone: 'primary' }]} />
      {d.requests.length > 0 && canWrite && (
        <Section title="Pickup requests from clients" description="Clients asked for an extra pickup. Select them when you plan a route.">
          <Panel padded={false}><ul className="divide-y divide-line">{d.requests.map((r) => <li key={r.q.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><div><p className="font-medium">{r.client}</p><p className="text-muted">{r.q.stream} · wants {fmtDate(r.q.preferredDate)}{r.q.estKg ? ` · about ${r.q.estKg} kg` : ''}{r.q.note ? ` · ${r.q.note}` : ''}</p></div></li>)}</ul></Panel>
        </Section>)}
      <Section title="All routes">
        {d.routes.length ? <DataTable dateKey="plannedFor" dateLabel="Planned for" searchPlaceholder="Search routes" filters={[{ key: 'status', label: 'Status' }]} rowHref="/routes/{id}" defaultSort={{ key: 'plannedFor', dir: 'desc' }}
          columns={[{ key: 'code', header: 'Route', format: 'code', sub: 'name' }, { key: 'plannedFor', header: 'Date', format: 'date' }, { key: 'vehicle', header: 'Vehicle', hideBelow: 'sm' }, { key: 'driver', header: 'Driver', hideBelow: 'md' }, { key: 'progress', header: 'Stops', hideBelow: 'sm' }, { key: 'km', header: 'Distance', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={d.routes.map((x) => ({ id: x.r.id, code: x.r.code, name: x.r.name, plannedFor: x.r.plannedFor, vehicle: x.reg ?? '–', driver: x.driver ?? 'Not assigned', progress: `${x.stops.done}/${x.stops.total}`, km: x.r.distanceKm, status: x.r.status }))} />
          : <EmptyState icon={RouteIcon} title="No routes yet" description="Plan a route to give a driver a day's stops in the best order." />}
      </Section>
    </>
  );
}
