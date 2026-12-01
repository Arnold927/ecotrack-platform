import 'server-only';
import { and, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { type Entry } from '@/domain/environment';
import { computeFootprint, mergeFactors } from '@/domain/footprint';
import { sumByMetric } from '@/domain/environment';

/** Today's date in Nairobi (UTC+3, no daylight saving) as YYYY-MM-DD. */
export const todayStr = (now = Date.now()) => new Date(now + 3 * 3600e3).toISOString().slice(0, 10);

export const dateStr = (msg = 'Choose a date.') => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, msg).refine((s) => !Number.isNaN(Date.parse(s + 'T00:00:00Z')), msg);

/** Entries that touch the range, optionally for one site. */
export async function loadEntries(orgId: string, from: string, to: string, siteId?: string | null): Promise<(Entry & { siteId: string; meterId: string | null })[]> {
  const rows = await db.select({ metric: t.envEntries.metric, periodStart: t.envEntries.periodStart, periodEnd: t.envEntries.periodEnd, quantity: t.envEntries.quantity, quality: t.envEntries.quality, siteId: t.envEntries.siteId, meterId: t.envEntries.meterId })
    .from(t.envEntries).where(and(eq(t.envEntries.orgId, orgId), gte(t.envEntries.periodEnd, from), lte(t.envEntries.periodStart, to), siteId ? eq(t.envEntries.siteId, siteId) : undefined));
  return rows;
}

export async function loadFactors(orgId: string) {
  const own = await db.select({ metric: t.footprintFactors.metric, kgCo2ePerUnit: t.footprintFactors.kgCo2ePerUnit, source: t.footprintFactors.source }).from(t.footprintFactors).where(eq(t.footprintFactors.orgId, orgId));
  return mergeFactors(own);
}

/** Footprint for a range, from the entries and the organisation's factors. */
export async function footprintFor(orgId: string, from: string, to: string, siteId?: string | null) {
  const [entries, factors] = await Promise.all([loadEntries(orgId, from, to, siteId), loadFactors(orgId)]);
  const sum = sumByMetric(entries, from, to);
  return { footprint: computeFootprint(sum, factors), sum, entries };
}
