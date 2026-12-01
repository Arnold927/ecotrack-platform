import 'server-only';
import { fmtDate } from '@/lib/utils';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { assertOrgAccess } from './access';
import { footprintFor, loadFactors, todayStr } from './base';
import { computeTargets } from './data';
import { addDaysStr, daysIn, estimatedShare, kpis, METRICS, METRIC_KEYS, monthEnd, monthLabel, monthStart, monthsBetween, sumByMetric } from '@/domain/environment';
import { loadHandovers, traceSummary } from './handovers';
import { loadEntries } from './base';
import { SCOPE_LABEL } from '@/domain/footprint';
import { THREATENED } from './bio';
import { r2 } from '@/domain/finance';

export type Summary = Record<string, number | string>;
export const ENV_REPORT_KINDS = ['environment', 'footprint', 'biodiversity', 'ems_review'] as const;
export type EnvReportKind = (typeof ENV_REPORT_KINDS)[number];
export const isEnvReportKind = (k: string): k is EnvReportKind => (ENV_REPORT_KINDS as readonly string[]).includes(k);

const n = (v: unknown) => Number(v ?? 0);

async function environmentSummary(orgId: string, from: string, to: string): Promise<Summary> {
  const { footprint, sum, entries } = await footprintFor(orgId, from, to);
  const k = kpis(sum);
  const out: Summary = { Period: `${from} to ${to}`, 'Days in period': daysIn(from, to) };
  const [sites] = await db.select({ n: sql<number>`count(*)::int` }).from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true)));
  out['Sites measured'] = sites.n; out['Entries in the period'] = entries.length;
  for (const key of METRIC_KEYS) if (sum[key]) out[`${METRICS[key].label} (${METRICS[key].unit})`] = r2(sum[key]);
  if (k.renewableShare != null) out['Share of electricity from solar (%)'] = r2(k.renewableShare);
  if (k.waterReuseRate != null) out['Water reuse rate (%)'] = r2(k.waterReuseRate);
  if (k.diversion != null) out['Waste diversion from disposal (%)'] = r2(k.diversion);
  out['Greenhouse-gas footprint (kg CO2e)'] = r2(footprint.totalKg);
  Object.assign(out, dataQuality(entries, from, to));
  Object.assign(out, await handoverFigures(orgId, from, to));
  const targets = await computeTargets(orgId, to > todayStr() ? todayStr() : to);
  out['Targets in force'] = targets.length;
  for (const s of ['achieved', 'on_track', 'behind', 'no_data'] as const) { const c = targets.filter((g) => g.progress.status === s).length; if (c) out[`Targets ${s.replace('_', ' ')}`] = c; }
  return out;
}

/** How much of the data is measured and how much is a best estimate, so a reader can judge it. */
function dataQuality(entries: { metric: string; periodStart: string; periodEnd: string; quantity: number; quality?: string }[], from: string, to: string): Summary {
  const out: Summary = {};
  const est = entries.filter((e) => e.quality === 'estimated').length;
  out['Entries from meters or bills'] = entries.length - est;
  out['Entries based on estimates'] = est;
  const share = estimatedShare(entries, from, to);
  for (const [k, v] of Object.entries(share)) out[`Estimated share of ${METRICS[k as keyof typeof METRICS]?.label ?? k} (%)`] = v;
  return out;
}

/** Waste the organisation handed to others, and how far it can be followed. Nothing is listed when there were no handovers. */
async function handoverFigures(orgId: string, from: string, to: string): Promise<Summary> {
  const tr = traceSummary(await loadHandovers(orgId, { from, to }));
  if (!tr.count) return {};
  const out: Summary = { 'Waste handovers recorded': tr.count, 'Waste handed over (kg)': tr.totalKg };
  if (tr.confirmedPct != null) out['Handed-over waste weighed by the receiver (%)'] = tr.confirmedPct;
  if (tr.tracedPct != null) out['Handed-over waste traced to a verified batch (%)'] = tr.tracedPct;
  if (tr.recoveredKg) out['Recovered from handed-over waste (kg)'] = tr.recoveredKg;
  return out;
}

export type Chart = { id: string; title: string; unit: string; labels: string[]; series: { name: string; values: number[] }[] };

/** Monthly figures for the charts in a report's PDF. They are saved with the report, so the charts show exactly what the figures were when it was issued. */
export async function reportCharts(kind: EnvReportKind, orgId: string, from: string, to: string): Promise<Chart[]> {
  if (kind !== 'environment' && kind !== 'footprint') return [];
  const entries = await loadEntries(orgId, from, to);
  const months = monthsBetween(from, to).map(([a, b]) => ({ a: a < from ? from : a, b: b > to ? to : b, label: monthLabel(a) }));
  const sums = months.map((m) => sumByMetric(entries, m.a, m.b));
  const labels = months.map((m) => m.label);
  const col = (key: string) => sums.map((s) => r2(s[key] ?? 0));
  const fps = await Promise.all(months.map(async (m) => (await footprintFor(orgId, m.a, m.b)).footprint));
  const out: Chart[] = [];
  if (kind === 'footprint') {
    out.push({ id: 'scope', title: 'Greenhouse-gas emissions by scope', unit: 'kg CO2e', labels, series: [1, 2, 3].map((s) => ({ name: `Scope ${s}`, values: fps.map((f) => r2(f.byScope[s as 1 | 2 | 3])) })) });
    return out;
  }
  const has = (...keys: string[]) => keys.some((k) => sums.some((s) => (s[k] ?? 0) > 0));
  if (has('electricity_grid', 'electricity_solar')) out.push({ id: 'electricity', title: 'Electricity', unit: 'kWh', labels, series: [{ name: 'Grid', values: col('electricity_grid') }, { name: 'Solar', values: col('electricity_solar') }] });
  if (has('water_municipal', 'water_borehole', 'water_harvested')) out.push({ id: 'water', title: 'Water taken in', unit: 'm³', labels, series: [{ name: 'Mains', values: col('water_municipal') }, { name: 'Borehole or river', values: col('water_borehole') }, { name: 'Rainwater', values: col('water_harvested') }] });
  if (has('waste_general', 'waste_recycled', 'waste_organic', 'waste_hazardous')) out.push({ id: 'waste', title: 'Waste', unit: 'kg', labels, series: [{ name: 'To disposal', values: sums.map((s) => r2((s.waste_general ?? 0) + (s.waste_hazardous ?? 0))) }, { name: 'Recycled or composted', values: sums.map((s) => r2((s.waste_recycled ?? 0) + (s.waste_organic ?? 0))) }] });
  out.push({ id: 'co2e', title: 'Greenhouse-gas footprint', unit: 'kg CO2e', labels, series: [{ name: 'Total', values: fps.map((f) => r2(f.totalKg)) }] });
  return out;
}

async function footprintSummary(orgId: string, from: string, to: string): Promise<Summary> {
  const { footprint } = await footprintFor(orgId, from, to);
  const factors = await loadFactors(orgId);
  const out: Summary = { Period: `${from} to ${to}`, 'Total (kg CO2e)': r2(footprint.totalKg) };
  for (const s of [1, 2, 3] as const) out[`${SCOPE_LABEL[s]} (kg CO2e)`] = r2(footprint.byScope[s]);
  for (const l of footprint.lines) { out[`${l.label}: amount (${l.unit})`] = r2(l.quantity); out[`${l.label}: factor (kg CO2e per ${l.unit})`] = l.kgCo2ePerUnit; out[`${l.label} (kg CO2e)`] = r2(l.kgCo2e); }
  const people = n((await db.select({ p: sql<string>`coalesce(sum(${t.envSites.headcount}),0)` }).from(t.envSites).where(and(eq(t.envSites.orgId, orgId), eq(t.envSites.active, true))))[0]?.p);
  if (people > 0) out['Per person (kg CO2e)'] = r2(footprint.totalKg / people);
  const own = factors.filter((f) => f.overridden).length;
  out['Factors set by the organisation'] = own;
  if (own < factors.length) out['Factors still at the built-in starting values'] = factors.length - own;
  if (footprint.missingFactor.length) out['Activities with no factor (not counted)'] = footprint.missingFactor.join(', ');
  return out;
}

async function biodiversitySummary(orgId: string, from: string, to: string): Promise<Summary> {
  const obs = await db.select().from(t.bioObservations).where(and(eq(t.bioObservations.orgId, orgId), gte(t.bioObservations.observedOn, from), lte(t.bioObservations.observedOn, to)));
  const species = new Map<string, { iucn: string; taxon: string }>();
  for (const o of obs) { const key = (o.scientificName?.trim() || o.commonName.trim()).toLowerCase(); const s = species.get(key); if (!s || o.iucn !== 'unknown') species.set(key, { iucn: o.iucn !== 'unknown' ? o.iucn : s?.iucn ?? 'unknown', taxon: o.taxon }); }
  const hab = await db.select().from(t.bioHabitats).where(eq(t.bioHabitats.orgId, orgId));
  const acts = await db.select().from(t.bioActivities).where(and(eq(t.bioActivities.orgId, orgId), lte(t.bioActivities.doneOn, to)));
  const inP = acts.filter((a) => a.doneOn >= from);
  const checks = await db.select().from(t.bioChecks).where(eq(t.bioChecks.orgId, orgId));
  const latest = new Map<string, number>(); for (const c of [...checks].sort((a, b) => (a.checkedOn < b.checkedOn ? -1 : 1))) latest.set(c.activityId, c.alive);
  const planting = acts.filter((a) => a.kind === 'tree_planting' && latest.has(a.id));
  const planted = planting.reduce((s, a) => s + a.quantity, 0), alive = planting.reduce((s, a) => s + (latest.get(a.id) ?? 0), 0);
  const out: Summary = { Period: `${from} to ${to}`, 'Species recorded': species.size, 'Individuals counted': obs.reduce((s, o) => s + o.count, 0), 'Records made': obs.length, 'Threatened species (vulnerable or worse)': [...species.values()].filter((s) => THREATENED.includes(s.iucn)).length };
  out['Habitat areas mapped'] = hab.length; out['Habitat area (ha)'] = r2(hab.reduce((s, h) => s + (h.areaHa ?? 0), 0)); out['Habitat areas in poor condition'] = hab.filter((h) => h.condition === 'poor').length;
  out['Conservation activities in the period'] = inP.length;
  out['Trees planted in the period'] = inP.filter((a) => a.kind === 'tree_planting').reduce((s, a) => s + a.quantity, 0);
  out['Habitat restored in the period (ha)'] = r2(inP.filter((a) => ['habitat_restoration', 'wetland_rehab'].includes(a.kind)).reduce((s, a) => s + a.quantity, 0));
  out['Invasive species cleared in the period (ha)'] = r2(inP.filter((a) => a.kind === 'invasive_removal').reduce((s, a) => s + a.quantity, 0));
  if (planted > 0) { out['Tree survival at the latest check (%)'] = r2((alive / planted) * 100); out['Trees covered by a survival check'] = planted; }
  return out;
}

async function emsSummary(orgId: string, from: string, to: string): Promise<Summary> {
  const [aspects, objectives, audits, findings] = await Promise.all([
    db.select().from(t.emsAspects).where(eq(t.emsAspects.orgId, orgId)), db.select().from(t.emsObjectives).where(eq(t.emsObjectives.orgId, orgId)),
    db.select().from(t.emsAudits).where(eq(t.emsAudits.orgId, orgId)), db.select().from(t.emsFindings).where(eq(t.emsFindings.orgId, orgId)),
  ]);
  const today = todayStr();
  const done = (kind: string) => audits.filter((a) => a.kind === kind && a.status === 'done').map((a) => a.heldOn).sort().at(-1) ?? 'none yet';
  const out: Summary = { Period: `${from} to ${to}`, 'Environmental aspects registered': aspects.length, 'Significant aspects': aspects.filter((a) => a.severity * a.likelihood >= 12).length };
  for (const s of ['planned', 'in_progress', 'achieved', 'missed']) out[`Objectives ${s.replace('_', ' ')}`] = objectives.filter((o) => o.status === s).length;
  out['Audits and reviews held in the period'] = audits.filter((a) => a.status === 'done' && a.heldOn >= from && a.heldOn <= to).length;
  out['Findings raised in the period'] = findings.filter((f) => f.createdAt >= new Date(from + 'T00:00:00+03:00') && f.createdAt < new Date(addDaysStr(to, 1) + 'T00:00:00+03:00')).length;
  out['Findings open now'] = findings.filter((f) => f.status === 'open').length;
  out['Findings overdue now'] = findings.filter((f) => f.status === 'open' && f.dueOn && f.dueOn < today).length;
  out['Nonconformities open now'] = findings.filter((f) => f.status === 'open' && (f.kind === 'major_nc' || f.kind === 'minor_nc')).length;
  out['Last internal audit'] = done('internal_audit'); out['Last management review'] = done('management_review');
  const targets = await computeTargets(orgId, to > today ? today : to);
  out['Targets in force'] = targets.length; out['Targets achieved or on track'] = targets.filter((g) => ['achieved', 'on_track'].includes(g.progress.status)).length; out['Targets behind'] = targets.filter((g) => g.progress.status === 'behind').length;
  const fp = (await footprintFor(orgId, from, to)).footprint;
  out['Greenhouse-gas footprint (kg CO2e)'] = r2(fp.totalKg);
  return out;
}

export const ENV_REPORTS: Record<EnvReportKind, { title: string; blurb: string; build: (orgId: string, from: string, to: string) => Promise<Summary> }> = {
  environment: { title: 'Environmental performance', blurb: 'Electricity, fuel, water, wastewater and waste for the period, the carbon footprint and how each target stands.', build: environmentSummary },
  footprint: { title: 'Carbon footprint', blurb: 'Emissions by scope and by activity, with every factor used so the figures can be re-worked.', build: footprintSummary },
  biodiversity: { title: 'Biodiversity and conservation', blurb: 'Species recorded, habitat condition, restoration work and tree survival.', build: biodiversitySummary },
  ems_review: { title: 'Management system review', blurb: 'Aspects, objectives, audits, open findings and target progress: the inputs for a management review.', build: emsSummary },
};

/** The reports an organisation has set to run by itself. */
export async function listSchedules(user: SessionUser, orgId: string) {
  ensure(user, 'env:read');
  await assertOrgAccess(user, orgId);
  return db.select().from(t.reportSchedules).where(eq(t.reportSchedules.orgId, orgId));
}

export async function setSchedule(user: SessionUser, orgId: string, input: { kind: string; frequency: string; active: boolean }) {
  ensure(user, 'env:write');
  await assertOrgAccess(user, orgId);
  if (!isEnvReportKind(input.kind)) throw new UserError('Choose a report.');
  if (input.frequency !== 'monthly' && input.frequency !== 'annual') throw new UserError('Choose monthly or annual.');
  await db.insert(t.reportSchedules).values({ orgId, kind: input.kind, frequency: input.frequency, active: input.active, createdBy: user.id })
    .onConflictDoUpdate({ target: [t.reportSchedules.orgId, t.reportSchedules.kind, t.reportSchedules.frequency], set: { active: input.active, createdBy: user.id } });
  await audit({ orgId, userId: user.id, action: input.active ? 'report.schedule_on' : 'report.schedule_off', entity: 'report_schedule', detail: { kind: input.kind, frequency: input.frequency } });
}

/** The most recent finished month or calendar year as of a day. */
export function lastFullPeriod(frequency: 'monthly' | 'annual', today: string): { from: string; to: string } {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  if (frequency === 'annual') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
  return { from: monthStart(prev), to: monthEnd(prev) };
}

/** What the daily job calls: create every scheduled report whose last finished period has not been made yet. Returns how many were made. */
export async function runScheduledReports(today = todayStr(), saveReport: (a: { orgId: string; userId: string | null; kind: EnvReportKind; from: string; to: string }) => Promise<void>) {
  const due = await db.select().from(t.reportSchedules).where(eq(t.reportSchedules.active, true));
  let made = 0;
  for (const s of due) {
    if (!isEnvReportKind(s.kind)) continue;
    const p = lastFullPeriod(s.frequency as 'monthly' | 'annual', today);
    if (s.lastPeriodEnd && s.lastPeriodEnd >= p.to) continue;
    await saveReport({ orgId: s.orgId, userId: s.createdBy, kind: s.kind, from: p.from, to: p.to });
    await db.update(t.reportSchedules).set({ lastPeriodEnd: p.to, lastRunAt: new Date() }).where(eq(t.reportSchedules.id, s.id));
    await notify({ orgId: s.orgId, title: `${ENV_REPORTS[s.kind].title} for ${fmtDate(p.from)} to ${fmtDate(p.to)} is ready`, href: '/reports', kind: 'report' });
    made++;
  }
  return made;
}

export { inArray };
