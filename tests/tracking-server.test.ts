import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { ZodError } from 'zod';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { addDevice, rotateDeviceKey, setDeviceStatus, removeDevice, ingestPositions, createPlace, updatePlace, deletePlace, listPlaces, liveFleet, dayTrack, activityReport, pickupRows, pickupCheckFor, prunePositions, addDays, nairobiToday, liveState } from '@/server/fleet/tracking';
import { sha256 } from '@/server/crypto';

const KM_PER_DEG = 111.195;
async function mkUser(orgId: string, role: SessionUser['role'], name: string): Promise<SessionUser> {
  const [u] = await db.insert(t.users).values({ orgId, name, email: `${name}@track.test`, passwordHash: 'x', role }).returning();
  return { id: u.id, name, email: u.email, role, orgId, orgName: 'x', orgType: 'operator', points: 0 };
}

let orgA: string, orgB: string, vA: string, vA2: string, vB: string;
let adminA: SessionUser, adminB: SessionUser, collectorA: SessionUser;
const yesterday = addDays(nairobiToday(), -1);
/** A time on yesterday in Nairobi: hh:mm:ss as EAT. */
const eat = (hms: string) => new Date(`${yesterday}T${hms}+03:00`);

/** An eastward drive from lon0 at kmh, one fix every 30 s, starting at the given EAT time. */
function drive(startHms: string, lon0: number, kmh: number, seconds: number, ignition = true) {
  const out = [];
  for (let s = 0; s <= seconds; s += 30) out.push({ at: new Date(eat(startHms).getTime() + s * 1000).toISOString(), lat: -1.2864, lon: lon0 + (kmh * (s / 3600)) / KM_PER_DEG, speedKmh: kmh, ignition });
  return out;
}
const park = (startHms: string, lon: number, seconds: number, ignition = true) => {
  const out = [];
  for (let s = 0; s <= seconds; s += 30) out.push({ at: new Date(eat(startHms).getTime() + s * 1000).toISOString(), lat: -1.2864, lon, speedKmh: 0, ignition });
  return out;
};

beforeAll(async () => {
  orgA = (await db.insert(t.organizations).values({ type: 'operator', name: 'Track Org A', slug: 'track-org-a' }).returning())[0].id;
  orgB = (await db.insert(t.organizations).values({ type: 'operator', name: 'Track Org B', slug: 'track-org-b' }).returning())[0].id;
  vA = (await db.insert(t.vehicles).values({ orgId: orgA, reg: 'KAA 001A' }).returning())[0].id;
  vA2 = (await db.insert(t.vehicles).values({ orgId: orgA, reg: 'KAA 002A' }).returning())[0].id;
  vB = (await db.insert(t.vehicles).values({ orgId: orgB, reg: 'KBB 001B' }).returning())[0].id;
  adminA = await mkUser(orgA, 'administrator', 'adminA'); adminB = await mkUser(orgB, 'administrator', 'adminB'); collectorA = await mkUser(orgA, 'waste_collector', 'collA');
});

describe('trackers and their keys', () => {
  it('gives a key once, stores only its hash, and refuses duplicates, other organisations and people who cannot manage vehicles', async () => {
    const r = await addDevice(adminA, { vehicleId: vA, code: 'T-1001' });
    expect(r.key).toMatch(/^evk_/);
    const [row] = await db.select().from(t.vehicleDevices).where(eq(t.vehicleDevices.id, r.device.id));
    expect(row.apiKeyHash).toBe(sha256(r.key)); expect(JSON.stringify(row)).not.toContain(r.key);
    await expect(addDevice(adminA, { vehicleId: vA2, code: 'T-1001' })).rejects.toThrow(/already set up/);
    await expect(addDevice(adminB, { vehicleId: vA, code: 'T-9' })).rejects.toThrow(/Vehicle not found/);
    await expect(addDevice(collectorA, { vehicleId: vA, code: 'T-5000' })).rejects.toThrow();
    await expect(addDevice(adminA, { vehicleId: vA, code: 'bad code!' })).rejects.toThrow();
  });
  it('a new key replaces the old one, and a switched-off tracker is refused until it is switched on', async () => {
    const { device, key } = await addDevice(adminA, { vehicleId: vA2, code: 'T-2002' });
    const fix = { device: 'T-2002', lat: -1.2864, lon: 36.8, at: eat('09:00:00').toISOString() };
    expect((await ingestPositions(key, fix)).accepted).toBe(1);
    const rot = await rotateDeviceKey(adminA, device.id);
    await expect(ingestPositions(key, { ...fix, at: eat('09:01:00').toISOString() })).rejects.toThrow(/Unknown tracker/);
    expect((await ingestPositions(rot.key, { ...fix, at: eat('09:01:00').toISOString() })).accepted).toBe(1);
    await setDeviceStatus(adminA, device.id, 'revoked');
    await expect(ingestPositions(rot.key, { ...fix, at: eat('09:02:00').toISOString() })).rejects.toThrow(/Unknown tracker/);
    await setDeviceStatus(adminA, device.id, 'active');
    expect((await ingestPositions(rot.key, { ...fix, at: eat('09:02:00').toISOString() })).accepted).toBe(1);
    await expect(rotateDeviceKey(adminB, device.id)).rejects.toThrow(/not found/);
    await expect(removeDevice(adminB, device.id)).rejects.toThrow(/not found/);
    await db.delete(t.vehiclePositions).where(eq(t.vehiclePositions.vehicleId, vA2));
  });
});

describe('a tracker reporting', () => {
  let key: string;
  beforeAll(async () => { key = (await addDevice(adminB, { vehicleId: vB, code: 'T-3003' })).key; });

  it('only accepts the device number that belongs to the key', async () => {
    await expect(ingestPositions(key, { device: 'T-9999', lat: -1.28, lon: 36.8 })).rejects.toThrow(/Unknown tracker/);
    await expect(ingestPositions('evk_nonsense', { device: 'T-3003', lat: -1.28, lon: 36.8 })).rejects.toThrow(/Unknown tracker/);
    expect((await ingestPositions(key, { device: 't-3003', lat: -1.28, lon: 36.8, at: eat('05:00:00').toISOString() })).accepted).toBe(1); // case does not matter
  });
  it('takes one fix or a batch, ignores a resend, and counts what it refuses', async () => {
    const batch = [...drive('10:00:00', 36.8, 40, 120)];
    const first = await ingestPositions(key, { device: 'T-3003', positions: batch });
    expect(first).toEqual({ accepted: 5, duplicates: 0, rejected: 0 });
    expect(await ingestPositions(key, { device: 'T-3003', positions: batch })).toEqual({ accepted: 0, duplicates: 5, rejected: 0 });
    const future = new Date(Date.now() + 3600e3).toISOString(), ancient = new Date(Date.now() - 40 * 864e5).toISOString();
    const r = await ingestPositions(key, { device: 'T-3003', positions: [{ at: future, lat: -1.2, lon: 36.8 }, { at: ancient, lat: -1.2, lon: 36.8 }, { at: eat('11:00:00').toISOString(), lat: 0, lon: 0 }, { at: eat('11:00:30').toISOString(), lat: -1.2, lon: 36.8 }] });
    expect(r).toEqual({ accepted: 1, duplicates: 0, rejected: 3 });
  });
  it('accepts seconds or milliseconds since 1970, and no time at all meaning now', async () => {
    const ms = eat('12:00:00').getTime();
    expect((await ingestPositions(key, { device: 'T-3003', at: ms / 1000, lat: -1.2, lon: 36.8 })).accepted).toBe(1);
    expect((await ingestPositions(key, { device: 'T-3003', at: ms + 30000, lat: -1.2, lon: 36.8 })).accepted).toBe(1);
    expect((await ingestPositions(key, { device: 'T-3003', lat: -1.2, lon: 36.8 })).accepted).toBe(1);
    const [row] = await db.select().from(t.vehiclePositions).where(eq(t.vehiclePositions.at, new Date(ms)));
    expect(row.vehicleId).toBe(vB);
  });
  it('refuses nonsense with a message, not a crash', async () => {
    await expect(ingestPositions(key, { device: 'T-3003', lat: 120, lon: 36.8 })).rejects.toBeInstanceOf(ZodError);
    await expect(ingestPositions(key, { device: 'T-3003', lat: -1.2, lon: 36.8, speedKmh: -5 })).rejects.toBeInstanceOf(ZodError);
    await expect(ingestPositions(key, { device: 'T-3003', positions: [] })).rejects.toBeInstanceOf(ZodError);
    await expect(ingestPositions(key, { device: 'T-3003' })).rejects.toThrow(/Send a position/);
  });
  it('moves the vehicle\'s last known place forward in time only', async () => {
    const [{ lastSeenAt: before }] = await db.select({ lastSeenAt: t.vehicles.lastSeenAt }).from(t.vehicles).where(eq(t.vehicles.id, vB));
    await ingestPositions(key, { device: 'T-3003', lat: -1.5, lon: 37.1, at: new Date(Date.now() - 20 * 864e5).toISOString() }); // an old backlog fix
    const [v] = await db.select().from(t.vehicles).where(eq(t.vehicles.id, vB));
    expect(v.lastSeenAt!.getTime()).toBe(before!.getTime());
    expect(v.lat).not.toBe(-1.5);
  });
});

describe('depots and dumpsites', () => {
  it('are kept per organisation, validated, and editable', async () => {
    const p = await createPlace(adminA, { name: 'Ruiru depot', kind: 'depot', lat: -1.2864, lon: 36.8, radiusM: 200 });
    await expect(createPlace(adminA, { name: 'x', kind: 'depot', lat: 0, lon: 0, radiusM: 200 })).rejects.toThrow();
    await expect(createPlace(adminA, { name: 'Too big', kind: 'other', lat: 0, lon: 0, radiusM: 99999 })).rejects.toThrow();
    await expect(createPlace(collectorA, { name: 'Nope', kind: 'depot', lat: 0, lon: 0, radiusM: 100 })).rejects.toThrow();
    expect((await listPlaces(adminA)).map((x) => x.name)).toContain('Ruiru depot');
    expect((await listPlaces(adminB)).map((x) => x.name)).not.toContain('Ruiru depot');
    await expect(updatePlace(adminB, p.id, { name: 'Hijack', kind: 'depot', lat: 0, lon: 0, radiusM: 100 })).rejects.toThrow(/not found/);
    await updatePlace(adminA, p.id, { name: 'Ruiru yard', kind: 'depot', lat: -1.2864, lon: 36.8, radiusM: 250 });
    expect((await listPlaces(adminA)).find((x) => x.id === p.id)?.radiusM).toBe(250);
    await expect(deletePlace(adminB, p.id)).rejects.toThrow(/not found/);
    await deletePlace(adminA, p.id);
    expect((await listPlaces(adminA)).find((x) => x.id === p.id)).toBeUndefined();
  });
});

describe('a day on the road', () => {
  let key: string; const depotLon = 36.8; let dumpLon: number;
  beforeAll(async () => {
    // 09:00 parked at the depot (engine on 5 min), 09:10 drive 12 minutes at 60 km/h with a speeding burst, 09:22 stop at the dumpsite for 15 minutes.
    await createPlace(adminA, { name: 'Test depot', kind: 'depot', lat: -1.2864, lon: depotLon, radiusM: 200 });
    dumpLon = depotLon + (60 * (720 / 3600)) / KM_PER_DEG;
    await createPlace(adminA, { name: 'Test dumpsite', kind: 'dumpsite', lat: -1.2864, lon: dumpLon, radiusM: 300 });
    key = (await addDevice(adminA, { vehicleId: vA, code: 'T-4004' })).key;
    const burst = drive('09:14:00', depotLon + (60 * (240 / 3600)) / KM_PER_DEG, 95, 90); // 3 fixes over 80
    const fixes = [
      ...park('09:00:00', depotLon, 300, true),
      ...drive('09:10:00', depotLon, 60, 240),
      ...burst,
      ...drive('09:18:00', burst[burst.length - 1].lon, 60, 240),
      ...park('09:22:00', dumpLon, 900, false),
    ];
    // de-duplicate any times the pieces share, so the counts below are exact
    const seen = new Set<string>(); const list = fixes.filter((f) => !seen.has(f.at) && seen.add(f.at));
    for (let i = 0; i < list.length; i += 400) await ingestPositions(key, { device: 'T-4004', positions: list.slice(i, i + 400) });
  });

  it('reads a vehicle\'s day: distance, stops, speeding and the places it visited', async () => {
    const d = (await dayTrack(adminA, vA, yesterday))!;
    expect(d.vehicle.reg).toBe('KAA 001A');
    expect(d.summary.distanceKm).toBeGreaterThan(10); expect(d.summary.distanceKm).toBeLessThan(14);
    expect(d.summary.maxKmh).toBe(95);
    expect(d.summary.speeding.length).toBe(1);
    expect(d.summary.stops.map((s) => s.place)).toEqual(['Test depot', 'Test dumpsite']);
    expect(d.summary.stops[0].idleSeconds).toBeGreaterThan(250); // engine on at the depot
    expect(d.summary.stops[1].idleSeconds).toBe(0); // engine off at the dumpsite
    expect(d.summary.visits.map((v) => v.kind)).toEqual(expect.arrayContaining(['depot', 'dumpsite']));
    expect(d.points.length).toBeGreaterThan(30); expect(d.sampled).toBe(false);
  });
  it('is not readable by another organisation, and refuses a bad date', async () => {
    expect(await dayTrack(adminB, vA, yesterday)).toBeNull();
    await expect(dayTrack(adminA, vA, 'yesterday')).rejects.toThrow(/valid date/);
    await expect(dayTrack(collectorA, vA, yesterday)).rejects.toThrow();
  });
  it('totals the same day in the report, split by kind of place, for the speed limit chosen', async () => {
    const r = await activityReport(adminA, { from: yesterday, to: yesterday, rules: { speedLimitKmh: 80, stopMinSeconds: 180, movingKmh: 5, stationaryRadiusM: 60, glitchKmh: 200, gapSeconds: 900 } });
    const row = r.rows.find((x) => x.vehicleId === vA)!;
    expect(row.stops).toBe(2); expect(row.speedingEvents).toBe(1); expect(row.activeDays).toBe(1);
    expect(row.atDepotSeconds).toBeGreaterThanOrEqual(300); expect(row.atDumpsiteSeconds).toBeGreaterThanOrEqual(850);
    expect(r.rows.find((x) => x.vehicleId === vB)).toBeUndefined(); // another organisation's vehicle
    // at a 50 km/h limit the whole 60 km/h drive is over it, as one long event instead of one short burst
    const strict = (await dayTrack(adminA, vA, yesterday, { speedLimitKmh: 50, stopMinSeconds: 180, movingKmh: 5, stationaryRadiusM: 60, glitchKmh: 200, gapSeconds: 900 }))!;
    expect(strict.summary.speeding[0].seconds).toBeGreaterThan(500);
  });
  it('gives the daily breakdown for one vehicle, and limits the range', async () => {
    const r = await activityReport(adminA, { from: addDays(yesterday, -2), to: yesterday, vehicleId: vA });
    expect(r.detail!.perDay).toHaveLength(3);
    expect(r.detail!.perDay.map((d) => d.distanceKm).slice(0, 2)).toEqual([0, 0]);
    await expect(activityReport(adminA, { from: addDays(yesterday, -40), to: yesterday })).rejects.toThrow(/at most 31/);
    await expect(activityReport(adminA, { from: yesterday, to: addDays(yesterday, -1) })).rejects.toThrow(/before the start/);
  });
  it('shows where each vehicle is now, and how long ago it last reported', async () => {
    const { vehicles } = await liveFleet(adminA);
    const v = vehicles.find((x) => x.id === vA)!;
    expect(v.hasTracker).toBe(true); expect(v.lat).not.toBeNull();
    expect(vehicles.find((x) => x.id === vB)).toBeUndefined();
    const now = new Date();
    expect(liveState({ lastSeenAt: null, speedKmh: null, ignition: null })).toBe('no_position');
    expect(liveState({ lastSeenAt: new Date(now.getTime() - 3600e3), speedKmh: 50, ignition: true }, now)).toBe('offline');
    expect(liveState({ lastSeenAt: new Date(now.getTime() - 60e3), speedKmh: 50, ignition: true }, now)).toBe('moving');
    expect(liveState({ lastSeenAt: new Date(now.getTime() - 60e3), speedKmh: 0, ignition: true }, now)).toBe('idling');
    expect(liveState({ lastSeenAt: new Date(now.getTime() - 60e3), speedKmh: 0, ignition: false }, now)).toBe('stopped');
    expect(liveState({ lastSeenAt: new Date(now.getTime() - 60e3), speedKmh: 0, ignition: null }, now)).toBe('stopped');
  });

  it('checks each pickup against where the vehicle was', async () => {
    const mk = (code: string, hms: string, lon: number, vehicleId: string | null) => db.insert(t.collections).values({
      code, orgId: orgA, vehicleId, stream: 'general', weightKg: 100, lat: -1.2864, lon, accuracyM: 12, collectedAt: eat(hms), clientRef: code, tagToken: 'tag-' + code,
    }).returning();
    const [ok] = await mk('TRK-OK', '09:28:00', dumpLon, vA);          // at the dumpsite, when the truck was there
    const [wrong] = await mk('TRK-WRONG', '09:28:00', dumpLon + 0.05, vA); // recorded 5 km away
    const [noTrack] = await mk('TRK-NOTRACK', '15:00:00', dumpLon, vA);  // truck sent nothing then
    const [noVeh] = await mk('TRK-NOVEH', '09:28:00', dumpLon, null);
    const rows = await pickupRows(adminA, { from: yesterday, to: yesterday });
    const st = (id: string) => rows.find((r) => r.id === id)?.status;
    expect(st(ok.id)).toBe('at_place'); expect(st(wrong.id)).toBe('away'); expect(st(noTrack.id)).toBe('no_track'); expect(st(noVeh.id)).toBe('no_vehicle');
    expect(rows.find((r) => r.id === wrong.id)!.closestM!).toBeGreaterThan(5000);
    expect((await pickupRows(adminA, { from: yesterday, to: yesterday, vehicleId: vA })).every((r) => r.vehicleId === vA)).toBe(true);
    expect((await pickupRows(adminB, { from: yesterday, to: yesterday })).find((r) => r.id === ok.id)).toBeUndefined();
    const one = (await pickupCheckFor(adminA, ok.id))!;
    expect(one.status).toBe('at_place'); expect(one.vehicleLat).not.toBeNull();
    expect(await pickupCheckFor(adminB, ok.id)).toBeNull();
    const day = await dayTrack(adminA, vA, yesterday);
    expect(day!.pickups.map((p) => p.code)).toEqual(expect.arrayContaining(['TRK-OK', 'TRK-WRONG']));
  });

  it('removes old records on request', async () => {
    const before = (await db.select().from(t.vehiclePositions)).length;
    expect(await prunePositions(36500)).toBe(0);
    expect((await db.select().from(t.vehiclePositions)).length).toBe(before);
    expect(await prunePositions(0)).toBeGreaterThan(0);
  });
});
