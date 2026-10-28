import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { datedCode } from '@/domain/codes';
import { checklistFor, inspectionResult, SEVERITY_PENALTY } from '@/domain/regulation';
import { can } from '../rbac';
import { openCase } from './enforcement';

export const scheduleInput = z.object({
  targetOrgId: z.string().uuid('Choose who to inspect.'),
  facilityId: z.string().uuid().optional(),
  scheduledFor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date.'),
});

export async function scheduleInspection(user: SessionUser, raw: z.input<typeof scheduleInput>) {
  ensure(user, 'inspections:manage');
  const i = scheduleInput.parse(raw);
  const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, i.targetOrgId));
  if (!org || !['operator', 'recycler', 'municipality'].includes(org.type)) throw new UserError('Only operators, recyclers and disposal sites are inspected.');
  if (new Date(i.scheduledFor + 'T23:59:59+03:00') < new Date()) throw new UserError('Pick today or a later date.');
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(t.inspections).values({ code: datedCode('INS', new Date()), targetOrgId: org.id, facilityId: i.facilityId ?? null, inspectorId: user.id, scheduledFor: i.scheduledFor, status: 'scheduled' }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'inspection.scheduled', entity: 'inspection', entityId: r.id, detail: { code: r.code, target: org.name, date: i.scheduledFor } }, tx);
    await notify({ orgId: org.id, title: `Inspection scheduled for ${i.scheduledFor}`, body: 'An officer will visit. Keep your licences, permits and manifests ready.', href: '/compliance', kind: 'inspection' }, tx);
    return r;
  });
}

export const completeInput = z.object({
  inspectionId: z.string().uuid(),
  findings: z.string().max(2000).optional(),
  actions: z.string().max(2000).optional(),
  openCase: z.coerce.boolean().optional(),
});

/** Checklist items arrive as `check:<index>` form fields; unticked items count as not met. */
export async function completeInspection(user: SessionUser, raw: z.input<typeof completeInput> & { checks?: Record<string, boolean> }) {
  ensure(user, 'inspections:manage');
  const i = completeInput.parse(raw);
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(t.inspections).where(eq(t.inspections.id, i.inspectionId)).for('update');
    if (!r) throw new UserError('Inspection not found.');
    if (r.status === 'completed') throw new UserError('This inspection is already complete.');
    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, r.targetOrgId));
    const items = checklistFor(org.type);
    const checklist: Record<string, boolean> = {};
    items.forEach((label, idx) => { checklist[label] = !!raw.checks?.[String(idx)]; });
    const result = inspectionResult(checklist);
    if (result !== 'pass' && !i.actions?.trim()) throw new UserError('List the actions the operator must take.');
    await tx.update(t.inspections).set({ status: 'completed', result, checklist, findings: i.findings ?? null, actions: i.actions ?? null, completedAt: new Date(), inspectorId: r.inspectorId ?? user.id }).where(eq(t.inspections.id, r.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'inspection.completed', entity: 'inspection', entityId: r.id, detail: { code: r.code, result, missed: Object.values(checklist).filter((v) => !v).length } }, tx);
    await notify({ orgId: org.id, title: `Inspection result: ${result}`, body: i.actions ?? undefined, href: '/compliance', kind: 'inspection' }, tx);
    let caseId: string | null = null;
    if (result === 'fail') {
      if (can(user.role, 'enforcement:manage') && i.openCase !== false) {
        const c = await openCase(user, { targetOrgId: org.id, inspectionId: r.id, violation: (i.findings?.trim().length ?? 0) >= 5 ? i.findings!.trim() : `Failed inspection ${r.code}`, severity: 'major' }, tx);
        caseId = c.id;
      } else {
        const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
        for (const g of regs) await notify({ orgId: g.id, title: `${org.name} failed an inspection`, body: 'Review and decide on enforcement.', href: `/inspections`, kind: 'inspection' }, tx);
      }
    }
    return { result, caseId };
  });
}

export async function listInspections(user: SessionUser) {
  const scope = ['nema_officer', 'platform_admin'].includes(user.role) ? sql`true` : sql`(${t.inspections.targetOrgId} = ${user.orgId} or ${t.inspections.inspectorId} in (select id from users where org_id = ${user.orgId}))`;
  return db.select({ i: t.inspections, org: t.organizations.name, orgType: t.organizations.type, inspector: t.users.name, facility: t.facilities.name })
    .from(t.inspections).innerJoin(t.organizations, eq(t.organizations.id, t.inspections.targetOrgId)).leftJoin(t.users, eq(t.users.id, t.inspections.inspectorId)).leftJoin(t.facilities, eq(t.facilities.id, t.inspections.facilityId))
    .where(scope).orderBy(sql`${t.inspections.scheduledFor} desc`);
}
export async function getInspection(user: SessionUser, id: string) {
  const rows = (await listInspections(user)).filter((r) => r.i.id === id);
  return rows[0] ?? null;
}
export { SEVERITY_PENALTY };
