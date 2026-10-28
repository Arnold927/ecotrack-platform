import 'server-only';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';

export const taskInput = z.object({
  authority: z.enum(['NEMA', 'County government', 'KRA', 'Ministry of Health', 'NSSF', 'Other']),
  title: z.string().min(3, 'Name the obligation.').max(200),
  relatedTo: z.string().max(120).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a due date.'),
});

export async function createComplianceTask(user: SessionUser, raw: z.input<typeof taskInput>) {
  ensure(user, 'compliance:read');
  if (!user.orgId) throw new UserError('Compliance tasks belong to an organisation.');
  const i = taskInput.parse(raw);
  const [r] = await db.insert(t.complianceTasks).values({ orgId: user.orgId, authority: i.authority, title: i.title, relatedTo: i.relatedTo ?? null, dueDate: i.dueDate, status: 'upcoming' }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'compliance.task_created', entity: 'compliance_task', entityId: r.id, detail: { title: i.title, due: i.dueDate } });
  return r;
}

export async function completeComplianceTask(user: SessionUser, taskId: string) {
  ensure(user, 'compliance:read');
  const [r] = await db.select().from(t.complianceTasks).where(eq(t.complianceTasks.id, taskId));
  if (!r || (user.role !== 'platform_admin' && r.orgId !== user.orgId)) throw new UserError('Task not found.');
  await db.update(t.complianceTasks).set({ status: 'done', completedAt: new Date() }).where(eq(t.complianceTasks.id, r.id));
  await audit({ orgId: r.orgId, userId: user.id, action: 'compliance.task_done', entity: 'compliance_task', entityId: r.id, detail: { title: r.title } });
}

export async function registerForTraining(user: SessionUser, eventId: string) {
  await db.insert(t.trainingRegistrations).values({ eventId, userId: user.id }).onConflictDoNothing();
  await audit({ orgId: user.orgId, userId: user.id, action: 'training.registered', entity: 'training_event', entityId: eventId, detail: {} });
}

export async function complianceOverview(user: SessionUser) {
  ensure(user, 'compliance:read');
  const org = user.orgId ?? '00000000-0000-0000-0000-000000000000';
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const [licences, tasks, inspections, cases, vehicles, jobs, contracts, docs, events, regs] = await Promise.all([
    db.select().from(t.licenses).where(eq(t.licenses.orgId, org)).orderBy(t.licenses.expiresAt),
    db.select().from(t.complianceTasks).where(eq(t.complianceTasks.orgId, org)).orderBy(t.complianceTasks.dueDate),
    db.select({ i: t.inspections, inspector: t.users.name }).from(t.inspections).leftJoin(t.users, eq(t.users.id, t.inspections.inspectorId)).where(eq(t.inspections.targetOrgId, org)).orderBy(desc(t.inspections.scheduledFor)).limit(10),
    db.select().from(t.enforcementCases).where(eq(t.enforcementCases.targetOrgId, org)).orderBy(desc(t.enforcementCases.createdAt)),
    db.select().from(t.vehicles).where(and(eq(t.vehicles.orgId, org), or(sql`${t.vehicles.nemaPermitExpiry} <= ${soon}`, sql`${t.vehicles.inspectionExpiry} <= ${soon}`, sql`${t.vehicles.insuranceExpiry} <= ${soon}`))),
    db.select().from(t.citizenReports).where(and(eq(t.citizenReports.assignedOrgId, org), sql`${t.citizenReports.status} in ('assigned','in_progress')`)).orderBy(desc(t.citizenReports.createdAt)),
    db.select({ c: t.contracts, muni: t.organizations.name }).from(t.contracts).innerJoin(t.organizations, eq(t.organizations.id, t.contracts.municipalityOrgId)).where(eq(t.contracts.contractorOrgId, org)),
    db.select().from(t.regDocuments).where(or(eq(t.regDocuments.audience, 'all'), eq(t.regDocuments.orgId, org))).orderBy(desc(t.regDocuments.createdAt)).limit(10),
    db.select().from(t.trainingEvents).where(sql`${t.trainingEvents.startsAt} is null or ${t.trainingEvents.startsAt} >= now()`).orderBy(t.trainingEvents.startsAt).limit(6),
    db.select({ eventId: t.trainingRegistrations.eventId }).from(t.trainingRegistrations).where(eq(t.trainingRegistrations.userId, user.id)),
  ]);
  return { today, soon, licences, tasks, inspections, cases, vehicles, jobs, contracts, docs, events, registered: new Set(regs.map((r) => r.eventId)) };
}
