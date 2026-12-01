import 'server-only';
import { and, count, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '../auth/session';
import { all, chainScope } from '../scope';
import type { StreamKey } from '@/lib/utils';

/** Weekly weight by stream for the last N weeks, ending this week. */
export async function weeklyByStream(u: SessionUser, weeks = 12) {
  const since = new Date(Date.now() - weeks * 7 * 864e5);
  const wk = sql<string>`to_char(date_trunc('week', ${t.collections.collectedAt} at time zone 'Africa/Nairobi'), 'YYYY-MM-DD')`;
  const rows = await db.select({ wk, stream: t.collections.stream, kg: sql<string>`sum(${t.collections.weightKg})` }).from(t.collections)
    .where(all(gte(t.collections.collectedAt, since), chainScope(u, t.collections.orgId))).groupBy(wk, t.collections.stream).orderBy(wk);
  const map = new Map<string, Record<string, number>>();
  for (const r of rows) { const m = map.get(r.wk) ?? {}; m[r.stream] = Number(r.kg); map.set(r.wk, m); }
  return [...map.entries()].map(([k, v]) => ({ label: new Date(k + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' }), ...v })) as ({ label: string } & Partial<Record<StreamKey, number>>)[];
}

export async function chainTotals(u: SessionUser, days = 30) {
  const since = new Date(Date.now() - days * 864e5);
  const [c] = await db.select({ kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)`, n: count() }).from(t.collections).where(all(gte(t.collections.collectedAt, since), chainScope(u, t.collections.orgId)));
  const byStream = await db.select({ stream: t.collections.stream, kg: sql<string>`sum(${t.collections.weightKg})` }).from(t.collections).where(all(gte(t.collections.collectedAt, since), chainScope(u, t.collections.orgId))).groupBy(t.collections.stream);
  const diverted = byStream.filter((s) => s.stream !== 'general').reduce((a, s) => a + Number(s.kg), 0);
  const total = Number(c.kg);
  return { kg: total, pickups: c.n, byStream: byStream.map((s) => ({ stream: s.stream as StreamKey, kg: Number(s.kg) })), recoveryShare: total ? diverted / total : 0 };
}

export async function manifestCounts(u: SessionUser) {
  const rows = await db.select({ status: t.manifests.status, n: count() }).from(t.manifests)
    .innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .where(chainScope(u, t.manifests.orgId, t.facilities.orgId)).groupBy(t.manifests.status);
  return Object.fromEntries(rows.map((r) => [r.status, r.n])) as Record<string, number>;
}

export async function verifiedRecovery(u: SessionUser) {
  // A batch belongs to the recycler that processed it, but the collector whose manifest it came from needs to see its outcome too.
  const scope = u.role === 'producer' ? undefined : chainScope(u, t.processingBatches.orgId, t.manifests.orgId);
  const [r] = await db.select({
    out: sql<string>`coalesce(sum(${t.processingBatches.outputKg}),0)`, rec: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}),0)`, res: sql<string>`coalesce(sum(${t.processingBatches.residueKg}),0)`,
    co2: sql<string>`coalesce(sum(${t.processingBatches.co2eAvoidedKg}),0)`, n: count(),
  }).from(t.processingBatches).leftJoin(t.manifests, eq(t.manifests.id, t.processingBatches.manifestId)).where(all(eq(t.processingBatches.status, 'verified'), scope));
  const rec = Number(r.rec);
  return { outputKg: Number(r.out), receivedKg: rec, diversion: rec ? (rec - Number(r.res)) / rec : 0, co2eKg: Number(r.co2), batches: r.n };
}

export async function awaitingVerification(u: SessionUser) {
  const [r] = await db.select({ n: count() }).from(t.processingBatches).where(all(eq(t.processingBatches.status, 'processed'), u.role === 'platform_admin' || u.role === 'nema_officer' || u.role === 'municipality' ? undefined : chainScope(u, t.processingBatches.orgId)));
  return r.n;
}

export async function unmanifestedCount(orgId: string) {
  const [r] = await db.select({ n: count(), kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)` }).from(t.collections).where(and(eq(t.collections.orgId, orgId), eq(t.collections.status, 'collected')));
  return { n: r.n, kg: Number(r.kg) };
}

export async function expiringVehicles(orgId: string, days = 60) {
  const lim = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
  return db.select({ id: t.vehicles.id, reg: t.vehicles.reg, nema: t.vehicles.nemaPermitExpiry, insp: t.vehicles.inspectionExpiry, ins: t.vehicles.insuranceExpiry }).from(t.vehicles)
    .where(and(eq(t.vehicles.orgId, orgId), sql`least(coalesce(${t.vehicles.nemaPermitExpiry}, '9999-12-31'), coalesce(${t.vehicles.inspectionExpiry}, '9999-12-31'), coalesce(${t.vehicles.insuranceExpiry}, '9999-12-31')) <= ${lim}`));
}

export async function operatorLeague(limit = 8) {
  const since = new Date(Date.now() - 30 * 864e5);
  return db.select({ id: t.organizations.id, name: t.organizations.name, kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)`,
    recovered: sql<string>`coalesce(sum(case when ${t.collections.stream} <> 'general' then ${t.collections.weightKg} else 0 end),0)` })
    .from(t.organizations).leftJoin(t.collections, and(eq(t.collections.orgId, t.organizations.id), gte(t.collections.collectedAt, since)))
    .where(eq(t.organizations.type, 'operator')).groupBy(t.organizations.id).orderBy(sql`2 desc`).limit(limit);
}

export async function landfillHeadroom() {
  const [f] = await db.select().from(t.facilities).where(eq(t.facilities.type, 'landfill')).limit(1);
  return f ? { name: f.name, total: f.totalCapacityTonnes ?? 0, used: f.usedCapacityTonnes ?? 0 } : null;
}

export async function creditSummary(orgId: string | null) {
  const [r] = await db.select({ n: count(), t: sql<string>`coalesce(sum(${t.recoveryCredits.tonnes}),0)` }).from(t.recoveryCredits)
    .where(orgId ? and(eq(t.recoveryCredits.ownerOrgId, orgId), eq(t.recoveryCredits.status, 'issued')) : undefined);
  return { n: r.n, tonnes: Number(r.t) };
}

export async function collectorToday(u: SessionUser) {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0); start.setUTCHours(-3); // Nairobi midnight
  const [r] = await db.select({ n: count(), kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)` }).from(t.collections).where(and(eq(t.collections.collectorId, u.id), gte(t.collections.collectedAt, start)));
  return { n: r.n, kg: Number(r.kg) };
}
