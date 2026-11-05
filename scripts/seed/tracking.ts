import { and, eq, gte, isNotNull } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { sha256 } from '../../src/server/crypto';
import { haversineKm } from '../../src/domain/routing';
import { addDays, eat, rng } from './util';
import type { Seeded } from './core';

/** The demo tracker's key, so the simulator and the docs' examples work on a fresh demo database. */
export const DEMO_TRACKER_KEY = 'evk_demo_tracker_key_t01';
export const DEMO_TRACKER_CODE = 'VWM-T01';

type Pt = { lat: number; lon: number };
type Fix = { vehicleId: string; at: Date; lat: number; lon: number; speedKmh: number; heading: number | null; ignition: boolean; source: string };

const DEPOT: Pt & { name: string } = { name: 'Kisauni depot', lat: -4.0122, lon: 39.7045 };
const DUMP: Pt & { name: string } = { name: 'Mombasa mainland dumpsite', lat: -4.0285, lon: 39.7009 };

/**
 * Demo tracks. For each vehicle that did pickups in the last two weeks, a day on the road is drawn through the pickup places at the
 * recorded times: out of the depot, to each pickup, to the dumpsite, back to the depot. One pickup is deliberately skipped, so the
 * check against the track has something to flag, and one run has a short burst of speeding. A second vehicle gets ordinary days.
 */
export async function seedTracking(s: Seeded) {
  const vwm = s.orgs.vwm, r = rng(4242);
  await db.insert(t.geofences).values([
    { orgId: vwm, name: DEPOT.name, kind: 'depot', lat: DEPOT.lat, lon: DEPOT.lon, radiusM: 250 },
    { orgId: vwm, name: DUMP.name, kind: 'dumpsite', lat: DUMP.lat, lon: DUMP.lon, radiusM: 400 },
  ]);
  const veh = await db.select().from(t.vehicles).where(eq(t.vehicles.orgId, vwm)).orderBy(t.vehicles.reg);
  if (veh.length === 0) return;
  const fixes: Fix[] = [];
  const speedNoise = () => 0.9 + r() * 0.2;
  /** Straight legs at a roughly steady speed, one fix every 30 seconds. Returns the time of arrival. */
  const leg = (v: string, a: Pt, b: Pt, startMs: number, kmh: number, burst = false): number => {
    const km = haversineKm(a, b) * 1.3;               // roads are not straight
    const secs = Math.max(30, (km / kmh) * 3600);
    const heading = Math.round((Math.atan2(b.lon - a.lon, b.lat - a.lat) * 180) / Math.PI + 360) % 360;
    for (let x = 30; x < secs; x += 30) {
      const f = x / secs, v2 = burst && f > 0.4 && f < 0.7 ? kmh * 2.1 : kmh * speedNoise();
      fixes.push({ vehicleId: v, at: new Date(startMs + x * 1000), lat: a.lat + (b.lat - a.lat) * f + (r() - 0.5) * 0.00006, lon: a.lon + (b.lon - a.lon) * f + (r() - 0.5) * 0.00006, speedKmh: Math.round(v2), heading, ignition: true, source: 'device' });
    }
    return startMs + secs * 1000;
  };
  /** Standing in one place. Engine on or off. */
  const dwell = (v: string, p: Pt, startMs: number, secs: number, ignition: boolean): number => {
    for (let x = 0; x <= secs; x += 60) fixes.push({ vehicleId: v, at: new Date(startMs + x * 1000), lat: p.lat + (r() - 0.5) * 0.00004, lon: p.lon + (r() - 0.5) * 0.00004, speedKmh: 0, heading: null, ignition, source: 'device' });
    return startMs + secs * 1000;
  };
  const travelMs = (a: Pt, b: Pt, kmh: number) => ((haversineKm(a, b) * 1.3) / kmh) * 3600e3;

  // Pickup days, from the collections themselves.
  const since = addDays(new Date(), -14);
  const picks = await db.select({ id: t.collections.id, at: t.collections.collectedAt, lat: t.collections.lat, lon: t.collections.lon, vehicleId: t.collections.vehicleId })
    .from(t.collections).where(and(eq(t.collections.orgId, vwm), gte(t.collections.collectedAt, since), isNotNull(t.collections.vehicleId), isNotNull(t.collections.lat), isNotNull(t.collections.lon))).orderBy(t.collections.collectedAt);
  // The vehicle that did the pickups carries the demo tracker; another vehicle gets ordinary days; the third has no tracker at all.
  const first = veh.find((v) => v.id === picks[0]?.vehicleId) ?? veh[0];
  const second = veh.find((v) => v.id !== first.id);
  await db.insert(t.vehicleDevices).values([
    { orgId: vwm, vehicleId: first.id, code: DEMO_TRACKER_CODE, apiKeyHash: sha256(DEMO_TRACKER_KEY) },
    ...(second ? [{ orgId: vwm, vehicleId: second.id, code: 'VWM-T02', apiKeyHash: sha256(`evk_seed_${Math.round(r() * 1e9)}`) }] : []),
  ]);
  const days = new Map<string, typeof picks>();
  for (const p of picks) { const d = p.at.toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' }); days.set(`${p.vehicleId}|${d}`, [...(days.get(`${p.vehicleId}|${d}`) ?? []), p]); }
  let n = 0;
  for (const [key, list] of days) {
    const vehicleId = key.split('|')[0];
    const skip = n === 0 && list.length > 1 ? 1 : -1;       // the first day: the second pickup is recorded where the vehicle never went
    let t0 = list[0].at.getTime() - travelMs(DEPOT, { lat: list[0].lat!, lon: list[0].lon! }, 30) - 12 * 60e3;
    t0 = dwell(vehicleId, DEPOT, t0 - 10 * 60e3, 10 * 60, true);
    let at: Pt = DEPOT, now = t0;
    for (const [i, p] of list.entries()) {
      if (i === skip) continue;
      const to = { lat: p.lat!, lon: p.lon! };
      const arrive = Math.max(now + 60e3, p.at.getTime() - 4 * 60e3);
      const depart = arrive - travelMs(at, to, 30);
      if (depart > now) now = dwell(vehicleId, at, now, Math.round((depart - now) / 1000), false);
      now = leg(vehicleId, at, to, now, 30, n === 1 && i === list.length - 1);
      now = dwell(vehicleId, to, now, 8 * 60, true);
      at = to;
    }
    now = leg(vehicleId, at, DUMP, now, 32);
    now = dwell(vehicleId, DUMP, now, 18 * 60, false);
    now = leg(vehicleId, DUMP, DEPOT, now, 32);
    dwell(vehicleId, DEPOT, now, 25 * 60, false);
    n++;
  }

  // The second vehicle: ordinary days on the road over the last week, and a trip that is still going today.
  if (second) {
    const loop: Pt[] = [{ lat: -4.0039, lon: 39.7168 }, { lat: -3.9856, lon: 39.7273 }, { lat: -3.9947, lon: 39.6943 }];
    for (let back = 6; back >= 0; back--) {
      const nowD = new Date();
      const day = new Date(Date.UTC(nowD.getUTCFullYear(), nowD.getUTCMonth(), nowD.getUTCDate() - back)); // midnight UTC, as eat() expects
      const isToday = back === 0;
      let now = eat(day, 7, 40).getTime();
      if (isToday && now > Date.now() - 20 * 60e3) continue;
      let at: Pt = DEPOT;
      now = dwell(second.id, DEPOT, now, 8 * 60, true);
      for (const [i, p] of loop.entries()) {
        now = leg(second.id, at, p, now, 28 + i * 3, back === 3 && i === 1);
        if (isToday && now > Date.now()) break;
        now = dwell(second.id, p, now, (9 + i * 4) * 60, i !== 1);
        at = p;
      }
      if (isToday) continue;                                  // today's trip ends wherever it has got to
      now = leg(second.id, at, DUMP, now, 30);
      now = dwell(second.id, DUMP, now, 15 * 60, false);
      now = leg(second.id, DUMP, DEPOT, now, 30);
      dwell(second.id, DEPOT, now, 20 * 60, false);
    }
  }

  const limit = Date.now() - 30e3;
  const rows = fixes.filter((f) => f.at.getTime() <= limit);
  const seen = new Set<string>();
  const unique = rows.filter((f) => { const k = `${f.vehicleId}|${f.at.getTime()}`; return seen.has(k) ? false : (seen.add(k), true); });
  for (let i = 0; i < unique.length; i += 1000) await db.insert(t.vehiclePositions).values(unique.slice(i, i + 1000)).onConflictDoNothing();
  // Each vehicle's last known place is its latest fix.
  for (const v of veh) {
    const last = unique.filter((f) => f.vehicleId === v.id).reduce<Fix | null>((a, f) => (!a || f.at > a.at ? f : a), null);
    if (last) await db.update(t.vehicles).set({ lat: last.lat, lon: last.lon, lastSeenAt: last.at }).where(eq(t.vehicles.id, v.id));
  }
  await db.update(t.vehicleDevices).set({ lastSeenAt: new Date() }).where(eq(t.vehicleDevices.orgId, vwm));
}
