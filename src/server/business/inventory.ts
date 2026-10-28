import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { verifyToken } from '@/domain/codes';

export const CATEGORIES = ['Equipment', 'Protective gear', 'Tools', 'Containers and bins', 'IT and phones', 'Consumable', 'Furniture'] as const;
export const LOW_STOCK = 5;

const optText = (n: number) => z.string().max(n).optional();
export const assetInput = z.object({
  name: z.string().min(2, 'Name the item.').max(100),
  category: z.string().min(2).max(40),
  model: optText(60), serial: optText(60), location: optText(80), department: optText(60),
  condition: z.enum(['good', 'fair', 'poor']),
  status: z.enum(['available', 'in_use', 'maintenance', 'retired']),
  quantity: z.coerce.number().int().min(0).max(100000).default(1),
  assignedTo: z.string().uuid().optional(),
});

async function assertAssignee(orgId: string, userId?: string) {
  if (!userId) return;
  const [u] = await db.select({ id: t.users.id }).from(t.users).where(and(eq(t.users.id, userId), eq(t.users.orgId, orgId)));
  if (!u) throw new UserError('That person is not in your organisation.');
}

export async function createAsset(user: SessionUser, raw: z.input<typeof assetInput>) {
  ensure(user, 'inventory:manage');
  const i = assetInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts keep inventory.');
  await assertAssignee(user.orgId, i.assignedTo);
  const [a] = await db.insert(t.assets).values({ ...i, orgId: user.orgId, assignedTo: i.assignedTo ?? null, status: i.assignedTo ? 'in_use' : i.status, qrToken: verifyToken() }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'asset.created', entity: 'asset', entityId: a.id, detail: { name: a.name } });
  return a;
}

export async function updateAsset(user: SessionUser, id: string, raw: z.input<typeof assetInput>) {
  ensure(user, 'inventory:manage');
  const i = assetInput.parse(raw);
  const [before] = await db.select().from(t.assets).where(and(eq(t.assets.id, id), ownOrg(user, t.assets.orgId)));
  if (!before) throw new UserError('Item not found.');
  await assertAssignee(before.orgId, i.assignedTo);
  await db.update(t.assets).set({ ...i, assignedTo: i.assignedTo ?? null, status: i.assignedTo && i.status === 'available' ? 'in_use' : i.status }).where(eq(t.assets.id, id));
  await audit({ orgId: before.orgId, userId: user.id, action: 'asset.updated', entity: 'asset', entityId: id, detail: { from: before.assignedTo, to: i.assignedTo ?? null, status: i.status } });
}

export async function inventoryOverview(user: SessionUser) {
  ensure(user, 'inventory:manage');
  const rows = await db.select({ a: t.assets, who: t.users.name }).from(t.assets).leftJoin(t.users, eq(t.users.id, t.assets.assignedTo)).where(ownOrg(user, t.assets.orgId)).orderBy(t.assets.category, t.assets.name);
  const people = user.orgId ? await db.select({ id: t.users.id, name: t.users.name }).from(t.users).where(and(eq(t.users.orgId, user.orgId), eq(t.users.status, 'active'))).orderBy(t.users.name) : [];
  return { rows: rows.map(({ a, who }) => ({ ...a, who, low: a.category === 'Consumable' && a.quantity <= LOW_STOCK })), people };
}
