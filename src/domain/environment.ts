/**
 * Environmental measures: what can be metered, how a bill or meter reading is spread over calendar time,
 * how a target is judged. Pure functions with no database, so every figure on a report can be re-derived.
 */

export type Category = 'energy' | 'fuel' | 'water' | 'wastewater' | 'waste' | 'travel' | 'freight' | 'refrigerant';

export type MetricDef = {
  label: string;
  category: Category;
  unit: string;
  /** What a lower number means for the organisation. 'reduce' metrics are things to use less of. */
  good: 'down' | 'up';
  /** Greenhouse-gas scope this activity falls under, when it has emissions at all. */
  scope?: 1 | 2 | 3;
  hint?: string;
};

/** Everything a meter or a monthly entry can measure. The keys are stored, so they never change. */
export const METRICS = {
  electricity_grid: { label: 'Grid electricity', category: 'energy', unit: 'kWh', good: 'down', scope: 2, hint: 'From the utility bill or a sub-meter.' },
  electricity_solar: { label: 'Solar electricity used on site', category: 'energy', unit: 'kWh', good: 'up', hint: 'Generated and used on site, from the inverter.' },
  fuel_diesel: { label: 'Diesel', category: 'fuel', unit: 'L', good: 'down', scope: 1, hint: 'Generators, boilers and company vehicles.' },
  fuel_petrol: { label: 'Petrol', category: 'fuel', unit: 'L', good: 'down', scope: 1 },
  fuel_lpg: { label: 'LPG', category: 'fuel', unit: 'kg', good: 'down', scope: 1, hint: 'Cooking, heating, forklifts.' },
  water_municipal: { label: 'Mains water', category: 'water', unit: 'm³', good: 'down', scope: 3, hint: 'From the water company bill.' },
  water_borehole: { label: 'Borehole or river water', category: 'water', unit: 'm³', good: 'down' },
  water_harvested: { label: 'Rainwater harvested', category: 'water', unit: 'm³', good: 'up' },
  water_reused: { label: 'Water recycled or reused on site', category: 'water', unit: 'm³', good: 'up' },
  wastewater_discharged: { label: 'Wastewater discharged', category: 'wastewater', unit: 'm³', good: 'down', scope: 3, hint: 'To sewer or to the environment.' },
  waste_general: { label: 'General waste to disposal', category: 'waste', unit: 'kg', good: 'down', scope: 3 },
  waste_recycled: { label: 'Waste recycled', category: 'waste', unit: 'kg', good: 'up' },
  waste_organic: { label: 'Organic waste composted or digested', category: 'waste', unit: 'kg', good: 'up' },
  waste_hazardous: { label: 'Hazardous waste', category: 'waste', unit: 'kg', good: 'down', scope: 3 },
  travel_road_km: { label: 'Business travel by road', category: 'travel', unit: 'km', good: 'down', scope: 3, hint: 'Staff trips in vehicles you do not own.' },
  travel_air_km: { label: 'Business travel by air', category: 'travel', unit: 'km', good: 'down', scope: 3, hint: 'Passenger-kilometres flown, from tickets or a travel agent report.' },
  commute_km: { label: 'Staff commuting', category: 'travel', unit: 'km', good: 'down', scope: 3, hint: 'Passenger-kilometres, from a staff survey or an estimate.' },
  freight_tkm: { label: 'Goods transported by others', category: 'freight', unit: 't·km', good: 'down', scope: 3, hint: 'Tonnes carried times kilometres, from carrier invoices.' },
  refrigerant_loss: { label: 'Refrigerant topped up (leaked)', category: 'refrigerant', unit: 'kg', good: 'down', scope: 1, hint: 'Gas added to cooling equipment at a service. Each gas has its own factor, so set it before using this.' },
} as const satisfies Record<string, MetricDef>;

export type MetricKey = keyof typeof METRICS;
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
export const isMetric = (k: string): k is MetricKey => k in METRICS;

export const CATEGORY_LABEL: Record<Category, string> = {
  energy: 'Electricity', fuel: 'Fuel', water: 'Water', wastewater: 'Wastewater', waste: 'Waste', travel: 'Travel', freight: 'Freight', refrigerant: 'Refrigerant',
};

/** Figures worked out from the entries rather than metered, which a target can also follow. */
export const DERIVED = {
  water_withdrawn: { label: 'Water taken in (mains, borehole, rainwater)', unit: 'm³', good: 'down' },
  co2e_total: { label: 'Greenhouse-gas footprint (scopes 1 to 3)', unit: 'kg CO2e', good: 'down' },
  renewable_share: { label: 'Share of electricity from solar', unit: '%', good: 'up' },
  water_reuse_rate: { label: 'Water reuse rate', unit: '%', good: 'up' },
  waste_diversion: { label: 'Waste diversion from disposal', unit: '%', good: 'up' },
} as const;
export type DerivedKey = keyof typeof DERIVED;
export type TargetMetric = MetricKey | DerivedKey;
export const TARGET_METRICS: Record<string, { label: string; unit: string; good: 'down' | 'up'; ratio: boolean }> = {
  ...Object.fromEntries(METRIC_KEYS.map((k) => [k, { label: METRICS[k].label, unit: METRICS[k].unit, good: METRICS[k].good, ratio: false }])),
  ...Object.fromEntries((Object.keys(DERIVED) as DerivedKey[]).map((k) => [k, { ...DERIVED[k], ratio: DERIVED[k].unit === '%' }])),
};
export const isTargetMetric = (k: string) => k in TARGET_METRICS;

// ---------------------------------------------------------------- dates

/** Dates are 'YYYY-MM-DD'. Nairobi has no daylight saving, so a date is a plain calendar day. */
const DAY = 864e5;
export const toDay = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const dayStr = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDaysStr = (s: string, n: number) => dayStr(toDay(s) + n * DAY);
/** Days covered by an inclusive range. */
export const daysIn = (from: string, to: string) => Math.round((toDay(to) - toDay(from)) / DAY) + 1;
export const monthStart = (s: string) => s.slice(0, 8) + '01';
export const monthEnd = (s: string) => dayStr(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0));
export const monthLabel = (s: string) => new Date(toDay(s)).toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

/** Calendar months from the one containing `from` to the one containing `to`, as [first day, last day]. */
export function monthsBetween(from: string, to: string): [string, string][] {
  const out: [string, string][] = [];
  let cur = monthStart(from);
  while (cur <= to) { out.push([cur, monthEnd(cur)]); cur = addDaysStr(monthEnd(cur), 1); if (out.length > 120) break; }
  return out;
}

export type Entry = { metric: string; periodStart: string; periodEnd: string; quantity: number; quality?: string };

/** Days two inclusive ranges share. */
export function overlapDays(aFrom: string, aTo: string, bFrom: string, bTo: string): number {
  const lo = Math.max(toDay(aFrom), toDay(bFrom)), hi = Math.min(toDay(aTo), toDay(bTo));
  return hi < lo ? 0 : Math.round((hi - lo) / DAY) + 1;
}

/**
 * The part of an entry that falls inside a range. A bill for 20 March to 19 April counts partly in March and partly in April,
 * in proportion to the days, so a monthly chart is not distorted by when the bills happened to be dated.
 */
export function allocate(e: Pick<Entry, 'periodStart' | 'periodEnd' | 'quantity'>, from: string, to: string): number {
  const total = daysIn(e.periodStart, e.periodEnd);
  if (total <= 0) return 0;
  return e.quantity * (overlapDays(e.periodStart, e.periodEnd, from, to) / total);
}

/** Totals per metric inside a range. */
export function sumByMetric(entries: Entry[], from: string, to: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of entries) {
    const q = allocate(e, from, to);
    if (q) out[e.metric] = (out[e.metric] ?? 0) + q;
  }
  return out;
}

/** How many days of the range have at least one entry for the metric, to show how complete the record is. */
export function coveredDays(entries: Entry[], metric: string, from: string, to: string): number {
  const spans = entries.filter((e) => e.metric === metric).map((e) => [Math.max(toDay(e.periodStart), toDay(from)), Math.min(toDay(e.periodEnd), toDay(to))] as const).filter(([a, b]) => b >= a).sort((x, y) => x[0] - y[0]);
  let covered = 0, end = -Infinity;
  for (const [a, b] of spans) { const s = Math.max(a, end + DAY); if (b >= s) covered += Math.round((b - s) / DAY) + 1; end = Math.max(end, b); }
  return covered;
}

// ---------------------------------------------------------------- derived figures

const n = (v: number | undefined) => v ?? 0;
const pct = (num: number, den: number) => (den > 0 ? (num / den) * 100 : null);

export type Kpis = {
  electricityKwh: number; solarKwh: number; renewableShare: number | null;
  waterWithdrawn: number; waterReused: number; waterReuseRate: number | null; wastewater: number; wastewaterShare: number | null;
  wasteTotal: number; wasteDiverted: number; diversion: number | null;
};

/** Figures that need more than one metric, from totals already worked out for a range. */
export function kpis(sum: Record<string, number>): Kpis {
  const grid = n(sum.electricity_grid), solar = n(sum.electricity_solar);
  const withdrawn = n(sum.water_municipal) + n(sum.water_borehole) + n(sum.water_harvested);
  const reused = n(sum.water_reused);
  const waste = n(sum.waste_general) + n(sum.waste_recycled) + n(sum.waste_organic) + n(sum.waste_hazardous);
  const diverted = n(sum.waste_recycled) + n(sum.waste_organic);
  return {
    electricityKwh: grid + solar, solarKwh: solar, renewableShare: pct(solar, grid + solar),
    waterWithdrawn: withdrawn, waterReused: reused, waterReuseRate: pct(reused, withdrawn + reused),
    wastewater: n(sum.wastewater_discharged), wastewaterShare: pct(n(sum.wastewater_discharged), withdrawn),
    wasteTotal: waste, wasteDiverted: diverted, diversion: pct(diverted, waste),
  };
}

/** Value of a target metric from a range's totals. `co2e` is passed in because it needs the emission factors. */
export function targetValue(metric: string, sum: Record<string, number>, co2eKg: number | null): number | null {
  const k = kpis(sum);
  switch (metric) {
    case 'water_withdrawn': return k.waterWithdrawn;
    case 'co2e_total': return co2eKg;
    case 'renewable_share': return k.renewableShare;
    case 'water_reuse_rate': return k.waterReuseRate;
    case 'waste_diversion': return k.diversion;
    default: return isMetric(metric) ? n(sum[metric]) : null;
  }
}

// ---------------------------------------------------------------- meter registers

/**
 * A meter that shows a running total (a register) gives consumption as the difference between two readings.
 * A reading lower than the last one means the meter was replaced or rolled over; that is refused rather than guessed.
 */
export function consumptionFromRegister(previous: number | null, reading: number): { quantity: number | null; problem?: string } {
  if (previous == null) return { quantity: null };
  if (reading < previous) return { quantity: null, problem: 'This reading is lower than the last one. If the meter was replaced, record the first reading of the new meter as a starting point.' };
  return { quantity: Math.round((reading - previous) * 1000) / 1000 };
}

// ---------------------------------------------------------------- targets

export type Target = {
  metric: string; good: 'down' | 'up'; changePct: number;
  /** Average per day over the baseline period (or the ratio itself, for percentage targets). */
  baseline: number; baselineTo: string; dueOn: string;
};

export type Progress = {
  status: 'achieved' | 'on_track' | 'behind' | 'no_data';
  current: number | null; goal: number; expectedNow: number;
  /** Share of the planned change achieved so far, 0 to 100 and beyond. */
  done: number | null;
};

/** The level a target asks for. A ratio target (a percentage) changes by points, a quantity by a share of the baseline. */
export function goalOf(t: Pick<Target, 'baseline' | 'changePct' | 'good'>, ratio: boolean): number {
  const delta = ratio ? t.changePct : t.baseline * (t.changePct / 100);
  const g = t.good === 'down' ? t.baseline - delta : t.baseline + delta;
  return Math.max(0, ratio ? Math.min(100, g) : g);
}

/**
 * Compare the latest level with a straight path from the baseline to the goal by the due date.
 * Ahead of the path or on it is on track, behind it is behind, at or past the goal is achieved. Too little data says so.
 */
export function targetProgress(t: Target, ratio: boolean, current: number | null, asOf: string, enoughData: boolean): Progress {
  const goal = goalOf(t, ratio);
  const span = Math.max(1, daysIn(t.baselineTo, t.dueOn) - 1);
  const frac = Math.min(1, Math.max(0, (daysIn(t.baselineTo, asOf) - 1) / span));
  const expectedNow = t.baseline + (goal - t.baseline) * frac;
  if (current == null || !enoughData) return { status: 'no_data', current, goal, expectedNow, done: null };
  const planned = goal - t.baseline;
  const done = planned === 0 ? 100 : ((current - t.baseline) / planned) * 100;
  const met = t.good === 'down' ? current <= goal : current >= goal;
  if (met) return { status: 'achieved', current, goal, expectedNow, done };
  const onPath = t.good === 'down' ? current <= expectedNow * 1.0001 : current >= expectedNow * 0.9999;
  return { status: onPath ? 'on_track' : 'behind', current, goal, expectedNow, done };
}

/** Per-day average for a quantity metric, or the ratio for a percentage one. */
export const perDay = (total: number, days: number) => (days > 0 ? total / days : 0);


// ---------------------------------------------------------------- quality and alerts

/** Share (0 to 100) of each metric's amount in the range that came from estimates and not from a meter or a bill. Only metrics with some estimate are listed. */
export function estimatedShare(entries: Entry[], from: string, to: string): Record<string, number> {
  const total: Record<string, number> = {}, est: Record<string, number> = {};
  for (const e of entries) {
    const q = allocate(e, from, to);
    if (!q) continue;
    total[e.metric] = (total[e.metric] ?? 0) + q;
    if (e.quality === 'estimated') est[e.metric] = (est[e.metric] ?? 0) + q;
  }
  const out: Record<string, number> = {};
  for (const k of Object.keys(est)) if (total[k] > 0) out[k] = Math.round((est[k] / total[k]) * 1000) / 10;
  return out;
}

/** An amount per day this many times the usual level, or this fraction of it, is flagged for a person to look at. */
export const UNUSUAL_HIGH = 2;
export const UNUSUAL_LOW = 0.3;
/** Prior entries needed before a new one can be judged against them. */
export const UNUSUAL_MIN_HISTORY = 3;

/**
 * Compares an amount per day with the average of the entries before it for the same meter (or site and measure).
 * With too little history, or a usual level of zero, nothing is flagged: there is nothing to judge by.
 */
export function unusual(priorPerDay: number[], currentPerDay: number): 'high' | 'low' | null {
  const prior = priorPerDay.filter((v) => Number.isFinite(v)).slice(-6);
  if (prior.length < UNUSUAL_MIN_HISTORY) return null;
  const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
  if (!(avg > 0)) return null;
  if (currentPerDay > avg * UNUSUAL_HIGH) return 'high';
  if (currentPerDay < avg * UNUSUAL_LOW) return 'low';
  return null;
}

/** A meter that reports by itself and has not been heard from for this many hours is quiet. */
export const QUIET_AFTER_HOURS = 72;
export function isQuiet(lastSeen: Date | null, createdAt: Date, now: Date = new Date(), hours = QUIET_AFTER_HOURS): boolean {
  return now.getTime() - (lastSeen ?? createdAt).getTime() > hours * 3600e3;
}

/** How long before an expiry date a reminder is sent, and the stage of a dated obligation. */
export const REMINDER_DAYS = 30;
export function dueState(date: string | null, today: string, warnDays = REMINDER_DAYS): 'none' | 'ok' | 'soon' | 'overdue' {
  if (!date) return 'none';
  if (date < today) return 'overdue';
  return daysIn(today, date) - 1 <= warnDays ? 'soon' : 'ok';
}
