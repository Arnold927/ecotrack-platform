import 'server-only';
import { and, asc, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { datedCode } from '@/domain/codes';
import { optimise, etas, haversineKm, type Goal, type Stop } from '@/domain/routing';

const toArr = (v: unknown) => (v == null || v === '' ? [] : Array.isArray(v) ? v : [v]);
const idList = z.preprocess(toArr, z.array(z.string().uuid()));

export const routeInput = z.object({
  name: z.string().min(2, 'Name the route.').max(80),
  plannedFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date.'),
  vehicleId: z.string().uuid('Choose a vehicle.'),
  driverId: z.string().uuid().optional(),
  zoneId: z.string().uuid().optional(),
  goal: z.enum(['shortest', 'fullest_first']).default('shortest'),
  clientIds: idList,
  binIds: idList,
  requestIds: idList,
});

/** Where trucks start and end: the operator's yard, or failing that the first stop. */
async function depotFor(tx: Pick<Tx, 'select'>, orgId: string) {
  const [o] = await tx.select({ lat: t.organizations.lat, lon: t.organizations.lon }).from(t.organizations).where(eq(t.organizations.id, orgId));
  return o?.lat != null && o?.lon != null ? { lat: o.lat, lon: o.lon } : null;
}

/** How much a client usually puts out: the average of its last five pickups. New clients start at 150 kg. */
async function typicalKg(tx: Pick<Tx, 'select'>, clientId: string) {
  const rows = await tx.select({ w: t.collections.weightKg }).from(t.collections).where(eq(t.collections.clientId, clientId)).orderBy(desc(t.collections.collectedAt)).limit(5);
  return rows.length ? rows.reduce((a, r) => a + r.w, 0) / rows.length : 150;
}

type Draft = { clientId?: string; binId?: string; requestId?: string; label: string; lat: number; lon: number; estKg: number };

export async function planRoute(user: SessionUser, raw: z.input<typeof routeInput>) {
  ensure(user, 'fleet:write');
  const i = routeInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can plan routes.');
  const orgId = user.orgId;
  return db.transaction(async (tx) => {
    const [veh] = await tx.select().from(t.vehicles).where(and(eq(t.vehicles.id, i.vehicleId), eq(t.vehicles.orgId, orgId)));
    if (!veh) throw new UserError('Vehicle not found.');
    if (veh.status !== 'active') throw new UserError(`${veh.reg} is ${veh.status}. Choose a vehicle that is available.`);
    if (i.driverId) { const [d] = await tx.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, i.driverId), eq(t.users.orgId, orgId), eq(t.users.role, 'waste_collector'))); if (!d) throw new UserError('Driver not found.'); }

    const drafts: Draft[] = [];
    const reqs = i.requestIds.length ? await tx.select().from(t.pickupRequests).where(and(inArray(t.pickupRequests.id, i.requestIds), eq(t.pickupRequests.orgId, orgId), eq(t.pickupRequests.status, 'requested'))) : [];
    const clientIds = [...new Set([...i.clientIds, ...reqs.map((r) => r.clientId)])];
    if (clientIds.length) {
      const cs = await tx.select().from(t.clients).where(and(inArray(t.clients.id, clientIds), eq(t.clients.orgId, orgId)));
      if (cs.length !== clientIds.length) throw new UserError('One of the clients was not found.');
      const missing = cs.filter((c) => c.lat == null || c.lon == null);
      if (missing.length) throw new UserError(`Add a location to ${missing.map((m) => m.name).join(', ')} before routing.`);
      for (const c of cs) { const rq = reqs.find((r) => r.clientId === c.id); drafts.push({ clientId: c.id, requestId: rq?.id, label: c.name, lat: c.lat!, lon: c.lon!, estKg: rq?.estKg ?? await typicalKg(tx, c.id) }); }
    }
    if (i.binIds.length) {
      const bs = await tx.select().from(t.bins).where(and(inArray(t.bins.id, i.binIds), eq(t.bins.orgId, orgId)));
      if (bs.length !== i.binIds.length) throw new UserError('One of the bins was not found.');
      for (const b of bs) drafts.push({ binId: b.id, label: `Bin ${b.code}, ${b.location}`, lat: b.lat, lon: b.lon, estKg: Math.round(b.capacityKg * b.fillPct / 100) });
    }
    if (!drafts.length) throw new UserError('Choose at least one client or bin to visit.');
    const total = drafts.reduce((a, d) => a + d.estKg, 0);
    if (veh.capacityKg > 0 && total > veh.capacityKg) throw new UserError(`These stops add up to about ${Math.round(total).toLocaleString('en-KE')} kg, more than ${veh.reg} can carry (${veh.capacityKg.toLocaleString('en-KE')} kg). Remove some stops or use a bigger vehicle.`);

    const depot = (await depotFor(tx, orgId)) ?? { lat: drafts[0].lat, lon: drafts[0].lon };
    const stops: (Stop & { d: Draft })[] = drafts.map((d, n) => ({ id: String(n), label: d.label, lat: d.lat, lon: d.lon, estKg: d.estKg, d }));
    const res = optimise(depot, stops, i.goal as Goal);
    const [route] = await tx.insert(t.routes).values({
      orgId, code: datedCode('RT', new Date(i.plannedFor)), name: i.name, zoneId: i.zoneId ?? null, vehicleId: veh.id, driverId: i.driverId ?? null, plannedFor: i.plannedFor, status: 'planned', goal: i.goal,
      distanceKm: Math.round(res.km * 10) / 10, durationMin: res.minutes, baselineKm: Math.round(res.baselineKm * 10) / 10,
    }).returning();
    const times = etas(depot, res.order, new Date(`${i.plannedFor}T06:00:00Z`)); // 09:00 East Africa Time
    await tx.insert(t.routeStops).values(res.order.map((s, n) => ({ routeId: route.id, seq: n + 1, clientId: (s as typeof stops[number]).d.clientId ?? null, binId: (s as typeof stops[number]).d.binId ?? null, label: s.label, lat: s.lat, lon: s.lon, estKg: s.estKg, etaAt: times[n] })));
    const reqIds = drafts.map((d) => d.requestId).filter(Boolean) as string[];
    if (reqIds.length) await tx.update(t.pickupRequests).set({ status: 'scheduled', routeId: route.id }).where(inArray(t.pickupRequests.id, reqIds));
    await audit({ orgId, userId: user.id, action: 'route.planned', entity: 'route', entityId: route.id, detail: { code: route.code, stops: drafts.length, km: route.distanceKm, savedKm: Math.round((res.baselineKm - res.km) * 10) / 10 } }, tx);
    if (i.driverId) await notify({ userId: i.driverId, title: `Route ${route.code} assigned`, body: `${drafts.length} stops on ${i.plannedFor}`, href: `/routes/${route.id}`, kind: 'route' }, tx);
    return route;
  });
}

export async function reoptimise(user: SessionUser, routeId: string, goal: Goal) {
  ensure(user, 'fleet:write');
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(t.routes).where(and(eq(t.routes.id, routeId), ownOrg(user, t.routes.orgId))).for('update');
    if (!r) throw new UserError('Route not found.');
    if (r.status !== 'planned') throw new UserError('Only routes that have not started can be re-ordered.');
    const stops = await tx.select().from(t.routeStops).where(eq(t.routeStops.routeId, r.id)).orderBy(asc(t.routeStops.seq));
    const depot = (await depotFor(tx, r.orgId)) ?? { lat: stops[0].lat, lon: stops[0].lon };
    const res = optimise(depot, stops.map((s) => ({ id: s.id, label: s.label, lat: s.lat, lon: s.lon, estKg: s.estKg })), goal);
    const times = etas(depot, res.order, new Date(`${r.plannedFor}T06:00:00Z`));
    for (const [n, s] of res.order.entries()) await tx.update(t.routeStops).set({ seq: n + 1, etaAt: times[n] }).where(eq(t.routeStops.id, s.id));
    await tx.update(t.routes).set({ goal, distanceKm: Math.round(res.km * 10) / 10, durationMin: res.minutes }).where(eq(t.routes.id, r.id));
    await audit({ orgId: r.orgId, userId: user.id, action: 'route.reoptimised', entity: 'route', entityId: r.id, detail: { goal } }, tx);
  });
}

async function loadForDriver(tx: Pick<Tx, 'select'>, user: SessionUser, routeId: string) {
  const [r] = await tx.select().from(t.routes).where(and(eq(t.routes.id, routeId), ownOrg(user, t.routes.orgId)));
  if (!r) throw new UserError('Route not found.');
  const mayRun = user.role === 'platform_admin' || ['fleet_manager', 'administrator'].includes(user.role) || r.driverId === user.id;
  if (!mayRun) throw new UserError('This route is assigned to another driver.');
  return r;
}

export async function startRoute(user: SessionUser, routeId: string) {
  return db.transaction(async (tx) => {
    const r = await loadForDriver(tx, user, routeId);
    if (r.status !== 'planned') throw new UserError('This route has already started.');
    await tx.update(t.routes).set({ status: 'in_progress', startedAt: new Date() }).where(eq(t.routes.id, r.id));
    await audit({ orgId: r.orgId, userId: user.id, action: 'route.started', entity: 'route', entityId: r.id }, tx);
  });
}

export async function completeStop(user: SessionUser, stopId: string, outcome: 'done' | 'skipped') {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(t.routeStops).where(eq(t.routeStops.id, stopId));
    if (!s) throw new UserError('Stop not found.');
    const r = await loadForDriver(tx, user, s.routeId);
    if (r.status !== 'in_progress') throw new UserError('Start the route before marking stops.');
    await tx.update(t.routeStops).set({ status: outcome, doneAt: new Date() }).where(eq(t.routeStops.id, s.id));
    if (outcome === 'done' && s.clientId) await tx.update(t.pickupRequests).set({ status: 'done' }).where(and(eq(t.pickupRequests.routeId, r.id), eq(t.pickupRequests.clientId, s.clientId)));
    const left = await tx.select({ n: sql<number>`count(*)::int` }).from(t.routeStops).where(and(eq(t.routeStops.routeId, r.id), eq(t.routeStops.status, 'pending')));
    if (left[0].n === 0) { await tx.update(t.routes).set({ status: 'completed', completedAt: new Date() }).where(eq(t.routes.id, r.id)); await audit({ orgId: r.orgId, userId: user.id, action: 'route.completed', entity: 'route', entityId: r.id }, tx); }
    return { finished: left[0].n === 0 };
  });
}

export async function cancelRoute(user: SessionUser, routeId: string) {
  ensure(user, 'fleet:write');
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(t.routes).where(and(eq(t.routes.id, routeId), ownOrg(user, t.routes.orgId)));
    if (!r) throw new UserError('Route not found.');
    if (r.status === 'completed') throw new UserError('A completed route cannot be cancelled.');
    await tx.update(t.routes).set({ status: 'cancelled' }).where(eq(t.routes.id, r.id));
    await tx.update(t.pickupRequests).set({ status: 'requested', routeId: null }).where(and(eq(t.pickupRequests.routeId, r.id), eq(t.pickupRequests.status, 'scheduled')));
    await audit({ orgId: r.orgId, userId: user.id, action: 'route.cancelled', entity: 'route', entityId: r.id }, tx);
  });
}

export async function routesOverview(user: SessionUser) {
  ensure(user, 'routes:read');
  // A driver sees their own routes and nothing of the rest of the fleet: not other drivers' routes, vehicles, bins or client requests.
  const driverOnly = user.role === 'waste_collector';
  const rows = await db.select({ r: t.routes, reg: t.vehicles.reg, driver: t.users.name }).from(t.routes).leftJoin(t.vehicles, eq(t.vehicles.id, t.routes.vehicleId)).leftJoin(t.users, eq(t.users.id, t.routes.driverId))
    .where(and(ownOrg(user, t.routes.orgId), driverOnly ? eq(t.routes.driverId, user.id) : undefined, gte(t.routes.plannedFor, new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)))).orderBy(desc(t.routes.plannedFor), desc(t.routes.createdAt));
  const ids = rows.map((x) => x.r.id);
  const counts = ids.length ? await db.select({ routeId: t.routeStops.routeId, total: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where ${t.routeStops.status} = 'done')::int` }).from(t.routeStops).where(inArray(t.routeStops.routeId, ids)).groupBy(t.routeStops.routeId) : [];
  if (driverOnly) return { routes: rows.map((x) => ({ ...x, stops: counts.find((c) => c.routeId === x.r.id) ?? { total: 0, done: 0 } })), vehicles: [], drivers: [], clients: [], bins: [], requests: [] };
  const [vehicles, drivers, clients, bins, requests] = await Promise.all([
    db.select({ id: t.vehicles.id, reg: t.vehicles.reg, cap: t.vehicles.capacityKg, status: t.vehicles.status }).from(t.vehicles).where(ownOrg(user, t.vehicles.orgId)).orderBy(t.vehicles.reg),
    db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(ownOrg(user, t.users.orgId), eq(t.users.role, 'waste_collector'), eq(t.users.status, 'active'))).orderBy(t.users.name),
    db.select({ id: t.clients.id, name: t.clients.name, lat: t.clients.lat, status: t.clients.status }).from(t.clients).where(and(ownOrg(user, t.clients.orgId), eq(t.clients.status, 'active'))).orderBy(t.clients.name),
    db.select({ id: t.bins.id, code: t.bins.code, location: t.bins.location, fill: t.bins.fillPct }).from(t.bins).where(ownOrg(user, t.bins.orgId)).orderBy(desc(t.bins.fillPct)),
    db.select({ q: t.pickupRequests, client: t.clients.name }).from(t.pickupRequests).innerJoin(t.clients, eq(t.clients.id, t.pickupRequests.clientId)).where(and(ownOrg(user, t.pickupRequests.orgId), eq(t.pickupRequests.status, 'requested'))).orderBy(t.pickupRequests.preferredDate),
  ]);
  return { routes: rows.map((x) => ({ ...x, stops: counts.find((c) => c.routeId === x.r.id) ?? { total: 0, done: 0 } })), vehicles, drivers, clients, bins, requests };
}

export async function routeDetail(user: SessionUser, id: string) {
  ensure(user, 'routes:read');
  const [row] = await db.select({ r: t.routes, vehicle: t.vehicles, driver: t.users.name }).from(t.routes).leftJoin(t.vehicles, eq(t.vehicles.id, t.routes.vehicleId)).leftJoin(t.users, eq(t.users.id, t.routes.driverId)).where(and(eq(t.routes.id, id), ownOrg(user, t.routes.orgId)));
  if (!row) return null;
  if (user.role === 'waste_collector' && row.r.driverId !== user.id) return null;   // a driver only sees their own routes
  const stops = await db.select().from(t.routeStops).where(eq(t.routeStops.routeId, id)).orderBy(asc(t.routeStops.seq));
  const depot = (await depotFor(db, row.r.orgId)) ?? (stops[0] ? { lat: stops[0].lat, lon: stops[0].lon } : null);
  return { ...row, stops, depot, estTotalKg: stops.reduce((a, s) => a + s.estKg, 0), savedKm: row.r.baselineKm != null && row.r.distanceKm != null ? Math.max(0, Math.round((row.r.baselineKm - row.r.distanceKm) * 10) / 10) : 0, depotToFirstKm: depot && stops[0] ? haversineKm(depot, stops[0]) : 0 };
}

/** A driver's day: routes assigned to them for today and tomorrow. */
export async function myRoutes(user: SessionUser) {
  if (!user.orgId) return [];
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  return db.select().from(t.routes).where(and(eq(t.routes.orgId, user.orgId), eq(t.routes.driverId, user.id), gte(t.routes.plannedFor, today), sql`${t.routes.plannedFor} <= ${later}`, inArray(t.routes.status, ['planned', 'in_progress']))).orderBy(t.routes.plannedFor);
}
