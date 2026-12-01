/**
 * Greenhouse-gas footprint: activity data multiplied by an emission factor, grouped by scope.
 * Scope 1 is fuel burned on site or in vehicles you run. Scope 2 is purchased electricity. Scope 3 here covers the indirect
 * emissions that can be worked out from records already kept (water supply, wastewater, waste to disposal, business travel).
 * The method is the standard activity-data approach of the GHG Protocol. The factors are not: they are starting values
 * that the organisation, or its consultant, must confirm and replace with the ones its reporting standard requires.
 */
import { METRICS, type MetricKey } from './environment';

export type Scope = 1 | 2 | 3;

export type Factor = {
  metric: MetricKey;
  /** kg of CO2-equivalent per unit of the metric (per kWh, per litre, per m³, per kg, per km). */
  kgCo2ePerUnit: number;
  source: string;
};

/**
 * Built-in starting factors. These are indicative. Fuel factors follow IPCC 2006 default combustion values; water, wastewater,
 * waste and travel follow the order of magnitude of published national conversion-factor sets; the electricity figure is a
 * placeholder for Kenya's grid and MUST be replaced with the factor your reporting standard or auditor accepts.
 */
export const DEFAULT_FACTORS: Factor[] = [
  { metric: 'electricity_grid', kgCo2ePerUnit: 0.2, source: 'Placeholder for the Kenya grid. Replace with the factor your standard requires.' },
  { metric: 'electricity_solar', kgCo2ePerUnit: 0, source: 'On-site solar counted as zero.' },
  { metric: 'fuel_diesel', kgCo2ePerUnit: 2.68, source: 'IPCC 2006 default combustion factor, indicative.' },
  { metric: 'fuel_petrol', kgCo2ePerUnit: 2.31, source: 'IPCC 2006 default combustion factor, indicative.' },
  { metric: 'fuel_lpg', kgCo2ePerUnit: 2.98, source: 'IPCC 2006 default combustion factor, indicative.' },
  { metric: 'water_municipal', kgCo2ePerUnit: 0.34, source: 'Order of magnitude of published water-supply factors, indicative.' },
  { metric: 'wastewater_discharged', kgCo2ePerUnit: 0.27, source: 'Order of magnitude of published wastewater-treatment factors, indicative.' },
  { metric: 'waste_general', kgCo2ePerUnit: 0.45, source: 'Order of magnitude of published landfill factors for mixed waste, indicative.' },
  { metric: 'waste_hazardous', kgCo2ePerUnit: 0.9, source: 'Indicative. Hazardous waste varies widely by treatment route.' },
  { metric: 'travel_road_km', kgCo2ePerUnit: 0.17, source: 'Average car, indicative.' },
  { metric: 'travel_air_km', kgCo2ePerUnit: 0.15, source: 'Average economy passenger-kilometre, indicative. Confirm whether your standard includes the warming effect of high-altitude emissions.' },
  { metric: 'commute_km', kgCo2ePerUnit: 0.17, source: 'Average car, indicative. Mixed-mode commuting is usually lower.' },
  { metric: 'freight_tkm', kgCo2ePerUnit: 0.11, source: 'Average road freight tonne-kilometre, indicative. Use the carrier’s figure if it gives one.' },
  // refrigerant_loss has no built-in factor on purpose: it depends on the gas, so the organisation has to set one and write down which gas it is.
];

export type FootprintLine = {
  metric: MetricKey; label: string; scope: Scope; unit: string;
  quantity: number; kgCo2ePerUnit: number; kgCo2e: number; source: string; overridden: boolean;
};

export type Footprint = {
  lines: FootprintLine[];
  byScope: Record<Scope, number>;
  totalKg: number;
  /** Metrics with activity data but no factor, so the total is not silently low. */
  missingFactor: MetricKey[];
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * `factors` is what applies to this organisation: the built-in list with its own overrides on top.
 * Only metrics that have a scope are counted. Renewable generation, rainwater and recycling are not emissions.
 */
export function computeFootprint(sum: Record<string, number>, factors: (Factor & { overridden?: boolean })[]): Footprint {
  const byMetric = new Map(factors.map((f) => [f.metric, f]));
  const lines: FootprintLine[] = [];
  const missing: MetricKey[] = [];
  for (const key of Object.keys(sum) as MetricKey[]) {
    const def = METRICS[key as MetricKey];
    const qty = sum[key];
    if (!def || !('scope' in def) || !def.scope || !qty) continue;
    const f = byMetric.get(key);
    if (!f) { missing.push(key); continue; }
    lines.push({ metric: key, label: def.label, scope: def.scope, unit: def.unit, quantity: r3(qty), kgCo2ePerUnit: f.kgCo2ePerUnit, kgCo2e: r3(qty * f.kgCo2ePerUnit), source: f.source, overridden: !!f.overridden });
  }
  lines.sort((a, b) => a.scope - b.scope || b.kgCo2e - a.kgCo2e);
  const byScope: Record<Scope, number> = { 1: 0, 2: 0, 3: 0 };
  for (const l of lines) byScope[l.scope] += l.kgCo2e;
  const totalKg = r3(byScope[1] + byScope[2] + byScope[3]);
  return { lines, byScope: { 1: r3(byScope[1]), 2: r3(byScope[2]), 3: r3(byScope[3]) }, totalKg, missingFactor: missing };
}

/** Built-in factors with an organisation's own values laid over them. */
export function mergeFactors(own: { metric: string; kgCo2ePerUnit: number; source: string | null }[]): (Factor & { overridden: boolean })[] {
  const mine = new Map(own.map((o) => [o.metric, o]));
  const base = DEFAULT_FACTORS.map((f) => {
    const o = mine.get(f.metric);
    return o ? { metric: f.metric, kgCo2ePerUnit: o.kgCo2ePerUnit, source: o.source || 'Set by your organisation.', overridden: true } : { ...f, overridden: false };
  });
  // An activity with no built-in value (a refrigerant) has a factor only once the organisation sets one.
  for (const o of own) if (!DEFAULT_FACTORS.some((f) => f.metric === o.metric) && o.metric in METRICS) base.push({ metric: o.metric as MetricKey, kgCo2ePerUnit: o.kgCo2ePerUnit, source: o.source || 'Set by your organisation.', overridden: true });
  return base;
}

export const SCOPE_LABEL: Record<Scope, string> = {
  1: 'Scope 1: fuel you burn',
  2: 'Scope 2: electricity you buy',
  3: 'Scope 3: other indirect',
};

/** Kilograms with a sensible unit for reading: kg below one tonne, tonnes above. */
export function co2Text(kg: number): { value: number; unit: 'kg' | 't' } {
  return Math.abs(kg) >= 1000 ? { value: Math.round(kg) / 1000, unit: 't' } : { value: Math.round(kg), unit: 'kg' };
}
