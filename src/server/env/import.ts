import 'server-only';
import { and, eq } from 'drizzle-orm';
import Papa from 'papaparse';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { sha256 } from '../crypto';
import { assertOrgAccess } from './access';
import { assertNoOverlap, MAX_SPAN_DAYS } from './data';
import { dateStr, todayStr } from './base';
import { daysIn, METRICS, METRIC_KEYS, type MetricKey } from '@/domain/environment';

/**
 * Past bills and readings, loaded from a spreadsheet saved as CSV, so a baseline does not have to be typed in one entry at a time.
 * The whole file is checked first and saved only if every row is fine, so a half-loaded baseline never has to be untangled.
 */
export const IMPORT_COLUMNS = ['site', 'metric', 'period_start', 'period_end', 'quantity', 'cost_kes', 'quality', 'meter', 'note'] as const;
export const MAX_IMPORT_ROWS = 1000;

/** The template people download: the column names and two example rows. */
export function importTemplate(): string {
  const first = METRIC_KEYS[0];
  return [IMPORT_COLUMNS.join(','), `Main factory,${first},2025-01-01,2025-01-31,14250,262000,measured,EL-01,KPLC bill January`, `Main factory,fuel_diesel,2025-01-01,2025-01-31,820,,estimated,,Estimated from the generator hours`].join('\n') + '\n'
    + '# Delete these two example rows. "metric" is the key shown in the list of measures (for example electricity_grid or fuel_diesel). "quality" is measured or estimated.\n';
}

/** What each metric key means, for the help text beside the import. */
export const metricGuide = () => METRIC_KEYS.map((k) => ({ key: k, label: METRICS[k].label, unit: METRICS[k].unit }));

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim() : v);
const row = z.object({
  site: z.preprocess(blank, z.string({ message: 'site is required' })),
  metric: z.preprocess(blank, z.string({ message: 'metric is required' })),
  period_start: z.preprocess(blank, dateStr('period_start must be a date like 2025-01-31')),
  period_end: z.preprocess(blank, dateStr('period_end must be a date like 2025-01-31')),
  quantity: z.preprocess(blank, z.coerce.number({ message: 'quantity must be a number' }).min(0, 'quantity cannot be negative').max(1e12)),
  cost_kes: z.preprocess(blank, z.coerce.number({ message: 'cost_kes must be a number' }).min(0).max(1e10).optional()),
  quality: z.preprocess((v) => blank(v) ?? 'measured', z.enum(['measured', 'estimated'], { message: 'quality must be measured or estimated' })),
  meter: z.preprocess(blank, z.string().max(24).optional()),
  note: z.preprocess(blank, z.string().max(300).optional()),
});

export const importEntriesInput = z.object({ filename: z.string().max(120).default('import.csv'), csv: z.string().min(5, 'Choose a CSV file.').max(2_000_000), checkOnly: z.coerce.boolean().optional() });

export type ImportResult = { total: number; imported: number; checkOnly: boolean; errors: { row: number; message: string }[] };

export async function importEntries(user: SessionUser, orgId: string, raw: z.input<typeof importEntriesInput>): Promise<ImportResult> {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = importEntriesInput.parse(raw);
  const text = i.csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');
  const parsed = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_') });
  const cols = parsed.meta.fields ?? [];
  const missing = (['site', 'metric', 'period_start', 'period_end', 'quantity'] as const).filter((c) => !cols.includes(c));
  if (missing.length) throw new UserError(`The file needs a "${missing[0]}" column. Download the template to see the layout.`);
  if (!parsed.data.length) throw new UserError('The file has no rows.');
  if (parsed.data.length > MAX_IMPORT_ROWS) throw new UserError(`Import at most ${MAX_IMPORT_ROWS} rows at a time.`);

  const [sites, meters] = await Promise.all([
    db.select().from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))),
    db.select().from(t.envMeters).where(and(eq(t.envMeters.orgId, orgId), eq(t.envMeters.active, true))),
  ]);
  const siteBy = new Map(sites.map((s) => [s.name.toLowerCase(), s]));
  const metricBy = new Map<string, MetricKey>();
  for (const k of METRIC_KEYS) { metricBy.set(k, k); metricBy.set(METRICS[k].label.toLowerCase(), k); }
  const today = todayStr();

  const errors: { row: number; message: string }[] = [];
  const good: { siteId: string; meterId: string | null; metric: MetricKey; from: string; to: string; quantity: number; costKes: number | null; quality: string; note: string | null }[] = [];
  /** Ranges accepted earlier in this same file, per meter or per site and measure, so two rows cannot count the same days twice. */
  const seen = new Map<string, { from: string; to: string; row: number }[]>();

  for (const [idx, r] of parsed.data.entries()) {
    const rowNo = idx + 2;
    const fail = (message: string) => errors.push({ row: rowNo, message });
    const p = row.safeParse(r);
    if (!p.success) { fail(p.error.issues.map((x) => x.message).join('; ')); continue; }
    const v = p.data;
    const site = siteBy.get(v.site.toLowerCase());
    if (!site) { fail(`site "${v.site}" was not found. Use the name exactly as it is on the Sites list.`); continue; }
    const metric = metricBy.get(v.metric.toLowerCase());
    if (!metric) { fail(`metric "${v.metric}" is not one of the measures. Use a key such as ${METRIC_KEYS.slice(0, 3).join(', ')}.`); continue; }
    let meterId: string | null = null;
    if (v.meter) {
      const m = meters.find((x) => x.code.toLowerCase() === v.meter!.toLowerCase());
      if (!m) { fail(`meter "${v.meter}" was not found.`); continue; }
      if (m.siteId !== site.id || m.metric !== metric) { fail(`meter ${m.code} is not the ${METRICS[metric].label} meter at ${site.name}.`); continue; }
      if (m.mode === 'register') { fail(`meter ${m.code} shows a running total. Enter its readings on the Meters page; the import is for amounts per period.`); continue; }
      meterId = m.id;
    }
    if (v.period_end < v.period_start) { fail('period_end is before period_start.'); continue; }
    if (v.period_end > today) { fail('the period ends in the future.'); continue; }
    if (daysIn(v.period_start, v.period_end) > MAX_SPAN_DAYS) { fail('one row can cover at most 13 months.'); continue; }
    const key = `${meterId ?? site.id}:${metric}`;
    const clash = (seen.get(key) ?? []).find((s) => s.from <= v.period_end && s.to >= v.period_start);
    if (clash) { fail(`these dates overlap row ${clash.row}.`); continue; }
    try { await assertNoOverlap(db, orgId, site.id, meterId, metric, v.period_start, v.period_end); } catch (e) { fail(e instanceof UserError ? e.message : 'These dates overlap an earlier entry.'); continue; }
    (seen.get(key) ?? seen.set(key, []).get(key)!).push({ from: v.period_start, to: v.period_end, row: rowNo });
    good.push({ siteId: site.id, meterId, metric, from: v.period_start, to: v.period_end, quantity: v.quantity, costKes: v.cost_kes ?? null, quality: v.quality, note: v.note ?? null });
  }

  const result: ImportResult = { total: parsed.data.length, imported: 0, checkOnly: !!i.checkOnly, errors };
  if (errors.length || i.checkOnly) return result;
  const source = user.orgId !== orgId ? 'consultant' : 'manual';
  await db.transaction(async (tx) => {
    await tx.insert(t.envEntries).values(good.map((g) => ({ orgId, siteId: g.siteId, meterId: g.meterId, metric: g.metric, periodStart: g.from, periodEnd: g.to, quantity: g.quantity, costKes: g.costKes, source, quality: g.quality, note: g.note, enteredBy: user.id })));
    await audit({ orgId, userId: user.id, action: 'env.entries_imported', entity: 'env_entry', detail: { rows: good.length, filename: i.filename, sha256: sha256(i.csv), source } }, tx);
  });
  result.imported = good.length;
  return result;
}
