'use client';
import * as React from 'react';
import { Pause, Play, SkipBack } from 'lucide-react';
import { MapView, type MapMarker, type MapZone } from '@/components/map';
import { Panel, ScrollX } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { durationText, PLACE_KIND_LABEL, type Place } from '@/domain/tracking';
import type { TrackPoint } from '@/server/fleet/tracking';

type Stop = { from: string; to: string; seconds: number; lat: number; lon: number; idleSeconds: number | null; place: string | null };
type Speed = { from: string; to: string; seconds: number; maxKmh: number; lat: number; lon: number };

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' });
const hm = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' });
const SPEEDS = [1, 2, 5, 10, 25] as const;
const TICK_MS = 250;

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.hypot((a.lat - b.lat) * 111195, (a.lon - b.lon) * 111195 * Math.cos((a.lat * Math.PI) / 180));

/** Replays one day of a vehicle's track on the map: a slider through the day, play and pause, and a speed for the replay. */
export function TrackPlayback({ reg, points, stops, speeding, places, fitKey, limit }: { reg: string; points: TrackPoint[]; stops: Stop[]; speeding: Speed[]; places: Place[]; fitKey: string; limit: number }) {
  const n = points.length;
  const [idx, setIdx] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [mult, setMult] = React.useState<(typeof SPEEDS)[number]>(5);

  React.useEffect(() => { setIdx(0); setPlaying(false); }, [fitKey]);
  React.useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setIdx((i) => { if (i + mult >= n - 1) { setPlaying(false); return n - 1; } return i + mult; }), TICK_MS);
    return () => clearInterval(id);
  }, [playing, mult, n]);

  const line = React.useMemo(() => points.map((p) => [p[1], p[2]] as [number, number]), [points]);
  const trail = React.useMemo(() => line.slice(0, idx + 1), [line, idx]);
  const cur = points[Math.min(idx, n - 1)];
  const here = cur ? places.find((p) => metres({ lat: cur[1], lon: cur[2] }, p) <= p.radiusM) : undefined;

  const markers: MapMarker[] = [
    ...stops.map((s): MapMarker => ({ lat: s.lat, lon: s.lon, radius: 6, color: 'hsl(var(--info))', label: `Stop, ${hm.format(new Date(s.from))} to ${hm.format(new Date(s.to))}`, sub: `${durationText(s.seconds)}${s.place ? ` at ${s.place}` : ''}` })),
    ...speeding.map((s): MapMarker => ({ lat: s.lat, lon: s.lon, radius: 6, color: 'hsl(var(--danger))', label: `${s.maxKmh} km/h, ${hm.format(new Date(s.from))}`, sub: `Over ${limit} km/h for ${durationText(s.seconds)}` })),
    ...(cur ? [{ lat: cur[1], lon: cur[2], radius: 11, color: 'hsl(var(--primary))', label: `${reg} at ${clock.format(cur[0])}`, sub: cur[3] != null ? `${Math.round(cur[3])} km/h` : undefined }] : []),
  ];
  const zones: MapZone[] = places.map((p) => ({ lat: p.lat, lon: p.lon, radiusM: p.radiusM, label: p.name, sub: PLACE_KIND_LABEL[p.kind] }));

  /** Jump the playhead to the fix nearest a moment in the day. */
  const seek = (iso: string) => {
    const t = new Date(iso).getTime(); let best = 0, bd = Infinity;
    points.forEach((p, i) => { const d = Math.abs(p[0] - t); if (d < bd) { bd = d; best = i; } });
    setPlaying(false); setIdx(best);
  };

  if (n === 0) return null;
  return (
    <div className="grid gap-6">
      <Panel padded={false} className="overflow-hidden">
        <MapView height={420} markers={markers} route={line} trail={trail} zones={zones} fitKey={fitKey} />
        <div className="grid gap-3 border-t border-line p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" size="sm" onClick={() => { if (idx >= n - 1) setIdx(0); setPlaying((p) => !p); }} aria-label={playing ? 'Pause replay' : 'Play replay'}>
              {playing ? <><Pause className="size-4" aria-hidden /> Pause</> : <><Play className="size-4" aria-hidden /> Play</>}
            </Button>
            <Button size="sm" onClick={() => { setPlaying(false); setIdx(0); }} aria-label="Back to the start"><SkipBack className="size-4" aria-hidden /> Start</Button>
            <div role="group" aria-label="Replay speed" className="flex items-center gap-1.5">
              <span className="text-sm text-muted">Speed</span>
              {SPEEDS.map((s) => (
                <button key={s} type="button" aria-pressed={mult === s} onClick={() => setMult(s)}
                  className={cn('num h-8 min-w-9 rounded border px-2 text-sm', mult === s ? 'border-primary bg-primary-soft text-primary dark:text-ink' : 'border-line bg-surface text-muted hover:text-ink')}>{s}×</button>))}
            </div>
            <p className="num ml-auto text-sm" aria-live="off"><span className="font-semibold">{cur ? clock.format(cur[0]) : ''}</span>{cur?.[3] != null ? ` · ${Math.round(cur[3])} km/h` : ''}{here ? ` · at ${here.name}` : ''}</p>
          </div>
          <div>
            <input type="range" min={0} max={n - 1} step={1} value={idx} onChange={(e) => { setPlaying(false); setIdx(Number(e.target.value)); }}
              aria-label="Position in the day" aria-valuetext={`${cur ? clock.format(cur[0]) : ''}${cur?.[3] != null ? `, ${Math.round(cur[3])} kilometres per hour` : ''}`} className="w-full accent-[hsl(var(--primary))]" />
            <div className="num mt-1 flex justify-between text-xs text-muted"><span>{clock.format(points[0][0])}</span><span>{clock.format(points[n - 1][0])}</span></div>
          </div>
        </div>
      </Panel>

      {stops.length > 0 && (
        <section aria-labelledby="stops-h">
          <h2 id="stops-h" className="mb-3 text-xl">Stops</h2>
          <ScrollX label="Stops" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-sunken text-left text-muted"><tr><th className="px-3 py-2 font-medium">From</th><th className="px-3 py-2 font-medium">To</th><th className="px-3 py-2 font-medium">Time stopped</th><th className="px-3 py-2 font-medium">Engine on</th><th className="px-3 py-2 font-medium">Where</th><th className="px-3 py-2"><span className="sr-only">Show on map</span></th></tr></thead>
            <tbody className="divide-y divide-line">{stops.map((s, i) => (
              <tr key={i}><td className="num px-3 py-2">{hm.format(new Date(s.from))}</td><td className="num px-3 py-2">{hm.format(new Date(s.to))}</td><td className="px-3 py-2">{durationText(s.seconds)}</td>
                <td className="px-3 py-2">{s.idleSeconds == null ? <span className="text-muted">Not reported</span> : durationText(s.idleSeconds)}</td>
                <td className="px-3 py-2">{s.place ?? <span className="num text-muted">{s.lat.toFixed(4)}, {s.lon.toFixed(4)}</span>}</td>
                <td className="px-3 py-2 text-right"><Button size="sm" onClick={() => seek(s.from)} aria-label={`Show the stop at ${hm.format(new Date(s.from))} on the map`}>Show</Button></td></tr>))}</tbody>
          </table></ScrollX>
        </section>)}

      {speeding.length > 0 && (
        <section aria-labelledby="speed-h">
          <h2 id="speed-h" className="mb-3 flex items-center gap-2 text-xl">Speeding <Badge tone="danger">over {limit} km/h</Badge></h2>
          <ScrollX label="Speeding events" className="rounded-md border border-line bg-surface"><table className="w-full min-w-[28rem] text-sm">
            <thead className="bg-sunken text-left text-muted"><tr><th className="px-3 py-2 font-medium">From</th><th className="px-3 py-2 font-medium">To</th><th className="px-3 py-2 font-medium">Fastest</th><th className="px-3 py-2 font-medium">Lasted</th><th className="px-3 py-2"><span className="sr-only">Show on map</span></th></tr></thead>
            <tbody className="divide-y divide-line">{speeding.map((s, i) => (
              <tr key={i}><td className="num px-3 py-2">{clock.format(new Date(s.from))}</td><td className="num px-3 py-2">{clock.format(new Date(s.to))}</td><td className="num px-3 py-2 font-semibold">{s.maxKmh} km/h</td><td className="px-3 py-2">{durationText(s.seconds)}</td>
                <td className="px-3 py-2 text-right"><Button size="sm" onClick={() => seek(s.from)} aria-label={`Show the speeding at ${hm.format(new Date(s.from))} on the map`}>Show</Button></td></tr>))}</tbody>
          </table></ScrollX>
        </section>)}
    </div>
  );
}
