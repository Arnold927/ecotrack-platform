import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { assertOrgAccess } from './access';
import { dateStr, footprintFor, loadFactors, todayStr } from './base';
import { addDaysStr, coveredDays, daysIn, isMetric, METRICS, monthLabel, monthsBetween, type MetricKey } from '@/domain/environment';

/** The footprint for a period, with the period before it for comparison, the months within it, and the factors used. */
export async function footprintReport(user: SessionUser, orgId: string, from: string, to: string, siteId?: string | null) {
  ensure(user, 'env:read');
  const org = await assertOrgAccess(user, orgId);
  if (to < from) throw new UserError('The last day is before the first day.');
  if (daysIn(from, to) > 400) throw new UserError('Choose a period of at most 13 months.');
  const days = daysIn(from, to);
  const prevTo = addDaysStr(from, -1), prevFrom = addDaysStr(prevTo, -(days - 1));
  const [cur, prev, factors, sites] = await Promise.all([
    footprintFor(orgId, from, to, siteId), footprintFor(orgId, prevFrom, prevTo, siteId), loadFactors(orgId),
    db.select({ headcount: t.envSites.headcount, area: t.envSites.floorAreaM2, id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))),
  ]);
  const months = await Promise.all(monthsBetween(from, to).map(async ([a, b]) => { const e = b > to ? to : b; const f = (await footprintFor(orgId, a < from ? from : a, e, siteId)).footprint; return { label: monthLabel(a), 1: f.byScope[1], 2: f.byScope[2], 3: f.byScope[3], total: f.totalKg }; }));
  const scoped = siteId ? sites.filter((s) => s.id === siteId) : sites;
  const people = scoped.reduce((a, s) => a + (s.headcount ?? 0), 0), area = scoped.reduce((a, s) => a + (s.area ?? 0), 0);
  // Emissions avoided by recovering material are shown beside the footprint and never netted off it.
  const [avoided] = await db.select({ kg: sql<string>`coalesce(sum(${t.processingBatches.co2eAvoidedKg}),0)` }).from(t.processingBatches)
    .where(and(eq(t.processingBatches.orgId, orgId), eq(t.processingBatches.status, 'verified'), sql`${t.processingBatches.verifiedAt} >= ${from + 'T00:00:00+03:00'}::timestamptz`, sql`${t.processingBatches.verifiedAt} < ${addDaysStr(to, 1) + 'T00:00:00+03:00'}::timestamptz`));
  return {
    org, from, to, days, footprint: cur.footprint, previous: { from: prevFrom, to: prevTo, footprint: prev.footprint, coverage: Math.max(0, ...[...new Set(prev.entries.map((e) => e.metric))].map((m) => coveredDays(prev.entries, m, prevFrom, prevTo))) / days }, months, factors,
    perPerson: people > 0 ? cur.footprint.totalKg / people : null, perM2: area > 0 ? cur.footprint.totalKg / area : null, people, area,
    avoidedKg: Number(avoided?.kg ?? 0), hasData: cur.entries.length > 0,
  };
}

export const factorInput = z.object({
  metric: z.string().refine((m) => isMetric(m) && 'scope' in METRICS[m as MetricKey] || m === 'electricity_solar', 'Choose an activity.'),
  kgCo2ePerUnit: z.coerce.number({ message: 'Enter a number.' }).min(0, 'The factor cannot be negative.').max(100000, 'That factor is too large. Check the unit: it is kg of CO2e per one unit of the activity.'),
  source: z.string().trim().min(3, 'Say where this factor comes from.').max(160),
});

/** An organisation's own factor replaces the built-in one for that activity, with the source written down for the auditor. */
export async function setFactor(user: SessionUser, orgId: string, raw: z.input<typeof factorInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = factorInput.parse(raw);
  const prev = (await loadFactors(orgId)).find((f) => f.metric === i.metric);
  await db.insert(t.footprintFactors).values({ orgId, metric: i.metric, kgCo2ePerUnit: i.kgCo2ePerUnit, source: i.source, setBy: user.id })
    .onConflictDoUpdate({ target: [t.footprintFactors.orgId, t.footprintFactors.metric], set: { kgCo2ePerUnit: i.kgCo2ePerUnit, source: i.source, setBy: user.id, createdAt: new Date() } });
  await audit({ orgId, userId: user.id, action: 'footprint.factor_set', entity: 'footprint_factor', entityId: i.metric, detail: { metric: i.metric, from: prev?.kgCo2ePerUnit ?? null, to: i.kgCo2ePerUnit, source: i.source } });
}

export async function resetFactor(user: SessionUser, orgId: string, metric: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  if (!isMetric(metric) || !('scope' in METRICS[metric as MetricKey])) throw new UserError('Unknown activity.');
  await db.delete(t.footprintFactors).where(and(eq(t.footprintFactors.orgId, orgId), eq(t.footprintFactors.metric, metric)));
  await audit({ orgId, userId: user.id, action: 'footprint.factor_reset', entity: 'footprint_factor', entityId: metric, detail: { metric } });
}

export const periodInput = z.object({ from: dateStr('Choose the first day.'), to: dateStr('Choose the last day.'), siteId: z.string().uuid().optional() });
export const defaultPeriod = () => { const to = todayStr(); return { from: addDaysStr(to, -364), to }; };
