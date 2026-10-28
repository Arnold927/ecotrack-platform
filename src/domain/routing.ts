/** Route planning. Pure functions, so the maths is testable without a database. */

export type Pt = { lat: number; lon: number };
export type Stop = Pt & { id: string; label: string; estKg: number };

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance in kilometres. */
export function haversineKm(a: Pt, b: Pt): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Straight-line distance understates the road. Urban Nairobi roads run about 1.35 times longer. */
export const ROAD_FACTOR = 1.35;
export const AVG_SPEED_KMH = 22;
export const SERVICE_MIN_PER_STOP = 6;

/** Length of a trip depot → stops in order → depot, in road kilometres. */
export function tripKm(depot: Pt, order: Pt[]): number {
  if (!order.length) return 0;
  let d = haversineKm(depot, order[0]);
  for (let i = 1; i < order.length; i++) d += haversineKm(order[i - 1], order[i]);
  d += haversineKm(order[order.length - 1], depot);
  return d * ROAD_FACTOR;
}

export const tripMinutes = (km: number, stops: number) => Math.round((km / AVG_SPEED_KMH) * 60 + stops * SERVICE_MIN_PER_STOP);

function nearestNeighbour(depot: Pt, stops: Stop[]): Stop[] {
  const left = [...stops], out: Stop[] = [];
  let cur: Pt = depot;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((s, i) => { const d = haversineKm(cur, s); if (d < bd) { bd = d; bi = i; } });
    const [s] = left.splice(bi, 1); out.push(s); cur = s;
  }
  return out;
}

/** 2-opt: reverse any stretch of the route that shortens it, until no reversal helps. */
function twoOpt(depot: Pt, order: Stop[]): Stop[] {
  let best = [...order], bestKm = tripKm(depot, best), improved = true, guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const cand = [...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)];
        const km = tripKm(depot, cand);
        if (km + 1e-9 < bestKm) { best = cand; bestKm = km; improved = true; }
      }
    }
  }
  return best;
}

export type Goal = 'shortest' | 'fullest_first';
export const GOALS: Record<Goal, { label: string; hint: string }> = {
  shortest: { label: 'Shortest distance', hint: 'Fewest kilometres driven. Best for fuel.' },
  fullest_first: { label: 'Fullest first', hint: 'Heavy and full stops early, so the truck is never stuck with a full bin on the way back.' },
};

/**
 * Orders stops. "Shortest" is nearest-neighbour followed by 2-opt. "Fullest first" splits stops into a heavy half and a light half,
 * optimises each, and visits the heavy half first. Neither is guaranteed optimal; both are fast and good for the 5–40 stops of a daily route.
 */
export function optimise(depot: Pt, stops: Stop[], goal: Goal = 'shortest'): { order: Stop[]; km: number; baselineKm: number; minutes: number } {
  const baselineKm = tripKm(depot, stops);
  if (stops.length < 2) return { order: stops, km: baselineKm, baselineKm, minutes: tripMinutes(baselineKm, stops.length) };
  let order: Stop[];
  if (goal === 'fullest_first' && stops.length >= 4) {
    const sorted = [...stops].sort((a, b) => b.estKg - a.estKg);
    const cut = Math.ceil(sorted.length / 2);
    const heavy = twoOpt(depot, nearestNeighbour(depot, sorted.slice(0, cut)));
    const light = twoOpt(heavy[heavy.length - 1], nearestNeighbour(heavy[heavy.length - 1], sorted.slice(cut)));
    order = [...heavy, ...light];
  } else order = twoOpt(depot, nearestNeighbour(depot, stops));
  const km = tripKm(depot, order);
  return { order, km, baselineKm, minutes: tripMinutes(km, order.length) };
}

/** Estimated arrival times for each stop, from the start time. */
export function etas(depot: Pt, order: Pt[], start: Date): Date[] {
  let t = start.getTime(), cur: Pt = depot;
  return order.map((s) => { t += (haversineKm(cur, s) * ROAD_FACTOR / AVG_SPEED_KMH) * 3600e3; const at = new Date(t); t += SERVICE_MIN_PER_STOP * 60e3; cur = s; return at; });
}

/** Bin status from the fill level and how long since it last reported. */
export function binStatus(fillPct: number, lastReadingAt: Date | null, now = new Date()): 'ok' | 'high' | 'full' | 'offline' {
  if (!lastReadingAt || now.getTime() - lastReadingAt.getTime() > 36 * 3600e3) return 'offline';
  if (fillPct >= 85) return 'full';
  if (fillPct >= 70) return 'high';
  return 'ok';
}

/** Hours until a bin is full, from a straight-line fit to its recent readings. Null if it is not filling. */
export function hoursToFull(readings: { at: Date; fillPct: number }[]): number | null {
  const pts = [...readings].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (pts.length < 3) return null;
  const t0 = pts[0].at.getTime();
  const xs = pts.map((p) => (p.at.getTime() - t0) / 3600e3), ys = pts.map((p) => p.fillPct);
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0), den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (den === 0) return null;
  const slope = num / den; // percentage points per hour
  if (slope <= 0.05) return null;
  const last = ys[ys.length - 1];
  return last >= 100 ? 0 : Math.round(((100 - last) / slope) * 10) / 10;
}

export const INSPECTION_ITEMS: { key: string; label: string; critical: boolean }[] = [
  { key: 'brakes', label: 'Brakes respond firmly', critical: true },
  { key: 'tyres', label: 'Tyres have tread and correct pressure', critical: true },
  { key: 'lights', label: 'Lights and indicators work', critical: true },
  { key: 'leaks', label: 'No oil or fluid leaks', critical: true },
  { key: 'compactor', label: 'Compactor or tipper operates safely', critical: true },
  { key: 'ppe', label: 'Gloves, boots and high-visibility vests on board', critical: false },
  { key: 'firstaid', label: 'First-aid kit and fire extinguisher present', critical: false },
  { key: 'clean', label: 'Body is clean and leak-proof', critical: false },
];
