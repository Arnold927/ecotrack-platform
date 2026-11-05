import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MapPinOff } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { addDays, dayTrack, isDay, nairobiToday, ruleOptions } from '@/server/fleet/tracking';
import { PageHeader, Ledger, Section, EmptyState, ScrollX } from '@/components/page';
import { TrackPlayback } from '@/components/track-playback';
import { PickupChecks } from '@/components/pickup-checks';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { fmtDate } from '@/lib/utils';
import { durationText, PLACE_KIND_LABEL } from '@/domain/tracking';

export const metadata = { title: 'Track' };
export const dynamic = 'force-dynamic';

const hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' });

export default async function TrackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireCan('fleet:read');
  const { id } = await params; const sp = await searchParams;
  const today = nairobiToday();
  const date = isDay(sp.date) ? sp.date : today;
  const rules = ruleOptions({ limit: sp.limit });
  const d = await dayTrack(u, id, date, rules);
  if (!d) notFound();
  const s = d.summary;
  const q = (day: string) => `/fleet/${id}/track?date=${day}${sp.limit ? `&limit=${encodeURIComponent(sp.limit)}` : ''}`;
  return (
    <>
      <PageHeader back={{ href: `/fleet/${id}`, label: d.vehicle.reg }} title={`${d.vehicle.reg} on ${fmtDate(`${date}T12:00:00+03:00`)}`}
        description="Where the vehicle went, replayed from its recorded positions. Days run from midnight to midnight, East Africa Time." />
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3">
        <div className="grid gap-1"><label htmlFor="date" className="text-sm font-medium">Day</label><Input id="date" type="date" name="date" defaultValue={date} max={today} className="w-44" /></div>
        <div className="grid gap-1"><label htmlFor="limit" className="text-sm font-medium">Speed limit (km/h)</label><Input id="limit" type="number" name="limit" defaultValue={rules.speedLimitKmh} min={20} max={200} className="num w-32" /></div>
        <Button type="submit" variant="primary">Show</Button>
        <Link href={q(addDays(date, -1))} className={buttonVariants({ variant: 'secondary' })}>Previous day</Link>
        {date < today && <Link href={q(addDays(date, 1))} className={buttonVariants({ variant: 'secondary' })}>Next day</Link>}
      </form>

      {d.points.length === 0
        ? <EmptyState icon={MapPinOff} title="No positions recorded this day" description="Either the vehicle did not move, or its tracker (or the driver's phone) did not report. Try another day." />
        : <>
          <Ledger items={[
            { label: 'Distance', value: String(s.distanceKm), unit: 'km' },
            { label: 'Driving time', value: durationText(s.drivingSeconds) },
            { label: 'Stopped', value: durationText(s.stoppedSeconds), note: s.idleSeconds == null ? 'Engine state not reported' : `${durationText(s.idleSeconds)} with the engine on` },
            { label: 'Fastest', value: String(s.maxKmh), unit: 'km/h', tone: s.maxKmh > rules.speedLimitKmh ? 'danger' : undefined },
            { label: 'Speeding events', value: String(s.speeding.length), tone: s.speeding.length ? 'danger' : 'ok', note: `over ${rules.speedLimitKmh} km/h` },
          ]} />
          {(d.truncated || d.sampled || s.dropped > 0 || s.gaps > 0) && (
            <p role="note" className="mt-4 rounded-md border border-line bg-sunken px-3 py-2 text-sm text-muted">
              {[
                d.truncated && 'This day has more positions than can be shown, so the last of them are left out.',
                d.sampled && 'The replay shows every few positions to stay quick; the figures use all of them.',
                s.dropped > 0 && `${s.dropped} position${s.dropped === 1 ? ' was' : 's were'} ignored as repeats or GPS jumps.`,
                s.gaps > 0 && `${s.gaps} time${s.gaps === 1 ? '' : 's'} the tracker went quiet for over 15 minutes (${durationText(s.gapSeconds)} in all). That time is not counted as driving.`,
              ].filter(Boolean).join(' ')}
            </p>)}
          <div className="mt-8"><TrackPlayback reg={d.vehicle.reg} points={d.points} stops={s.stops} speeding={s.speeding} places={d.places} fitKey={`${id}:${date}`} limit={rules.speedLimitKmh} /></div>

          {s.visits.length > 0 && (
            <Section title="Depots and dumpsites">
              <ScrollX label="Visits to depots and dumpsites" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[28rem] text-sm">
                <thead className="bg-sunken text-left text-muted"><tr><th className="px-3 py-2 font-medium">Place</th><th className="px-3 py-2 font-medium">Kind</th><th className="px-3 py-2 font-medium">Arrived</th><th className="px-3 py-2 font-medium">Left</th><th className="px-3 py-2 font-medium">Time there</th></tr></thead>
                <tbody className="divide-y divide-line">{s.visits.map((v, i) => <tr key={i}><td className="px-3 py-2 font-medium">{v.place}</td><td className="px-3 py-2">{PLACE_KIND_LABEL[v.kind]}</td><td className="num px-3 py-2">{hm.format(new Date(v.from))}</td><td className="num px-3 py-2">{hm.format(new Date(v.to))}</td><td className="px-3 py-2">{durationText(v.seconds)}</td></tr>)}</tbody>
              </table></ScrollX>
            </Section>)}
        </>}

      <Section title="Pickups this day" description="Each pickup recorded for this vehicle, checked against where the vehicle was at that time.">
        <PickupChecks rows={d.pickups} showVehicle={false} />
      </Section>
    </>
  );
}
