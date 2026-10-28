import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { ensure } from '../auth/guard';
import type { SessionUser } from '../auth/session';
import { all, chainScope } from '../scope';
import { forecast } from '@/domain/forecast';

const WEEK = sql<string>`to_char(date_trunc('week', ${t.collections.collectedAt} at time zone 'Africa/Nairobi'), 'YYYY-MM-DD')`;

/** Weekly weight with a four-week outlook. The current, unfinished week is left out so it does not drag the trend down. */
export async function volumeOutlook(u: SessionUser, weeks = 16) {
  ensure(u, 'analytics:read');
  const since = new Date(Date.now() - weeks * 7 * 864e5);
  const rows = await db.select({ wk: WEEK, kg: sql<string>`sum(${t.collections.weightKg})` }).from(t.collections).where(all(gte(t.collections.collectedAt, since), chainScope(u, t.collections.orgId))).groupBy(WEEK).orderBy(WEEK);
  const thisWeek = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
  const monday = new Date(thisWeek + 'T00:00:00Z'); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const cutoff = monday.toISOString().slice(0, 10);
  const done = rows.filter((r) => r.wk < cutoff).map((r) => ({ wk: r.wk, kg: Number(r.kg) }));
  const f = forecast(done.map((d) => d.kg), 4);
  const label = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-KE', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const next = (k: number) => { const d = new Date(done.length ? done[done.length - 1].wk + 'T00:00:00Z' : monday); d.setUTCDate(d.getUTCDate() + 7 * (k + 1)); return d.toISOString().slice(0, 10); };
  return { history: done.map((d) => ({ label: label(d.wk), kg: d.kg })), outlook: f.values.map((v, k) => ({ label: label(next(k)), ...v })), fit: f };
}

/** Recovery rate by month: share of verified material that did not end up as residue. */
export async function recoveryTrend(u: SessionUser) {
  ensure(u, 'analytics:read');
  const m = sql<string>`to_char(date_trunc('month', ${t.processingBatches.verifiedAt} at time zone 'Africa/Nairobi'), 'YYYY-MM')`;
  // Recyclers see what they processed; operators see what happened to the loads they sent.
  const scope = ['funder', 'nema_officer', 'platform_admin', 'municipality'].includes(u.role) ? undefined : chainScope(u, t.processingBatches.orgId, t.manifests.orgId);
  const rows = await db.select({ m, rec: sql<string>`sum(${t.processingBatches.receivedKg})`, res: sql<string>`sum(${t.processingBatches.residueKg})`, out: sql<string>`sum(${t.processingBatches.outputKg})` }).from(t.processingBatches)
    .leftJoin(t.manifests, eq(t.manifests.id, t.processingBatches.manifestId))
    .where(all(eq(t.processingBatches.status, 'verified'), gte(t.processingBatches.verifiedAt, new Date(Date.now() - 365 * 864e5)), scope)).groupBy(m).orderBy(m);
  return rows.map((r) => ({ label: r.m, value: Number(r.rec) ? Math.round(((Number(r.rec) - Number(r.res)) / Number(r.rec)) * 1000) / 10 : 0, outputKg: Number(r.out) }));
}

export async function topSources(u: SessionUser, days = 90, limit = 10) {
  ensure(u, 'analytics:read');
  const since = new Date(Date.now() - days * 864e5);
  const name = sql<string>`coalesce(${t.clients.name}, ${t.collections.sourceName}, 'Unnamed source')`;
  const rows = await db.select({ name, kg: sql<string>`sum(${t.collections.weightKg})`, n: sql<number>`count(*)::int`, general: sql<string>`sum(case when ${t.collections.stream} = 'general' then ${t.collections.weightKg} else 0 end)` })
    .from(t.collections).leftJoin(t.clients, eq(t.clients.id, t.collections.clientId)).where(all(gte(t.collections.collectedAt, since), chainScope(u, t.collections.orgId))).groupBy(name).orderBy(sql`sum(${t.collections.weightKg}) desc`).limit(limit);
  return rows.map((r) => ({ id: r.name, name: r.name, kg: Number(r.kg), pickups: r.n, residualShare: Number(r.kg) ? Number(r.general) / Number(r.kg) : 0 }));
}

export async function routeEfficiency(u: SessionUser) {
  ensure(u, 'analytics:read');
  if (!u.orgId && u.role !== 'platform_admin') return null;
  const [r] = await db.select({ n: sql<number>`count(*)::int`, km: sql<string>`coalesce(sum(${t.routes.distanceKm}),0)` }).from(t.routes)
    .where(and(eq(t.routes.status, 'completed'), u.orgId ? eq(t.routes.orgId, u.orgId) : undefined));
  if (!r || !r.n) return null;
  const [s] = await db.select({ n: sql<number>`count(*)::int` }).from(t.routeStops).innerJoin(t.routes, eq(t.routes.id, t.routeStops.routeId))
    .where(and(eq(t.routes.status, 'completed'), eq(t.routeStops.status, 'done'), u.orgId ? eq(t.routes.orgId, u.orgId) : undefined));
  const km = Number(r.km);
  return { routes: r.n, km, stops: s.n, kmPerStop: s.n ? km / s.n : 0 };
}
