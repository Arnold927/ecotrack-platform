import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';

export const taskInput = z.object({
  title: z.string().min(3, 'Name the task.').max(120),
  description: z.string().max(500).optional(),
  assigneeId: z.string().uuid().optional(),
  priority: z.enum(['low', 'normal', 'high']).default('normal'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.').optional(),
});
export const TASK_STATUS = ['todo', 'doing', 'done'] as const;

export async function createTask(user: SessionUser, raw: z.input<typeof taskInput>) {
  ensure(user, 'tasks:manage');
  const i = taskInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts keep tasks.');
  if (i.assigneeId) { const [a] = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, i.assigneeId), eq(t.users.orgId, user.orgId))); if (!a) throw new UserError('That person is not on your team.'); }
  const [task] = await db.insert(t.tasks).values({ orgId: user.orgId, title: i.title, description: i.description ?? null, assigneeId: i.assigneeId ?? null, priority: i.priority, dueDate: i.dueDate ?? null, createdBy: user.id }).returning();
  if (i.assigneeId && i.assigneeId !== user.id) await notify({ userId: i.assigneeId, title: `New task: ${i.title}`, href: '/tasks', kind: 'task' });
  return task;
}

export async function setTaskStatus(user: SessionUser, id: string, status: (typeof TASK_STATUS)[number]) {
  ensure(user, 'tasks:manage');
  const [task] = await db.update(t.tasks).set({ status }).where(and(eq(t.tasks.id, id), ownOrg(user, t.tasks.orgId))).returning();
  if (!task) throw new UserError('Task not found.');
  await audit({ orgId: task.orgId, userId: user.id, action: 'task.status', entity: 'task', entityId: id, detail: { status } });
}

export async function deleteTask(user: SessionUser, id: string) {
  ensure(user, 'tasks:manage');
  const r = await db.delete(t.tasks).where(and(eq(t.tasks.id, id), ownOrg(user, t.tasks.orgId))).returning({ id: t.tasks.id });
  if (!r.length) throw new UserError('Task not found.');
}

export async function tasksOverview(user: SessionUser) {
  ensure(user, 'tasks:manage');
  const rows = await db.select({ task: t.tasks, who: t.users.name }).from(t.tasks).leftJoin(t.users, eq(t.users.id, t.tasks.assigneeId)).where(ownOrg(user, t.tasks.orgId)).orderBy(t.tasks.dueDate, t.tasks.createdAt);
  const team = await db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(ownOrg(user, t.users.orgId), eq(t.users.status, 'active'))).orderBy(t.users.name);
  const today = new Date().toISOString().slice(0, 10);
  return { rows: rows.map((r) => ({ ...r.task, who: r.who ?? 'Unassigned', late: !!r.task.dueDate && r.task.dueDate < today && r.task.status !== 'done' })), team, me: user.id };
}
