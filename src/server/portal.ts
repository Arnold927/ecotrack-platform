import 'server-only';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import { notify } from './notify';

const STREAMS = ['general', 'recyclable', 'organic', 'ewaste', 'hazardous'] as const;

/** The client record this portal user belongs to. Everything in the portal is scoped by it. */
export async function portalClient(user: SessionUser) {
  ensure(user, 'portal:client');
  const [row] = await db.select({ c: t.clients, plan: t.servicePlans, org: t.organizations.name }).from(t.clients)
    .leftJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId)).innerJoin(t.organizations, eq(t.organizations.id, t.clients.orgId)).where(eq(t.clients.portalUserId, user.id));
  return row ?? null;
}

export async function portalHome(user: SessionUser) {
  const me = await portalClient(user);
  if (!me) return null;
  const today = new Date().toISOString().slice(0, 10);
  const [next] = await db.select({ date: t.routes.plannedFor, eta: t.routeStops.etaAt, status: t.routes.status }).from(t.routeStops).innerJoin(t.routes, eq(t.routes.id, t.routeStops.routeId))
    .where(and(eq(t.routeStops.clientId, me.c.id), eq(t.routeStops.status, 'pending'), gte(t.routes.plannedFor, today), sql`${t.routes.status} in ('planned','in_progress')`)).orderBy(t.routes.plannedFor).limit(1);
  const [owed] = await db.select({ amt: sql<string>`coalesce(sum(${t.invoices.total} - ${t.invoices.amountPaid}),0)`, n: sql<number>`count(*)::int`, late: sql<number>`count(*) filter (where ${t.invoices.dueDate} < current_date)::int` }).from(t.invoices).where(and(eq(t.invoices.clientId, me.c.id), sql`${t.invoices.status} in ('sent','partially_paid')`));
  const since = new Date(Date.now() - 30 * 864e5);
  const byStream = await db.select({ stream: t.collections.stream, kg: sql<string>`sum(${t.collections.weightKg})` }).from(t.collections).where(and(eq(t.collections.clientId, me.c.id), gte(t.collections.collectedAt, since))).groupBy(t.collections.stream);
  const recent = await db.select({ id: t.collections.id, code: t.collections.code, stream: t.collections.stream, kg: t.collections.weightKg, at: t.collections.collectedAt, status: t.collections.status }).from(t.collections).where(eq(t.collections.clientId, me.c.id)).orderBy(desc(t.collections.collectedAt)).limit(5);
  const [tk] = await db.select({ n: sql<number>`count(*)::int` }).from(t.tickets).where(and(eq(t.tickets.requesterId, user.id), sql`${t.tickets.status} in ('open','pending')`));
  const requests = await db.select().from(t.pickupRequests).where(and(eq(t.pickupRequests.clientId, me.c.id), eq(t.pickupRequests.status, 'requested'))).orderBy(t.pickupRequests.preferredDate);
  const total = byStream.reduce((a, s) => a + Number(s.kg), 0), diverted = byStream.filter((s) => s.stream !== 'general').reduce((a, s) => a + Number(s.kg), 0);
  return { me, next: next ?? null, owed: Number(owed.amt), openInvoices: owed.n, lateInvoices: owed.late, byStream: byStream.map((s) => ({ stream: s.stream, kg: Number(s.kg) })), totalKg: total, recoveryShare: total ? diverted / total : 0, recent, openTickets: tk.n, requests };
}

export const pickupRequestInput = z.object({
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.'),
  stream: z.enum(STREAMS),
  estKg: z.coerce.number().positive('Estimate the weight in kg.').max(20000).optional(),
  note: z.string().max(300).optional(),
});

export async function requestPickup(user: SessionUser, raw: z.input<typeof pickupRequestInput>) {
  const me = await portalClient(user);
  if (!me) throw new UserError('Your account is not linked to a client record. Contact your service provider.');
  const i = pickupRequestInput.parse(raw);
  const today = new Date().toISOString().slice(0, 10);
  if (i.preferredDate < today) throw new UserError('Choose today or a later date.');
  if (me.c.status !== 'active') throw new UserError('Your service is paused. Contact your service provider to restart it.');
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(t.pickupRequests).where(and(eq(t.pickupRequests.clientId, me.c.id), eq(t.pickupRequests.status, 'requested')));
  if (n >= 3) throw new UserError('You already have three requests waiting. Cancel one or wait for them to be scheduled.');
  const [r] = await db.insert(t.pickupRequests).values({ orgId: me.c.orgId, clientId: me.c.id, requestedBy: user.id, preferredDate: i.preferredDate, stream: i.stream, estKg: i.estKg ?? null, note: i.note ?? null }).returning();
  await notify({ orgId: me.c.orgId, title: `Pickup requested by ${me.c.name}`, body: `${i.stream} on ${i.preferredDate}`, href: '/routes', kind: 'pickup_request' });
  await audit({ orgId: me.c.orgId, userId: user.id, action: 'pickup.requested', entity: 'pickup_request', entityId: r.id, detail: { date: i.preferredDate, stream: i.stream } });
  return r;
}

export async function cancelPickup(user: SessionUser, id: string) {
  const me = await portalClient(user);
  if (!me) throw new UserError('Your account is not linked to a client record.');
  const [r] = await db.update(t.pickupRequests).set({ status: 'cancelled' }).where(and(eq(t.pickupRequests.id, id), eq(t.pickupRequests.clientId, me.c.id), eq(t.pickupRequests.status, 'requested'))).returning();
  if (!r) throw new UserError('That request can no longer be cancelled. Contact your service provider.');
}

export async function portalPickups(user: SessionUser) {
  const me = await portalClient(user);
  if (!me) return null;
  const [requests, history] = await Promise.all([
    db.select().from(t.pickupRequests).where(eq(t.pickupRequests.clientId, me.c.id)).orderBy(desc(t.pickupRequests.createdAt)).limit(20),
    db.select({ id: t.collections.id, code: t.collections.code, stream: t.collections.stream, kg: t.collections.weightKg, at: t.collections.collectedAt, status: t.collections.status, tag: t.collections.tagToken }).from(t.collections).where(eq(t.collections.clientId, me.c.id)).orderBy(desc(t.collections.collectedAt)).limit(60),
  ]);
  return { me, requests, history };
}

export async function portalInvoices(user: SessionUser) {
  const me = await portalClient(user);
  if (!me) return null;
  const rows = await db.select().from(t.invoices).where(and(eq(t.invoices.clientId, me.c.id), sql`${t.invoices.status} not in ('void','draft','discarded')`)).orderBy(desc(t.invoices.issueDate), desc(t.invoices.number));
  const today = new Date().toISOString().slice(0, 10);
  return { me, rows: rows.map((r) => ({ ...r, owed: Math.round((r.total - r.amountPaid) * 100) / 100, display: ['sent', 'partially_paid'].includes(r.status) && r.dueDate < today ? 'overdue' : r.status })) };
}

export async function portalImpact(user: SessionUser) {
  const me = await portalClient(user);
  if (!me) return null;
  const since = new Date(Date.now() - 365 * 864e5);
  const m = sql<string>`to_char(date_trunc('month', ${t.collections.collectedAt} at time zone 'Africa/Nairobi'), 'Mon YY')`;
  const mk = sql<string>`to_char(date_trunc('month', ${t.collections.collectedAt} at time zone 'Africa/Nairobi'), 'YYYY-MM')`;
  const trend = await db.select({ label: m, key: mk, stream: t.collections.stream, kg: sql<string>`sum(${t.collections.weightKg})` }).from(t.collections).where(and(eq(t.collections.clientId, me.c.id), gte(t.collections.collectedAt, since))).groupBy(m, mk, t.collections.stream).orderBy(mk);
  const [tot] = await db.select({ kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)`, rec: sql<string>`coalesce(sum(case when ${t.collections.stream} <> 'general' then ${t.collections.weightKg} else 0 end),0)`, verified: sql<string>`coalesce(sum(case when ${t.collections.status} = 'processed' then ${t.collections.weightKg} else 0 end),0)`, n: sql<number>`count(*)::int` }).from(t.collections).where(and(eq(t.collections.clientId, me.c.id), gte(t.collections.collectedAt, since)));
  const rows = new Map<string, Record<string, number | string>>();
  for (const r of trend) { const x = rows.get(r.key) ?? { label: r.label }; x[r.stream] = Number(r.kg); rows.set(r.key, x); }
  return { me, months: [...rows.values()] as ({ label: string } & Record<string, number | string>)[], totalKg: Number(tot.kg), recoveredKg: Number(tot.rec), verifiedKg: Number(tot.verified), pickups: tot.n, points: me.c.loyaltyPoints };
}
