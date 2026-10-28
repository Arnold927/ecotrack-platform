import 'server-only';
import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { randomToken, safeEqual, sha256 } from '../crypto';
import { analyse, checkPickup, DEFAULT_RULES, type Fix, type PickupCheck, type Place, type PlaceKind, type Rules, type Summary } from '@/domain/tracking';

/* ───────────── trackers: a key per device, and the endpoint they report to ───────────── */

const newKey = () => 'evk_' + randomToken(24);
export const MAX_BATCH = 500;
/** Older than this is not stored: a tracker that was in a drawer for a month is not reporting where the truck is. */
export const MAX_AGE_DAYS = 30;

export const deviceInput = z.object({
  vehicleId: z.string().uuid('Choose a vehicle.'),
  code: z.string().trim().min(3, 'Enter the tracker number, at least 3 characters.').max(40).regex(/^[A-Za-z0-9._-]+$/, 'Use letters, numbers, dots, dashes or underscores only.'),
});

/** The key is shown once. Only its hash is stored. */
export async function addDevice(user: SessionUser, raw: z.input<typeof deviceInput>) {
  ensure(user, 'fleet:write');
  const i = deviceInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can add trackers.');
  const [v] = await db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(and(eq(t.vehicles.id, i.vehicleId), ownOrg(user, t.vehicles.orgId)));
  if (!v) throw new UserError('Vehicle not found.');
  const [dup] = await db.select({ id: t.vehicleDevices.id }).from(t.vehicleDevices).where(and(eq(t.vehicleDevices.orgId, user.orgId), eq(t.vehicleDevices.code, i.code)));
  if (dup) throw new UserError(`A tracker numbered ${i.code} is already set up.`);
  const key = newKey();
  const [d] = await db.insert(t.vehicleDevices).values({ orgId: user.orgId, vehicleId: v.id, code: i.code, apiKeyHash: sha256(key) }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'tracker.added', entity: 'vehicle', entityId: v.id, detail: { code: d.code } });
  return { device: d, key, reg: v.reg };
}

export async function rotateDeviceKey(user: SessionUser, id: string) {
  ensure(user, 'fleet:write');
  const key = newKey();
  const [d] = await db.update(t.vehicleDevices).set({ apiKeyHash: sha256(key), status: 'active' }).where(and(eq(t.vehicleDevices.id, id), ownOrg(user, t.vehicleDevices.orgId))).returning();
  if (!d) throw new UserError('Tracker not found.');
  await audit({ orgId: d.orgId, userId: user.id, action: 'tracker.key_rotated', entity: 'vehicle', entityId: d.vehicleId, detail: { code: d.code } });
  return { device: d, key };
}

export async function setDeviceStatus(user: SessionUser, id: string, status: 'active' | 'revoked') {
  ensure(user, 'fleet:write');
  const [d] = await db.update(t.vehicleDevices).set({ status }).where(and(eq(t.vehicleDevices.id, id), ownOrg(user, t.vehicleDevices.orgId))).returning();
  if (!d) throw new UserError('Tracker not found.');
  await audit({ orgId: d.orgId, userId: user.id, action: status === 'revoked' ? 'tracker.revoked' : 'tracker.restored', entity: 'vehicle', entityId: d.vehicleId, detail: { code: d.code } });
}

export async function removeDevice(user: SessionUser, id: string) {
  ensure(user, 'fleet:write');
  const [d] = await db.delete(t.vehicleDevices).where(and(eq(t.vehicleDevices.id, id), ownOrg(user, t.vehicleDevices.orgId))).returning();
  if (!d) throw new UserError('Tracker not found.');
  await audit({ orgId: d.orgId, userId: user.id, action: 'tracker.removed', entity: 'vehicle', entityId: d.vehicleId, detail: { code: d.code } });
}

/** A time as an ISO string, or seconds or milliseconds since 1970 (trackers differ), as a Date. */
const when = z.preprocess((v) => {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') return new Date(v < 1e11 ? v * 1000 : v).toISOString();
  return v;
}, z.string().datetime({ offset: true }).optional());

const num = (min: number, max: number) => z.number().finite().min(min).max(max);
export const fixInput = z.object({
  at: when,
  lat: num(-90, 90), lon: num(-180, 180),
  speedKmh: num(0, 400).optional().nullable(),
  heading: num(0, 360).optional().nullable(),
  ignition: z.boolean().optional().nullable(),
});
export const reportInput = z.object({ device: z.string().min(1).max(40), positions: z.array(fixInput).min(1).max(MAX_BATCH).optional() }).and(fixInput.partial());

export type IngestResult = { accepted: number; duplicates: number; rejected: number };

/**
 * A tracker reporting. It identifies itself with its key, and the device number it sends must be the one that key belongs to, so one
 * vehicle's key cannot report for another. A single fix can be sent at the top level, or up to 500 in `positions`.
 * Fixes dated in the future, older than 30 days or at 0,0 (a tracker with no satellite lock) are counted as rejected and not stored.
 */
export async function ingestPositions(apiKey: string, raw: unknown, now = new Date()): Promise<IngestResult> {
  const hash = sha256(apiKey);
  const [dev] = await db.select().from(t.vehicleDevices).where(eq(t.vehicleDevices.apiKeyHash, hash));
  if (!dev || !safeEqual(dev.apiKeyHash, hash) || dev.status !== 'active') throw new UserError('Unknown tracker or key.');
  const b = reportInput.parse(raw);
  if (b.device.toLowerCase() !== dev.code.toLowerCase()) throw new UserError('Unknown tracker or key.');
  const list = b.positions ?? (b.lat != null && b.lon != null ? [{ at: b.at, lat: b.lat, lon: b.lon, speedKmh: b.speedKmh, heading: b.heading, ignition: b.ignition }] : []);
  if (list.length === 0) throw new UserError('Send a position: lat and lon, or a list in positions.');
  const oldest = now.getTime() - MAX_AGE_DAYS * 864e5, newest = now.getTime() + 5 * 60e3;
  let rejected = 0;
  const rows = [];
  for (const p of list) {
    const at = p.at ? new Date(p.at) : now;
    if (at.getTime() > newest || at.getTime() < oldest || (p.lat === 0 && p.lon === 0)) { rejected++; continue; }
    rows.push({ vehicleId: dev.vehicleId, at, lat: p.lat, lon: p.lon, speedKmh: p.speedKmh ?? null, heading: p.heading != null ? Math.round(p.heading) : null, ignition: p.ignition ?? null, source: 'device' });
  }
  let accepted = 0;
  if (rows.length) {
    const ins = await db.insert(t.vehiclePositions).values(rows).onConflictDoNothing().returning({ at: t.vehiclePositions.at });
    accepted = ins.length;
  }
  await db.update(t.vehicleDevices).set({ lastSeenAt: now }).where(eq(t.vehicleDevices.id, dev.id));
  if (rows.length) {
    // The vehicle's "last known place" only moves forward in time, so a tracker sending its backlog does not drag the truck back.
    const latest = rows.reduce((a, r) => (r.at > a.at ? r : a));
    await db.update(t.vehicles).set({ lat: latest.lat, lon: latest.lon, lastSeenAt: latest.at }).where(and(eq(t.vehicles.id, dev.vehicleId), sql`(${t.vehicles.lastSeenAt} is null or ${t.vehicles.lastSeenAt} < ${latest.at})`));
  }
  return { accepted, duplicates: rows.length - accepted, rejected };
}

/** A driver's phone is a tracker too: its pings go into the same history. */
export async function recordPhoneFix(vehicleId: string, p: { lat: number; lon: number }, at = new Date()) {
  await db.insert(t.vehiclePositions).values({ vehicleId, at, lat: p.lat, lon: p.lon, source: 'phone' }).onConflictDoNothing();
}

/* ───────────── depots and dumpsites ───────────── */

export const placeInput = z.object({
  name: z.string().trim().min(2, 'Give the place a name.').max(80),
  kind: z.enum(['depot', 'dumpsite', 'other']),
  lat: z.coerce.number().min(-90, 'Latitude is -90 to 90.').max(90, 'Latitude is -90 to 90.'),
  lon: z.coerce.number().min(-180, 'Longitude is -180 to 180.').max(180, 'Longitude is -180 to 180.'),
  radiusM: z.coerce.number().int().min(30, 'At least 30 metres.').max(5000, 'At most 5,000 metres.').default(200),
});

export async function createPlace(user: SessionUser, raw: z.input<typeof placeInput>) {
  ensure(user, 'fleet:write');
  const i = placeInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can add places.');
  const [p] = await db.insert(t.geofences).values({ ...i, orgId: user.orgId }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'place.created', entity: 'geofence', entityId: p.id, detail: { name: p.name, kind: p.kind } });
  return p;
}

export async function updatePlace(user: SessionUser, id: string, raw: z.input<typeof placeInput>) {
  ensure(user, 'fleet:write');
  const i = placeInput.parse(raw);
  const [p] = await db.update(t.geofences).set(i).where(and(eq(t.geofences.id, id), ownOrg(user, t.geofences.orgId))).returning();
  if (!p) throw new UserError('Place not found.');
  await audit({ orgId: p.orgId, userId: user.id, action: 'place.updated', entity: 'geofence', entityId: p.id, detail: { name: p.name } });
}

export async function deletePlace(user: SessionUser, id: string) {
  ensure(user, 'fleet:write');
  const [p] = await db.delete(t.geofences).where(and(eq(t.geofences.id, id), ownOrg(user, t.geofences.orgId))).returning();
  if (!p) throw new UserError('Place not found.');
  await audit({ orgId: p.orgId, userId: user.id, action: 'place.deleted', entity: 'geofence', entityId: p.id, detail: { name: p.name } });
}

export async function listPlaces(user: SessionUser): Promise<(Place & { orgId: string })[]> {
  ensure(user, 'fleet:read');
  const rows = await db.select().from(t.geofences).where(ownOrg(user, t.geofences.orgId)).orderBy(asc(t.geofences.name));
  return rows.map((r) => ({ id: r.id, orgId: r.orgId, name: r.name, kind: r.kind as PlaceKind, lat: r.lat, lon: r.lon, radiusM: r.radiusM }));
}

/* ───────────── what the screens read ───────────── */

const TZ_OFFSET = '+03:00'; // Nairobi, no daylight saving
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00${TZ_OFFSET}`).getTime());
export const nairobiToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
export const addDays = (day: string, n: number) => new Date(new Date(`${day}T00:00:00${TZ_OFFSET}`).getTime() + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
/** [start of the first day, start of the day after the last), in Nairobi time. */
export const dayRange = (from: string, to: string): [Date, Date] => [new Date(`${from}T00:00:00${TZ_OFFSET}`), new Date(new Date(`${to}T00:00:00${TZ_OFFSET}`).getTime() + 864e5)];
const nairobiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(d);

const toFix = (r: { at: Date; lat: number; lon: number; speedKmh: number | null; ignition: boolean | null }): Fix => ({ at: r.at, lat: r.lat, lon: r.lon, speedKmh: r.speedKmh, ignition: r.ignition });
const FIX_COLS = { at: t.vehiclePositions.at, lat: t.vehiclePositions.lat, lon: t.vehiclePositions.lon, speedKmh: t.vehiclePositions.speedKmh, ignition: t.vehiclePositions.ignition };
export const FIX_CAP = 40000;

async function fixesBetween(vehicleId: string, from: Date, to: Date): Promise<{ fixes: Fix[]; truncated: boolean }> {
  const rows = await db.select(FIX_COLS).from(t.vehiclePositions).where(and(eq(t.vehiclePositions.vehicleId, vehicleId), gte(t.vehiclePositions.at, from), lt(t.vehiclePositions.at, to))).orderBy(asc(t.vehiclePositions.at)).limit(FIX_CAP + 1);
  return { fixes: rows.slice(0, FIX_CAP).map(toFix), truncated: rows.length > FIX_CAP };
}

export type LiveState = 'moving' | 'idling' | 'stopped' | 'offline' | 'no_position';
export const OFFLINE_AFTER_MIN = 30;
export type LiveVehicle = {
  id: string; reg: string; type: string; status: string; lat: number | null; lon: number | null; lastSeenAt: string | null;
  speedKmh: number | null; ignition: boolean | null; state: LiveState; place: string | null; hasTracker: boolean; trackerLastSeenAt: string | null;
};

export function liveState(f: { lastSeenAt: Date | null; speedKmh: number | null; ignition: boolean | null }, now = new Date(), rules: Rules = DEFAULT_RULES): LiveState {
  if (!f.lastSeenAt) return 'no_position';
  if (now.getTime() - f.lastSeenAt.getTime() > OFFLINE_AFTER_MIN * 60e3) return 'offline';
  if ((f.speedKmh ?? 0) >= rules.movingKmh) return 'moving';
  return f.ignition === true ? 'idling' : 'stopped';
}

/** Where every vehicle is now. */
export async function liveFleet(user: SessionUser, now = new Date()): Promise<{ vehicles: LiveVehicle[]; places: Place[] }> {
  ensure(user, 'fleet:read');
  const [vs, places] = await Promise.all([
    db.select().from(t.vehicles).where(and(ownOrg(user, t.vehicles.orgId), sql`${t.vehicles.status} <> 'retired'`)).orderBy(asc(t.vehicles.reg)),
    listPlaces(user),
  ]);
  const ids = vs.map((v) => v.id);
  const latest = ids.length
    ? await db.execute<{ vehicle_id: string; speed_kmh: number | null; ignition: boolean | null; at: Date }>(sql`
        select distinct on (vehicle_id) vehicle_id, speed_kmh, ignition, at from vehicle_positions
        where vehicle_id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)}) and at > ${new Date(now.getTime() - 3 * 864e5)}
        order by vehicle_id, at desc`)
    : { rows: [] };
  const devs = ids.length ? await db.select({ vehicleId: t.vehicleDevices.vehicleId, lastSeenAt: t.vehicleDevices.lastSeenAt, status: t.vehicleDevices.status }).from(t.vehicleDevices).where(inArray(t.vehicleDevices.vehicleId, ids)) : [];
  const byV = new Map(latest.rows.map((r) => [r.vehicle_id, r]));
  const vehicles = vs.map((v): LiveVehicle => {
    const l = byV.get(v.id), d = devs.filter((x) => x.vehicleId === v.id && x.status === 'active');
    const speed = l && v.lastSeenAt && new Date(l.at).getTime() === v.lastSeenAt.getTime() ? l.speed_kmh : null;
    const ign = l && v.lastSeenAt && new Date(l.at).getTime() === v.lastSeenAt.getTime() ? l.ignition : null;
    const where = v.lat != null && v.lon != null ? places.find((p) => Math.hypot((p.lat - v.lat!) * 111195, (p.lon - v.lon!) * 111195 * Math.cos((v.lat! * Math.PI) / 180)) <= p.radiusM) : undefined;
    return {
      id: v.id, reg: v.reg, type: v.type, status: v.status, lat: v.lat, lon: v.lon, lastSeenAt: v.lastSeenAt?.toISOString() ?? null,
      speedKmh: speed != null ? Math.round(speed) : null, ignition: ign, state: liveState({ lastSeenAt: v.lastSeenAt, speedKmh: speed, ignition: ign }, now),
      place: where?.name ?? null, hasTracker: d.length > 0, trackerLastSeenAt: d.map((x) => x.lastSeenAt).filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0]?.toISOString() ?? null,
    };
  });
  return { vehicles, places };
}

export type TrackPoint = [number, number, number, number | null]; // time (ms), lat, lon, speed
export type DayTrack = {
  vehicle: { id: string; reg: string }; date: string; points: TrackPoint[]; sampled: boolean; truncated: boolean;
  summary: Omit<Summary, 'stops' | 'speeding' | 'visits'> & { stops: SerialStop[]; speeding: SerialSpeed[]; visits: SerialVisit[] };
  places: Place[]; rules: Rules; pickups: PickupRow[];
};
type SerialStop = { from: string; to: string; seconds: number; lat: number; lon: number; idleSeconds: number | null; place: string | null };
type SerialSpeed = { from: string; to: string; seconds: number; maxKmh: number; lat: number; lon: number };
type SerialVisit = { placeId: string; place: string; kind: PlaceKind; from: string; to: string; seconds: number };

const MAX_POINTS = 4000;
export const ruleOptions = (sp: { limit?: string | number }): Rules => {
  const lim = Number(sp.limit);
  return { ...DEFAULT_RULES, speedLimitKmh: Number.isFinite(lim) && lim >= 20 && lim <= 200 ? Math.round(lim) : DEFAULT_RULES.speedLimitKmh };
};

function serialise(s: Summary) {
  return {
    ...s, first: s.first, last: s.last,
    stops: s.stops.map((x) => ({ from: x.from.toISOString(), to: x.to.toISOString(), seconds: Math.round(x.seconds), lat: x.lat, lon: x.lon, idleSeconds: x.idleSeconds != null ? Math.round(x.idleSeconds) : null, place: x.place?.name ?? null })),
    speeding: s.speeding.map((x) => ({ from: x.from.toISOString(), to: x.to.toISOString(), seconds: Math.round(x.seconds), maxKmh: x.maxKmh, lat: x.lat, lon: x.lon })),
    visits: s.visits.map((x) => ({ placeId: x.place.id, place: x.place.name, kind: x.place.kind, from: x.from.toISOString(), to: x.to.toISOString(), seconds: Math.round(x.seconds) })),
  };
}

/** One vehicle, one Nairobi day: the track for playback, what happened on it, and how its pickups line up. */
export async function dayTrack(user: SessionUser, vehicleId: string, date: string, rules: Rules = DEFAULT_RULES): Promise<DayTrack | null> {
  ensure(user, 'fleet:read');
  if (!isDay(date)) throw new UserError('Choose a valid date.');
  const [v] = await db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(and(eq(t.vehicles.id, vehicleId), ownOrg(user, t.vehicles.orgId)));
  if (!v) return null;
  const [from, to] = dayRange(date, date);
  const [{ fixes, truncated }, places, pickups] = await Promise.all([fixesBetween(v.id, from, to), listPlaces(user), pickupRows(user, { vehicleId: v.id, from: date, to: date })]);
  const s = analyse(fixes, places, rules);
  // The playback line is thinned for the browser; the figures above come from every fix.
  const stride = Math.max(1, Math.ceil(fixes.length / MAX_POINTS));
  const points: TrackPoint[] = fixes.filter((_, i) => i % stride === 0 || i === fixes.length - 1).map((f) => [f.at.getTime(), f.lat, f.lon, f.speedKmh]);
  return { vehicle: v, date, points, sampled: stride > 1, truncated, summary: serialise(s) as DayTrack['summary'], places, rules, pickups };
}

/* ───────────── activity report ───────────── */

export type ActivityRow = {
  vehicleId: string; reg: string; days: number; activeDays: number; fixes: number;
  distanceKm: number; drivingSeconds: number; stoppedSeconds: number; idleSeconds: number | null; stops: number;
  maxKmh: number; speedingEvents: number; atDepotSeconds: number; atDumpsiteSeconds: number; atOtherSeconds: number; gaps: number;
};
export type ActivityReport = { from: string; to: string; rules: Rules; rows: ActivityRow[]; places: Place[]; detail: null | { reg: string; perDay: (ActivityRow & { date: string })[]; stops: SerialStop[]; speeding: SerialSpeed[]; visits: SerialVisit[] } };

export const MAX_REPORT_DAYS = 31;

export function listDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length <= MAX_REPORT_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

function foldDays(vehicleId: string, reg: string, days: { date: string; s: Summary }[], places: Place[]): ActivityRow {
  const kind = new Map(places.map((p) => [p.id, p.kind]));
  let idle: number | null = null;
  const row: ActivityRow = { vehicleId, reg, days: days.length, activeDays: 0, fixes: 0, distanceKm: 0, drivingSeconds: 0, stoppedSeconds: 0, idleSeconds: null, stops: 0, maxKmh: 0, speedingEvents: 0, atDepotSeconds: 0, atDumpsiteSeconds: 0, atOtherSeconds: 0, gaps: 0 };
  for (const { s } of days) {
    if (s.fixes > 0) row.activeDays++;
    row.fixes += s.fixes; row.distanceKm += s.distanceKm; row.drivingSeconds += s.drivingSeconds; row.stoppedSeconds += s.stoppedSeconds;
    if (s.idleSeconds != null) idle = (idle ?? 0) + s.idleSeconds;
    row.stops += s.stops.length; row.maxKmh = Math.max(row.maxKmh, s.maxKmh); row.speedingEvents += s.speeding.length; row.gaps += s.gaps;
    for (const [pid, secs] of Object.entries(s.atPlace)) { const k = kind.get(pid); if (k === 'depot') row.atDepotSeconds += secs; else if (k === 'dumpsite') row.atDumpsiteSeconds += secs; else row.atOtherSeconds += secs; }
  }
  row.distanceKm = Math.round(row.distanceKm * 10) / 10; row.idleSeconds = idle;
  return row;
}

/** Distance, driving, stops, idling, speeding and time at depots and dumpsites for each vehicle, day by day (a day starts at midnight in Nairobi). */
export async function activityReport(user: SessionUser, p: { from: string; to: string; vehicleId?: string; rules?: Rules }): Promise<ActivityReport> {
  ensure(user, 'fleet:read');
  if (!isDay(p.from) || !isDay(p.to)) throw new UserError('Choose a valid date range.');
  if (p.to < p.from) throw new UserError('The end date is before the start date.');
  const days = listDays(p.from, p.to);
  if (days.length > MAX_REPORT_DAYS) throw new UserError(`Choose at most ${MAX_REPORT_DAYS} days at a time.`);
  const rules = p.rules ?? DEFAULT_RULES;
  const [vs, places] = await Promise.all([
    db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(and(ownOrg(user, t.vehicles.orgId), sql`${t.vehicles.status} <> 'retired'`, p.vehicleId ? eq(t.vehicles.id, p.vehicleId) : undefined)).orderBy(asc(t.vehicles.reg)),
    listPlaces(user),
  ]);
  const [from, to] = dayRange(days[0], days[days.length - 1]);
  const rows: ActivityRow[] = [];
  let detail: ActivityReport['detail'] = null;
  for (const v of vs) {
    const { fixes } = await fixesBetween(v.id, from, to);
    const byDay = new Map<string, Fix[]>();
    for (const f of fixes) { const d = nairobiDay(f.at); (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(f); }
    const per = days.map((date) => ({ date, s: analyse(byDay.get(date) ?? [], places, rules) }));
    rows.push(foldDays(v.id, v.reg, per, places));
    if (p.vehicleId) {
      const ser = per.map((x) => serialise(x.s));
      detail = {
        reg: v.reg, perDay: per.map((x) => ({ ...foldDays(v.id, v.reg, [x], places), date: x.date })),
        stops: ser.flatMap((x) => x.stops), speeding: ser.flatMap((x) => x.speeding), visits: ser.flatMap((x) => x.visits),
      };
    }
  }
  return { from: p.from, to: p.to, rules, rows, places, detail };
}

/* ───────────── pickups against the track ───────────── */

export type PickupRow = PickupCheck & { id: string; code: string; collectedAt: string; vehicleId: string | null; reg: string | null; who: string | null; weightKg: number; stream: string };

/** Every pickup in the range (optionally one vehicle's), each checked against where that vehicle was. */
export async function pickupRows(user: SessionUser, p: { from: string; to: string; vehicleId?: string }, cap = 500): Promise<PickupRow[]> {
  ensure(user, 'fleet:read');
  const [from, to] = dayRange(p.from, p.to);
  const c = t.collections;
  const cs = await db.select({ c, reg: t.vehicles.reg, client: t.clients.name, cLat: t.clients.lat, cLon: t.clients.lon })
    .from(c).leftJoin(t.vehicles, eq(t.vehicles.id, c.vehicleId)).leftJoin(t.clients, eq(t.clients.id, c.clientId))
    .where(and(ownOrg(user, c.orgId), gte(c.collectedAt, from), lt(c.collectedAt, to), p.vehicleId ? eq(c.vehicleId, p.vehicleId) : undefined))
    .orderBy(desc(c.collectedAt)).limit(cap);
  const byVehicle = new Map<string, typeof cs>();
  for (const r of cs) if (r.c.vehicleId) (byVehicle.get(r.c.vehicleId) ?? byVehicle.set(r.c.vehicleId, []).get(r.c.vehicleId)!).push(r);
  const fixesOf = new Map<string, Fix[]>();
  for (const [vid, list] of byVehicle) {
    const times = list.map((x) => x.c.collectedAt.getTime());
    const rows = await db.select(FIX_COLS).from(t.vehiclePositions).where(and(eq(t.vehiclePositions.vehicleId, vid), gte(t.vehiclePositions.at, new Date(Math.min(...times) - 16 * 60e3)), lte(t.vehiclePositions.at, new Date(Math.max(...times) + 16 * 60e3)))).orderBy(asc(t.vehiclePositions.at));
    fixesOf.set(vid, rows.map(toFix));
  }
  return cs.map((r) => ({
    id: r.c.id, code: r.c.code, collectedAt: r.c.collectedAt.toISOString(), vehicleId: r.c.vehicleId, reg: r.reg, who: r.client ?? r.c.sourceName, weightKg: r.c.weightKg, stream: r.c.stream,
    ...checkPickup({ vehicleId: r.c.vehicleId, collectedAt: r.c.collectedAt, lat: r.c.lat, lon: r.c.lon, accuracyM: r.c.accuracyM }, { lat: r.cLat, lon: r.cLon }, fixesOf.get(r.c.vehicleId ?? '') ?? []),
  }));
}

/** The same check for one pickup, for its own page. Null when the vehicle's records are not this person's to read. */
export async function pickupCheckFor(user: SessionUser, collectionId: string): Promise<(PickupRow & { vehicleLat: number | null; vehicleLon: number | null }) | null> {
  ensure(user, 'fleet:read');
  const [r] = await db.select({ d: t.collections.collectedAt }).from(t.collections).where(and(eq(t.collections.id, collectionId), ownOrg(user, t.collections.orgId)));
  if (!r) return null;
  const day = nairobiDay(r.d);
  const row = (await pickupRows(user, { from: day, to: day }, 2000)).find((x) => x.id === collectionId);
  if (!row) return null;
  let vehicleLat: number | null = null, vehicleLon: number | null = null;
  if (row.vehicleId) {
    const [near] = await db.select({ lat: t.vehiclePositions.lat, lon: t.vehiclePositions.lon }).from(t.vehiclePositions)
      .where(and(eq(t.vehiclePositions.vehicleId, row.vehicleId), gte(t.vehiclePositions.at, new Date(r.d.getTime() - 15 * 60e3)), lte(t.vehiclePositions.at, new Date(r.d.getTime() + 15 * 60e3))))
      .orderBy(sql`abs(extract(epoch from ${t.vehiclePositions.at} - ${r.d}))`).limit(1);
    if (near) { vehicleLat = near.lat; vehicleLon = near.lon; }
  }
  return { ...row, vehicleLat, vehicleLon };
}

/** Tracker records older than this many days are removed. Run from the command line on a schedule (see docs/DEPLOYMENT.md). */
export async function prunePositions(days: number): Promise<number> {
  const gone = await db.delete(t.vehiclePositions).where(lt(t.vehiclePositions.at, new Date(Date.now() - days * 864e5))).returning({ id: t.vehiclePositions.id });
  return gone.length;
}


/** The trackers fitted to one vehicle, with when each last reported, for its page. */
export async function vehicleTrackers(user: SessionUser, vehicleId: string) {
  ensure(user, 'fleet:read');
  const [v] = await db.select({ id: t.vehicles.id }).from(t.vehicles).where(and(eq(t.vehicles.id, vehicleId), ownOrg(user, t.vehicles.orgId)));
  if (!v) return null;
  const [devices, [last], [today]] = await Promise.all([
    db.select({ id: t.vehicleDevices.id, code: t.vehicleDevices.code, status: t.vehicleDevices.status, lastSeenAt: t.vehicleDevices.lastSeenAt, createdAt: t.vehicleDevices.createdAt }).from(t.vehicleDevices).where(eq(t.vehicleDevices.vehicleId, vehicleId)).orderBy(asc(t.vehicleDevices.createdAt)),
    db.select({ at: t.vehiclePositions.at, source: t.vehiclePositions.source }).from(t.vehiclePositions).where(eq(t.vehiclePositions.vehicleId, vehicleId)).orderBy(desc(t.vehiclePositions.at)).limit(1),
    db.select({ n: sql<number>`count(*)::int` }).from(t.vehiclePositions).where(and(eq(t.vehiclePositions.vehicleId, vehicleId), gte(t.vehiclePositions.at, dayRange(nairobiToday(), nairobiToday())[0]))),
  ]);
  return { devices, lastFix: last ?? null, fixesToday: today?.n ?? 0 };
}

const mins = (s: number | null) => (s == null ? '' : Math.round(s / 60));
export type ReportParams = { from: string; to: string; vehicleId?: string; rules: Rules };

/** The report's filters from a page's query string: the last 7 days, all vehicles and an 80 km/h limit unless it says otherwise. */
export function reportParams(sp: Record<string, string | undefined>): ReportParams {
  const today = nairobiToday();
  const to = isDay(sp.to) ? sp.to : today;
  const from = isDay(sp.from) ? sp.from : addDays(to, -6);
  const vehicleId = sp.vehicle && /^[0-9a-f-]{36}$/i.test(sp.vehicle) ? sp.vehicle : undefined;
  return { from, to, vehicleId, rules: ruleOptions({ limit: sp.limit }) };
}

/** The activity report as flat rows for a CSV download. */
export async function activityExport(user: SessionUser, sp: Record<string, string | undefined>) {
  const p = reportParams(sp);
  const r = await activityReport(user, p);
  return {
    rows: r.rows.map((x) => ({
      vehicle: x.reg, from: p.from, to: p.to, daysWithData: x.activeDays, distanceKm: x.distanceKm, drivingMin: mins(x.drivingSeconds), stoppedMin: mins(x.stoppedSeconds), idleMin: mins(x.idleSeconds),
      stops: x.stops, maxKmh: x.maxKmh, speedingEvents: x.speedingEvents, speedLimitKmh: p.rules.speedLimitKmh, atDepotMin: mins(x.atDepotSeconds), atDumpsiteMin: mins(x.atDumpsiteSeconds), atOtherPlacesMin: mins(x.atOtherSeconds), quietGaps: x.gaps,
    })),
  };
}
