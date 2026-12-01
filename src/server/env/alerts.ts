import 'server-only';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { notify } from '../notify';
import { audit } from '../audit';
import { appUrl } from '../app-url';
import { can } from '../rbac';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { sendEmail, type Email, type EmailResult } from '../integrations/email';
import { todayStr } from './base';
import { dueState, isQuiet } from '@/domain/environment';
import { reviewDueOn } from './register';

/**
 * Things an organisation has to look at: a permit about to expire, an action past its date, a meter that has gone silent.
 * The dashboard shows them as a list; the daily job (`npm run env:alerts`) sends each one as a notification once,
 * identified by a key that includes the date it is about, so a renewed permit is announced again for its new date and not before.
 */
export type Attention = { key: string; tone: 'danger' | 'warn'; title: string; detail: string; href: string };

const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export async function attentionItems(orgId: string, today = todayStr(), now = new Date()): Promise<Attention[]> {
  const [obligations, documents, readiness, risks, actions, findings, meters, handovers] = await Promise.all([
    db.select().from(t.emsObligations).where(and(eq(t.emsObligations.orgId, orgId), eq(t.emsObligations.status, 'active'))),
    db.select().from(t.emsDocuments).where(eq(t.emsDocuments.orgId, orgId)),
    db.select().from(t.emsReadiness).where(eq(t.emsReadiness.orgId, orgId)),
    db.select().from(t.emsRisks).where(and(eq(t.emsRisks.orgId, orgId), inArray(t.emsRisks.status, ['open', 'treated']))),
    db.select().from(t.emsActions).where(and(eq(t.emsActions.orgId, orgId), inArray(t.emsActions.status, ['open', 'in_progress']), lt(t.emsActions.dueOn, today))),
    db.select().from(t.emsFindings).where(and(eq(t.emsFindings.orgId, orgId), eq(t.emsFindings.status, 'open'), lt(t.emsFindings.dueOn, today))),
    db.select().from(t.envMeters).where(and(eq(t.envMeters.orgId, orgId), eq(t.envMeters.active, true), sql`${t.envMeters.apiKeyHash} is not null`)),
    db.select().from(t.wasteHandovers).where(and(eq(t.wasteHandovers.orgId, orgId), eq(t.wasteHandovers.status, 'declared'), sql`${t.wasteHandovers.receiverOrgId} is not null`, lt(t.wasteHandovers.handedOn, sql`(${today}::date - 14)::date`))),
  ]);
  const out: Attention[] = [];
  for (const o of obligations) {
    const s = dueState(o.expiresOn, today);
    if (s === 'overdue') out.push({ key: `obl:${o.id}:${o.expiresOn}:expired`, tone: 'danger', title: `${o.title} has expired`, detail: `It expired on ${fmt(o.expiresOn!)}. Renew it or record that it no longer applies.`, href: '/ems/legal' });
    else if (s === 'soon') out.push({ key: `obl:${o.id}:${o.expiresOn}:soon`, tone: 'warn', title: `${o.title} expires on ${fmt(o.expiresOn!)}`, detail: 'Start the renewal now. Some permits take weeks.', href: '/ems/legal' });
    const rv = reviewDueOn(o);
    if (dueState(rv, today, 0) === 'overdue') out.push({ key: `obl:${o.id}:${rv}:review`, tone: 'warn', title: `Review ${o.title}`, detail: `It was due for review on ${fmt(rv!)}.`, href: '/ems/legal' });
  }
  for (const d of documents) if (dueState(d.reviewDueOn, today, 0) === 'overdue') out.push({ key: `doc:${d.id}:${d.reviewDueOn}`, tone: 'warn', title: `${d.title} is due for review`, detail: `Version ${d.version}, review was due ${fmt(d.reviewDueOn!)}.`, href: '/ems/documents' });
  // Only the latest training and the latest drill of each title count: an old session whose next date passed is not overdue if it was repeated.
  const latest = new Map<string, typeof readiness[number]>();
  for (const r of readiness) { const k = `${r.kind}:${r.title.toLowerCase()}`; const c = latest.get(k); if (!c || r.heldOn > c.heldOn) latest.set(k, r); }
  for (const r of latest.values()) if (dueState(r.nextDueOn, today, 0) === 'overdue') out.push({ key: `rdy:${r.id}:${r.nextDueOn}`, tone: 'warn', title: `${r.kind === 'drill' ? 'Drill' : 'Training'} due: ${r.title}`, detail: `It was due on ${fmt(r.nextDueOn!)}.`, href: '/ems/readiness' });
  for (const r of risks) if (dueState(r.reviewOn, today, 0) === 'overdue') out.push({ key: `risk:${r.id}:${r.reviewOn}`, tone: 'warn', title: `Review the ${r.kind}: ${r.title}`, detail: `It was due for review on ${fmt(r.reviewOn!)}.`, href: '/ems/risks' });
  for (const a of actions) out.push({ key: `act:${a.id}:${a.dueOn}`, tone: 'danger', title: `Corrective action is overdue: ${a.description.slice(0, 80)}`, detail: `It was due on ${fmt(a.dueOn)}${a.owner ? `, owner ${a.owner}` : ''}.`, href: '/ems' });
  for (const f of findings) out.push({ key: `fnd:${f.id}:${f.dueOn}`, tone: 'danger', title: `Audit finding is overdue: ${f.description.slice(0, 80)}`, detail: `It was due on ${fmt(f.dueOn!)}.`, href: '/ems' });
  for (const m of meters) if (isQuiet(m.lastSeenAt, m.createdAt, now)) out.push({ key: `quiet:${m.id}:${(m.lastSeenAt ?? m.createdAt).toISOString().slice(0, 10)}`, tone: 'warn', title: `Meter ${m.code} has gone quiet`, detail: m.lastSeenAt ? `Last heard from on ${fmt(m.lastSeenAt.toISOString().slice(0, 10))}. Check the power, the connection or the key.` : 'It has never sent a reading. Check the device and the key.', href: '/environment/data' });
  for (const h of handovers) out.push({ key: `hov:${h.id}`, tone: 'warn', title: `${h.receiverName} has not confirmed a handover`, detail: `${Math.round(h.declaredKg)} kg on ${fmt(h.handedOn)} is still waiting. Ask them to confirm it.`, href: '/environment/handovers' });
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'danger' ? -1 : 1));
}

/**
 * The daily job: send each organisation a notification for every item it has not been told about yet.
 * Returns how many were sent. Running it twice in a day sends nothing the second time.
 */
export async function runEnvAlerts(today = todayStr(), now = new Date()) {
  const orgs = await db.select({ id: t.organizations.id }).from(t.organizations).where(and(eq(t.organizations.status, 'active'), inArray(t.organizations.type, ['business', 'operator', 'recycler'])));
  let sent = 0;
  for (const o of orgs) {
    for (const item of await attentionItems(o.id, today, now)) {
      const [fresh] = await db.insert(t.envAlertLog).values({ orgId: o.id, alertKey: item.key }).onConflictDoNothing().returning({ id: t.envAlertLog.id });
      if (!fresh) continue;
      await notify({ orgId: o.id, title: item.title, body: item.detail, href: item.href, kind: 'environment' });
      sent++;
    }
  }
  return sent;
}

// ------------------------------------------------------------------ email digest

/** Most items one email lists. The rest are counted, and the dashboard has the full list. */
export const DIGEST_MAX_ITEMS = 20;

/**
 * One email for one person: what needs action now, then what is coming up, each with its link and nothing the person was already emailed about.
 * Plain text, so it reads the same in every mail app and on a phone.
 */
export function digestEmail(p: { org: string; name: string; items: Attention[]; baseUrl: string }): Pick<Email, 'subject' | 'text'> {
  const n = p.items.length;
  const shown = p.items.slice(0, DIGEST_MAX_ITEMS);
  const line = (i: Attention) => `- ${i.title}\n  ${i.detail}\n  ${p.baseUrl}${i.href}`;
  const now = shown.filter((i) => i.tone === 'danger'), soon = shown.filter((i) => i.tone !== 'danger');
  const first = p.name.trim().split(/\s+/)[0] || 'there';
  const parts = [
    `Hello ${first},`,
    `${n === 1 ? 'One environmental item needs' : `${n} environmental items need`} attention at ${p.org}. You have not been emailed about ${n === 1 ? 'it' : 'them'} before.`,
    ...(now.length ? [`Needs action now\n${now.map(line).join('\n')}`] : []),
    ...(soon.length ? [`Coming up or worth a look\n${soon.map(line).join('\n')}`] : []),
    ...(n > shown.length ? [`And ${n - shown.length} more. The full list is on your environment page.`] : []),
    `Open EcoImpact: ${p.baseUrl}/environment`,
    `You get this because you manage environmental records for ${p.org}. To stop these emails, switch off "Email reminders" on your account page: ${p.baseUrl}/account`,
  ];
  return { subject: `${p.org}: ${n === 1 ? '1 environmental item needs' : `${n} environmental items need`} attention`, text: parts.join('\n\n') };
}

export type EmailSender = (m: Email) => Promise<EmailResult>;
export type DigestResult = { items: number; recipients: number; delivered: number; failed: number };

/**
 * Emails one organisation the items it has not been emailed about yet, to each active person who manages its environmental records
 * and has not switched the emails off. An item is marked as emailed only once at least one message was accepted (sent, or recorded
 * when no mail server is connected), so if every send fails the items go out in the next day's digest. With nobody to send to, nothing
 * is marked, so a person who joins or switches the emails on later still hears about what is still outstanding.
 */
export async function emailOrgAlerts(orgId: string, today = todayStr(), now = new Date(), send: EmailSender = sendEmail): Promise<DigestResult> {
  const none: DigestResult = { items: 0, recipients: 0, delivered: 0, failed: 0 };
  const items = await attentionItems(orgId, today, now);
  if (!items.length) return none;
  const logged = await db.select({ key: t.envAlertLog.alertKey }).from(t.envAlertLog).where(and(eq(t.envAlertLog.orgId, orgId), isNull(t.envAlertLog.emailedAt), inArray(t.envAlertLog.alertKey, items.map((i) => i.key))));
  const waiting = new Set(logged.map((l) => l.key));
  const pending = items.filter((i) => waiting.has(i.key));
  if (!pending.length) return none;
  const [org] = await db.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const people = (await db.select({ name: t.users.name, email: t.users.email, role: t.users.role }).from(t.users)
    .where(and(eq(t.users.orgId, orgId), eq(t.users.status, 'active'), eq(t.users.envAlertEmails, true)))).filter((u) => can(u.role, 'env:write'));
  if (!people.length) return { ...none, items: pending.length };
  let delivered = 0, failed = 0;
  for (const person of people) {
    const mail = digestEmail({ org: org?.name ?? 'your organisation', name: person.name, items: pending, baseUrl: appUrl() });
    const r = await send({ orgId, to: person.email, ...mail });
    if (r.status === 'failed') failed++; else delivered++;
  }
  if (delivered > 0) await db.update(t.envAlertLog).set({ emailedAt: now }).where(and(eq(t.envAlertLog.orgId, orgId), isNull(t.envAlertLog.emailedAt), inArray(t.envAlertLog.alertKey, pending.map((i) => i.key))));
  return { items: pending.length, recipients: people.length, delivered, failed };
}

/** The daily email step. Run it after `runEnvAlerts`, which is what records each item as announced. */
export async function runEnvAlertEmails(today = todayStr(), now = new Date(), send: EmailSender = sendEmail): Promise<DigestResult & { orgs: number }> {
  const orgs = await db.select({ id: t.organizations.id }).from(t.organizations).where(and(eq(t.organizations.status, 'active'), inArray(t.organizations.type, ['business', 'operator', 'recycler'])));
  const total = { items: 0, recipients: 0, delivered: 0, failed: 0, orgs: 0 };
  for (const o of orgs) {
    const r = await emailOrgAlerts(o.id, today, now, send);
    if (r.delivered + r.failed > 0) total.orgs++;
    total.items += r.items; total.recipients += r.recipients; total.delivered += r.delivered; total.failed += r.failed;
  }
  return total;
}

/** Whether this person is emailed the digest. On unless they switched it off. */
export async function emailPreference(userId: string): Promise<boolean> {
  const [u] = await db.select({ on: t.users.envAlertEmails }).from(t.users).where(eq(t.users.id, userId));
  return u?.on ?? true;
}

/** A person turns their own digest on or off. It never affects what others in the organisation receive, or the in-app list. */
export async function setEmailPreference(user: SessionUser, on: boolean) {
  ensure(user, 'env:write');
  await db.update(t.users).set({ envAlertEmails: on }).where(eq(t.users.id, user.id));
  await audit({ orgId: user.orgId, userId: user.id, action: on ? 'env.alert_emails_on' : 'env.alert_emails_off', entity: 'user', entityId: user.id });
}
