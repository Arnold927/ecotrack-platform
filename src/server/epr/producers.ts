import 'server-only';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';

export const registerInput = z.object({
  brands: z.string().min(2, 'List at least one brand.').max(300),
  category: z.string().min(2, 'Say what you make.').max(120),
  proId: z.string().uuid().optional(),
});

export async function producerFor(user: SessionUser) {
  if (!user.orgId) return null;
  const [p] = await db.select().from(t.producers).where(eq(t.producers.orgId, user.orgId));
  return p ?? null;
}

export async function registerProducer(user: SessionUser, raw: z.input<typeof registerInput>) {
  ensure(user, 'epr:producer');
  const i = registerInput.parse(raw);
  if (!user.orgId || !['producer', 'pro'].includes(user.orgType ?? '')) throw new UserError('Only producers and producer responsibility organisations register here.');
  if (await producerFor(user)) throw new UserError('Your organisation is already registered.');
  return db.transaction(async (tx) => {
    const [p] = await tx.insert(t.producers).values({ orgId: user.orgId!, brands: i.brands.split(',').map((b) => b.trim()).filter(Boolean), category: i.category, proId: i.proId ?? null, status: 'pending' }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'epr.registered', entity: 'producer', entityId: p.id, detail: { brands: p.brands } }, tx);
    const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
    for (const r of regs) await notify({ orgId: r.id, title: `${user.orgName} applied to register as a producer`, href: '/epr/oversight', kind: 'epr' }, tx);
    return p;
  });
}

export async function reviewProducer(user: SessionUser, producerId: string, decision: 'active' | 'suspended' | 'rejected', note?: string) {
  ensure(user, 'epr:regulate');
  const [p] = await db.select().from(t.producers).where(eq(t.producers.id, producerId));
  if (!p) throw new UserError('Producer not found.');
  if (decision !== 'active' && !note?.trim()) throw new UserError('Give a short reason.');
  await db.update(t.producers).set({ status: decision, registeredAt: decision === 'active' ? (p.registeredAt ?? new Date()) : p.registeredAt }).where(eq(t.producers.id, p.id));
  await audit({ orgId: user.orgId, userId: user.id, action: `epr.producer_${decision}`, entity: 'producer', entityId: p.id, detail: { note: note ?? null } });
  await notify({ orgId: p.orgId, title: decision === 'active' ? 'Your producer registration is approved' : `Producer registration ${decision}`, body: note, href: '/epr', kind: 'epr' });
}

export const productInput = z.object({
  sku: z.string().min(1, 'Enter a product code.').max(40),
  name: z.string().min(2, 'Name the product.').max(120),
  material: z.string().min(2, 'Choose the packaging material.'),
  packagingType: z.string().max(60).optional(),
  hsCode: z.string().max(20).optional(),
  recyclabilityScore: z.coerce.number().int().min(0).max(100).default(50),
  annualVolumeKg: z.coerce.number().min(0, 'Volume cannot be negative.').max(1e9),
});

export async function addProduct(user: SessionUser, raw: z.input<typeof productInput>) {
  ensure(user, 'epr:producer');
  const p = await producerFor(user); if (!p) throw new UserError('Register your organisation first.');
  const i = productInput.parse(raw);
  const [rate] = await db.select().from(t.eprFeeRates).where(eq(t.eprFeeRates.material, i.material));
  if (!rate) throw new UserError('Choose a material from the list. Each has a published rate.');
  const [row] = await db.insert(t.eprProducts).values({ producerId: p.id, sku: i.sku, name: i.name, material: i.material, hsCode: i.hsCode ?? null, packagingType: i.packagingType ?? null, recyclabilityScore: i.recyclabilityScore, annualVolumeKg: i.annualVolumeKg }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'epr.product_added', entity: 'epr_product', entityId: row.id, detail: { sku: i.sku, material: i.material } });
  return row;
}

export async function removeProduct(user: SessionUser, productId: string) {
  ensure(user, 'epr:producer');
  const p = await producerFor(user); if (!p) throw new UserError('Register your organisation first.');
  const [row] = await db.select().from(t.eprProducts).where(eq(t.eprProducts.id, productId));
  if (!row || row.producerId !== p.id) throw new UserError('Product not found.');
  await db.delete(t.eprProducts).where(eq(t.eprProducts.id, productId));
  await audit({ orgId: user.orgId, userId: user.id, action: 'epr.product_removed', entity: 'epr_product', entityId: productId, detail: { sku: row.sku } });
}

export async function listProducts(user: SessionUser) {
  const p = await producerFor(user); if (!p) return [];
  return db.select().from(t.eprProducts).where(eq(t.eprProducts.producerId, p.id)).orderBy(t.eprProducts.name);
}

/** Regulators see every producer; a PRO sees its members; a producer sees itself. */
export async function listProducers(user: SessionUser) {
  const scope = ['nema_officer', 'platform_admin'].includes(user.role) ? sql`true` : user.orgType === 'pro' ? sql`${t.producers.proId} in (select id from pros where org_id = ${user.orgId})` : sql`${t.producers.orgId} = ${user.orgId}`;
  return db.select({ p: t.producers, org: t.organizations.name, kraPin: t.organizations.kraPin }).from(t.producers).innerJoin(t.organizations, eq(t.organizations.id, t.producers.orgId)).where(scope).orderBy(desc(t.producers.createdAt));
}
