import 'server-only';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { assertOrgAccess } from './access';
import { dateStr, todayStr } from './base';
import { canCloseFinding } from './register';

/**
 * The records an ISO 14001 environmental management system keeps: the aspects register, objectives, audits and management reviews,
 * and the findings that come out of them. This holds the records and keeps them in order. It does not certify anything.
 */
export const AUDIT_KINDS = { internal_audit: 'Internal audit', external_audit: 'External or certification audit', management_review: 'Management review' } as const;
export const FINDING_KINDS = { major_nc: 'Major nonconformity', minor_nc: 'Minor nonconformity', observation: 'Observation', opportunity: 'Opportunity for improvement' } as const;
export const OBJECTIVE_STATUS = { planned: 'Planned', in_progress: 'In progress', achieved: 'Achieved', missed: 'Missed' } as const;

/** A score of 12 or more out of 25 marks an aspect as significant. The line is a starting rule, shown on the page, and the organisation may use its own. */
export const SIGNIFICANT_FROM = 12;
export const aspectScore = (severity: number, likelihood: number) => severity * likelihood;

const opt = (n: number) => z.string().trim().max(n).optional();

export const aspectInput = z.object({
  activity: z.string().trim().min(3, 'Describe the activity.').max(120),
  aspect: z.string().trim().min(3, 'Describe the aspect.').max(120),
  impact: z.string().trim().min(3, 'Describe the impact on the environment.').max(200),
  severity: z.coerce.number().int().min(1, 'Choose 1 to 5.').max(5, 'Choose 1 to 5.'),
  likelihood: z.coerce.number().int().min(1, 'Choose 1 to 5.').max(5, 'Choose 1 to 5.'),
  controls: opt(400), owner: opt(80),
});
export async function createAspect(user: SessionUser, orgId: string, raw: z.input<typeof aspectInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = aspectInput.parse(raw);
  const [r] = await db.insert(t.emsAspects).values({ orgId, ...i, controls: i.controls ?? null, owner: i.owner ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.aspect_added', entity: 'ems_aspect', entityId: r.id, detail: { aspect: r.aspect, score: aspectScore(r.severity, r.likelihood) } });
  return r;
}
export async function deleteAspect(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const r = await db.delete(t.emsAspects).where(and(eq(t.emsAspects.id, id), eq(t.emsAspects.orgId, orgId))).returning({ id: t.emsAspects.id, aspect: t.emsAspects.aspect });
  if (!r.length) throw new UserError('Aspect not found.');
  await audit({ orgId, userId: user.id, action: 'ems.aspect_removed', entity: 'ems_aspect', entityId: id, detail: { aspect: r[0].aspect } });
}

export const objectiveInput = z.object({
  title: z.string().trim().min(3, 'Write the objective.').max(160),
  aspectId: z.string().uuid().optional(), targetId: z.string().uuid().optional(),
  owner: opt(80), dueOn: dateStr('Choose a date.').optional(), note: opt(400),
});
export async function createObjective(user: SessionUser, orgId: string, raw: z.input<typeof objectiveInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = objectiveInput.parse(raw);
  if (i.aspectId) { const [a] = await db.select({ id: t.emsAspects.id }).from(t.emsAspects).where(and(eq(t.emsAspects.id, i.aspectId), eq(t.emsAspects.orgId, orgId))); if (!a) throw new UserError('Aspect not found.'); }
  if (i.targetId) { const [g] = await db.select({ id: t.envTargets.id }).from(t.envTargets).where(and(eq(t.envTargets.id, i.targetId), eq(t.envTargets.orgId, orgId))); if (!g) throw new UserError('Target not found.'); }
  const [r] = await db.insert(t.emsObjectives).values({ orgId, title: i.title, aspectId: i.aspectId ?? null, targetId: i.targetId ?? null, owner: i.owner ?? null, dueOn: i.dueOn ?? null, note: i.note ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.objective_added', entity: 'ems_objective', entityId: r.id, detail: { title: r.title } });
  return r;
}
export const objectiveStatusInput = z.object({ id: z.string().uuid(), status: z.enum(['planned', 'in_progress', 'achieved', 'missed']) });
export async function setObjectiveStatus(user: SessionUser, orgId: string, raw: z.input<typeof objectiveStatusInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = objectiveStatusInput.parse(raw);
  const [r] = await db.update(t.emsObjectives).set({ status: i.status }).where(and(eq(t.emsObjectives.id, i.id), eq(t.emsObjectives.orgId, orgId))).returning();
  if (!r) throw new UserError('Objective not found.');
  await audit({ orgId, userId: user.id, action: 'ems.objective_status', entity: 'ems_objective', entityId: r.id, detail: { status: i.status } });
}

export const auditInput = z.object({
  kind: z.enum(['internal_audit', 'external_audit', 'management_review']),
  title: z.string().trim().min(3, 'Give it a title.').max(140),
  heldOn: dateStr('Choose the date.'), auditor: opt(100), scope: opt(300),
});
export async function createAudit(user: SessionUser, orgId: string, raw: z.input<typeof auditInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = auditInput.parse(raw);
  const [r] = await db.insert(t.emsAudits).values({ orgId, ...i, auditor: i.auditor ?? null, scope: i.scope ?? null, status: i.heldOn <= todayStr() ? 'planned' : 'planned', createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.audit_scheduled', entity: 'ems_audit', entityId: r.id, detail: { kind: i.kind, heldOn: i.heldOn } });
  return r;
}
export const completeAuditInput = z.object({ id: z.string().uuid(), summary: z.string().trim().min(5, 'Write a short summary of the outcome.').max(1500) });
export async function completeAudit(user: SessionUser, orgId: string, raw: z.input<typeof completeAuditInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = completeAuditInput.parse(raw);
  const [a] = await db.select().from(t.emsAudits).where(and(eq(t.emsAudits.id, i.id), eq(t.emsAudits.orgId, orgId)));
  if (!a) throw new UserError('Audit not found.');
  if (a.heldOn > todayStr()) throw new UserError('This is dated in the future. Complete it on or after the day.');
  await db.update(t.emsAudits).set({ status: 'done', summary: i.summary }).where(eq(t.emsAudits.id, a.id));
  await audit({ orgId, userId: user.id, action: 'ems.audit_completed', entity: 'ems_audit', entityId: a.id, detail: { kind: a.kind } });
}

export const findingInput = z.object({
  auditId: z.string().uuid(), kind: z.enum(['major_nc', 'minor_nc', 'observation', 'opportunity']),
  clause: opt(20), description: z.string().trim().min(5, 'Describe the finding.').max(600), owner: opt(80), dueOn: dateStr('Choose a date.').optional(),
});
export async function addFinding(user: SessionUser, orgId: string, raw: z.input<typeof findingInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = findingInput.parse(raw);
  const [a] = await db.select({ id: t.emsAudits.id }).from(t.emsAudits).where(and(eq(t.emsAudits.id, i.auditId), eq(t.emsAudits.orgId, orgId)));
  if (!a) throw new UserError('Audit not found.');
  const nc = i.kind === 'major_nc' || i.kind === 'minor_nc';
  if (nc && !i.dueOn) throw new UserError('A nonconformity needs a date by which it will be corrected.');
  const [r] = await db.insert(t.emsFindings).values({ orgId, auditId: i.auditId, kind: i.kind, clause: i.clause ?? null, description: i.description, owner: i.owner ?? null, dueOn: i.dueOn ?? null }).returning();
  await audit({ orgId, userId: user.id, action: 'ems.finding_added', entity: 'ems_finding', entityId: r.id, detail: { kind: i.kind, clause: i.clause ?? null } });
  return r;
}
export const closeFindingInput = z.object({ id: z.string().uuid(), closeNote: z.string().trim().min(5, 'Say what was done to close it.').max(600) });
export async function closeFinding(user: SessionUser, orgId: string, raw: z.input<typeof closeFindingInput>) {
  ensure(user, 'env:write'); await assertOrgAccess(user, orgId);
  const i = closeFindingInput.parse(raw);
  // A finding is not closed by writing a note: its corrective actions have to be done, and for a nonconformity, checked.
  const [f] = await db.select({ kind: t.emsFindings.kind }).from(t.emsFindings).where(and(eq(t.emsFindings.id, i.id), eq(t.emsFindings.orgId, orgId), eq(t.emsFindings.status, 'open')));
  if (!f) throw new UserError('Finding not found or already closed.');
  const problem = canCloseFinding(f.kind, await db.select({ status: t.emsActions.status }).from(t.emsActions).where(and(eq(t.emsActions.findingId, i.id), eq(t.emsActions.orgId, orgId))));
  if (problem) throw new UserError(problem);
  const [r] = await db.update(t.emsFindings).set({ status: 'closed', closedOn: todayStr(), closeNote: i.closeNote }).where(and(eq(t.emsFindings.id, i.id), eq(t.emsFindings.orgId, orgId), eq(t.emsFindings.status, 'open'))).returning();
  if (!r) throw new UserError('Finding not found or already closed.');
  await audit({ orgId, userId: user.id, action: 'ems.finding_closed', entity: 'ems_finding', entityId: r.id, detail: { kind: r.kind } });
}

export async function emsOverview(user: SessionUser, orgId: string) {
  ensure(user, 'env:read'); await assertOrgAccess(user, orgId);
  const today = todayStr();
  const [aspects, objectives, audits, findings, actions] = await Promise.all([
    db.select().from(t.emsAspects).where(eq(t.emsAspects.orgId, orgId)).orderBy(desc(sql`${t.emsAspects.severity} * ${t.emsAspects.likelihood}`), asc(t.emsAspects.aspect)),
    db.select({ o: t.emsObjectives, aspect: t.emsAspects.aspect, target: t.envTargets.title }).from(t.emsObjectives).leftJoin(t.emsAspects, eq(t.emsAspects.id, t.emsObjectives.aspectId)).leftJoin(t.envTargets, eq(t.envTargets.id, t.emsObjectives.targetId)).where(eq(t.emsObjectives.orgId, orgId)).orderBy(asc(t.emsObjectives.dueOn)),
    db.select().from(t.emsAudits).where(eq(t.emsAudits.orgId, orgId)).orderBy(desc(t.emsAudits.heldOn)),
    db.select().from(t.emsFindings).where(eq(t.emsFindings.orgId, orgId)).orderBy(asc(t.emsFindings.status), asc(t.emsFindings.dueOn)),
    db.select().from(t.emsActions).where(eq(t.emsActions.orgId, orgId)).orderBy(asc(t.emsActions.dueOn)),
  ]);
  const open = findings.filter((f) => f.status === 'open');
  return {
    aspects: aspects.map((a) => ({ ...a, score: aspectScore(a.severity, a.likelihood), significant: aspectScore(a.severity, a.likelihood) >= SIGNIFICANT_FROM })),
    objectives: objectives.map((r) => ({ ...r.o, aspect: r.aspect, target: r.target, overdue: !!r.o.dueOn && r.o.dueOn < today && !['achieved', 'missed'].includes(r.o.status) })),
    audits: audits.map((a) => ({ ...a, findings: findings.filter((f) => f.auditId === a.id).map((f) => ({ ...f, actions: actions.filter((x) => x.findingId === f.id).map((x) => ({ ...x, overdue: (x.status === 'open' || x.status === 'in_progress') && x.dueOn < today })) })) })),
    findings, open, overdue: open.filter((f) => f.dueOn && f.dueOn < today).length,
    lastReview: audits.find((a) => a.kind === 'management_review' && a.status === 'done')?.heldOn ?? null,
    lastInternalAudit: audits.find((a) => a.kind === 'internal_audit' && a.status === 'done')?.heldOn ?? null,
  };
}
