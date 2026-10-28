import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { can } from '../rbac';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { datedCode } from '@/domain/codes';

export const CATEGORIES = ['missed_pickup', 'billing', 'bin_request', 'complaint', 'general'] as const;
export const CATEGORY_LABEL: Record<(typeof CATEGORIES)[number], string> = { missed_pickup: 'Missed pickup', billing: 'Billing', bin_request: 'Bin or equipment', complaint: 'Complaint', general: 'General question' };
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const STATUSES = ['open', 'pending', 'resolved', 'closed'] as const;

export const ticketInput = z.object({
  subject: z.string().min(4, 'Give the ticket a short subject.').max(120),
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES).default('normal'),
  clientId: z.string().uuid().optional(),
  body: z.string().min(5, 'Describe the problem.').max(2000),
});
export const portalTicketInput = ticketInput.pick({ subject: true, category: true, body: true });

async function nextCode() { return datedCode('TK', new Date()); }

/** Staff open a ticket on behalf of a client or about an internal issue. */
export async function createTicket(user: SessionUser, raw: z.input<typeof ticketInput>) {
  ensure(user, 'support:manage');
  const i = ticketInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts handle support.');
  if (i.clientId) { const [c] = await db.select({ id: t.clients.id }).from(t.clients).where(and(eq(t.clients.id, i.clientId), eq(t.clients.orgId, user.orgId))); if (!c) throw new UserError('Client not found.'); }
  return db.transaction(async (tx) => {
    const [tk] = await tx.insert(t.tickets).values({ code: await nextCode(), orgId: user.orgId!, clientId: i.clientId ?? null, requesterId: user.id, subject: i.subject, category: i.category, priority: i.priority, assigneeId: user.id }).returning();
    await tx.insert(t.ticketMessages).values({ ticketId: tk.id, authorId: user.id, authorType: 'agent', body: i.body });
    await audit({ orgId: user.orgId, userId: user.id, action: 'ticket.created', entity: 'ticket', entityId: tk.id, detail: { code: tk.code } }, tx);
    return tk;
  });
}

/** A client from the portal raises a ticket against their own record. */
export async function createPortalTicket(user: SessionUser, raw: z.input<typeof portalTicketInput>) {
  ensure(user, 'portal:client');
  const i = portalTicketInput.parse(raw);
  const [c] = await db.select().from(t.clients).where(eq(t.clients.portalUserId, user.id));
  if (!c) throw new UserError('Your account is not linked to a client record. Contact your service provider.');
  return db.transaction(async (tx) => {
    const [tk] = await tx.insert(t.tickets).values({ code: await nextCode(), orgId: c.orgId, clientId: c.id, requesterId: user.id, subject: i.subject, category: i.category, priority: i.category === 'missed_pickup' ? 'high' : 'normal' }).returning();
    await tx.insert(t.ticketMessages).values({ ticketId: tk.id, authorId: user.id, authorType: 'client', body: i.body });
    await notify({ orgId: c.orgId, title: `New ticket from ${c.name}: ${i.subject}`, href: `/support/${tk.id}`, kind: 'ticket' }, tx);
    await audit({ orgId: c.orgId, userId: user.id, action: 'ticket.created', entity: 'ticket', entityId: tk.id, detail: { code: tk.code, portal: true } }, tx);
    return tk;
  });
}

async function loadFor(user: SessionUser, id: string) {
  const [tk] = await db.select().from(t.tickets).where(eq(t.tickets.id, id));
  if (!tk) throw new UserError('Ticket not found.');
  const staff = can(user.role, 'support:manage') && (user.role === 'platform_admin' || tk.orgId === user.orgId);
  const owner = user.role === 'client_user' && tk.requesterId === user.id;
  if (!staff && !owner) throw new UserError('Ticket not found.');
  return { tk, staff };
}

export const replyInput = z.object({ ticketId: z.string().uuid(), body: z.string().min(2, 'Write a reply.').max(2000), internal: z.enum(['true', 'false']).optional() });
export async function replyTicket(user: SessionUser, raw: z.input<typeof replyInput>) {
  const i = replyInput.parse(raw);
  const { tk, staff } = await loadFor(user, i.ticketId);
  if (tk.status === 'closed') throw new UserError('This ticket is closed. Open a new one for a new problem.');
  const internal = staff && i.internal === 'true';
  await db.transaction(async (tx) => {
    await tx.insert(t.ticketMessages).values({ ticketId: tk.id, authorId: user.id, authorType: staff ? 'agent' : 'client', body: i.body, internal });
    const patch: Partial<typeof t.tickets.$inferInsert> = {};
    if (staff && !internal && !tk.firstResponseAt) patch.firstResponseAt = new Date();
    if (staff && !internal && tk.status === 'open') patch.status = 'pending';
    if (!staff && (tk.status === 'resolved' || tk.status === 'pending')) { patch.status = 'open'; patch.resolvedAt = null; }
    if (Object.keys(patch).length) await tx.update(t.tickets).set(patch).where(eq(t.tickets.id, tk.id));
    if (!internal) {
      if (staff && tk.requesterId) await notify({ userId: tk.requesterId, title: `Reply on ${tk.code}`, body: i.body.slice(0, 120), href: '/portal/support', kind: 'ticket' }, tx);
      if (!staff) await notify({ orgId: tk.orgId, title: `Client replied on ${tk.code}`, href: `/support/${tk.id}`, kind: 'ticket' }, tx);
    }
  });
}

export const statusInput = z.object({ id: z.string().uuid(), status: z.enum(STATUSES) });
export async function setTicketStatus(user: SessionUser, raw: z.input<typeof statusInput>) {
  ensure(user, 'support:manage');
  const i = statusInput.parse(raw);
  const { tk } = await loadFor(user, i.id);
  await db.update(t.tickets).set({ status: i.status, resolvedAt: i.status === 'resolved' || i.status === 'closed' ? new Date() : null }).where(eq(t.tickets.id, tk.id));
  if (i.status === 'resolved' && tk.requesterId) await notify({ userId: tk.requesterId, title: `${tk.code} was resolved`, body: 'Tell us how we did.', href: '/portal/support', kind: 'ticket' });
  await audit({ orgId: tk.orgId, userId: user.id, action: 'ticket.status', entity: 'ticket', entityId: tk.id, detail: { status: i.status } });
}

export async function assignTicket(user: SessionUser, id: string, assigneeId: string | null) {
  ensure(user, 'support:manage');
  const { tk } = await loadFor(user, id);
  if (assigneeId) { const [a] = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, assigneeId), eq(t.users.orgId, tk.orgId))); if (!a) throw new UserError('That person is not on your team.'); }
  await db.update(t.tickets).set({ assigneeId }).where(eq(t.tickets.id, id));
}

export const rateInput = z.object({ id: z.string().uuid(), rating: z.coerce.number().int().min(1).max(5) });
export async function rateTicket(user: SessionUser, raw: z.input<typeof rateInput>) {
  ensure(user, 'portal:client');
  const i = rateInput.parse(raw);
  const { tk } = await loadFor(user, i.id);
  if (tk.status !== 'resolved' && tk.status !== 'closed') throw new UserError('You can rate a ticket once it is resolved.');
  await db.update(t.tickets).set({ rating: i.rating }).where(eq(t.tickets.id, tk.id));
}

export async function supportOverview(user: SessionUser) {
  ensure(user, 'support:manage');
  const rows = await db.select({ tk: t.tickets, client: t.clients.name, assignee: t.users.name }).from(t.tickets)
    .leftJoin(t.clients, eq(t.clients.id, t.tickets.clientId)).leftJoin(t.users, eq(t.users.id, t.tickets.assigneeId))
    .where(ownOrg(user, t.tickets.orgId)).orderBy(desc(t.tickets.createdAt)).limit(500);
  const answered = rows.filter((r) => r.tk.firstResponseAt);
  const avgFirstHours = answered.length ? answered.reduce((a, r) => a + (r.tk.firstResponseAt!.getTime() - r.tk.createdAt.getTime()) / 36e5, 0) / answered.length : null;
  const rated = rows.filter((r) => r.tk.rating);
  const clients = await db.select({ id: t.clients.id, name: t.clients.name }).from(t.clients).where(ownOrg(user, t.clients.orgId)).orderBy(t.clients.name);
  return {
    rows: rows.map((r) => ({ ...r.tk, client: r.client ?? '–', assignee: r.assignee ?? 'Unassigned', ageHours: (Date.now() - r.tk.createdAt.getTime()) / 36e5 })),
    open: rows.filter((r) => r.tk.status === 'open' || r.tk.status === 'pending').length, urgent: rows.filter((r) => r.tk.priority === 'urgent' && !['resolved', 'closed'].includes(r.tk.status)).length,
    avgFirstHours, avgRating: rated.length ? rated.reduce((a, r) => a + r.tk.rating!, 0) / rated.length : null, clients,
  };
}

export async function ticketDetail(user: SessionUser, id: string) {
  let loaded; try { loaded = await loadFor(user, id); } catch { return null; }
  const { tk, staff } = loaded;
  const msgs = await db.select({ m: t.ticketMessages, name: t.users.name }).from(t.ticketMessages).leftJoin(t.users, eq(t.users.id, t.ticketMessages.authorId)).where(and(eq(t.ticketMessages.ticketId, id), staff ? undefined : eq(t.ticketMessages.internal, false))).orderBy(t.ticketMessages.createdAt);
  const [client] = tk.clientId ? await db.select().from(t.clients).where(eq(t.clients.id, tk.clientId)) : [];
  const team = staff ? await db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(eq(t.users.orgId, tk.orgId), inArray(t.users.role, ['administrator', 'client_manager', 'fleet_manager']))) : [];
  return { tk, staff, msgs, client: client ?? null, team };
}

export async function myTickets(user: SessionUser) {
  ensure(user, 'portal:client');
  return db.select().from(t.tickets).where(eq(t.tickets.requesterId, user.id)).orderBy(desc(t.tickets.createdAt));
}
