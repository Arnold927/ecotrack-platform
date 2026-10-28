import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { sendSmsBatch, smsIsLive } from '../integrations/sms';
import { SEGMENTS } from './clients';

export const TYPES = { announcement: 'Announcement', reminder: 'Reminder', promotion: 'Offer', service_alert: 'Service alert' } as const;
export const AUDIENCES = ['all', 'overdue', 'portal', ...SEGMENTS.map((s) => `segment:${s}`)] as const;
export const audienceLabel = (a: string) => a === 'all' ? 'All active clients' : a === 'overdue' ? 'Clients with overdue invoices' : a === 'portal' ? 'Clients using the portal' : `${a.slice(8).replace(/^./, (c) => c.toUpperCase())} clients`;

export const broadcastInput = z.object({
  type: z.enum(Object.keys(TYPES) as [keyof typeof TYPES, ...(keyof typeof TYPES)[]]),
  audience: z.enum(AUDIENCES),
  channel: z.enum(['in_app', 'sms']),
  subject: z.string().min(3, 'Give it a subject.').max(100),
  body: z.string().min(5, 'Write the message.').max(480, 'Keep it under 480 characters.'),
});

type Recipient = { id: string; name: string; phone: string | null; userId: string | null };

export async function resolveAudience(orgId: string, audience: (typeof AUDIENCES)[number]): Promise<Recipient[]> {
  const base = and(eq(t.clients.orgId, orgId), eq(t.clients.status, 'active'));
  const rows = await db.select({ id: t.clients.id, name: t.clients.name, phone: t.clients.contactPhone, userId: t.clients.portalUserId, segment: t.clients.segment }).from(t.clients).where(base);
  if (audience === 'all') return rows;
  if (audience === 'portal') return rows.filter((r) => r.userId);
  if (audience === 'overdue') {
    const late = await db.select({ id: t.invoices.clientId }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), sql`${t.invoices.status} in ('sent','partially_paid')`, sql`${t.invoices.dueDate} < current_date`));
    const ids = new Set(late.map((l) => l.id)); return rows.filter((r) => ids.has(r.id));
  }
  return rows.filter((r) => r.segment === audience.slice(8));
}

export async function audienceCounts(user: SessionUser) {
  if (!user.orgId) return {};
  const out: Record<string, number> = {};
  for (const a of AUDIENCES) out[a] = (await resolveAudience(user.orgId, a)).length;
  return out;
}

/** `opts.recordOnly` lets seed data and tests record SMS without a provider. People using the app always get a clear refusal instead. */
export async function sendBroadcast(user: SessionUser, raw: z.input<typeof broadcastInput>, opts: { recordOnly?: boolean } = {}) {
  ensure(user, 'marketing:manage');
  const i = broadcastInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts send broadcasts.');
  const orgId = user.orgId;
  if (i.channel === 'sms' && !opts.recordOnly && !(await smsIsLive(orgId))) throw new UserError('SMS is not connected, so nothing would be sent. Connect Africa’s Talking under Integrations first, or send this as a portal notification.');
  const people = await resolveAudience(orgId, i.audience);
  if (!people.length) throw new UserError('Nobody is in that audience yet.');
  if (people.length > 500) throw new UserError('Broadcasts are limited to 500 recipients. Pick a smaller audience.');
  const [b] = await db.insert(t.broadcasts).values({ orgId, type: i.type, audience: i.audience, channel: i.channel, subject: i.subject, body: i.body, status: 'sending', recipients: people.length, createdBy: user.id }).returning();
  let delivered = 0, logged = 0, skipped = 0, failed = 0;
  if (i.channel === 'in_app') {
    for (const p of people) {
      if (p.userId) { await notify({ userId: p.userId, title: i.subject, body: i.body, href: '/portal', kind: 'broadcast' }); delivered++; } else skipped++;
    }
  } else {
    const withPhone = people.filter((p) => p.phone);
    skipped = people.length - withPhone.length;
    const text = `${i.subject}: ${i.body}`.slice(0, 480);
    const results = await sendSmsBatch({ orgId, broadcastId: b.id, messages: withPhone.map((p) => ({ to: p.phone!, body: text })) });
    for (const r of results) { if (r.status === 'sent') delivered++; else if (r.status === 'logged') logged++; else failed++; }
  }
  await db.update(t.broadcasts).set({ status: 'sent', delivered, sentAt: new Date() }).where(eq(t.broadcasts.id, b.id));
  await audit({ orgId, userId: user.id, action: 'broadcast.sent', entity: 'broadcast', entityId: b.id, detail: { audience: i.audience, channel: i.channel, recipients: people.length, delivered, logged, skipped, failed } });
  return { id: b.id, recipients: people.length, delivered, logged, skipped, failed };
}

export async function marketingOverview(user: SessionUser) {
  ensure(user, 'marketing:manage');
  const rows = await db.select({ b: t.broadcasts, by: t.users.name }).from(t.broadcasts).leftJoin(t.users, eq(t.users.id, t.broadcasts.createdBy)).where(ownOrg(user, t.broadcasts.orgId)).orderBy(desc(t.broadcasts.createdAt)).limit(100);
  const out = await db.select({ status: t.messageOutbox.status, n: sql<number>`count(*)::int` }).from(t.messageOutbox).where(ownOrg(user, t.messageOutbox.orgId)).groupBy(t.messageOutbox.status);
  const per = await db.select({ id: t.messageOutbox.broadcastId, status: t.messageOutbox.status, n: sql<number>`count(*)::int` }).from(t.messageOutbox).where(and(ownOrg(user, t.messageOutbox.orgId), sql`${t.messageOutbox.broadcastId} is not null`)).groupBy(t.messageOutbox.broadcastId, t.messageOutbox.status);
  const stat = (id: string, st: string) => per.find((p) => p.id === id && p.status === st)?.n ?? 0;
  return { rows: rows.map((r) => ({ ...r.b, by: r.by ?? '–', confirmed: stat(r.b.id, 'delivered'), failed: stat(r.b.id, 'failed'), audienceLabel: audienceLabel(r.b.audience), typeLabel: TYPES[r.b.type as keyof typeof TYPES] ?? r.b.type })), outbox: Object.fromEntries(out.map((o) => [o.status, o.n])) as Record<string, number>, counts: await audienceCounts(user) };
}
