import 'server-only';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { assertOrgAccess } from './access';
import { dateStr, todayStr } from './base';

/**
 * Waste a business hands over to a collector, recycler or disposal site. The business declares what it handed over. If the receiver
 * is on the platform it confirms the weight (and may link the manifest and processing batch the load went into), and from then on the
 * figure in the business's own records is the receiver's weighed figure, not the business's estimate.
 * Each handover is also one waste entry in the environmental records, so the carbon and diversion figures use the same numbers.
 */
export const HANDOVER_STREAMS = {
  waste_general: 'General waste to disposal', waste_recycled: 'Recyclables', waste_organic: 'Organic waste', waste_hazardous: 'Hazardous waste',
} as const;
export type HandoverStream = keyof typeof HANDOVER_STREAMS;

export const handoverInput = z.object({
  siteId: z.string().uuid('Choose the site.'),
  handedOn: dateStr('Choose the day it was handed over.'),
  metric: z.enum(Object.keys(HANDOVER_STREAMS) as [HandoverStream, ...HandoverStream[]], { message: 'Choose the kind of waste.' }),
  declaredKg: z.coerce.number({ message: 'Enter the weight in kg.' }).gt(0, 'Enter a weight above zero.').max(1e7),
  receiverOrgId: z.string().uuid().optional(),
  receiverName: z.string().trim().max(120).optional(),
  reference: z.string().trim().max(60).optional(),
  note: z.string().trim().max(300).optional(),
});

export async function createHandover(user: SessionUser, orgId: string, raw: z.input<typeof handoverInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = handoverInput.parse(raw);
  if (i.handedOn > todayStr()) throw new UserError('That day is in the future. Record the handover once it has happened.');
  const [site] = await db.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.id, i.siteId), eq(t.envSites.orgId, orgId), eq(t.envSites.active, true)));
  if (!site) throw new UserError('Site not found.');
  let receiverName = i.receiverName ?? '';
  if (i.receiverOrgId) {
    if (i.receiverOrgId === orgId) throw new UserError('Choose a different organisation as the receiver.');
    const [r] = await db.select({ name: t.organizations.name, type: t.organizations.type }).from(t.organizations).where(and(eq(t.organizations.id, i.receiverOrgId), eq(t.organizations.status, 'active')));
    if (!r || (r.type !== 'operator' && r.type !== 'recycler')) throw new UserError('That receiver was not found. Choose a collector or recycler from the list, or type the name.');
    receiverName = r.name;
  }
  if (receiverName.length < 2) throw new UserError('Say who received the waste.');
  const source = user.orgId !== orgId ? 'consultant' : 'manual';
  return db.transaction(async (tx) => {
    // The days must not be counted twice: a handover may share a day with other handovers but not with a monthly waste figure.
    const [clash] = await tx.select({ s: t.envEntries.periodStart }).from(t.envEntries).where(and(eq(t.envEntries.orgId, orgId), eq(t.envEntries.siteId, i.siteId), eq(t.envEntries.metric, i.metric), sql`${t.envEntries.meterId} is null`, sql`${t.envEntries.handoverId} is null`, lte(t.envEntries.periodStart, i.handedOn), gte(t.envEntries.periodEnd, i.handedOn))).limit(1);
    if (clash) throw new UserError('A waste amount already entered for this site covers that day. Delete it, or leave this handover out, so the waste is not counted twice.');
    const [h] = await tx.insert(t.wasteHandovers).values({ orgId, siteId: i.siteId, handedOn: i.handedOn, metric: i.metric, declaredKg: i.declaredKg, receiverOrgId: i.receiverOrgId ?? null, receiverName, reference: i.reference ?? null, note: i.note ?? null, enteredBy: user.id }).returning();
    // Until the receiver weighs it the figure is the business's own, so it is recorded as an estimate.
    await tx.insert(t.envEntries).values({ orgId, siteId: i.siteId, metric: i.metric, periodStart: i.handedOn, periodEnd: i.handedOn, quantity: i.declaredKg, source, quality: 'estimated', handoverId: h.id, note: `Handover to ${receiverName}${i.reference ? `, ref ${i.reference}` : ''}`, enteredBy: user.id });
    await audit({ orgId, userId: user.id, action: 'handover.declared', entity: 'waste_handover', entityId: h.id, detail: { metric: i.metric, kg: i.declaredKg, receiver: receiverName, onPlatform: !!i.receiverOrgId } }, tx);
    if (i.receiverOrgId) await notify({ orgId: i.receiverOrgId, title: `A handover of ${Math.round(i.declaredKg)} kg is waiting for you to confirm`, body: 'Confirm the weight you received so both records agree.', href: '/handovers', kind: 'handover' }, tx);
    return h;
  });
}

export async function deleteHandover(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  await db.transaction(async (tx) => {
    const [h] = await tx.select().from(t.wasteHandovers).where(and(eq(t.wasteHandovers.id, id), eq(t.wasteHandovers.orgId, orgId))).for('update');
    if (!h) throw new UserError('Handover not found.');
    if (h.status === 'confirmed') throw new UserError('The receiver has confirmed this handover, so it can no longer be deleted. Ask them to dispute it if it was recorded in error.');
    await tx.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'handover'), eq(t.evidenceFiles.entityId, id), eq(t.evidenceFiles.orgId, orgId)));
    await tx.delete(t.wasteHandovers).where(eq(t.wasteHandovers.id, id)); // its waste entry goes with it
    await audit({ orgId, userId: user.id, action: 'handover.deleted', entity: 'waste_handover', entityId: id, detail: { kg: h.declaredKg, status: h.status } }, tx);
  });
}

/** The business's handovers, newest first, with what the receiver has made of each. */
export async function listHandovers(user: SessionUser, orgId: string, opts: { from?: string; to?: string } = {}) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  return loadHandovers(orgId, opts);
}

/** The same without a person, for reports. */
export async function loadHandovers(orgId: string, opts: { from?: string; to?: string } = {}) {
  const rows = await db.select({ h: t.wasteHandovers, site: t.envSites.name, manifest: t.manifests.code, manifestStatus: t.manifests.status, batch: t.processingBatches.code, batchStatus: t.processingBatches.status, batchIn: t.processingBatches.receivedKg, batchOut: t.processingBatches.outputKg, batchCo2: t.processingBatches.co2eAvoidedKg })
    .from(t.wasteHandovers).innerJoin(t.envSites, eq(t.envSites.id, t.wasteHandovers.siteId)).leftJoin(t.manifests, eq(t.manifests.id, t.wasteHandovers.manifestId)).leftJoin(t.processingBatches, eq(t.processingBatches.id, t.wasteHandovers.batchId))
    .where(and(eq(t.wasteHandovers.orgId, orgId), opts.from ? gte(t.wasteHandovers.handedOn, opts.from) : undefined, opts.to ? lte(t.wasteHandovers.handedOn, opts.to) : undefined))
    .orderBy(desc(t.wasteHandovers.handedOn), desc(t.wasteHandovers.createdAt)).limit(300);
  const ids = rows.map((r) => r.h.id);
  const files = ids.length ? await db.select({ entityId: t.evidenceFiles.entityId, n: sql<number>`count(*)::int` }).from(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'handover'), inArray(t.evidenceFiles.entityId, ids))).groupBy(t.evidenceFiles.entityId) : [];
  const nFiles = new Map(files.map((f) => [f.entityId, f.n]));
  return rows.map((r) => {
    const kg = r.h.confirmedKg ?? r.h.declaredKg;
    const verified = r.batchStatus === 'verified' && (r.batchIn ?? 0) > 0;
    return { ...r.h, site: r.site, kg, manifest: r.manifest, batch: r.batch, batchVerified: verified, recoveredKg: verified ? Math.round(kg * ((r.batchOut ?? 0) / r.batchIn!) * 10) / 10 : null, co2eAvoidedKg: verified ? Math.round(kg * ((r.batchCo2 ?? 0) / r.batchIn!) * 10) / 10 : null, files: nFiles.get(r.h.id) ?? 0 };
  });
}

/** How far the waste a business hands over can be followed: what share was weighed by the receiver, and what share ended in a verified batch. */
export function traceSummary(rows: { kg: number; status: string; batchVerified: boolean; recoveredKg: number | null }[]) {
  const live = rows.filter((r) => r.status !== 'disputed');
  const total = live.reduce((a, r) => a + r.kg, 0);
  const confirmed = live.filter((r) => r.status === 'confirmed').reduce((a, r) => a + r.kg, 0);
  const traced = live.filter((r) => r.batchVerified).reduce((a, r) => a + r.kg, 0);
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 1000) / 10 : null);
  return { count: live.length, totalKg: Math.round(total * 10) / 10, confirmedPct: pct(confirmed), tracedPct: pct(traced), recoveredKg: Math.round(live.reduce((a, r) => a + (r.recoveredKg ?? 0), 0) * 10) / 10 };
}

/** Collectors and recyclers on the platform that a business can name as the receiver. */
export async function receiverOptions(user: SessionUser, orgId: string) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  return db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type }).from(t.organizations).where(and(inArray(t.organizations.type, ['operator', 'recycler']), eq(t.organizations.status, 'active'))).orderBy(t.organizations.name).limit(200);
}

// ------------------------------------------------------------------ the receiver's side

/** Handovers addressed to the receiver's organisation. The receiver sees only what it needs to confirm a load, nothing else of the business's records. */
export async function receiverQueue(user: SessionUser) {
  ensure(user, 'handovers:confirm');
  if (!user.orgId && user.role !== 'platform_admin') return { rows: [], manifests: [], batches: [] };
  const mine = user.role === 'platform_admin' ? undefined : eq(t.wasteHandovers.receiverOrgId, user.orgId!);
  const rows = await db.select({ h: t.wasteHandovers, business: t.organizations.name, site: t.envSites.name })
    .from(t.wasteHandovers).innerJoin(t.organizations, eq(t.organizations.id, t.wasteHandovers.orgId)).innerJoin(t.envSites, eq(t.envSites.id, t.wasteHandovers.siteId))
    .where(and(mine, sql`${t.wasteHandovers.receiverOrgId} is not null`)).orderBy(sql`(${t.wasteHandovers.status} = 'declared') desc`, desc(t.wasteHandovers.handedOn)).limit(200);
  // The platform admin has no organisation of its own, so it has no manifests or batches to link a load to.
  const own = user.orgId;
  const [manifests, batches] = !own ? [[], []] as const : await Promise.all([
    db.select({ id: t.manifests.id, code: t.manifests.code, status: t.manifests.status }).from(t.manifests).where(eq(t.manifests.orgId, own)).orderBy(desc(t.manifests.createdAt)).limit(100),
    db.select({ id: t.processingBatches.id, code: t.processingBatches.code, status: t.processingBatches.status, material: t.processingBatches.material }).from(t.processingBatches).where(eq(t.processingBatches.orgId, own)).orderBy(desc(t.processingBatches.createdAt)).limit(100),
  ]);
  return { rows: rows.map((r) => ({ ...r.h, business: r.business, site: r.site })), manifests, batches };
}

export const confirmInput = z.object({
  id: z.string().uuid(),
  confirmedKg: z.coerce.number({ message: 'Enter the weight you received.' }).min(0, 'The weight cannot be negative.').max(1e7),
  manifestId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
});

async function loadForReceiver(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], user: SessionUser, id: string) {
  const [h] = await tx.select().from(t.wasteHandovers).where(eq(t.wasteHandovers.id, id)).for('update');
  const notYours = new UserError('That handover was not found.');
  if (!h || !h.receiverOrgId) throw notYours;
  if (user.role !== 'platform_admin' && h.receiverOrgId !== user.orgId) throw notYours;
  if (h.status !== 'declared') throw new UserError(`This handover is already ${h.status}.`);
  return h;
}

export async function confirmHandover(user: SessionUser, raw: z.input<typeof confirmInput>) {
  ensure(user, 'handovers:confirm');
  const i = confirmInput.parse(raw);
  await db.transaction(async (tx) => {
    const h = await loadForReceiver(tx, user, i.id);
    if (i.manifestId) { const [m] = await tx.select({ id: t.manifests.id }).from(t.manifests).where(and(eq(t.manifests.id, i.manifestId), eq(t.manifests.orgId, h.receiverOrgId!))); if (!m) throw new UserError('Manifest not found in your organisation.'); }
    if (i.batchId) { const [b] = await tx.select({ id: t.processingBatches.id }).from(t.processingBatches).where(and(eq(t.processingBatches.id, i.batchId), eq(t.processingBatches.orgId, h.receiverOrgId!))); if (!b) throw new UserError('Processing batch not found in your organisation.'); }
    await tx.update(t.wasteHandovers).set({ status: 'confirmed', confirmedKg: i.confirmedKg, confirmedBy: user.id, confirmedAt: new Date(), manifestId: i.manifestId ?? null, batchId: i.batchId ?? null }).where(eq(t.wasteHandovers.id, h.id));
    // The record now carries the weighed figure, and it counts as measured.
    await tx.update(t.envEntries).set({ quantity: i.confirmedKg, quality: 'measured' }).where(eq(t.envEntries.handoverId, h.id));
    await audit({ orgId: h.orgId, userId: user.id, action: 'handover.confirmed', entity: 'waste_handover', entityId: h.id, detail: { declaredKg: h.declaredKg, confirmedKg: i.confirmedKg, receiverOrgId: h.receiverOrgId, manifestId: i.manifestId ?? null, batchId: i.batchId ?? null } }, tx);
    const diff = Math.abs(i.confirmedKg - h.declaredKg);
    await notify({ orgId: h.orgId, title: diff < 0.5 ? `${h.receiverName} confirmed your handover of ${Math.round(h.declaredKg)} kg` : `${h.receiverName} weighed your handover at ${Math.round(i.confirmedKg)} kg, not ${Math.round(h.declaredKg)} kg`, body: 'Your records now use the weighed figure.', href: '/environment/handovers', kind: 'handover' }, tx);
  });
}

export const disputeInput = z.object({ id: z.string().uuid(), reason: z.string().trim().min(5, 'Say why, so the business can put it right.').max(300) });

/** The receiver says the load never arrived or is not theirs. The waste entry is taken out of the business's records. */
export async function disputeHandover(user: SessionUser, raw: z.input<typeof disputeInput>) {
  ensure(user, 'handovers:confirm');
  const i = disputeInput.parse(raw);
  await db.transaction(async (tx) => {
    const h = await loadForReceiver(tx, user, i.id);
    await tx.update(t.wasteHandovers).set({ status: 'disputed', confirmedBy: user.id, confirmedAt: new Date(), note: `${h.note ? h.note + ' · ' : ''}Receiver: ${i.reason}` }).where(eq(t.wasteHandovers.id, h.id));
    await tx.delete(t.envEntries).where(eq(t.envEntries.handoverId, h.id));
    await audit({ orgId: h.orgId, userId: user.id, action: 'handover.disputed', entity: 'waste_handover', entityId: h.id, detail: { kg: h.declaredKg, reason: i.reason, receiverOrgId: h.receiverOrgId } }, tx);
    await notify({ orgId: h.orgId, title: `${h.receiverName} did not accept your handover of ${Math.round(h.declaredKg)} kg`, body: i.reason, href: '/environment/handovers', kind: 'handover' }, tx);
  });
}
