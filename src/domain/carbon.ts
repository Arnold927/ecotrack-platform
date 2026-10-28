/**
 * Processing maths. Deterministic on purpose: the same inputs always give the same diversion rate,
 * avoided emissions and grade, so a number on a verified report can be re-derived by anyone.
 */
export type EmissionFactor = { key: string; avoidedKgCo2ePerKg: number; yieldPct?: number };

export type BatchInput = {
  receivedKg: number;
  outputKg: number;
  residueKg: number;
  energyKwh?: number;
  factor?: EmissionFactor | null;
};

export type BatchResult = {
  diversionRate: number;   // share of received mass kept out of disposal, 0..1
  co2eAvoidedKg: number;
  ecoGrade: 'A' | 'B' | 'C' | 'D' | 'E';
};

export type BatchIssue = { field: 'outputKg' | 'residueKg' | 'receivedKg'; message: string };

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

/** Output plus residue may not exceed what was received (moisture and process losses make it smaller, never larger). */
export function validateBatch(i: Pick<BatchInput, 'receivedKg' | 'outputKg' | 'residueKg'>): BatchIssue | null {
  if (!(i.receivedKg > 0)) return { field: 'receivedKg', message: 'Received weight must be more than zero.' };
  if (i.outputKg < 0) return { field: 'outputKg', message: 'Output weight cannot be negative.' };
  if (i.residueKg < 0) return { field: 'residueKg', message: 'Residue weight cannot be negative.' };
  if (i.outputKg + i.residueKg > i.receivedKg * 1.005) {
    return { field: 'outputKg', message: 'Output and residue add up to more than was received. Check the weights.' };
  }
  return null;
}

export function gradeFor(diversionRate: number): BatchResult['ecoGrade'] {
  if (diversionRate >= 0.9) return 'A';
  if (diversionRate >= 0.75) return 'B';
  if (diversionRate >= 0.6) return 'C';
  if (diversionRate >= 0.4) return 'D';
  return 'E';
}

export function computeBatch(i: BatchInput): BatchResult {
  const diversion = Math.min(1, Math.max(0, (i.receivedKg - i.residueKg) / i.receivedKg));
  const co2e = i.factor ? i.outputKg * i.factor.avoidedKgCo2ePerKg : 0;
  return { diversionRate: round(diversion, 4), co2eAvoidedKg: round(co2e, 2), ecoGrade: gradeFor(diversion) };
}

/** Net weight from a weighbridge ticket. */
export function netWeight(grossKg: number, tareKg: number): number {
  if (!(grossKg > tareKg)) throw new Error('Gross weight must be more than tare weight.');
  return round(grossKg - tareKg, 3);
}

/** Difference between what the carrier declared and what the facility weighed, as a signed share of declared. */
export function weightVariancePct(declaredKg: number, receivedKg: number): number {
  return declaredKg > 0 ? round(((receivedKg - declaredKg) / declaredKg) * 100, 2) : 0;
}

/** Variance beyond this is flagged for review on the manifest. */
export const VARIANCE_TOLERANCE_PCT = 5;
