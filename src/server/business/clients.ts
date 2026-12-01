import 'server-only';
import { fmtDate } from '@/lib/utils';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg, all } from '../scope';
import { notify } from '../notify';
import { sendSmsBatch, smsIsLive } from '../integrations/sms';
import { issueInvoice } from '../finance/invoices';
import { periodBounds, currentPeriod, r2 } from '@/domain/finance';

export const SEGMENTS = ['residential', 'commercial', 'institution', 'market', 'industrial'] as const;

const optText = (n: number) => z.string().max(n).optional();
export const clientInput = z.object({
  name: z.string().min(2, 'Enter the client name.').max(120),
  segment: z.enum(SEGMENTS),
  planId: z.string().uuid().optional(),
  location: optText(160),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  contactName: optText(100),
  contactEmail: z.string().email('Enter a valid email address.').optional(),
  contactPhone: optText(30),
  notes: optText(500),
});

export async function createClient(user: SessionUser, raw: z.input<typeof clientInput>) {
  ensure(user, 'clients:write');
  const i = clientInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can add clients.');
  return db.transaction(async (tx) => {
    if (i.planId) await assertPlan(tx, user.orgId!, i.planId);
    const [c] = await tx.insert(t.clients).values({ ...i, orgId: user.orgId!, status: 'active' }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'client.created', entity: 'client', entityId: c.id, detail: { name: c.name } }, tx);
    return c;
  });
}

async function assertPlan(tx: Pick<typeof db, 'select'>, orgId: string, planId: string) {
  const [p] = await tx.select().from(t.servicePlans).where(and(eq(t.servicePlans.id, planId), eq(t.servicePlans.orgId, orgId)));
  if (!p) throw new UserError('That plan does not belong to your organisation.');
  return p;
}

export async function updateClient(user: SessionUser, id: string, raw: z.input<typeof clientInput>) {
  ensure(user, 'clients:write');
  const i = clientInput.parse(raw);
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.clients).where(and(eq(t.clients.id, id), ownOrg(user, t.clients.orgId)));
    if (!c) throw new UserError('Client not found.');
    if (i.planId) await assertPlan(tx, c.orgId, i.planId);
    await tx.update(t.clients).set({ ...i, planId: i.planId ?? null, location: i.location ?? null, contactName: i.contactName ?? null, contactEmail: i.contactEmail ?? null, contactPhone: i.contactPhone ?? null, notes: i.notes ?? null }).where(eq(t.clients.id, id));
    await audit({ orgId: c.orgId, userId: user.id, action: 'client.updated', entity: 'client', entityId: id }, tx);
  });
}

export async function setClientStatus(user: SessionUser, id: string, status: 'active' | 'paused' | 'ended') {
  ensure(user, 'clients:write');
  const [c] = await db.update(t.clients).set({ status }).where(and(eq(t.clients.id, id), ownOrg(user, t.clients.orgId))).returning();
  if (!c) throw new UserError('Client not found.');
  await audit({ orgId: c.orgId, userId: user.id, action: 'client.status', entity: 'client', entityId: id, detail: { status } });
}

export const planInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(2, 'Name the plan.').max(80),
  segment: z.enum(SEGMENTS),
  priceKes: z.coerce.number().min(0, 'Price cannot be negative.'),
  billing: z.enum(['per month', 'per pickup']),
  description: optText(300),
  features: z.string().max(600).optional(),
  active: z.enum(['true', 'false']).optional(),
});
export async function savePlan(user: SessionUser, raw: z.input<typeof planInput>) {
  ensure(user, 'clients:write');
  const i = planInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can manage plans.');
  const features = (i.features ?? '').split(/\n|;/).map((s) => s.trim()).filter(Boolean);
  const v = { name: i.name, segment: i.segment, priceKes: i.priceKes, billing: i.billing, description: i.description ?? null, features, active: i.active !== 'false' };
  if (i.id) {
    const [p] = await db.update(t.servicePlans).set(v).where(and(eq(t.servicePlans.id, i.id), eq(t.servicePlans.orgId, user.orgId))).returning();
    if (!p) throw new UserError('Plan not found.');
    await audit({ orgId: user.orgId, userId: user.id, action: 'plan.updated', entity: 'plan', entityId: p.id, detail: { name: p.name, price: p.priceKes } });
    return p;
  }
  const [p] = await db.insert(t.servicePlans).values({ ...v, orgId: user.orgId }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'plan.created', entity: 'plan', entityId: p.id, detail: { name: p.name, price: p.priceKes } });
  return p;
}

/** Invites a client contact to the self-service portal. The client user belongs to the operator's organisation and sees only their own client record. */
export async function grantPortalAccess(user: SessionUser, clientId: string, email: string, password: string) {
  ensure(user, 'clients:write');
  ensure(user, 'users:manage');
  const { hashPassword } = await import('../crypto');
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.clients).where(and(eq(t.clients.id, clientId), ownOrg(user, t.clients.orgId)));
    if (!c) throw new UserError('Client not found.');
    if (c.portalUserId) throw new UserError('This client already has portal access.');
    if (password.length < 10) throw new UserError('Use a password of at least 10 characters.');
    const [exists] = await tx.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email.toLowerCase()));
    if (exists) throw new UserError('That email address already has an account.');
    const [u] = await tx.insert(t.users).values({ orgId: c.orgId, name: c.contactName ?? c.name, email: email.toLowerCase(), phone: c.contactPhone, role: 'client_user', passwordHash: await hashPassword(password) }).returning();
    await tx.update(t.clients).set({ portalUserId: u.id }).where(eq(t.clients.id, c.id));
    await audit({ orgId: c.orgId, userId: user.id, action: 'client.portal_granted', entity: 'client', entityId: c.id, detail: { email } }, tx);
    return u;
  });
}

export async function clientsOverview(user: SessionUser) {
  ensure(user, 'clients:read');
  const clients = await db.select({ c: t.clients, plan: t.servicePlans.name, price: t.servicePlans.priceKes }).from(t.clients)
    .leftJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId)).where(ownOrg(user, t.clients.orgId)).orderBy(t.clients.name);
  const ids = clients.map((c) => c.c.id);
  const bal = ids.length ? await db.select({ clientId: t.invoices.clientId, owed: sql<number>`sum(${t.invoices.total} - ${t.invoices.amountPaid})::float`, late: sql<number>`count(*) filter (where ${t.invoices.dueDate} < current_date)::int` })
    .from(t.invoices).where(and(inArray(t.invoices.clientId, ids), sql`${t.invoices.status} in ('sent','partially_paid')`)).groupBy(t.invoices.clientId) : [];
  const kgs = ids.length ? await db.select({ clientId: t.collections.clientId, kg: sql<number>`sum(${t.collections.weightKg})::float` }).from(t.collections).where(inArray(t.collections.clientId, ids)).groupBy(t.collections.clientId) : [];
  const plans = await db.select().from(t.servicePlans).where(ownOrg(user, t.servicePlans.orgId)).orderBy(t.servicePlans.priceKes);
  const rows = clients.map(({ c, plan, price }) => {
    const b = bal.find((x) => x.clientId === c.id);
    return { id: c.id, name: c.name, segment: c.segment, status: c.status, plan: plan ?? 'No plan', monthly: price ?? 0, location: c.location, contact: c.contactName, owed: b?.owed ?? 0, late: b?.late ?? 0, kg: kgs.find((k) => k.clientId === c.id)?.kg ?? 0, points: c.loyaltyPoints };
  });
  return { rows, plans };
}

export async function clientDetail(user: SessionUser, id: string) {
  ensure(user, 'clients:read');
  const [row] = await db.select({ c: t.clients, plan: t.servicePlans }).from(t.clients).leftJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId)).where(and(eq(t.clients.id, id), ownOrg(user, t.clients.orgId)));
  if (!row) return null;
  const [invoices, collections, tickets, portal] = await Promise.all([
    db.select().from(t.invoices).where(eq(t.invoices.clientId, id)).orderBy(desc(t.invoices.issueDate)).limit(24),
    db.select().from(t.collections).where(eq(t.collections.clientId, id)).orderBy(desc(t.collections.collectedAt)).limit(60),
    db.select().from(t.tickets).where(eq(t.tickets.clientId, id)).orderBy(desc(t.tickets.createdAt)).limit(10),
    row.c.portalUserId ? db.select({ email: t.users.email, lastLoginAt: t.users.lastLoginAt }).from(t.users).where(eq(t.users.id, row.c.portalUserId)).then((r) => r[0]) : Promise.resolve(undefined),
  ]);
  const byStream = new Map<string, number>();
  for (const c of collections) byStream.set(c.stream, (byStream.get(c.stream) ?? 0) + c.weightKg);
  const plans = await db.select().from(t.servicePlans).where(and(eq(t.servicePlans.orgId, row.c.orgId), eq(t.servicePlans.active, true)));
  return { client: row.c, plan: row.plan, plans, invoices, collections, tickets, portal, byStream: [...byStream].map(([stream, kg]) => ({ stream, kg })) };
}

/** How many active clients on a monthly plan have no invoice yet for the period. Shown to finance so the monthly run is not forgotten. */
export async function unbilledClients(orgId: string, period = currentPeriod()): Promise<{ period: string; n: number }> {
  const rows = await db.select({ id: t.clients.id }).from(t.clients).innerJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId))
    .where(and(eq(t.clients.orgId, orgId), eq(t.clients.status, 'active'), eq(t.servicePlans.billing, 'per month')));
  if (!rows.length) return { period, n: 0 };
  const billed = await db.select({ clientId: t.invoices.clientId }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), eq(t.invoices.kind, 'client'), eq(t.invoices.notes, `Service period ${period}`), sql`${t.invoices.status} <> 'void'`));
  const done = new Set(billed.map((b) => b.clientId));
  return { period, n: rows.filter((r) => !done.has(r.id)).length };
}

/**
 * Monthly billing run. One invoice per active client with a monthly plan, once per period: running it again skips clients already billed.
 * Per-pickup plans are billed by the number of verified pickups recorded in the period.
 */
export async function runBilling(user: SessionUser, period = currentPeriod()) {
  ensure(user, 'finance:write');
  ensure(user, 'clients:read');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new UserError('Choose a month.');
  if (!user.orgId) throw new UserError('Only organisation accounts can run billing.');
  const orgId = user.orgId;
  const { from, to } = periodBounds(period);
  const vatPct = await orgVat(orgId);
  return db.transaction(async (tx) => {
    const rows = await tx.select({ c: t.clients, p: t.servicePlans }).from(t.clients).innerJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId)).where(and(eq(t.clients.orgId, orgId), eq(t.clients.status, 'active')));
    const note = `Service period ${period}`;
    const billed = await tx.select({ clientId: t.invoices.clientId }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), eq(t.invoices.kind, 'client'), eq(t.invoices.notes, note), sql`${t.invoices.status} <> 'void'`));
    const done = new Set(billed.map((b) => b.clientId));
    const created: { number: string; client: string; total: number }[] = [];
    let skipped = 0;
    for (const { c, p } of rows) {
      if (done.has(c.id)) { skipped++; continue; }
      let qty = 1, unit = p.priceKes, label = `${p.name}, ${period}`;
      if (p.billing === 'per pickup') {
        const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.collections).where(and(eq(t.collections.clientId, c.id), gte(t.collections.collectedAt, new Date(from + 'T00:00:00Z')), lte(t.collections.collectedAt, new Date(to + 'T23:59:59Z'))));
        if (!n) { skipped++; continue; }
        qty = n; label = `${p.name}: ${n} pickups, ${period}`;
      }
      const inv = await issueInvoice(tx, { orgId, kind: 'client', clientId: c.id, billToName: c.name, lines: [{ description: label, qty, unitPrice: unit }], taxRatePct: vatPct, dueInDays: 14, notes: note, userId: user.id });
      created.push({ number: inv.number, client: c.name, total: inv.total });
      if (c.portalUserId) await notify({ userId: c.portalUserId, title: `Invoice ${inv.number}`, body: `KES ${inv.total.toLocaleString('en-KE')} due ${fmtDate(inv.dueDate)}`, href: '/portal/invoices', kind: 'invoice' }, tx);
    }
    await audit({ orgId, userId: user.id, action: 'billing.run', entity: 'billing', detail: { period, invoices: created.length, skipped, total: r2(created.reduce((a, x) => a + x.total, 0)) } }, tx);
    return { period, created, skipped };
  });
}

/** VAT rate for an organisation. Defaults to 16% and can be changed in settings; confirm with your tax adviser. */
export async function orgVat(orgId: string): Promise<number> {
  const [o] = await db.select({ s: t.organizations.settings }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const v = Number((o?.s as Record<string, unknown> | undefined)?.vatPct);
  return Number.isFinite(v) && v >= 0 && v <= 30 ? v : 16;
}

/** Sends an SMS reminder for every overdue invoice with a contact number. Counts are what Africa's Talking accepted, not what was attempted. */
export async function remindOverdue(user: SessionUser, opts: { recordOnly?: boolean } = {}) {
  ensure(user, 'finance:write');
  ensure(user, 'marketing:manage');
  if (!user.orgId) return { sent: 0, failed: 0, skipped: 0 };
  if (!opts.recordOnly && !(await smsIsLive(user.orgId))) throw new UserError('SMS is not connected, so no reminders would be sent. Connect Africa’s Talking under Integrations first.');
  const rows = await db.select({ inv: t.invoices, phone: t.clients.contactPhone }).from(t.invoices).leftJoin(t.clients, eq(t.clients.id, t.invoices.clientId))
    .where(and(eq(t.invoices.orgId, user.orgId), sql`${t.invoices.status} in ('sent','partially_paid')`, sql`${t.invoices.dueDate} < current_date`));
  const withPhone = rows.filter((r) => r.phone);
  const skipped = rows.length - withPhone.length;
  const results = await sendSmsBatch({ orgId: user.orgId, messages: withPhone.map((r) => ({ to: r.phone!, body: `${user.orgName}: invoice ${r.inv.number} for KES ${Math.max(0, r.inv.total - r.inv.amountPaid).toLocaleString('en-KE', { maximumFractionDigits: 2 })} was due ${fmtDate(r.inv.dueDate)}. See your client portal for how to pay.` })) });
  const sent = results.filter((r) => r.status === 'sent' || r.status === 'logged').length;
  const failed = results.length - sent;
  await audit({ orgId: user.orgId, userId: user.id, action: 'billing.reminders', entity: 'billing', detail: { sent, failed, skipped } });
  return { sent, failed, skipped };
}

export { all };

import { manualInvoiceInput } from '../finance/bills';
export async function createInvoiceForClient(user: SessionUser, raw: z.input<typeof manualInvoiceInput>) {
  ensure(user, 'finance:write');
  const i = manualInvoiceInput.parse(raw);
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.clients).where(and(eq(t.clients.id, i.clientId), ownOrg(user, t.clients.orgId)));
    if (!c) throw new UserError('Client not found.');
    const inv = await issueInvoice(tx, { orgId: c.orgId, kind: 'client', clientId: c.id, billToName: c.name, lines: [{ description: i.description, qty: i.qty, unitPrice: i.unitPrice }], taxRatePct: await orgVat(c.orgId), dueInDays: i.dueInDays, userId: user.id });
    await audit({ orgId: c.orgId, userId: user.id, action: 'invoice.created', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, total: inv.total } }, tx);
    return inv;
  });
}
