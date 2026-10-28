'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { MapView, type MapMarker, type MapZone } from '@/components/map';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/page';
import { cn, timeAgo } from '@/lib/utils';
import { PLACE_KIND_LABEL, type Place } from '@/domain/tracking';
import type { LiveState, LiveVehicle } from '@/server/fleet/tracking';

const STATE: Record<LiveState, { label: string; tone: 'ok' | 'warn' | 'info' | 'neutral'; color: string }> = {
  moving: { label: 'Moving', tone: 'ok', color: 'hsl(var(--ok))' },
  idling: { label: 'Engine on, not moving', tone: 'warn', color: 'hsl(var(--warn))' },
  stopped: { label: 'Stopped', tone: 'info', color: 'hsl(var(--info))' },
  offline: { label: 'Not reporting', tone: 'neutral', color: 'hsl(var(--faint))' },
  no_position: { label: 'No position yet', tone: 'neutral', color: 'hsl(var(--faint))' },
};
const ORDER: LiveState[] = ['moving', 'idling', 'stopped', 'offline', 'no_position'];
const REFRESH_MS = 30_000;

/**
 * Every vehicle on one map, refreshed every 30 seconds while the page is open and visible.
 * `now` comes from the server and is only replaced after the page has loaded, so the first paint matches the server's.
 */
export function LiveFleet({ vehicles, places, now }: { vehicles: LiveVehicle[]; places: Place[]; now: number }) {
  const router = useRouter();
  const [clock, setClock] = React.useState(now);
  const [filter, setFilter] = React.useState<LiveState | 'all'>('all');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setClock(Date.now()), [vehicles]);
  React.useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') { router.refresh(); setClock(Date.now()); } };
    const id = setInterval(tick, REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  const counts = React.useMemo(() => {
    const c: Record<string, number> = { all: vehicles.length };
    for (const v of vehicles) c[v.state] = (c[v.state] ?? 0) + 1;
    return c;
  }, [vehicles]);
  const shown = vehicles.filter((v) => filter === 'all' || v.state === filter);
  const markers: MapMarker[] = shown.filter((v) => v.lat != null && v.lon != null).map((v) => ({
    lat: v.lat!, lon: v.lon!, label: v.reg, radius: 9, color: STATE[v.state].color, href: `/fleet/${v.id}/track`,
    sub: `${STATE[v.state].label}${v.speedKmh ? `, ${v.speedKmh} km/h` : ''}${v.place ? `, at ${v.place}` : ''}. Reported ${timeAgo(v.lastSeenAt, clock)}.`,
  }));
  const zones: MapZone[] = places.map((p) => ({ lat: p.lat, lon: p.lon, radiusM: p.radiusM, label: p.name, sub: PLACE_KIND_LABEL[p.kind] }));

  async function refresh() { setBusy(true); router.refresh(); setClock(Date.now()); setTimeout(() => setBusy(false), 800); }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show vehicles" className="flex flex-wrap gap-2">
          {(['all', ...ORDER] as const).filter((k) => k === 'all' || counts[k]).map((k) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={cn('inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-sm', filter === k ? 'border-primary bg-primary-soft text-primary dark:text-ink' : 'border-line bg-surface text-muted hover:text-ink')}>
              {k === 'all' ? 'All' : STATE[k].label} <span className="num">{counts[k] ?? 0}</span>
            </button>))}
        </div>
        <Button size="sm" onClick={refresh} disabled={busy}><RefreshCw className={cn('size-4', busy && 'animate-spin')} aria-hidden /> Refresh</Button>
      </div>
      <Panel padded={false} className="overflow-hidden">
        <MapView height={440} markers={markers} zones={zones} fitKey={`${filter}:${vehicles.length}`} />
      </Panel>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Vehicles">
        {shown.map((v) => (
          <li key={v.id}>
            <Panel className="grid h-full gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-lg tracking-wide"><Link href={`/fleet/${v.id}`} className="hover:underline">{v.reg}</Link></h2>
                <Badge tone={STATE[v.state].tone}>{STATE[v.state].label}</Badge>
              </div>
              <p className="text-sm text-muted">
                {v.state === 'no_position' ? (v.hasTracker ? 'A tracker is set up but has not reported yet.' : 'No tracker, and the driver has not shared a position.')
                  : `${v.speedKmh ? `${v.speedKmh} km/h · ` : ''}${v.place ? `at ${v.place} · ` : ''}reported ${timeAgo(v.lastSeenAt, clock)}`}
              </p>
              <p className="text-sm"><Link href={`/fleet/${v.id}/track`} className="text-primary underline dark:text-ink">Track and playback</Link>{!v.hasTracker && v.state !== 'no_position' && <span className="text-muted"> · from the driver&apos;s phone</span>}</p>
            </Panel>
          </li>))}
      </ul>
    </div>
  );
}
