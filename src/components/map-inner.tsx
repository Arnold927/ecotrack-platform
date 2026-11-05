'use client';
import * as React from 'react';
import L from 'leaflet';
import { Circle, CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Download, MapPinOff } from 'lucide-react';
import type { MapMarker, MapZone } from './map';

/**
 * Where the map background comes from. The default is the free public OpenStreetMap server, fine for trying things out but not meant for
 * a live service with many users. Set NEXT_PUBLIC_MAP_TILE_URL (and NEXT_PUBLIC_MAP_ATTRIBUTION) to a provider or your own tile server.
 * These are read when the app is built.
 */
const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';


/** Which tiles cover the visible map, for the zoom levels from here to a little closer in, up to a small cap. */
function tilesFor(map: L.Map, cap = 300): string[] {
  const b = map.getBounds(); const z0 = Math.round(map.getZoom()); const urls: string[] = [];
  const x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const y = (lat: number, z: number) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
  for (let z = z0; z <= Math.min(z0 + 3, 18); z++) {
    const x0 = x(b.getWest(), z), x1 = x(b.getEast(), z), y0 = y(b.getNorth(), z), y1 = y(b.getSouth(), z);
    const n = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (urls.length + n > cap) break;
    for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) urls.push(TILE_URL.replace('{z}', String(z)).replace('{x}', String(tx)).replace('{y}', String(ty)).replace('{s}', 'a').replace('{r}', ''));
  }
  return urls;
}

/**
 * Keeps this part of the map on the phone. Only offered when a tile provider is configured: the free OpenStreetMap server asks people not to download tiles in bulk.
 * Tiles the person simply looks at are kept anyway by the service worker.
 */
function SaveForOffline() {
  const map = useMap();
  const box = React.useRef<HTMLDivElement>(null);
  const [state, setState] = React.useState<{ done: number; total: number } | null>(null);
  React.useEffect(() => { if (box.current) { L.DomEvent.disableClickPropagation(box.current); L.DomEvent.disableScrollPropagation(box.current); } }, []);
  async function save() {
    const urls = tilesFor(map); if (!urls.length) return;
    setState({ done: 0, total: urls.length });
    let done = 0, next = 0;
    // Loaded as images so the service worker sees and keeps them. A few at a time, so a weak connection is not swamped.
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (next < urls.length) {
        const u = urls[next++];
        await new Promise<void>((res) => { const img = new Image(); img.onload = img.onerror = () => res(); img.src = u; });
        setState({ done: ++done, total: urls.length });
      }
    }));
  }
  const finished = state && state.done >= state.total;
  return (
    <div ref={box} className="absolute bottom-6 left-3 z-[1000]">
      <button type="button" onClick={save} disabled={!!state && !finished} className="inline-flex h-8 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-sm text-ink shadow-sm hover:bg-sunken disabled:opacity-80">
        <Download className="size-4" aria-hidden />
        {!state ? 'Save this map for offline' : finished ? `Saved ${state.total} map tiles` : `Saving ${state.done} of ${state.total}`}
      </button>
    </div>
  );
}

function Fit({ pts, fitKey }: { pts: [number, number][]; fitKey?: string | number }) {
  const map = useMap();
  // With a fitKey the map frames the points once for that key and then leaves the view alone, so a moving marker does not drag the map around.
  const latest = React.useRef(pts); latest.current = pts;
  const trigger = fitKey === undefined ? pts : fitKey;
  React.useEffect(() => {
    const p = latest.current;
    if (p.length === 0) return;
    if (p.length === 1) map.setView(p[0], 15);
    else map.fitBounds(p, { padding: [32, 32], maxZoom: 16 });
  }, [map, trigger]);
  return null;
}

export function MapInner({ markers, route, trail, zones, fitKey }: { markers: MapMarker[]; route?: [number, number][]; trail?: [number, number][]; zones?: MapZone[]; fitKey?: string | number }) {
  // If the background never loads (no signal, blocked, bad key) say so, and keep the pins on a plain grid so the map is still usable.
  const [loaded, setLoaded] = React.useState(0);
  const [failed, setFailed] = React.useState(0);
  const [offline, setOffline] = React.useState(false);
  React.useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync(); window.addEventListener('online', sync); window.addEventListener('offline', sync);
    return () => { window.removeEventListener('online', sync); window.removeEventListener('offline', sync); };
  }, []);
  const down = loaded === 0 && (failed >= 2 || offline);
  const pts = React.useMemo(() => {
    const own = [...markers.map((m) => [m.lat, m.lon] as [number, number]), ...(route ?? [])];
    return own.length ? own : (zones ?? []).map((z) => [z.lat, z.lon] as [number, number]);
  }, [markers, route, zones]);
  return (
    <div className="relative h-full w-full">
    <MapContainer center={pts[0] ?? [1, 30]} zoom={pts.length ? 12 : 4} scrollWheelZoom={false} className={`map-surface h-full w-full rounded-md border border-line ${down ? 'map-down' : ''}`} attributionControl>
      <TileLayer attribution={ATTRIBUTION} url={TILE_URL} maxZoom={19} eventHandlers={{ tileload: () => setLoaded((n) => n + 1), tileerror: () => setFailed((n) => n + 1) }} />
      {zones?.map((z, i) => (
        <Circle key={`z${i}`} center={[z.lat, z.lon]} radius={z.radiusM} pathOptions={{ color: z.color ?? '#B45309', weight: 2, fillOpacity: 0.12, dashArray: '6 4' }}>
          <Popup><p className="font-semibold">{z.label}</p>{z.sub && <p className="text-sm">{z.sub}</p>}</Popup>
        </Circle>
      ))}
      {route && route.length > 1 && <Polyline positions={route} pathOptions={{ color: '#0F4C5C', weight: trail ? 3 : 4, opacity: trail ? 0.35 : 0.8 }} />}
      {trail && trail.length > 1 && <Polyline positions={trail} pathOptions={{ color: '#0F4C5C', weight: 5, opacity: 0.95 }} />}
      {markers.map((m, i) => (
        <CircleMarker key={i} center={[m.lat, m.lon]} radius={m.radius ?? 8} pathOptions={{ color: '#fff', weight: 2, fillColor: m.color ?? '#0F4C5C', fillOpacity: 0.95 }}>
          {(m.label || m.sub) && <Popup><p className="font-semibold">{m.label}</p>{m.sub && <p className="text-sm">{m.sub}</p>}{m.href && <a href={m.href} className="text-sm underline">Open</a>}</Popup>}
        </CircleMarker>
      ))}
      <Fit pts={pts} fitKey={fitKey} />
      {process.env.NEXT_PUBLIC_MAP_TILE_URL && !down && <SaveForOffline />}
    </MapContainer>
    {down && (
      <p role="status" className="absolute left-14 top-3 z-[1000] flex max-w-[calc(100%-4.25rem)] items-start gap-2 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink shadow-sm">
        <MapPinOff className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
        <span>The map background could not load{offline ? ', and you are offline' : '. Check your connection'}. The pins are still in the right places.</span>
      </p>
    )}
    </div>
  );
}
