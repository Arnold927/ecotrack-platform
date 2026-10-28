import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';

export const rateInput = z.object({ material: z.string().min(2).max(60), ratePerTonneKes: z.coerce.number().min(0).max(1_000_000), targetRecoveryPct: z.coerce.number().int().min(0).max(100), note: z.string().max(200).optional() });

export async function saveRate(user: SessionUser, raw: z.input<typeof rateInput>) {
  ensure(user, 'epr:regulate');
  const i = rateInput.parse(raw);
  const [cur] = await db.select().from(t.eprFeeRates).where(eq(t.eprFeeRates.material, i.material));
  if (cur) await db.update(t.eprFeeRates).set({ ratePerTonneKes: i.ratePerTonneKes, targetRecoveryPct: i.targetRecoveryPct, note: i.note ?? cur.note, updatedAt: new Date() }).where(eq(t.eprFeeRates.id, cur.id));
  else await db.insert(t.eprFeeRates).values({ material: i.material, ratePerTonneKes: i.ratePerTonneKes, targetRecoveryPct: i.targetRecoveryPct, note: i.note ?? null, updatedAt: new Date() });
  await audit({ orgId: user.orgId, userId: user.id, action: 'epr.rate_set', entity: 'epr_fee_rate', entityId: i.material, detail: { from: cur ? { rate: cur.ratePerTonneKes, target: cur.targetRecoveryPct } : null, to: { rate: i.ratePerTonneKes, target: i.targetRecoveryPct } } });
}

export const allocationInput = z.object({ shares: z.array(z.object({ category: z.string().min(2).max(80), sharePct: z.coerce.number().int().min(0).max(100), note: z.string().max(200).optional() })).min(1) });
export async function saveAllocations(user: SessionUser, raw: z.input<typeof allocationInput>) {
  ensure(user, 'epr:regulate');
  const i = allocationInput.parse(raw);
  const total = i.shares.reduce((a, s) => a + s.sharePct, 0);
  if (total !== 100) throw new UserError(`Shares add up to ${total}%. They must add up to 100%.`);
  await db.transaction(async (tx) => {
    await tx.delete(t.fundAllocations);
    await tx.insert(t.fundAllocations).values(i.shares.map((s) => ({ category: s.category, sharePct: s.sharePct, note: s.note ?? null })));
    await audit({ orgId: user.orgId, userId: user.id, action: 'epr.fund_allocated', entity: 'fund', detail: { shares: i.shares } }, tx);
  });
}

/** The fund holds the EPR fees that have actually been paid, split by the published shares. */
export async function fundSummary() {
  const [r] = await db.select({ invoiced: sql<string>`coalesce(sum(${t.invoices.total}),0)`, paid: sql<string>`coalesce(sum(${t.invoices.amountPaid}),0)`, n: sql<number>`count(*)::int` }).from(t.invoices).where(eq(t.invoices.kind, 'epr_fee'));
  const shares = await db.select().from(t.fundAllocations).orderBy(sql`${t.fundAllocations.sharePct} desc`);
  const collected = Number(r.paid);
  return { invoiced: Number(r.invoiced), collected, invoices: r.n, allocations: shares.map((s) => ({ ...s, amountKes: Math.round(collected * s.sharePct) / 100 })) };
}
