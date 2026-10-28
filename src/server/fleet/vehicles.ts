import 'server-only';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { post } from '../finance/ledger';
import { INSPECTION_ITEMS } from '@/domain/routing';
import { BILL_CATEGORIES } from '../finance/bills';
import { recordPhoneFix } from './tracking';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date.').optional();
export const vehicleInput = z.object({
  reg: z.string().min(5, 'Enter the registration number.').max(12).transform((s) => s.toUpperCase().replace(/\s+/g, ' ').trim()),
  type: z.enum(['truck', 'pickup', 'tuk_tuk', 'cart', 'van']),
  make: z.string().max(40).optional(), model: z.string().max(40).optional(),
  capacityKg: z.coerce.number().min(0).max(40000),
  nemaPermitNo: z.string().max(40).optional(), nemaPermitExpiry: date, inspectionExpiry: date, insuranceExpiry: date,
});

export async function createVehicle(user: SessionUser, raw: z.input<typeof vehicleInput>) {
  ensure(user, 'fleet:write');
  const i = vehicleInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can add vehicles.');
  const [dup] = await db.select({ id: t.vehicles.id }).from(t.vehicles).where(and(eq(t.vehicles.orgId, user.orgId), eq(t.vehicles.reg, i.reg)));
  if (dup) throw new UserError(`${i.reg} is already in your fleet.`);
  const [v] = await db.insert(t.vehicles).values({ ...i, orgId: user.orgId, nemaPermitExpiry: i.nemaPermitExpiry ?? null, inspectionExpiry: i.inspectionExpiry ?? null, insuranceExpiry: i.insuranceExpiry ?? null }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'vehicle.created', entity: 'vehicle', entityId: v.id, detail: { reg: v.reg } });
  return v;
}

export async function updateVehicle(user: SessionUser, id: string, raw: z.input<typeof vehicleInput> & { status?: string }) {
  ensure(user, 'fleet:write');
  const i = vehicleInput.parse(raw);
  const status = z.enum(['active', 'maintenance', 'retired']).optional().parse(raw.status);
  const [v] = await db.update(t.vehicles).set({ ...i, nemaPermitExpiry: i.nemaPermitExpiry ?? null, inspectionExpiry: i.inspectionExpiry ?? null, insuranceExpiry: i.insuranceExpiry ?? null, ...(status ? { status } : {}) })
    .where(and(eq(t.vehicles.id, id), ownOrg(user, t.vehicles.orgId))).returning();
  if (!v) throw new UserError('Vehicle not found.');
  await audit({ orgId: v.orgId, userId: user.id, action: 'vehicle.updated', entity: 'vehicle', entityId: v.id, detail: { status: v.status } });
}

export const expenseInput = z.object({
  vehicleId: z.string().uuid('Choose a vehicle.'),
  type: z.enum(['fuel', 'maintenance', 'insurance', 'other']),
  amountKes: z.coerce.number().positive('Enter the amount.'),
  litres: z.coerce.number().positive().optional(),
  odometerKm: z.coerce.number().int().min(0).optional(),
  spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date.'),
  note: z.string().max(200).optional(),
});

/** Petty-cash vehicle costs (fuel at the pump, a quick repair). Posted to the books as an expense paid from cash. */
export async function logExpense(user: SessionUser, raw: z.input<typeof expenseInput>) {
  ensure(user, 'fleet:write');
  const i = expenseInput.parse(raw);
  return db.transaction(async (tx) => {
    const [v] = await tx.select().from(t.vehicles).where(and(eq(t.vehicles.id, i.vehicleId), ownOrg(user, t.vehicles.orgId))).for('update');
    if (!v) throw new UserError('Vehicle not found.');
    if (i.odometerKm != null && i.odometerKm < v.odometerKm) throw new UserError(`The odometer reads ${v.odometerKm.toLocaleString('en-KE')} km. A new reading cannot be lower.`);
    if (i.type === 'fuel' && i.litres == null) throw new UserError('Enter the litres for a fuel entry.');
    const [e] = await tx.insert(t.vehicleExpenses).values({ ...i, orgId: v.orgId, litres: i.litres ?? null, odometerKm: i.odometerKm ?? null, note: i.note ?? null, createdBy: user.id }).returning();
    if (i.odometerKm != null) await tx.update(t.vehicles).set({ odometerKm: i.odometerKm }).where(eq(t.vehicles.id, v.id));
    const [, code] = BILL_CATEGORIES[i.type as keyof typeof BILL_CATEGORIES] ?? BILL_CATEGORIES.other;
    await post(tx, { orgId: v.orgId, date: new Date(i.spentOn), memo: `${i.type} for ${v.reg}`, source: 'vehicle_expense', sourceId: e.id, userId: user.id, lines: [{ code, debit: i.amountKes }, { code: '1000', credit: i.amountKes }] });
    await audit({ orgId: v.orgId, userId: user.id, action: 'vehicle.expense', entity: 'vehicle', entityId: v.id, detail: { type: i.type, amount: i.amountKes } }, tx);
    return e;
  });
}

export const inspectionInput = z.object({ vehicleId: z.string().uuid(), notes: z.string().max(300).optional() }).catchall(z.string());

/** Daily walk-around. A failed critical item takes the vehicle off the road and tells the fleet manager. */
export async function submitInspection(user: SessionUser, vehicleId: string, items: Record<string, boolean>, notes?: string) {
  if (!['waste_collector', 'fleet_manager', 'administrator', 'platform_admin'].includes(user.role)) throw new UserError('You cannot submit vehicle inspections.');
  const keys = INSPECTION_ITEMS.map((i) => i.key);
  const full = Object.fromEntries(keys.map((k) => [k, items[k] === true]));
  const failedCritical = INSPECTION_ITEMS.filter((i) => i.critical && !full[i.key]);
  const passed = failedCritical.length === 0;
  return db.transaction(async (tx) => {
    const [v] = await tx.select().from(t.vehicles).where(and(eq(t.vehicles.id, vehicleId), ownOrg(user, t.vehicles.orgId)));
    if (!v) throw new UserError('Vehicle not found.');
    if (!passed && !notes?.trim()) throw new UserError(`Say what is wrong with: ${failedCritical.map((i) => i.label.toLowerCase()).join(', ')}.`);
    const [r] = await tx.insert(t.vehicleInspections).values({ orgId: v.orgId, vehicleId, driverId: user.id, items: full, passed, notes: notes ?? null }).returning();
    if (!passed) {
      await tx.update(t.vehicles).set({ status: 'maintenance' }).where(eq(t.vehicles.id, vehicleId));
      await notify({ orgId: v.orgId, title: `${v.reg} failed its inspection`, body: failedCritical.map((i) => i.label).join('; '), href: `/fleet/${v.id}`, kind: 'vehicle' }, tx);
    }
    await audit({ orgId: v.orgId, userId: user.id, action: passed ? 'vehicle.inspection_passed' : 'vehicle.inspection_failed', entity: 'vehicle', entityId: v.id, detail: { failed: failedCritical.map((i) => i.key) } }, tx);
    return r;
  });
}

export type Expiry = { what: string; date: string; days: number; state: 'expired' | 'soon' | 'ok' };
export function expiries(v: { nemaPermitExpiry: string | null; inspectionExpiry: string | null; insuranceExpiry: string | null }, now = new Date()): Expiry[] {
  const out: Expiry[] = [];
  for (const [what, d] of [['NEMA vehicle permit', v.nemaPermitExpiry], ['Inspection certificate', v.inspectionExpiry], ['Insurance', v.insuranceExpiry]] as const) {
    if (!d) continue;
    const days = Math.floor((new Date(d).getTime() - now.getTime()) / 864e5);
    out.push({ what, date: d, days, state: days < 0 ? 'expired' : days <= 30 ? 'soon' : 'ok' });
  }
  return out;
}

export async function fleetOverview(user: SessionUser) {
  ensure(user, 'fleet:read');
  const vehicles = await db.select().from(t.vehicles).where(ownOrg(user, t.vehicles.orgId)).orderBy(t.vehicles.reg);
  const ids = vehicles.map((v) => v.id);
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const costs = ids.length ? await db.select({ vehicleId: t.vehicleExpenses.vehicleId, total: sql<number>`sum(${t.vehicleExpenses.amountKes})::float`, litres: sql<number>`coalesce(sum(${t.vehicleExpenses.litres}),0)::float` }).from(t.vehicleExpenses).where(and(inArray(t.vehicleExpenses.vehicleId, ids), gte(t.vehicleExpenses.spentOn, since))).groupBy(t.vehicleExpenses.vehicleId) : [];
  const last = ids.length ? await db.select({ vehicleId: t.vehicleInspections.vehicleId, passed: t.vehicleInspections.passed, at: sql<Date>`max(${t.vehicleInspections.createdAt})` }).from(t.vehicleInspections).where(inArray(t.vehicleInspections.vehicleId, ids)).groupBy(t.vehicleInspections.vehicleId, t.vehicleInspections.passed) : [];
  return vehicles.map((v) => {
    const ex = expiries(v), c = costs.find((x) => x.vehicleId === v.id);
    const li = last.filter((x) => x.vehicleId === v.id).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())[0];
    return { v, expiries: ex, worst: ex.some((e) => e.state === 'expired') ? 'expired' : ex.some((e) => e.state === 'soon') ? 'soon' : 'ok', cost90: c?.total ?? 0, lastInspection: li ? { passed: li.passed, at: li.at } : null };
  });
}

export async function vehicleDetail(user: SessionUser, id: string) {
  ensure(user, 'fleet:read');
  const [v] = await db.select().from(t.vehicles).where(and(eq(t.vehicles.id, id), ownOrg(user, t.vehicles.orgId)));
  if (!v) return null;
  const [expenses, inspections, routes] = await Promise.all([
    db.select().from(t.vehicleExpenses).where(eq(t.vehicleExpenses.vehicleId, id)).orderBy(desc(t.vehicleExpenses.spentOn), desc(t.vehicleExpenses.createdAt)).limit(60),
    db.select({ i: t.vehicleInspections, driver: t.users.name }).from(t.vehicleInspections).leftJoin(t.users, eq(t.users.id, t.vehicleInspections.driverId)).where(eq(t.vehicleInspections.vehicleId, id)).orderBy(desc(t.vehicleInspections.createdAt)).limit(12),
    db.select().from(t.routes).where(eq(t.routes.vehicleId, id)).orderBy(desc(t.routes.plannedFor)).limit(10),
  ]);
  const fuel = expenses.filter((e) => e.type === 'fuel' && e.litres && e.odometerKm != null).sort((a, b) => a.odometerKm! - b.odometerKm!);
  let kmPerLitre: number | null = null;
  if (fuel.length >= 2) { const km = fuel[fuel.length - 1].odometerKm! - fuel[0].odometerKm!; const l = fuel.slice(1).reduce((a, e) => a + e.litres!, 0); if (km > 0 && l > 0) kmPerLitre = Math.round((km / l) * 10) / 10; }
  return { v, expenses, inspections, routes, expiries: expiries(v), kmPerLitre, total: expenses.reduce((a, e) => a + e.amountKes, 0) };
}

/** Position pings from a driver's phone. Only drivers update the vehicle they are assigned to on a route for today. */
export async function updatePosition(user: SessionUser, p: { lat: number; lon: number }) {
  if (user.role !== 'waste_collector' || !user.orgId) throw new UserError('Only drivers share a position.');
  if (!(p.lat >= -90 && p.lat <= 90 && p.lon >= -180 && p.lon <= 180)) throw new UserError('Position out of range.');
  const today = new Date().toISOString().slice(0, 10);
  const [r] = await db.select({ vehicleId: t.routes.vehicleId }).from(t.routes).where(and(eq(t.routes.orgId, user.orgId), eq(t.routes.driverId, user.id), eq(t.routes.plannedFor, today), inArray(t.routes.status, ['planned', 'in_progress'])));
  if (!r?.vehicleId) return false;
  const now = new Date();
  await db.update(t.vehicles).set({ lat: p.lat, lon: p.lon, lastSeenAt: now }).where(eq(t.vehicles.id, r.vehicleId));
  await recordPhoneFix(r.vehicleId, p, now);
  return true;
}
