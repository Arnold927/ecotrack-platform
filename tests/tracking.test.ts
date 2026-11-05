import { describe, it, expect } from 'vitest';
import { analyse, checkPickup, cleanFixes, durationText, findSpeeding, findStops, findVisits, DEFAULT_RULES, type Fix, type Place } from '@/domain/tracking';
import { haversineKm } from '@/domain/routing';

const T0 = Date.UTC(2026, 9, 20, 6, 0, 0); // 09:00 in Nairobi
const KM_PER_DEG = 111.195; // longitude on the equator
const at = (s: number) => new Date(T0 + s * 1000);

/** A straight eastward drive from a start longitude at a steady speed, one fix every `every` seconds. */
function drive(startS: number, lon0: number, kmh: number, seconds: number, every = 30, ignition: boolean | null = true): Fix[] {
  const out: Fix[] = [];
  for (let s = 0; s <= seconds; s += every) out.push({ at: at(startS + s), lat: -1.2864, lon: lon0 + (kmh * (s / 3600)) / KM_PER_DEG, speedKmh: kmh, ignition });
  return out;
}
/** Parked: same place, speed 0, with a little GPS wander. */
function park(startS: number, lon: number, seconds: number, ignition: boolean | null, every = 30): Fix[] {
  const out: Fix[] = [];
  for (let s = 0; s <= seconds; s += every) out.push({ at: at(startS + s), lat: -1.2864 + ((s / every) % 3) * 0.00002, lon: lon + ((s / every) % 2) * 0.00002, speedKmh: 0, ignition });
  return out;
}

describe('cleaning a track', () => {
  it('sorts by time, drops repeats and impossible jumps, and says how many it dropped', () => {
    const f = drive(0, 36.8, 40, 120);
    const glitch: Fix = { at: at(75), lat: -1.2864, lon: 37.5, speedKmh: 40, ignition: true }; // 77 km in 15 s
    const dup = { ...f[1] };
    const { fixes, dropped } = cleanFixes([f[3], glitch, f[0], dup, f[1], f[2], f[4]]);
    expect(fixes.map((x) => x.at.getTime())).toEqual(f.map((x) => x.at.getTime()));
    expect(dropped).toBe(2);
  });
  it('stops treating jumps as glitches when the track really did move', () => {
    const f: Fix[] = [0, 1, 2, 3, 4].map((i) => ({ at: at(i * 30), lat: -1.2864, lon: i === 0 ? 36.8 : 37.8 + i * 0.0001, speedKmh: null, ignition: null }));
    expect(cleanFixes(f).fixes.length).toBeGreaterThan(1);
  });
});

describe('distance and driving time', () => {
  it('adds up a steady drive', () => {
    const s = analyse(drive(0, 36.8, 36, 600)); // 10 min at 36 km/h = 6 km
    expect(s.distanceKm).toBeCloseTo(6, 1);
    expect(s.drivingSeconds).toBe(600);
    expect(s.maxKmh).toBe(36);
    expect(s.avgMovingKmh).toBeCloseTo(36, 0);
    expect(s.stops).toHaveLength(0);
  });
  it('does not count GPS wander while parked as distance', () => {
    const f = [...drive(0, 36.8, 36, 300), ...park(330, 36.8 + (36 * (300 / 3600)) / KM_PER_DEG, 3 * 3600, true)];
    const s = analyse(f);
    expect(s.distanceKm).toBeCloseTo(3, 1);
  });
  it('does not count time across a gap in the data as driving, and reports the gap', () => {
    const f = [...drive(0, 36.8, 36, 120), ...drive(3600, 36.85, 36, 120)];
    const s = analyse(f);
    expect(s.gaps).toBe(1);
    expect(s.drivingSeconds).toBeLessThan(400);
    expect(s.gapSeconds).toBeGreaterThan(3000);
  });
});

describe('stops and idling', () => {
  const lonAfter = (kmh: number, s: number) => 36.8 + (kmh * (s / 3600)) / KM_PER_DEG;
  it('finds a stop of 10 minutes, not a pause at a junction', () => {
    const f = [...drive(0, 36.8, 36, 300), ...park(330, lonAfter(36, 300), 120, true), ...drive(480, lonAfter(36, 300), 36, 120), ...park(630, lonAfter(36, 420) + 0.0, 600, true)];
    const stops = findStops(f);
    // the 2-minute pause is under the 3-minute minimum; the 10-minute one counts
    expect(stops).toHaveLength(1);
    expect(stops[0].seconds).toBe(600);
  });
  it('counts idle time only while the engine was on', () => {
    const lon = lonAfter(36, 300);
    const stopped = [...park(330, lon, 300, true), ...park(660, lon, 300, false)];
    const [stop] = findStops([...drive(0, 36.8, 36, 300), ...stopped]);
    expect(stop.seconds).toBe(630);
    expect(stop.idleSeconds).toBeGreaterThan(280);
    expect(stop.idleSeconds).toBeLessThan(340);
  });
  it('says idle time is unknown when the device does not report the engine', () => {
    const s = analyse([...drive(0, 36.8, 36, 300, 30, null), ...park(330, lonAfter(36, 300), 600, null)]);
    expect(s.stops).toHaveLength(1);
    expect(s.idleSeconds).toBeNull();
    expect(durationText(s.idleSeconds)).toBe('Not reported');
  });
  it('works out speed from the positions when the device reports none', () => {
    const f: Fix[] = drive(0, 36.8, 36, 300).map((x) => ({ ...x, speedKmh: null }));
    const s = analyse(f);
    expect(s.maxKmh).toBeGreaterThan(30);
    expect(s.maxKmh).toBeLessThan(40);
  });
});

describe('speeding', () => {
  it('reports a run over the limit with its fastest speed, and ignores one stray reading', () => {
    const f = [...drive(0, 36.8, 60, 120), ...drive(150, 36.82, 95, 60), ...drive(240, 36.84, 60, 120)];
    const ev = findSpeeding(f, { ...DEFAULT_RULES, speedLimitKmh: 80 });
    expect(ev).toHaveLength(1);
    expect(ev[0].maxKmh).toBe(95);
    expect(ev[0].seconds).toBe(60);
    const blip = drive(0, 36.8, 60, 120); blip[2] = { ...blip[2], speedKmh: 120 };
    expect(findSpeeding(blip)).toHaveLength(0);
  });
  it('uses the limit it is given', () => {
    const f = drive(0, 36.8, 60, 120);
    expect(findSpeeding(f, { ...DEFAULT_RULES, speedLimitKmh: 50 })).toHaveLength(1);
    expect(findSpeeding(f, { ...DEFAULT_RULES, speedLimitKmh: 80 })).toHaveLength(0);
  });
});

describe('depots and dumpsites', () => {
  const depot: Place = { id: 'd1', name: 'Kwale depot', kind: 'depot', lat: -1.2864, lon: 36.8, radiusM: 200 };
  const dump: Place = { id: 'd2', name: 'Mombasa dumpsite', kind: 'dumpsite', lat: -1.2864, lon: 36.83, radiusM: 300 };
  it('times a stay in each place and labels stops inside one', () => {
    const f = [...park(0, 36.8, 1800, true), ...drive(1860, 36.8, 36, 300), ...park(2190, 36.8 + (36 * (300 / 3600)) / KM_PER_DEG, 900, true)];
    const v = findVisits(f, [depot, dump]);
    expect(v.length).toBeGreaterThanOrEqual(1);
    expect(v[0].place.id).toBe('d1');
    expect(v[0].seconds).toBeGreaterThanOrEqual(1800);
    const s = analyse(f, [depot, dump]);
    expect(s.stops[0].place?.name).toBe('Kwale depot');
    expect(s.atPlace['d1']).toBeGreaterThanOrEqual(1800);
    expect(s.atPlace['d2']).toBeUndefined();
  });
  it('picks the smaller, more specific place when two overlap', () => {
    const big: Place = { id: 'b', name: 'Big', kind: 'other', lat: -1.2864, lon: 36.8, radiusM: 5000 };
    const s = analyse(park(0, 36.8, 600, true), [big, depot]);
    expect(s.stops[0].place?.id).toBe('d1');
  });
});

describe('pickups against the track', () => {
  const fixes = [...drive(0, 36.8, 36, 600), ...park(630, 36.8 + (36 * (600 / 3600)) / KM_PER_DEG, 900, true)];
  const stopLon = 36.8 + (36 * (600 / 3600)) / KM_PER_DEG;
  const base = { vehicleId: 'v1', collectedAt: at(900), lat: -1.2864, lon: stopLon, accuracyM: 10 };
  it('is fine when the vehicle was at the place', () => {
    const c = checkPickup(base, null, fixes);
    expect(c.status).toBe('at_place');
    expect(c.closestM).toBeLessThan(30);
    expect(c.reference).toBe('pickup');
  });
  it('flags a pickup recorded where the vehicle was not', () => {
    const c = checkPickup({ ...base, lon: stopLon + 0.05 }, null, fixes); // about 5.5 km away
    expect(c.status).toBe('away');
    expect(c.closestM!).toBeGreaterThan(5000);
  });
  it('says so when there is no tracking data near that time, rather than guessing', () => {
    expect(checkPickup({ ...base, collectedAt: at(6 * 3600) }, null, fixes).status).toBe('no_track');
    expect(checkPickup(base, null, []).status).toBe('no_track');
  });
  it('says what is missing: a vehicle or a place', () => {
    expect(checkPickup({ ...base, vehicleId: null }, null, fixes).status).toBe('no_vehicle');
    expect(checkPickup({ ...base, lat: null, lon: null }, null, fixes).status).toBe('no_location');
  });
  it('falls back to the client address, with more room for error', () => {
    const c = checkPickup({ ...base, lat: null, lon: null }, { lat: -1.2864, lon: stopLon + 0.002 }, fixes); // 220 m
    expect(c.reference).toBe('client');
    expect(c.status).toBe('at_place');
    expect(c.thresholdM).toBe(400);
  });
  it('allows for a poor GPS reading on the phone', () => {
    const off = { ...base, lon: stopLon + 0.003 }; // 330 m
    expect(checkPickup({ ...off, accuracyM: 10 }, null, fixes).status).toBe('away');
    expect(checkPickup({ ...off, accuracyM: 400 }, null, fixes).status).toBe('at_place');
  });
  it('uses the closest approach inside the window, since phone clocks drift', () => {
    const c = checkPickup({ ...base, collectedAt: at(300) }, null, fixes); // truck arrives about 5 minutes later
    expect(c.status).toBe('at_place');
    expect(Math.abs(c.offsetSeconds!)).toBeGreaterThan(200);
  });
});

describe('helpers', () => {
  it('writes durations in plain words', () => {
    expect(durationText(0)).toBe('0 min'); expect(durationText(20)).toBe('Under a minute'); expect(durationText(45 * 60)).toBe('45 min');
    expect(durationText(3600)).toBe('1 h'); expect(durationText(5400)).toBe('1 h 30 min');
  });
  it('agrees with the haversine used elsewhere', () => {
    expect(haversineKm({ lat: -1.2864, lon: 36.8 }, { lat: -1.2864, lon: 36.9 })).toBeCloseTo(0.1 * KM_PER_DEG, 1);
  });
});
