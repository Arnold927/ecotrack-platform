import 'server-only';
import { fmtDate } from '@/lib/utils';
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { randomToken, safeEqual, sha256 } from '../crypto';
import { assertOrgAccess } from './access';
import { dateStr, footprintFor, loadEntries, todayStr } from './base';
import {
  addDaysStr, consumptionFromRegister, coveredDays, daysIn, isMetric, isTargetMetric, kpis, METRICS, METRIC_KEYS, monthsBetween, monthLabel,
  perDay, sumByMetric, targetProgress, targetValue, TARGET_METRICS, goalOf, unusual, isQuiet, type MetricKey, type Entry,
} from '@/domain/environment';
import { notify } from '../notify';

export const SITE_KINDS = { factory: 'Factory or plant', office: 'Office', farm: 'Farm', hotel: 'Hotel or lodge', school: 'School or campus', hospital: 'Hospital or clinic', warehouse: 'Warehouse or depot', retail: 'Shop or mall', other: 'Other' } as const;
const sourceFor = (user: SessionUser, orgId: string) => (user.orgId !== orgId ? 'consultant' : 'manual');

// ------------------------------------------------------------------ sites

export const siteInput = z.object({
  name: z.string().trim().min(2, 'Give the site a name.').max(80),
  kind: z.enum(Object.keys(SITE_KINDS) as [keyof typeof SITE_KINDS, ...(keyof typeof SITE_KINDS)[]]).default('other'),
  address: z.string().trim().max(160).optional(),
  headcount: z.coerce.number().int().min(0).max(100000).optional(),
  floorAreaM2: z.coerce.number().min(0).max(10_000_000).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
});

export async function createSite(user: SessionUser, orgId: string, raw: z.input<typeof siteInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = siteInput.parse(raw);
  const [dup] = await db.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.orgId, orgId), sql`lower(${t.envSites.name}) = ${i.name.toLowerCase()}`, eq(t.envSites.active, true)));
  if (dup) throw new UserError(`There is already a site called ${i.name}.`);
  const [s] = await db.insert(t.envSites).values({ orgId, ...i, address: i.address ?? null, headcount: i.headcount ?? null, floorAreaM2: i.floorAreaM2 ?? null, lat: i.lat ?? null, lon: i.lon ?? null }).returning();
  await audit({ orgId, userId: user.id, action: 'env.site_created', entity: 'env_site', entityId: s.id, detail: { name: s.name } });
  return s;
}

export async function listSites(user: SessionUser, orgId: string) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  return db.select().from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))).orderBy(asc(t.envSites.name));
}

export async function archiveSite(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const [s] = await db.update(t.envSites).set({ active: false }).where(and(eq(t.envSites.id, id), eq(t.envSites.orgId, orgId))).returning();
  if (!s) throw new UserError('Site not found.');
  await db.update(t.envMeters).set({ active: false }).where(eq(t.envMeters.siteId, id));
  await audit({ orgId, userId: user.id, action: 'env.site_archived', entity: 'env_site', entityId: id, detail: { name: s.name } });
}

// ------------------------------------------------------------------ meters

export const meterInput = z.object({
  siteId: z.string().uuid(),
  name: z.string().trim().min(2, 'Name the meter.').max(80),
  code: z.string().trim().min(2, 'Give the meter a code.').max(24).transform((s) => s.toUpperCase()),
  metric: z.string().refine((m) => isMetric(m), 'Choose what it measures.'),
  mode: z.enum(['period', 'register']).default('period'),
  deviceKey: z.coerce.boolean().optional(),
});

const newMeterKey = () => 'emk_' + randomToken(24);

/** If the meter reports by itself, its key is shown once and only the hash is stored. */
export async function createMeter(user: SessionUser, orgId: string, raw: z.input<typeof meterInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = meterInput.parse(raw);
  const [site] = await db.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.id, i.siteId), eq(t.envSites.orgId, orgId), eq(t.envSites.active, true)));
  if (!site) throw new UserError('Choose a site first.');
  const [dup] = await db.select({ id: t.envMeters.id }).from(t.envMeters).where(and(eq(t.envMeters.orgId, orgId), eq(t.envMeters.code, i.code)));
  if (dup) throw new UserError(`A meter with the code ${i.code} already exists.`);
  const key = i.deviceKey ? newMeterKey() : null;
  const [m] = await db.insert(t.envMeters).values({ orgId, siteId: i.siteId, code: i.code, name: i.name, metric: i.metric, mode: i.mode, apiKeyHash: key ? sha256(key) : null }).returning();
  await audit({ orgId, userId: user.id, action: 'env.meter_created', entity: 'env_meter', entityId: m.id, detail: { code: m.code, metric: m.metric, mode: m.mode, device: !!key } });
  return { meter: m, key };
}

export async function rotateMeterKey(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const key = newMeterKey();
  const [m] = await db.update(t.envMeters).set({ apiKeyHash: sha256(key) }).where(and(eq(t.envMeters.id, id), eq(t.envMeters.orgId, orgId))).returning();
  if (!m) throw new UserError('Meter not found.');
  await audit({ orgId, userId: user.id, action: 'env.meter_key_rotated', entity: 'env_meter', entityId: m.id, detail: { code: m.code } });
  return { meter: m, key };
}

export async function listMeters(user: SessionUser, orgId: string) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  const rows = await db.select({ m: t.envMeters, site: t.envSites.name }).from(t.envMeters).innerJoin(t.envSites, eq(t.envSites.id, t.envMeters.siteId))
    .where(and(eq(t.envMeters.orgId, orgId), eq(t.envMeters.active, true))).orderBy(asc(t.envSites.name), asc(t.envMeters.code));
  return rows.map(({ m, site }) => ({ ...m, apiKeyHash: undefined, hasKey: !!m.apiKeyHash, site }));
}

// ------------------------------------------------------------------ entries

export const MAX_SPAN_DAYS = 400;

type MeterRow = typeof t.envMeters.$inferSelect;

/** Refuse an entry that overlaps one already recorded for the same meter (or the same site and metric with no meter), which would count the days twice. */
export async function assertNoOverlap(tx: Tx | typeof db, orgId: string, siteId: string, meterId: string | null, metric: string, from: string, to: string, opts: { ignoreHandovers?: boolean } = {}) {
  const where = and(eq(t.envEntries.orgId, orgId), eq(t.envEntries.metric, metric), meterId ? eq(t.envEntries.meterId, meterId) : and(eq(t.envEntries.siteId, siteId), sql`${t.envEntries.meterId} is null`), lte(t.envEntries.periodStart, to), gte(t.envEntries.periodEnd, from), opts.ignoreHandovers ? sql`${t.envEntries.handoverId} is null` : undefined);
  const [clash] = await tx.select({ s: t.envEntries.periodStart, e: t.envEntries.periodEnd }).from(t.envEntries).where(where).limit(1);
  if (clash) throw new UserError(`There is already an entry for ${clash.s} to ${clash.e} that overlaps these dates. Change the dates, or delete the earlier entry first.`);
}

export const entryInput = z.object({
  siteId: z.string().uuid().optional(),
  meterId: z.string().uuid().optional(),
  metric: z.string().optional(),
  periodStart: dateStr('Choose the first day.').optional(),
  periodEnd: dateStr('Choose the last day.').optional(),
  quantity: z.coerce.number({ message: 'Enter a number.' }).min(0, 'The amount cannot be negative.').max(1e12).optional(),
  /** For a meter that shows a running total: the figure on the meter and the day it was read. */
  reading: z.coerce.number({ message: 'Enter a number.' }).min(0, 'A reading cannot be negative.').max(1e12).optional(),
  readOn: dateStr('Choose the day it was read.').optional(),
  costKes: z.coerce.number().min(0).max(1e10).optional(),
  /** Whether the amount was read from a meter or a bill, or is the best estimate someone could make. */
  quality: z.enum(['measured', 'estimated']).optional(),
  note: z.string().trim().max(300).optional(),
});

/**
 * Whether an amount per day is far from what the same meter (or site and measure) usually shows, judged against its last few entries.
 * The entry is kept either way; the flag only asks a person to check it, and the organisation is told once.
 */
async function flagFor(tx: Tx, orgId: string, siteId: string, meterId: string | null, metric: string, from: string, to: string, quantity: number) {
  const prior = await tx.select({ s: t.envEntries.periodStart, e: t.envEntries.periodEnd, q: t.envEntries.quantity }).from(t.envEntries)
    .where(and(eq(t.envEntries.orgId, orgId), eq(t.envEntries.metric, metric), meterId ? eq(t.envEntries.meterId, meterId) : and(eq(t.envEntries.siteId, siteId), sql`${t.envEntries.meterId} is null`), lte(t.envEntries.periodEnd, from)))
    .orderBy(desc(t.envEntries.periodEnd)).limit(6);
  return unusual(prior.reverse().map((r) => r.q / daysIn(r.s, r.e)), quantity / daysIn(from, to));
}

/** Records one entry. For a register meter the amount is worked out from the last reading. */
export async function recordEntry(user: SessionUser, orgId: string, raw: z.input<typeof entryInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = entryInput.parse(raw);
  return db.transaction((tx) => insertEntry(tx, { orgId, userId: user.id, source: sourceFor(user, orgId), input: i }));
}

async function insertEntry(tx: Tx, p: { orgId: string; userId: string | null; source: string; input: z.output<typeof entryInput> }) {
  const { orgId, input: i } = p;
  let meter: MeterRow | null = null;
  if (i.meterId) {
    [meter] = await tx.select().from(t.envMeters).where(and(eq(t.envMeters.id, i.meterId), eq(t.envMeters.orgId, orgId), eq(t.envMeters.active, true))).for('update');
    if (!meter) throw new UserError('Meter not found.');
  }
  const metric = meter?.metric ?? i.metric;
  if (!metric || !isMetric(metric)) throw new UserError('Choose what was measured.');
  const siteId = meter?.siteId ?? i.siteId;
  if (!siteId) throw new UserError('Choose the site.');
  const [site] = await tx.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.id, siteId), eq(t.envSites.orgId, orgId), eq(t.envSites.active, true)));
  if (!site) throw new UserError('Site not found.');
  const today = todayStr();

  let from: string, to: string, quantity: number, reading: number | null = null;
  if (meter && meter.mode === 'register') {
    if (i.reading == null) throw new UserError('Enter the reading shown on the meter.');
    const readOn = i.readOn ?? today;
    if (readOn > today) throw new UserError('That date is in the future.');
    if (meter.lastReadingOn && readOn <= meter.lastReadingOn) throw new UserError(`The last reading was on ${meter.lastReadingOn}. Enter a reading taken after that day.`);
    const c = consumptionFromRegister(meter.lastReading, i.reading);
    if (c.problem) throw new UserError(c.problem);
    if (c.quantity == null) {
      await tx.update(t.envMeters).set({ lastReading: i.reading, lastReadingOn: readOn }).where(eq(t.envMeters.id, meter.id));
      await audit({ orgId, userId: p.userId, action: 'env.meter_started', entity: 'env_meter', entityId: meter.id, detail: { reading: i.reading, on: readOn } }, tx);
      return { started: true as const, entry: null };
    }
    from = meter.lastReadingOn ? addDaysStr(meter.lastReadingOn, 1) : readOn; to = readOn; quantity = c.quantity; reading = i.reading;
  } else {
    if (!i.periodStart || !i.periodEnd) throw new UserError('Enter the first and last day the amount covers.');
    if (i.quantity == null) throw new UserError('Enter the amount used.');
    from = i.periodStart; to = i.periodEnd; quantity = i.quantity;
    if (to < from) throw new UserError('The last day is before the first day.');
    if (to > today) throw new UserError('The period ends in the future. Enter it once the period is over.');
    if (daysIn(from, to) > MAX_SPAN_DAYS) throw new UserError('A single entry can cover at most 13 months.');
  }
  await assertNoOverlap(tx, orgId, siteId, meter?.id ?? null, metric, from, to);
  const flag = await flagFor(tx, orgId, siteId, meter?.id ?? null, metric, from, to, quantity);
  const [e] = await tx.insert(t.envEntries).values({ orgId, siteId, meterId: meter?.id ?? null, metric, periodStart: from, periodEnd: to, quantity, reading, costKes: i.costKes ?? null, source: p.source, quality: p.source === 'device' ? 'measured' : i.quality ?? 'measured', flag, note: i.note ?? null, enteredBy: p.userId }).returning();
  if (flag) {
    const def = METRICS[metric as MetricKey];
    await notify({ orgId, title: `${def.label} looks ${flag === 'high' ? 'much higher' : 'much lower'} than usual${meter ? ` on ${meter.code}` : ''}`, body: `${quantity} ${def.unit} for ${fmtDate(from)} to ${fmtDate(to)}. Check the reading or the bill. If it is right, nothing more is needed.`, href: '/environment/data', kind: 'environment' }, tx);
  }
  if (meter && meter.mode === 'register') await tx.update(t.envMeters).set({ lastReading: reading, lastReadingOn: to, lastSeenAt: p.source === 'device' ? new Date() : meter.lastSeenAt }).where(eq(t.envMeters.id, meter.id));
  else if (meter && p.source === 'device') await tx.update(t.envMeters).set({ lastSeenAt: new Date() }).where(eq(t.envMeters.id, meter.id));
  await audit({ orgId, userId: p.userId, action: 'env.entry', entity: 'env_entry', entityId: e.id, detail: { metric, from, to, quantity, source: p.source, quality: e.quality, flag } }, tx);
  return { started: false as const, entry: e };
}

export async function deleteEntry(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  await db.transaction(async (tx) => {
    const [e] = await tx.select().from(t.envEntries).where(and(eq(t.envEntries.id, id), eq(t.envEntries.orgId, orgId))).for('update');
    if (!e) throw new UserError('Entry not found.');
    if (e.handoverId) throw new UserError('This entry comes from a waste handover. Delete the handover instead, on the Waste handovers page.');
    if (e.meterId) {
      const [m] = await tx.select().from(t.envMeters).where(eq(t.envMeters.id, e.meterId)).for('update');
      if (m && m.mode === 'register') {
        if (m.lastReadingOn !== e.periodEnd) throw new UserError('Only the latest reading on a meter can be deleted. Delete the newer ones first.');
        await tx.update(t.envMeters).set({ lastReading: e.reading != null ? e.reading - e.quantity : null, lastReadingOn: addDaysStr(e.periodStart, -1) }).where(eq(t.envMeters.id, m.id));
      }
    }
    await tx.delete(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'entry'), eq(t.evidenceFiles.entityId, id), eq(t.evidenceFiles.orgId, orgId)));
    await tx.delete(t.envEntries).where(eq(t.envEntries.id, id));
    await audit({ orgId, userId: user.id, action: 'env.entry_deleted', entity: 'env_entry', entityId: id, detail: { metric: e.metric, from: e.periodStart, to: e.periodEnd, quantity: e.quantity } }, tx);
  });
}

/** Someone has looked at an entry that was flagged as unusual and found it right (or corrected it elsewhere). */
export async function clearFlag(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const [e] = await db.update(t.envEntries).set({ flag: null }).where(and(eq(t.envEntries.id, id), eq(t.envEntries.orgId, orgId))).returning({ metric: t.envEntries.metric });
  if (!e) throw new UserError('Entry not found.');
  await audit({ orgId, userId: user.id, action: 'env.entry_checked', entity: 'env_entry', entityId: id, detail: { metric: e.metric } });
}

export async function listEntries(user: SessionUser, orgId: string, opts: { siteId?: string; metric?: string; from?: string; to?: string; limit?: number } = {}) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  const rows = await db.select({ e: t.envEntries, site: t.envSites.name, meter: t.envMeters.code, by: t.users.name })
    .from(t.envEntries).innerJoin(t.envSites, eq(t.envSites.id, t.envEntries.siteId)).leftJoin(t.envMeters, eq(t.envMeters.id, t.envEntries.meterId)).leftJoin(t.users, eq(t.users.id, t.envEntries.enteredBy))
    .where(and(eq(t.envEntries.orgId, orgId), opts.siteId ? eq(t.envEntries.siteId, opts.siteId) : undefined, opts.metric ? eq(t.envEntries.metric, opts.metric) : undefined, opts.from ? gte(t.envEntries.periodEnd, opts.from) : undefined, opts.to ? lte(t.envEntries.periodStart, opts.to) : undefined))
    .orderBy(desc(t.envEntries.periodEnd), desc(t.envEntries.createdAt)).limit(opts.limit ?? 500);
  const ids = rows.map((r) => r.e.id);
  const files = ids.length ? await db.select({ entityId: t.evidenceFiles.entityId, n: sql<number>`count(*)::int` }).from(t.evidenceFiles).where(and(eq(t.evidenceFiles.entity, 'entry'), inArray(t.evidenceFiles.entityId, ids))).groupBy(t.evidenceFiles.entityId) : [];
  const nFiles = new Map(files.map((f) => [f.entityId, f.n]));
  return rows.map((r) => ({ ...r.e, site: r.site, meter: r.meter, by: r.by, files: nFiles.get(r.e.id) ?? 0 }));
}

/**
 * A meter that reports by itself. It identifies with the key it was given; the code must belong to that key, so one meter's key
 * cannot report for another. Register meters send the running total ({ code, reading, at }), period meters the amount ({ code, quantity, from, to }).
 */
export const deviceInput = z.object({
  code: z.string().min(1).max(24),
  reading: z.number().min(0).max(1e12).optional(),
  quantity: z.number().min(0).max(1e12).optional(),
  at: z.string().datetime().optional(),
  from: dateStr().optional(),
  to: dateStr().optional(),
});

export async function ingestMeterReading(apiKey: string, raw: unknown) {
  const i = deviceInput.parse(raw);
  const hash = sha256(apiKey);
  const [meter] = await db.select().from(t.envMeters).where(and(eq(t.envMeters.code, i.code.toUpperCase()), eq(t.envMeters.apiKeyHash, hash), eq(t.envMeters.active, true)));
  if (!meter || !meter.apiKeyHash || !safeEqual(meter.apiKeyHash, hash)) throw new UserError('Unknown meter or key.');
  const at = i.at ? new Date(i.at) : new Date();
  if (at.getTime() > Date.now() + 5 * 60e3) throw new UserError('Reading is dated in the future.');
  const readOn = todayStr(at.getTime());
  const input: z.output<typeof entryInput> = meter.mode === 'register'
    ? { meterId: meter.id, reading: i.reading, readOn }
    : { meterId: meter.id, quantity: i.quantity, periodStart: i.from ?? readOn, periodEnd: i.to ?? readOn };
  if (meter.mode === 'register' && i.reading == null) throw new UserError('Send the meter reading as "reading".');
  if (meter.mode === 'period' && i.quantity == null) throw new UserError('Send the amount used as "quantity".');
  const r = await db.transaction((tx) => insertEntry(tx, { orgId: meter.orgId, userId: null, source: 'device', input }));
  return { code: meter.code, started: r.started, quantity: r.entry?.quantity ?? null };
}

// ------------------------------------------------------------------ summaries

const startOfMonthsAgo = (today: string, months: number) => {
  const y = +today.slice(0, 4), m = +today.slice(5, 7) - 1 - months;
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};

/** Everything the environment overview shows, for the last 12 full months and the month in progress. */
export async function environmentOverview(user: SessionUser, orgId: string, siteId?: string | null) {
  ensure(user, 'env:read');
  const org = await assertOrgAccess(user, orgId);
  const today = todayStr();
  const from = startOfMonthsAgo(today, 11);
  const [entries, sites, meters] = await Promise.all([
    loadEntries(orgId, from, today, siteId),
    db.select().from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))),
    db.select().from(t.envMeters).where(and(eq(t.envMeters.orgId, orgId), eq(t.envMeters.active, true))),
  ]);
  const months = monthsBetween(from, today).map(([a, b]) => ({ from: a, to: b > today ? today : b, label: monthLabel(a), sum: sumByMetric(entries, a, b > today ? today : b), partial: b > today }));
  const last12 = sumByMetric(entries, from, today);
  const fp = await footprintFor(orgId, from, today, siteId);
  const monthlyCo2 = await Promise.all(months.map(async (m) => (await footprintFor(orgId, m.from, m.to, siteId)).footprint.totalKg));
  // The latest complete month against the one before it.
  const done = months.filter((m) => !m.partial);
  const latest = done.at(-1), prev = done.at(-2);
  const change = (key: MetricKey) => (latest && prev && (prev.sum[key] ?? 0) > 0 ? ((latest.sum[key] ?? 0) - (prev.sum[key] ?? 0)) / prev.sum[key] : null);
  // Meters nobody has reported on lately, so a gap is seen before it spoils a report.
  const lastEntry = new Map<string, string>();
  for (const e of await db.select({ m: t.envEntries.meterId, d: sql<string>`max(${t.envEntries.periodEnd})` }).from(t.envEntries).where(and(eq(t.envEntries.orgId, orgId))).groupBy(t.envEntries.meterId)) if (e.m) lastEntry.set(e.m, e.d);
  const stale = meters.filter((m) => !siteId || m.siteId === siteId).map((m) => ({ id: m.id, code: m.code, name: m.name, last: lastEntry.get(m.id) ?? null }))
    .filter((m) => !m.last || daysIn(m.last, today) > 45);
  // A meter that reports by itself and has gone quiet is a different problem from a bill that has not been entered yet.
  const quiet = meters.filter((m) => m.apiKeyHash && (!siteId || m.siteId === siteId) && isQuiet(m.lastSeenAt, m.createdAt)).map((m) => ({ id: m.id, code: m.code, name: m.name, lastSeenAt: m.lastSeenAt }));
  const flagged = await db.select({ id: t.envEntries.id, metric: t.envEntries.metric, flag: t.envEntries.flag, from: t.envEntries.periodStart, to: t.envEntries.periodEnd, quantity: t.envEntries.quantity, site: t.envSites.name })
    .from(t.envEntries).innerJoin(t.envSites, eq(t.envSites.id, t.envEntries.siteId)).where(and(eq(t.envEntries.orgId, orgId), sql`${t.envEntries.flag} is not null`, gte(t.envEntries.periodEnd, from), siteId ? eq(t.envEntries.siteId, siteId) : undefined)).orderBy(desc(t.envEntries.periodEnd)).limit(10);
  return {
    org, sites, from, to: today, months, monthlyCo2, last12, kpis: kpis(last12), footprint: fp.footprint, latest, prev, change, stale, quiet, flagged, hasData: entries.length > 0,
  };
}

// ------------------------------------------------------------------ targets

const componentsOf = (metric: string): string[] => {
  switch (metric) {
    case 'water_withdrawn': return ['water_municipal', 'water_borehole', 'water_harvested'];
    case 'co2e_total': return METRIC_KEYS.filter((k) => 'scope' in METRICS[k]);
    case 'renewable_share': return ['electricity_grid', 'electricity_solar'];
    case 'water_reuse_rate': return ['water_municipal', 'water_borehole', 'water_harvested', 'water_reused'];
    case 'waste_diversion': return ['waste_general', 'waste_recycled', 'waste_organic', 'waste_hazardous'];
    default: return [metric];
  }
};

/** The level of a target metric over a range: per day for quantities, the ratio for percentages. Null when there is no data to judge by. */
async function levelOver(orgId: string, metric: string, from: string, to: string, siteId?: string | null, minDays = 30) {
  const info = TARGET_METRICS[metric];
  const { footprint, sum, entries } = await footprintFor(orgId, from, to, siteId);
  const covered = Math.max(0, ...componentsOf(metric).map((c) => coveredDays(entries, c, from, to)));
  const value = targetValue(metric, sum, footprint.totalKg);
  const enough = covered >= minDays;
  return { value: value == null ? null : info.ratio ? value : perDay(value, daysIn(from, to)), covered, enough };
}

export const targetInput = z.object({
  title: z.string().trim().min(3, 'Give the target a short name.').max(100),
  metric: z.string().refine((m) => isTargetMetric(m), 'Choose what the target is about.'),
  siteId: z.string().uuid().optional(),
  changePct: z.coerce.number({ message: 'Enter a number.' }).min(1, 'Use at least 1.').max(100, 'Use at most 100.'),
  baselineFrom: dateStr('Choose the first day of the baseline.'),
  baselineTo: dateStr('Choose the last day of the baseline.'),
  dueOn: dateStr('Choose the date to achieve it by.'),
  owner: z.string().trim().max(80).optional(),
});

export async function createTarget(user: SessionUser, orgId: string, raw: z.input<typeof targetInput>) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const i = targetInput.parse(raw);
  const today = todayStr();
  if (i.baselineTo < i.baselineFrom) throw new UserError('The baseline ends before it starts.');
  if (i.baselineTo > today) throw new UserError('The baseline must be a period that has already finished.');
  if (i.dueOn <= i.baselineTo) throw new UserError('The target date must be after the baseline period.');
  if (daysIn(i.baselineFrom, i.baselineTo) < 30) throw new UserError('Use a baseline of at least 30 days so that one odd month does not set the target.');
  if (i.siteId) { const [s] = await db.select({ id: t.envSites.id }).from(t.envSites).where(and(eq(t.envSites.id, i.siteId), eq(t.envSites.orgId, orgId))); if (!s) throw new UserError('Site not found.'); }
  const info = TARGET_METRICS[i.metric];
  const base = await levelOver(orgId, i.metric, i.baselineFrom, i.baselineTo, i.siteId);
  if (!base.enough || base.value == null) throw new UserError('There are not enough records in that baseline period (at least 30 days with data). Enter the earlier bills or readings first, or choose a period that has them.');
  if (info.good === 'down' && base.value <= 0) throw new UserError('The baseline is zero, so there is nothing to reduce.');
  const [row] = await db.insert(t.envTargets).values({ orgId, siteId: i.siteId ?? null, title: i.title, metric: i.metric, good: info.good, changePct: i.changePct, baselineFrom: i.baselineFrom, baselineTo: i.baselineTo, baseline: base.value, dueOn: i.dueOn, owner: i.owner ?? null, createdBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'env.target_set', entity: 'env_target', entityId: row.id, detail: { metric: i.metric, changePct: i.changePct, baseline: base.value, dueOn: i.dueOn } });
  return row;
}

export async function archiveTarget(user: SessionUser, orgId: string, id: string) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  const [r] = await db.update(t.envTargets).set({ status: 'archived' }).where(and(eq(t.envTargets.id, id), eq(t.envTargets.orgId, orgId))).returning();
  if (!r) throw new UserError('Target not found.');
  await audit({ orgId, userId: user.id, action: 'env.target_archived', entity: 'env_target', entityId: id, detail: { title: r.title } });
}

/** Active targets with where each one stands. The current level is the last 90 days, ended today. */
export async function targetsWithProgress(user: SessionUser, orgId: string) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  return computeTargets(orgId);
}

/** The same without a person, for reports built by the daily job. */
export async function computeTargets(orgId: string, today = todayStr()) {
  const rows = await db.select({ g: t.envTargets, site: t.envSites.name }).from(t.envTargets).leftJoin(t.envSites, eq(t.envSites.id, t.envTargets.siteId))
    .where(and(eq(t.envTargets.orgId, orgId), eq(t.envTargets.status, 'active'))).orderBy(asc(t.envTargets.dueOn));
  const from = addDaysStr(today, -89);
  const out = [];
  for (const { g, site } of rows) {
    const info = TARGET_METRICS[g.metric];
    const cur = await levelOver(orgId, g.metric, from, today, g.siteId);
    const target = { metric: g.metric, good: g.good as 'down' | 'up', changePct: g.changePct, baseline: g.baseline, baselineTo: g.baselineTo, dueOn: g.dueOn };
    const progress = targetProgress(target, info.ratio, cur.value, today, cur.enough);
    out.push({ ...g, site, label: info.label, unit: info.unit + (info.ratio ? '' : '/day'), ratio: info.ratio, goal: goalOf(target, info.ratio), progress, overdue: g.dueOn < today && progress.status !== 'achieved' });
  }
  return out;
}

