import 'server-only';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { assertOrgAccess } from './access';
import { dateStr, todayStr } from './base';
import { dueState } from '@/domain/environment';

/**
 * The record keeping an environmental management system is audited on, beyond the aspects and audits in ems.ts:
 * the legal and other requirements the organisation must meet (with their dates), its risks and opportunities, its documented
 * information, training and emergency drills, and the corrective actions that follow a finding. The platform holds the records and
 * reminds people of the dates. It does not decide what the law requires; the organisation, or its consultant, enters that.
 */
const opt = (n: number) => z.string().trim().max(n).optional();
const must = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max);

// ------------------------------------------------------------------ legal and other requirements

export const OBLIGATION_KINDS = { law: 'Law or regulation', permit: 'Permit or licence', customer: 'Customer or certification requirement', commitment: 'Voluntary commitment', other: 'Other' } as const;
export const obligationInput = z.object({
  kind: z.enum(Object.keys(OBLIGATION_KINDS) as [keyof typeof OBLIGATION_KINDS, ...(keyof typeof OBLIGATION_KINDS)[]]),
  title: must(3, 160, 'Name the requirement or permit.'),
  authority: opt(120), reference: opt(80), requirement: opt(500), appliesTo: opt(160), owner: opt(80),
  issuedOn: dateStr('Choose a date.').optional(), expiresOn: dateStr('Choose a date.').optional(),
  reviewEveryMonths: z.coerce.number().int().min(1, 'Use 1 to 60.').max(60, 'Use 1 to 60.').optional(),
});

export async function createObligation(user: SessionUser, orgId: string, raw: z.input<typeof obligationInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = obligationInput.parse(raw);
  if (i.issuedOn && i.expiresOn && i.expiresOn < i.issuedOn) throw new UserError('It expires before it was issued.');
  const [r] = await db.insert(t.emsObligations).values({ orgId, ...i, authority: i.authority ?? null, reference: i.reference ?? null, requirement: i.requirement ?? null, appliesTo: i.appliesTo ?? null, owner: i.owner ?? null, issuedOn: i.issuedOn ?? null, expiresOn: i.expiresOn ?? null, reviewEveryMonths: i.reviewEveryMonths ?? null, lastReviewedOn: todayStr(), createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.obligation_added', entity: 'ems_obligation', entityId: r.id, detail: { kind: i.kind, title: i.title, expiresOn: i.expiresOn ?? null } });
  return r;
}

/** After renewing a permit: the new expiry date. The reminder for the old date is replaced, because the alert key includes the date. */
export const renewInput = z.object({ id: z.string().uuid(), expiresOn: dateStr('Choose the new expiry date.'), reference: opt(80) });
export async function renewObligation(user: SessionUser, orgId: string, raw: z.input<typeof renewInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = renewInput.parse(raw);
  const [r] = await db.update(t.emsObligations).set({ expiresOn: i.expiresOn, issuedOn: todayStr(), lastReviewedOn: todayStr(), ...(i.reference ? { reference: i.reference } : {}) }).where(and(eq(t.emsObligations.id, i.id), eq(t.emsObligations.orgId, orgId))).returning();
  if (!r) throw new UserError('Requirement not found.');
  await audit({ orgId, userId: user.id, action: 'ems.obligation_renewed', entity: 'ems_obligation', entityId: r.id, detail: { title: r.title, expiresOn: i.expiresOn } });
}
export async function reviewObligation(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const [r] = await db.update(t.emsObligations).set({ lastReviewedOn: todayStr() }).where(and(eq(t.emsObligations.id, id), eq(t.emsObligations.orgId, orgId))).returning();
  if (!r) throw new UserError('Requirement not found.');
  await audit({ orgId, userId: user.id, action: 'ems.obligation_reviewed', entity: 'ems_obligation', entityId: id, detail: { title: r.title } });
}
export async function retireObligation(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const [r] = await db.update(t.emsObligations).set({ status: 'retired' }).where(and(eq(t.emsObligations.id, id), eq(t.emsObligations.orgId, orgId))).returning();
  if (!r) throw new UserError('Requirement not found.');
  await audit({ orgId, userId: user.id, action: 'ems.obligation_retired', entity: 'ems_obligation', entityId: id, detail: { title: r.title } });
}

/** A requirement is due for review when the last review is older than its review period. */
export function reviewDueOn(o: { reviewEveryMonths: number | null; lastReviewedOn: string | null }): string | null {
  if (!o.reviewEveryMonths || !o.lastReviewedOn) return null;
  const y = +o.lastReviewedOn.slice(0, 4), m = +o.lastReviewedOn.slice(5, 7) - 1 + o.reviewEveryMonths, d = +o.lastReviewedOn.slice(8, 10);
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
}

// ------------------------------------------------------------------ risks and opportunities

export const RISK_KINDS = { risk: 'Risk', opportunity: 'Opportunity' } as const;
export const RISK_STATUS = { open: 'Open', treated: 'Being treated', accepted: 'Accepted', closed: 'Closed' } as const;
export const riskScore = (likelihood: number, impact: number) => likelihood * impact;
export const HIGH_RISK_FROM = 12;
export const riskInput = z.object({
  kind: z.enum(['risk', 'opportunity']),
  title: must(3, 140, 'Name it in a few words.'), description: opt(400),
  likelihood: z.coerce.number().int().min(1, 'Choose 1 to 5.').max(5, 'Choose 1 to 5.'),
  impact: z.coerce.number().int().min(1, 'Choose 1 to 5.').max(5, 'Choose 1 to 5.'),
  action: opt(400), owner: opt(80), reviewOn: dateStr('Choose a date.').optional(),
});
export async function createRisk(user: SessionUser, orgId: string, raw: z.input<typeof riskInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = riskInput.parse(raw);
  const [r] = await db.insert(t.emsRisks).values({ orgId, ...i, description: i.description ?? null, action: i.action ?? null, owner: i.owner ?? null, reviewOn: i.reviewOn ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.risk_added', entity: 'ems_risk', entityId: r.id, detail: { kind: i.kind, title: i.title, score: riskScore(i.likelihood, i.impact) } });
  return r;
}
export const riskStatusInput = z.object({ id: z.string().uuid(), status: z.enum(['open', 'treated', 'accepted', 'closed']), reviewOn: dateStr('Choose a date.').optional() });
export async function setRiskStatus(user: SessionUser, orgId: string, raw: z.input<typeof riskStatusInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = riskStatusInput.parse(raw);
  const [r] = await db.update(t.emsRisks).set({ status: i.status, ...(i.reviewOn ? { reviewOn: i.reviewOn } : {}) }).where(and(eq(t.emsRisks.id, i.id), eq(t.emsRisks.orgId, orgId))).returning();
  if (!r) throw new UserError('Not found.');
  await audit({ orgId, userId: user.id, action: 'ems.risk_status', entity: 'ems_risk', entityId: r.id, detail: { status: i.status } });
}
export async function deleteRisk(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const r = await db.delete(t.emsRisks).where(and(eq(t.emsRisks.id, id), eq(t.emsRisks.orgId, orgId))).returning({ title: t.emsRisks.title });
  if (!r.length) throw new UserError('Not found.');
  await db.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'risk'), eq(t.evidenceFiles.entityId, id), eq(t.evidenceFiles.orgId, orgId)));
  await audit({ orgId, userId: user.id, action: 'ems.risk_removed', entity: 'ems_risk', entityId: id, detail: { title: r[0].title } });
}

// ------------------------------------------------------------------ documented information

export const DOCUMENT_KINDS = { policy: 'Environmental policy', procedure: 'Procedure or work instruction', plan: 'Plan (for example emergency response)', record: 'Record or register', other: 'Other' } as const;
export const documentInput = z.object({
  title: must(3, 140, 'Name the document.'),
  kind: z.enum(Object.keys(DOCUMENT_KINDS) as [keyof typeof DOCUMENT_KINDS, ...(keyof typeof DOCUMENT_KINDS)[]]),
  version: z.string().trim().min(1, 'Enter the version.').max(20).default('1.0'),
  owner: opt(80), approvedOn: dateStr('Choose a date.').optional(), reviewDueOn: dateStr('Choose a date.').optional(), note: opt(300),
});
export async function createDocument(user: SessionUser, orgId: string, raw: z.input<typeof documentInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = documentInput.parse(raw);
  const [r] = await db.insert(t.emsDocuments).values({ orgId, ...i, owner: i.owner ?? null, approvedOn: i.approvedOn ?? null, reviewDueOn: i.reviewDueOn ?? null, note: i.note ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.document_added', entity: 'ems_document', entityId: r.id, detail: { title: i.title, kind: i.kind, version: i.version } });
  return r;
}
export const newVersionInput = z.object({ id: z.string().uuid(), version: z.string().trim().min(1, 'Enter the new version.').max(20), approvedOn: dateStr('Choose a date.'), reviewDueOn: dateStr('Choose a date.').optional() });
export async function newDocumentVersion(user: SessionUser, orgId: string, raw: z.input<typeof newVersionInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = newVersionInput.parse(raw);
  const [old] = await db.select().from(t.emsDocuments).where(and(eq(t.emsDocuments.id, i.id), eq(t.emsDocuments.orgId, orgId)));
  if (!old) throw new UserError('Document not found.');
  await db.update(t.emsDocuments).set({ version: i.version, approvedOn: i.approvedOn, reviewDueOn: i.reviewDueOn ?? null }).where(eq(t.emsDocuments.id, i.id));
  await audit({ orgId, userId: user.id, action: 'ems.document_version', entity: 'ems_document', entityId: i.id, detail: { title: old.title, from: old.version, to: i.version } });
}
export async function deleteDocument(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const r = await db.delete(t.emsDocuments).where(and(eq(t.emsDocuments.id, id), eq(t.emsDocuments.orgId, orgId))).returning({ title: t.emsDocuments.title });
  if (!r.length) throw new UserError('Document not found.');
  await db.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'document'), eq(t.evidenceFiles.entityId, id), eq(t.evidenceFiles.orgId, orgId)));
  await audit({ orgId, userId: user.id, action: 'ems.document_removed', entity: 'ems_document', entityId: id, detail: { title: r[0].title } });
}

// ------------------------------------------------------------------ training and emergency drills

export const READINESS_KINDS = { training: 'Training or awareness session', drill: 'Emergency drill' } as const;
export const readinessInput = z.object({
  kind: z.enum(['training', 'drill']),
  title: must(3, 140, 'Say what it was about.'),
  heldOn: dateStr('Choose the date.'), nextDueOn: dateStr('Choose a date.').optional(),
  participants: opt(400), headcount: z.coerce.number().int().min(0).max(100000).optional(), trainer: opt(100), outcome: opt(500),
});
export async function createReadiness(user: SessionUser, orgId: string, raw: z.input<typeof readinessInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = readinessInput.parse(raw);
  if (i.heldOn > todayStr()) throw new UserError('That day is in the future. Record it once it has been held.');
  if (i.nextDueOn && i.nextDueOn <= i.heldOn) throw new UserError('The next one must be after this one.');
  const [r] = await db.insert(t.emsReadiness).values({ orgId, ...i, nextDueOn: i.nextDueOn ?? null, participants: i.participants ?? null, headcount: i.headcount ?? null, trainer: i.trainer ?? null, outcome: i.outcome ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.readiness_added', entity: 'ems_readiness', entityId: r.id, detail: { kind: i.kind, title: i.title, heldOn: i.heldOn } });
  return r;
}
export async function deleteReadiness(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const r = await db.delete(t.emsReadiness).where(and(eq(t.emsReadiness.id, id), eq(t.emsReadiness.orgId, orgId))).returning({ title: t.emsReadiness.title });
  if (!r.length) throw new UserError('Not found.');
  await db.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'readiness'), eq(t.evidenceFiles.entityId, id), eq(t.evidenceFiles.orgId, orgId)));
  await audit({ orgId, userId: user.id, action: 'ems.readiness_removed', entity: 'ems_readiness', entityId: id, detail: { title: r[0].title } });
}

// ------------------------------------------------------------------ corrective actions

export const ACTION_STATUS = { open: 'Open', in_progress: 'In progress', done: 'Done, to be checked', verified: 'Checked and effective' } as const;
export const actionInput = z.object({
  findingId: z.string().uuid().optional(),
  description: must(5, 400, 'Say what will be done.'), rootCause: opt(400), owner: opt(80), dueOn: dateStr('Choose a date.'),
});
export async function createAction(user: SessionUser, orgId: string, raw: z.input<typeof actionInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = actionInput.parse(raw);
  if (i.findingId) {
    const [f] = await db.select({ id: t.emsFindings.id, status: t.emsFindings.status }).from(t.emsFindings).where(and(eq(t.emsFindings.id, i.findingId), eq(t.emsFindings.orgId, orgId)));
    if (!f) throw new UserError('Finding not found.');
    if (f.status !== 'open') throw new UserError('That finding is already closed.');
  }
  const [r] = await db.insert(t.emsActions).values({ orgId, findingId: i.findingId ?? null, source: i.findingId ? 'finding' : 'other', description: i.description, rootCause: i.rootCause ?? null, owner: i.owner ?? null, dueOn: i.dueOn, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.action_added', entity: 'ems_action', entityId: r.id, detail: { findingId: i.findingId ?? null, dueOn: i.dueOn } });
  return r;
}
export const actionStatusInput = z.object({ id: z.string().uuid(), status: z.enum(['open', 'in_progress', 'done', 'verified']), effectiveness: opt(400) });
export async function setActionStatus(user: SessionUser, orgId: string, raw: z.input<typeof actionStatusInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = actionStatusInput.parse(raw);
  const [a] = await db.select().from(t.emsActions).where(and(eq(t.emsActions.id, i.id), eq(t.emsActions.orgId, orgId)));
  if (!a) throw new UserError('Action not found.');
  if (i.status === 'verified') {
    if (a.status !== 'done') throw new UserError('Mark the action as done first, then check that it worked.');
    if ((i.effectiveness?.length ?? 0) < 5) throw new UserError('Say how you checked that it worked.');
  }
  await db.update(t.emsActions).set({ status: i.status, doneOn: i.status === 'done' || i.status === 'verified' ? a.doneOn ?? todayStr() : null, ...(i.effectiveness ? { effectiveness: i.effectiveness } : {}) }).where(eq(t.emsActions.id, a.id));
  await audit({ orgId, userId: user.id, action: 'ems.action_status', entity: 'ems_action', entityId: a.id, detail: { from: a.status, to: i.status } });
}
export async function deleteAction(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const r = await db.delete(t.emsActions).where(and(eq(t.emsActions.id, id), eq(t.emsActions.orgId, orgId))).returning({ id: t.emsActions.id });
  if (!r.length) throw new UserError('Action not found.');
  await audit({ orgId, userId: user.id, action: 'ems.action_removed', entity: 'ems_action', entityId: id, detail: {} });
}

/** What must be true before a finding can be closed: a nonconformity needs at least one corrective action, and every action has to be finished. */
export function canCloseFinding(kind: string, actions: { status: string }[]): string | null {
  const nc = kind === 'major_nc' || kind === 'minor_nc';
  if (nc && actions.length === 0) return 'A nonconformity needs at least one corrective action before it can be closed. Add what will be done to correct it and stop it happening again.';
  const open = actions.filter((a) => a.status === 'open' || a.status === 'in_progress').length;
  if (open) return `${open} corrective action${open === 1 ? ' is' : 's are'} not finished yet. Finish or remove ${open === 1 ? 'it' : 'them'} first.`;
  if (nc && actions.some((a) => a.status === 'done')) return 'An action is done but nobody has checked that it worked. Check it, and write down how, before closing.';
  return null;
}

// ------------------------------------------------------------------ reading

export async function registers(user: SessionUser, orgId: string) {
  ensure(user, 'env:read'); await assertOrgAccess(user, orgId);
  const today = todayStr();
  const [obligations, risks, documents, readiness, actions, findings] = await Promise.all([
    db.select().from(t.emsObligations).where(and(eq(t.emsObligations.orgId, orgId))).orderBy(sql`${t.emsObligations.expiresOn} asc nulls last`, asc(t.emsObligations.title)),
    db.select().from(t.emsRisks).where(eq(t.emsRisks.orgId, orgId)).orderBy(desc(sql`${t.emsRisks.likelihood} * ${t.emsRisks.impact}`), asc(t.emsRisks.title)),
    db.select().from(t.emsDocuments).where(eq(t.emsDocuments.orgId, orgId)).orderBy(asc(t.emsDocuments.kind), asc(t.emsDocuments.title)),
    db.select().from(t.emsReadiness).where(eq(t.emsReadiness.orgId, orgId)).orderBy(desc(t.emsReadiness.heldOn)),
    db.select({ a: t.emsActions, finding: t.emsFindings.description }).from(t.emsActions).leftJoin(t.emsFindings, eq(t.emsFindings.id, t.emsActions.findingId)).where(eq(t.emsActions.orgId, orgId)).orderBy(asc(t.emsActions.dueOn)),
    db.select({ id: t.emsFindings.id, description: t.emsFindings.description, kind: t.emsFindings.kind, status: t.emsFindings.status }).from(t.emsFindings).where(eq(t.emsFindings.orgId, orgId)),
  ]);
  const ids = [...obligations.map((o) => o.id), ...risks.map((r) => r.id), ...documents.map((d) => d.id), ...readiness.map((r) => r.id)];
  const files = ids.length ? await db.select({ entityId: t.evidenceFiles.entityId, n: sql<number>`count(*)::int` }).from(t.evidenceFiles).where(and(eq(t.evidenceFiles.orgId, orgId), inArray(t.evidenceFiles.entityId, ids))).groupBy(t.evidenceFiles.entityId) : [];
  const nFiles = new Map(files.map((f) => [f.entityId, f.n]));
  const fl = (id: string) => nFiles.get(id) ?? 0;
  return {
    today,
    obligations: obligations.map((o) => ({ ...o, expiry: o.status === 'active' ? dueState(o.expiresOn, today) : 'none' as const, reviewDue: reviewDueOn(o), reviewState: o.status === 'active' ? dueState(reviewDueOn(o), today) : 'none' as const, files: fl(o.id) })),
    risks: risks.map((r) => ({ ...r, score: riskScore(r.likelihood, r.impact), high: riskScore(r.likelihood, r.impact) >= HIGH_RISK_FROM, reviewState: r.status === 'open' || r.status === 'treated' ? dueState(r.reviewOn, today, 0) : 'none' as const, files: fl(r.id) })),
    documents: documents.map((d) => ({ ...d, review: dueState(d.reviewDueOn, today), files: fl(d.id) })),
    // A session whose next date has passed only counts as overdue if it was not repeated since.
    readiness: readiness.map((r) => ({ ...r, next: readiness.some((x) => x.kind === r.kind && x.title.toLowerCase() === r.title.toLowerCase() && x.heldOn > r.heldOn) ? 'none' as const : dueState(r.nextDueOn, today), files: fl(r.id) })),
    actions: actions.map(({ a, finding }) => ({ ...a, finding, overdue: (a.status === 'open' || a.status === 'in_progress') && a.dueOn < today })),
    openFindings: findings.filter((f) => f.status === 'open'),
    lastDrill: readiness.find((r) => r.kind === 'drill')?.heldOn ?? null, lastTraining: readiness.find((r) => r.kind === 'training')?.heldOn ?? null,
  };
}

