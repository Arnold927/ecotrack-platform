'use client';
import * as React from 'react';
import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/misc';

export type MapMarker = { lat: number; lon: number; label?: string; sub?: string; color?: string; radius?: number; href?: string };
/** A named circle, such as a depot or dumpsite. */
export type MapZone = { lat: number; lon: number; radiusM: number; label: string; sub?: string; color?: string };

const Inner = dynamic(() => import('./map-inner').then((m) => m.MapInner), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> });

export function MapView({ markers, height = 320, className, route, trail, zones, fitKey }: { markers: MapMarker[]; height?: number; className?: string; route?: [number, number][]; trail?: [number, number][]; zones?: MapZone[]; fitKey?: string | number }) {
  const named = [...markers.filter((m) => m.label), ...(zones ?? []).map((z) => ({ lat: z.lat, lon: z.lon, label: z.label, sub: `${z.sub ? z.sub + ', ' : ''}${z.radiusM} m radius`, href: undefined as string | undefined }))];
  return (
    <div className={className}>
      <div style={{ height }}><Inner markers={markers} route={route} trail={trail} zones={zones} fitKey={fitKey} /></div>
      {/* The same places as text: readable with a screen reader, usable when the background will not load, and easy to copy. */}
      {named.length > 1 && (
        <details className="border-t border-line px-4 py-2 text-sm">
          <summary className="cursor-pointer text-muted hover:text-ink">List the {named.length} places on this map</summary>
          <ul className="mt-2 grid max-h-64 gap-1.5 overflow-y-auto pb-1">
            {named.slice(0, 100).map((m, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>{m.href ? <a href={m.href} className="underline">{m.label}</a> : m.label}{m.sub ? <span className="text-muted"> · {m.sub}</span> : null}</span>
                <span className="num text-muted">{m.lat.toFixed(4)}, {m.lon.toFixed(4)}</span>
              </li>))}
          </ul>
          {named.length > 100 && <p className="mt-1 text-muted">Showing the first 100.</p>}
        </details>)}
    </div>
  );
}
