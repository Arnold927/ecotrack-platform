import { describe, expect, it } from 'vitest';
import { computePayslip, taxOnBands, DEFAULT_RATES, workingDays } from '../src/domain/payroll';

describe('payroll', () => {
  it('matches a published worked example for KES 100,000 gross', () => {
    const p = computePayslip(100000);
    expect(p.nssf).toBe(6000); expect(p.shif).toBe(2750); expect(p.housingLevy).toBe(1500);
    expect(p.taxable).toBe(89750);
    expect(p.paye).toBeCloseTo(19308.35, 2);
    expect(p.net).toBeCloseTo(70441.65, 2);
  });
  it('charges no PAYE when relief covers the tax', () => {
    const p = computePayslip(20000);
    expect(p.paye).toBe(0);
    expect(p.net).toBe(20000 - p.nssf - p.shif - p.housingLevy);
  });
  it('caps NSSF at the upper limit and applies the SHIF minimum', () => {
    expect(computePayslip(500000).nssf).toBe(6480);
    expect(computePayslip(5000).shif).toBe(300);
  });
  it('applies each band', () => {
    expect(taxOnBands(24000, DEFAULT_RATES.paye)).toBe(2400);
    expect(taxOnBands(32333, DEFAULT_RATES.paye)).toBeCloseTo(2400 + 8333 * 0.25, 2);
    expect(taxOnBands(600000, DEFAULT_RATES.paye)).toBeCloseTo(2400 + 2083.25 + (500000 - 32333) * 0.3 + 100000 * 0.325, 2);
  });
  it('subtracts other deductions such as advances from net only', () => {
    const a = computePayslip(60000), b = computePayslip(60000, DEFAULT_RATES, 5000);
    expect(b.paye).toBe(a.paye); expect(b.net).toBe(a.net - 5000);
  });
  it('rejects negative pay and counts working days', () => {
    expect(() => computePayslip(-1)).toThrow();
    expect(workingDays('2026-06-01', '2026-06-07')).toBe(5);
    expect(workingDays('2026-06-08', '2026-06-05')).toBe(0);
  });
});

import { bandsProblem, type Band } from '../src/domain/payroll';

describe('payroll rules set by the organisation', () => {
  const flat: Band[] = [{ upTo: 50000, rate: 0.1 }, { upTo: null, rate: 0.2 }];
  it('uses custom PAYE bands and a custom SHIF minimum', () => {
    const p = computePayslip(100000, { ...DEFAULT_RATES, paye: flat, shifMinimum: 500 });
    expect(p.paye).toBeCloseTo(Math.max(0, 5000 + (p.taxable - 50000) * 0.2 - DEFAULT_RATES.personalRelief), 2);
    expect(computePayslip(1000, { ...DEFAULT_RATES, shifMinimum: 500 }).shif).toBe(500);
  });
  it('checks bands: ordered limits, one open-ended last band, rates from 0 to 100%', () => {
    expect(bandsProblem(DEFAULT_RATES.paye)).toBeNull();
    expect(bandsProblem(flat)).toBeNull();
    expect(bandsProblem([])).toMatch(/at least one/);
    expect(bandsProblem([{ upTo: 50000, rate: 0.1 }])).toMatch(/last band/);
    expect(bandsProblem([{ upTo: null, rate: 0.1 }, { upTo: null, rate: 0.2 }])).toMatch(/only the last/);
    expect(bandsProblem([{ upTo: 50000, rate: 0.1 }, { upTo: 40000, rate: 0.2 }, { upTo: null, rate: 0.3 }])).toMatch(/higher than/);
    expect(bandsProblem([{ upTo: null, rate: 1.5 }])).toMatch(/between 0%/);
  });
});
