import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '../auth/session';

/** Verified outcomes only: weights and emissions that an independent party has signed off. */
export async function impactSummary(u: SessionUser) {
  const own = ['funder', 'nema_officer', 'platform_admin', 'municipality'].includes(u.role) ? sql`true` : sql`false`;
  const verified = and(eq(t.processingBatches.status, 'verified'), own);
  const [tot] = await db.select({
    batches: sql<number>`count(*)::int`, received: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}),0)`, output: sql<string>`coalesce(sum(${t.processingBatches.outputKg}),0)`,
    residue: sql<string>`coalesce(sum(${t.processingBatches.residueKg}),0)`, co2: sql<string>`coalesce(sum(${t.processingBatches.co2eAvoidedKg}),0)`,
  }).from(t.processingBatches).where(verified);
  const byMaterial = await db.select({ material: t.processingBatches.material, stream: t.processingBatches.stream, output: sql<string>`sum(${t.processingBatches.outputKg})`, co2: sql<string>`sum(${t.processingBatches.co2eAvoidedKg})` }).from(t.processingBatches).where(verified).groupBy(t.processingBatches.material, t.processingBatches.stream);
  const month = sql<string>`to_char(date_trunc('month', ${t.processingBatches.verifiedAt} at time zone 'Africa/Nairobi'), 'Mon YY')`;
  const monthKey = sql<string>`to_char(date_trunc('month', ${t.processingBatches.verifiedAt} at time zone 'Africa/Nairobi'), 'YYYY-MM')`;
  const trend = await db.select({ label: month, key: monthKey, output: sql<string>`sum(${t.processingBatches.outputKg})`, co2: sql<string>`sum(${t.processingBatches.co2eAvoidedKg})` }).from(t.processingBatches).where(and(verified, gte(t.processingBatches.verifiedAt, new Date(Date.now() - 365 * 864e5)))).groupBy(month, monthKey).orderBy(monthKey);
  const [collected] = await db.select({ kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)` }).from(t.collections).where(own);
  const [people] = await db.select({ collectors: sql<number>`count(*)::int` }).from(t.informalCollectors).where(own);
  const [paid] = await db.select({ kes: sql<string>`coalesce(sum(${t.informalSubmissions.payoutKes}),0)`, kg: sql<string>`coalesce(sum(${t.informalSubmissions.weightKg}),0)` }).from(t.informalSubmissions).where(and(sql`${t.informalSubmissions.status} in ('verified','paid')`, own));
  const [cr] = await db.select({ n: sql<number>`count(*)::int`, tonnes: sql<string>`coalesce(sum(${t.recoveryCredits.tonnes}),0)`, redeemed: sql<string>`coalesce(sum(case when ${t.recoveryCredits.status} = 'redeemed' then ${t.recoveryCredits.tonnes} else 0 end),0)` }).from(t.recoveryCredits).where(own);
  return {
    batches: tot.batches, receivedKg: Number(tot.received), outputKg: Number(tot.output), residueKg: Number(tot.residue), co2eKg: Number(tot.co2), collectedKg: Number(collected.kg),
    byMaterial: byMaterial.map((r) => ({ ...r, output: Number(r.output), co2: Number(r.co2) })), trend: trend.map((r) => ({ label: r.label, output: Number(r.output), co2: Number(r.co2) })),
    informal: { collectors: people.collectors, payoutKes: Number(paid.kes), kg: Number(paid.kg) }, credits: { n: cr.n, tonnes: Number(cr.tonnes), redeemedTonnes: Number(cr.redeemed) },
  };
}
