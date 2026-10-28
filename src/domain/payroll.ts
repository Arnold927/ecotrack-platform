/**
 * Kenyan monthly payroll arithmetic. Rates are inputs, not hard-coded into the logic, because they change by Finance Act and by NSSF phase.
 * The defaults below are the 2026 rates as published by payroll references (PAYE bands from the Finance Act 2023, NSSF phase 4 upper limit
 * KES 108,000 from February 2026, SHIF 2.75% and the Affordable Housing Levy 1.5%). Confirm them with KRA, NSSF and SHA before relying on a payslip.
 */
export type Band = { upTo: number | null; rate: number };
export type PayrollRates = {
  paye: Band[]; personalRelief: number;
  nssfRate: number; nssfUpperLimit: number;
  shifRate: number; shifMinimum: number;
  housingRate: number;
};

export const DEFAULT_RATES: PayrollRates = {
  paye: [{ upTo: 24000, rate: 0.10 }, { upTo: 32333, rate: 0.25 }, { upTo: 500000, rate: 0.30 }, { upTo: 800000, rate: 0.325 }, { upTo: null, rate: 0.35 }],
  personalRelief: 2400,
  nssfRate: 0.06, nssfUpperLimit: 108000,
  shifRate: 0.0275, shifMinimum: 300,
  housingRate: 0.015,
};


/** A band table must start from zero, rise, and end with one band that has no upper limit. Returns what is wrong, or null. */
export function bandsProblem(bands: Band[]): string | null {
  if (!bands.length) return 'Add at least one tax band.';
  let prev = 0;
  for (let k = 0; k < bands.length; k++) {
    const b = bands[k], last = k === bands.length - 1;
    if (!(b.rate >= 0 && b.rate <= 1)) return `Band ${k + 1}: the rate must be between 0% and 100%.`;
    if (last) { if (b.upTo !== null) return 'The last band must have no upper limit.'; }
    else {
      if (b.upTo === null) return `Band ${k + 1}: only the last band can have no upper limit.`;
      if (!(b.upTo > prev)) return `Band ${k + 1}: the limit must be higher than the one before it (KES ${prev.toLocaleString('en-KE')}).`;
      prev = b.upTo;
    }
  }
  return null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Tax on taxable monthly pay, before relief. */
export function taxOnBands(taxable: number, bands: Band[]): number {
  let tax = 0, lower = 0;
  for (const b of bands) {
    const upper = b.upTo ?? Infinity;
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * b.rate;
    lower = upper;
    if (taxable <= upper) break;
  }
  return tax;
}

export type Payslip = {
  gross: number; nssf: number; shif: number; housingLevy: number; taxable: number; taxBeforeRelief: number; paye: number; net: number;
  employerNssf: number; employerHousing: number;
};

/** NSSF, SHIF and the housing levy come off before PAYE is worked out; personal relief comes off the tax. */
export function computePayslip(gross: number, rates: PayrollRates = DEFAULT_RATES, otherDeductions = 0): Payslip {
  if (!(gross >= 0)) throw new Error('Gross pay must be zero or more.');
  const nssf = r2(Math.min(gross, rates.nssfUpperLimit) * rates.nssfRate);
  const shif = gross > 0 ? r2(Math.max(rates.shifMinimum, gross * rates.shifRate)) : 0;
  const housingLevy = r2(gross * rates.housingRate);
  const taxable = Math.max(0, r2(gross - nssf - shif - housingLevy));
  const taxBeforeRelief = r2(taxOnBands(taxable, rates.paye));
  const paye = Math.max(0, r2(taxBeforeRelief - rates.personalRelief));
  const net = r2(gross - nssf - shif - housingLevy - paye - otherDeductions);
  return { gross: r2(gross), nssf, shif, housingLevy, taxable, taxBeforeRelief, paye, net, employerNssf: nssf, employerHousing: housingLevy };
}

/** Working days between two ISO dates, inclusive, skipping Saturdays and Sundays. */
export function workingDays(from: string, to: string): number {
  const a = new Date(from + 'T00:00:00Z'), b = new Date(to + 'T00:00:00Z');
  if (b < a) return 0;
  let n = 0;
  for (let d = new Date(a); d <= b; d = new Date(d.getTime() + 864e5)) { const w = d.getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

export const LEAVE_TYPES = { annual: 'Annual leave', sick: 'Sick leave', maternity: 'Maternity leave', paternity: 'Paternity leave', compassionate: 'Compassionate leave', unpaid: 'Unpaid leave' } as const;
/** Annual leave entitlement under the Employment Act: 21 working days a year. */
export const ANNUAL_LEAVE_DAYS = 21;
