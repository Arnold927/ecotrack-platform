import Link from 'next/link';
import { Download, Route as RouteIcon } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { activityReport, listPlaces, pickupRows, reportParams, MAX_REPORT_DAYS } from '@/server/fleet/tracking';
import { db, t } from '@/db';
import { and, asc, sql } from 'drizzle-orm';
import { ownOrg } from '@/server/scope';
import { UserError } from '@/server/errors';
import { PageHeader, Ledger, Section, EmptyState, ScrollX } from '@/components/page';
import { PickupChecks } from '@/components/pickup-checks';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { fmtDate, fmtDateTime } from '@/lib/utils';
import { durationText, PICKUP_LABEL, type PickupStatus } from '@/domain/tracking';

export const metadata = { title: 'Vehicle activity' };
export const dynamic = 'force-dynamic';

const th = 'px-3 py-2 font-medium';
const num = 'num px-3 py-2 text-right';

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireCan('fleet:read');
  const sp = await searchParams;
  const p = reportParams(sp);
  const vehicles = await db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(and(ownOrg(u, t.vehicles.orgId), sql`${t.vehicles.status} <> 'retired'`)).orderBy(asc(t.vehicles.reg));
  const qs = new URLSearchParams({ from: p.from, to: p.to, limit: String(p.rules.speedLimitKmh), ...(p.vehicleId ? { vehicle: p.vehicleId } : {}) }).toString();

  let report: Awaited<ReturnType<typeof activityReport>> | null = null, problem: string | null = null;
  try { report = await activityReport(u, p); } catch (e) { if (e instanceof UserError) problem = e.message; else throw e; }
  const pickups = report ? await pickupRows(u, { from: p.from, to: p.to, vehicleId: p.vehicleId }, 1000) : [];
  const places = await listPlaces(u);
  const showAll = sp.pickups === 'all';
  const tally = pickups.reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
  const flagged = pickups.filter((r) => r.status === 'away' || r.status === 'no_track');
  const rows = report?.rows ?? [];
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const idleKnown = rows.some((r) => r.idleSeconds != null);

  return (
    <>
      <PageHeader title="Vehicle activity" description={`Distance, stops, engine-on time, speeding and time at depots and dumpsites for each vehicle. Up to ${MAX_REPORT_DAYS} days at a time; days run midnight to midnight, East Africa Time.`}
        actions={rows.length > 0 && <a href={`/api/export/vehicle-activity?${qs}`} className={buttonVariants({ variant: 'secondary' })}><Download className="size-4" aria-hidden /> Download CSV</a>} />
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><label htmlFor="from" className="text-sm font-medium">From</label><Input id="from" type="date" name="from" defaultValue={p.from} className="w-44" /></div>
        <div className="grid gap-1"><label htmlFor="to" className="text-sm font-medium">To</label><Input id="to" type="date" name="to" defaultValue={p.to} className="w-44" /></div>
        <div className="grid gap-1"><label htmlFor="vehicle" className="text-sm font-medium">Vehicle</label><Select id="vehicle" name="vehicle" defaultValue={p.vehicleId ?? ''} className="w-48"><option value="">All vehicles</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg}</option>)}</Select></div>
        <div className="grid gap-1"><label htmlFor="limit" className="text-sm font-medium">Speed limit (km/h)</label><Input id="limit" type="number" name="limit" defaultValue={p.rules.speedLimitKmh} min={20} max={200} className="num w-32" /></div>
        <Button type="submit" variant="primary">Show report</Button>
      </form>

      {problem && <p role="alert" className="rounded-md border border-danger/40 bg-danger-soft px-4 py-3 text-sm">{problem}</p>}
      {report && rows.length === 0 && <EmptyState title="No vehicles to report on" description="Add a vehicle first, then add a tracker to it." action={<Link href="/fleet" className={buttonVariants({ variant: 'primary' })}>Go to vehicles</Link>} />}
      {report && rows.length > 0 && <>
        <Ledger items={[
          { label: 'Distance', value: Math.round(sum((r) => r.distanceKm)).toLocaleString('en-KE'), unit: 'km' },
          { label: 'Driving time', value: durationText(sum((r) => r.drivingSeconds)) },
          { label: 'Engine on while stopped', value: idleKnown ? durationText(sum((r) => r.idleSeconds ?? 0)) : 'Not reported' },
          { label: 'Speeding events', value: String(sum((r) => r.speedingEvents)), tone: sum((r) => r.speedingEvents) ? 'danger' : 'ok', note: `over ${p.rules.speedLimitKmh} km/h` },
          { label: 'Time at dumpsites', value: durationText(sum((r) => r.atDumpsiteSeconds)), note: places.some((x) => x.kind === 'dumpsite') ? undefined : 'No dumpsites set up' },
        ]} />

        <Section title="Each vehicle" description={`${fmtDate(`${p.from}T12:00:00+03:00`)} to ${fmtDate(`${p.to}T12:00:00+03:00`)}. Choose a vehicle for its day-by-day detail.`}>
          <ScrollX label="Activity for each vehicle" className="rounded-md border border-line bg-surface">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-sunken text-left text-muted"><tr>
                <th className={th}>Vehicle</th><th className={`${th} text-right`}>Days with data</th><th className={`${th} text-right`}>Distance (km)</th><th className={`${th} text-right`}>Driving</th><th className={`${th} text-right`}>Stopped</th>
                <th className={`${th} text-right`}>Engine on</th><th className={`${th} text-right`}>Stops</th><th className={`${th} text-right`}>Fastest</th><th className={`${th} text-right`}>Speeding</th><th className={`${th} text-right`}>At depots</th><th className={`${th} text-right`}>At dumpsites</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.vehicleId}>
                    <td className="px-3 py-2 font-medium">{p.vehicleId ? r.reg : <Link href={`/fleet/reports?${new URLSearchParams({ from: p.from, to: p.to, limit: String(p.rules.speedLimitKmh), vehicle: r.vehicleId })}`} className="text-primary underline dark:text-ink">{r.reg}</Link>}</td>
                    <td className={num}>{r.activeDays} of {r.days}</td><td className={num}>{r.distanceKm.toLocaleString('en-KE')}</td><td className={num}>{durationText(r.drivingSeconds)}</td><td className={num}>{durationText(r.stoppedSeconds)}</td>
                    <td className={num}>{r.idleSeconds == null ? <span className="text-muted">Not reported</span> : durationText(r.idleSeconds)}</td><td className={num}>{r.stops}</td><td className={num}>{r.maxKmh ? `${r.maxKmh} km/h` : '–'}</td>
                    <td className={num}>{r.speedingEvents ? <Badge tone="danger">{r.speedingEvents}</Badge> : 0}</td><td className={num}>{durationText(r.atDepotSeconds)}</td><td className={num}>{durationText(r.atDumpsiteSeconds)}</td>
                  </tr>))}
              </tbody>
            </table>
          </ScrollX>
        </Section>

        {report.detail && <>
          <Section title={`${report.detail.reg}, day by day`}>
            <ScrollX label="Day by day" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[36rem] text-sm">
              <thead className="bg-sunken text-left text-muted"><tr><th className={th}>Day</th><th className={`${th} text-right`}>Distance (km)</th><th className={`${th} text-right`}>Driving</th><th className={`${th} text-right`}>Stops</th><th className={`${th} text-right`}>Fastest</th><th className={`${th} text-right`}>Speeding</th><th className={th}><span className="sr-only">Replay</span></th></tr></thead>
              <tbody className="divide-y divide-line">{report.detail.perDay.map((d) => (
                <tr key={d.date}><td className="px-3 py-2">{fmtDate(`${d.date}T12:00:00+03:00`)}</td><td className={num}>{d.distanceKm.toLocaleString('en-KE')}</td><td className={num}>{durationText(d.drivingSeconds)}</td><td className={num}>{d.stops}</td><td className={num}>{d.maxKmh ? `${d.maxKmh} km/h` : '–'}</td><td className={num}>{d.speedingEvents}</td>
                  <td className="px-3 py-2 text-right">{d.fixes > 0 ? <Link href={`/fleet/${d.vehicleId}/track?date=${d.date}&limit=${p.rules.speedLimitKmh}`} className="inline-flex items-center gap-1 text-primary underline dark:text-ink"><RouteIcon className="size-3.5" aria-hidden /> Replay<span className="sr-only"> {d.date}</span></Link> : <span className="text-muted">No data</span>}</td></tr>))}</tbody>
            </table></ScrollX>
          </Section>
          {report.detail.speeding.length > 0 && <Section title="Speeding events">
            <ScrollX label="Speeding events" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[28rem] text-sm">
              <thead className="bg-sunken text-left text-muted"><tr><th className={th}>When</th><th className={`${th} text-right`}>Fastest</th><th className={`${th} text-right`}>Lasted</th></tr></thead>
              <tbody className="divide-y divide-line">{report.detail.speeding.map((s, i) => <tr key={i}><td className="px-3 py-2">{fmtDateTime(s.from)}</td><td className={`${num} font-semibold`}>{s.maxKmh} km/h</td><td className={num}>{durationText(s.seconds)}</td></tr>)}</tbody>
            </table></ScrollX></Section>}
          {report.detail.visits.length > 0 && <Section title="Visits to depots and dumpsites">
            <ScrollX label="Visits to depots and dumpsites" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[30rem] text-sm">
              <thead className="bg-sunken text-left text-muted"><tr><th className={th}>Place</th><th className={th}>Arrived</th><th className={th}>Left</th><th className={`${th} text-right`}>Time there</th></tr></thead>
              <tbody className="divide-y divide-line">{report.detail.visits.map((v, i) => <tr key={i}><td className="px-3 py-2 font-medium">{v.place}</td><td className="px-3 py-2">{fmtDateTime(v.from)}</td><td className="px-3 py-2">{fmtDateTime(v.to)}</td><td className={num}>{durationText(v.seconds)}</td></tr>)}</tbody>
            </table></ScrollX></Section>}
          {report.detail.stops.length > 0 && <Section title="Stops">
            <ScrollX label="Stops" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[34rem] text-sm">
              <thead className="bg-sunken text-left text-muted"><tr><th className={th}>From</th><th className={th}>To</th><th className={`${th} text-right`}>Stopped</th><th className={`${th} text-right`}>Engine on</th><th className={th}>Where</th></tr></thead>
              <tbody className="divide-y divide-line">{report.detail.stops.map((s, i) => <tr key={i}><td className="px-3 py-2">{fmtDateTime(s.from)}</td><td className="px-3 py-2">{fmtDateTime(s.to)}</td><td className={num}>{durationText(s.seconds)}</td><td className={num}>{s.idleSeconds == null ? <span className="text-muted">Not reported</span> : durationText(s.idleSeconds)}</td><td className="px-3 py-2">{s.place ?? <span className="num text-muted">{s.lat.toFixed(4)}, {s.lon.toFixed(4)}</span>}</td></tr>)}</tbody>
            </table></ScrollX></Section>}
        </>}

        <Section title="Pickups and where the vehicle was" description="Every pickup in this period, checked against the position of the vehicle recorded on it at that time.">
          <ul className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Pickup checks, by result">
            {(['at_place', 'away', 'no_track', 'no_vehicle', 'no_location'] as PickupStatus[]).filter((k) => tally[k]).map((k) => <li key={k}><Badge tone={k === 'at_place' ? 'ok' : k === 'away' ? 'danger' : k === 'no_track' ? 'warn' : 'neutral'}>{PICKUP_LABEL[k]}: <span className="num">{tally[k]}</span></Badge></li>)}
            {pickups.length === 0 && <li className="text-muted">No pickups in this period.</li>}
          </ul>
          {pickups.length > 0 && <>
            <p className="mb-3 text-sm text-muted">{showAll ? 'Showing every pickup.' : flagged.length ? 'Showing the pickups that need a look: the vehicle was elsewhere, or sent no position.' : 'Every pickup with a vehicle and a location lines up with the vehicle’s track.'}{' '}
              <Link href={`/fleet/reports?${qs}${showAll ? '' : '&pickups=all'}`} className="text-primary underline dark:text-ink">{showAll ? 'Show only those that need a look' : 'Show all pickups'}</Link></p>
            {(showAll || flagged.length > 0) && <PickupChecks rows={(showAll ? pickups : flagged).slice(0, 200)} />}
          </>}
        </Section>
      </>}
    </>
  );
}
