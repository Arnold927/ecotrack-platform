import { haversineKm } from './routing';

/**
 * Reading a vehicle's track: how far it went, where and for how long it stopped, when it sped, how long it spent at depots and
 * dumpsites, and whether it was near a pickup when the pickup was recorded. Pure functions on a list of position fixes, so the same
 * rules are used on every screen and can be tested without a database.
 */

export type Fix = { at: Date; lat: number; lon: number; speedKmh: number | null; ignition: boolean | null };
export type PlaceKind = 'depot' | 'dumpsite' | 'other';
export type Place = { id: string; name: string; kind: PlaceKind; lat: number; lon: number; radiusM: number };

export const PLACE_KIND_LABEL: Record<PlaceKind, string> = { depot: 'Depot', dumpsite: 'Dumpsite', other: 'Other place' };

export type Rules = {
  /** Speed above this is speeding. */
  speedLimitKmh: number;
  /** A pause shorter than this is not a stop (traffic, a junction). */
  stopMinSeconds: number;
  /** Slower than this counts as not moving. GPS speed is rarely exactly zero when parked. */
  movingKmh: number;
  /** While stopped, the vehicle stays within this distance of where it stopped. GPS drifts a few metres while parked. */
  stationaryRadiusM: number;
  /** Two fixes that imply a faster move than this are a GPS jump, and the later one is ignored. */
  glitchKmh: number;
  /** No fix for this long is a gap in the track: time is not counted as driving across it. */
  gapSeconds: number;
};

export const DEFAULT_RULES: Rules = { speedLimitKmh: 80, stopMinSeconds: 180, movingKmh: 5, stationaryRadiusM: 60, glitchKmh: 200, gapSeconds: 900 };

const M = 1000;
const sec = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 1000;
const distM = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => haversineKm(a, b) * M;

/** Time order, no repeats, no impossible jumps. Returns what was dropped so the screen can say so. */
export function cleanFixes(raw: Fix[], rules: Rules = DEFAULT_RULES): { fixes: Fix[]; dropped: number } {
  const sorted = [...raw]
    .filter((f) => Number.isFinite(f.lat) && Number.isFinite(f.lon) && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180 && !Number.isNaN(f.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const out: Fix[] = [];
  let skipped = 0, dropped = raw.length - sorted.length;
  for (const f of sorted) {
    const last = out[out.length - 1];
    if (last && f.at.getTime() === last.at.getTime()) { dropped++; continue; }
    if (last) {
      const dt = sec(last.at, f.at);
      const kmh = (distM(last, f) / M) / (dt / 3600);
      // Three jumps in a row means the track really did move, so stop treating it as a glitch.
      if (dt > 0 && kmh > rules.glitchKmh && skipped < 3) { skipped++; dropped++; continue; }
    }
    skipped = 0; out.push(f);
  }
  return { fixes: out, dropped };
}

/** The speed at fix i: what the device reported, else worked out from the previous fix when that is recent enough to mean something. */
export function speedAt(f: Fix[], i: number): number {
  if (f[i].speedKmh != null) return f[i].speedKmh!;
  if (i === 0) return 0;
  const dt = sec(f[i - 1].at, f[i].at);
  if (dt <= 0 || dt > 120) return 0;
  return (distM(f[i - 1], f[i]) / M) / (dt / 3600);
}

export type Stop = { from: Date; to: Date; seconds: number; lat: number; lon: number; idleSeconds: number | null; place: Place | null; firstIndex: number; lastIndex: number };
export type SpeedEvent = { from: Date; to: Date; seconds: number; maxKmh: number; lat: number; lon: number };
export type Visit = { place: Place; from: Date; to: Date; seconds: number };

/** The place a point is inside. Where places overlap (a depot inside a larger yard) the smaller, more specific one wins. */
const placeAt = (p: { lat: number; lon: number }, places: Place[]): Place | null => {
  let best: Place | null = null;
  for (const pl of places) if (distM(p, pl) <= pl.radiusM && (!best || pl.radiusM < best.radiusM)) best = pl;
  return best;
};

export function findStops(f: Fix[], places: Place[] = [], rules: Rules = DEFAULT_RULES): Stop[] {
  const stops: Stop[] = [];
  let i = 0;
  while (i < f.length) {
    if (speedAt(f, i) >= rules.movingKmh) { i++; continue; }
    const anchor = f[i]; let j = i + 1;
    while (j < f.length && speedAt(f, j) < rules.movingKmh && distM(anchor, f[j]) <= rules.stationaryRadiusM) j++;
    const last = j - 1, secs = sec(f[i].at, f[last].at);
    if (secs >= rules.stopMinSeconds) {
      const run = f.slice(i, last + 1);
      const lat = run.reduce((a, x) => a + x.lat, 0) / run.length, lon = run.reduce((a, x) => a + x.lon, 0) / run.length;
      let idle: number | null = null;
      if (run.some((x) => x.ignition != null)) { idle = 0; for (let k = i; k < last; k++) if (f[k].ignition === true) idle += sec(f[k].at, f[k + 1].at); }
      stops.push({ from: f[i].at, to: f[last].at, seconds: secs, lat, lon, idleSeconds: idle, place: placeAt({ lat, lon }, places), firstIndex: i, lastIndex: last });
    }
    i = j;
  }
  return stops;
}

/** Runs of two or more fixes over the limit. One stray reading is not an event. */
export function findSpeeding(f: Fix[], rules: Rules = DEFAULT_RULES): SpeedEvent[] {
  const out: SpeedEvent[] = [];
  let i = 0;
  while (i < f.length) {
    if (speedAt(f, i) <= rules.speedLimitKmh) { i++; continue; }
    let j = i, max = 0, at = i;
    while (j < f.length && speedAt(f, j) > rules.speedLimitKmh) { const s = speedAt(f, j); if (s > max) { max = s; at = j; } j++; }
    if (j - i >= 2) out.push({ from: f[i].at, to: f[j - 1].at, seconds: sec(f[i].at, f[j - 1].at), maxKmh: Math.round(max), lat: f[at].lat, lon: f[at].lon });
    i = j;
  }
  return out;
}

/** Time spent inside each place. A visit runs from the first fix inside to the last fix inside, so a night parked at the depot counts in full. */
export function findVisits(f: Fix[], places: Place[]): Visit[] {
  const out: Visit[] = [];
  for (const pl of places) {
    let start = -1;
    const close = (end: number) => { out.push({ place: pl, from: f[start].at, to: f[end].at, seconds: sec(f[start].at, f[end].at) }); start = -1; };
    for (let i = 0; i < f.length; i++) {
      const inside = distM(f[i], pl) <= pl.radiusM;
      if (inside && start < 0) start = i;
      if (!inside && start >= 0) close(i - 1);
    }
    if (start >= 0) close(f.length - 1);
  }
  return out.sort((a, b) => a.from.getTime() - b.from.getTime());
}

export type Summary = {
  fixes: number; dropped: number; first: Date | null; last: Date | null;
  distanceKm: number; drivingSeconds: number; stoppedSeconds: number; idleSeconds: number | null;
  maxKmh: number; avgMovingKmh: number | null; gaps: number; gapSeconds: number;
  stops: Stop[]; speeding: SpeedEvent[]; visits: Visit[];
  /** Total seconds inside each place, by place id. */
  atPlace: Record<string, number>;
};

export function analyse(raw: Fix[], places: Place[] = [], rules: Rules = DEFAULT_RULES): Summary {
  const { fixes: f, dropped } = cleanFixes(raw, rules);
  const stops = findStops(f, places, rules);
  const inStop = new Set<number>();
  for (const s of stops) for (let k = s.firstIndex; k < s.lastIndex; k++) inStop.add(k); // pair (k, k+1) is inside the stop
  let km = 0, driving = 0, gaps = 0, gapSecs = 0, max = 0;
  for (let i = 1; i < f.length; i++) {
    const dt = sec(f[i - 1].at, f[i].at);
    if (dt > rules.gapSeconds) { gaps++; gapSecs += dt; }
    if (!inStop.has(i - 1)) { km += haversineKm(f[i - 1], f[i]); if (dt <= rules.gapSeconds) driving += dt; }
  }
  for (let i = 0; i < f.length; i++) { const s = speedAt(f, i); if (s > max) max = s; }
  const idleKnown = stops.some((s) => s.idleSeconds != null);
  const visits = findVisits(f, places);
  const atPlace: Record<string, number> = {};
  for (const v of visits) atPlace[v.place.id] = (atPlace[v.place.id] ?? 0) + v.seconds;
  return {
    fixes: f.length, dropped, first: f[0]?.at ?? null, last: f[f.length - 1]?.at ?? null,
    distanceKm: Math.round(km * 10) / 10, drivingSeconds: Math.round(driving), stoppedSeconds: Math.round(stops.reduce((a, s) => a + s.seconds, 0)),
    idleSeconds: idleKnown ? Math.round(stops.reduce((a, s) => a + (s.idleSeconds ?? 0), 0)) : null,
    maxKmh: Math.round(max), avgMovingKmh: driving > 0 ? Math.round((km / (driving / 3600)) * 10) / 10 : null,
    gaps, gapSeconds: Math.round(gapSecs), stops, speeding: findSpeeding(f, rules), visits, atPlace,
  };
}

/* ───────────── pickups against the track ───────────── */

export type PickupStatus = 'at_place' | 'away' | 'no_track' | 'no_vehicle' | 'no_location';
export type PickupCheck = {
  status: PickupStatus;
  /** Closest the vehicle came to the pickup place, in metres, within the time window. */
  closestM: number | null;
  /** When that closest fix was, relative to the recorded pickup time. */
  offsetSeconds: number | null;
  fixesInWindow: number;
  /** Where the pickup place came from. */
  reference: 'pickup' | 'client' | null;
  thresholdM: number | null;
};

export const PICKUP_WINDOW_SECONDS = 900;
export const PICKUP_MIN_THRESHOLD_M = 150;
/** A client's address is entered by hand and is looser than a phone's GPS reading, so it gets more room. */
export const CLIENT_THRESHOLD_M = 400;

/**
 * Was the vehicle near the place of the pickup when the pickup was recorded?
 * Looks at fixes within the window either side of the recorded time and takes the closest approach, because a pickup takes a few minutes
 * and the time on a phone that was offline is only roughly right.
 */
export function checkPickup(
  p: { vehicleId: string | null; collectedAt: Date; lat: number | null; lon: number | null; accuracyM: number | null },
  client: { lat: number | null; lon: number | null } | null,
  fixes: Fix[],
  windowSeconds = PICKUP_WINDOW_SECONDS,
): PickupCheck {
  const none = (status: PickupStatus, extra: Partial<PickupCheck> = {}): PickupCheck => ({ status, closestM: null, offsetSeconds: null, fixesInWindow: 0, reference: null, thresholdM: null, ...extra });
  if (!p.vehicleId) return none('no_vehicle');
  let ref: { lat: number; lon: number } | null = null, source: 'pickup' | 'client' | null = null, threshold = 0;
  if (p.lat != null && p.lon != null) { ref = { lat: p.lat, lon: p.lon }; source = 'pickup'; threshold = Math.max(PICKUP_MIN_THRESHOLD_M, p.accuracyM ?? 0); }
  else if (client?.lat != null && client?.lon != null) { ref = { lat: client.lat, lon: client.lon }; source = 'client'; threshold = CLIENT_THRESHOLD_M; }
  if (!ref || !source) return none('no_location');
  const t0 = p.collectedAt.getTime();
  const near = fixes.filter((x) => Math.abs(x.at.getTime() - t0) <= windowSeconds * 1000);
  if (near.length === 0) return none('no_track', { reference: source, thresholdM: threshold });
  let best = near[0], bd = distM(near[0], ref);
  for (const x of near) { const d = distM(x, ref); if (d < bd) { bd = d; best = x; } }
  return { status: bd <= threshold ? 'at_place' : 'away', closestM: Math.round(bd), offsetSeconds: Math.round((best.at.getTime() - t0) / 1000), fixesInWindow: near.length, reference: source, thresholdM: Math.round(threshold) };
}

export const PICKUP_LABEL: Record<PickupStatus, string> = {
  at_place: 'Vehicle was there', away: 'Vehicle was elsewhere', no_track: 'No tracking data', no_vehicle: 'No vehicle recorded', no_location: 'No pickup location',
};

/* ───────────── small formatters shared by the screens ───────────── */

export function durationText(seconds: number | null): string {
  if (seconds == null) return 'Not reported';
  const m = Math.round(seconds / 60);
  if (m < 1) return seconds > 0 ? 'Under a minute' : '0 min';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
