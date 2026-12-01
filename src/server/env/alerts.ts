import 'server-only';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { notify } from '../notify';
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
