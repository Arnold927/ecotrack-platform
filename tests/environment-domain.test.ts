import { describe, it, expect } from 'vitest';
import { allocate, coveredDays, consumptionFromRegister, goalOf, kpis, monthsBetween, sumByMetric, targetProgress, targetValue } from '@/domain/environment';
import { computeFootprint, DEFAULT_FACTORS, mergeFactors } from '@/domain/footprint';

describe('spreading entries over days', () => {
  it('counts a bill that crosses two months in both, in proportion to the days', () => {
    // 20 March to 19 April is 31 days: 12 in March, 19 in April.
    const e = { metric: 'electricity_grid', periodStart: '2026-03-20', periodEnd: '2026-04-19', quantity: 3100 };
    expect(allocate(e, '2026-03-01', '2026-03-31')).toBeCloseTo(1200, 6);
    expect(allocate(e, '2026-04-01', '2026-04-30')).toBeCloseTo(1900, 6);
    expect(allocate(e, '2026-05-01', '2026-05-31')).toBe(0);
  });
  it('never loses or invents anything when the months are added back together', () => {
    const e = { metric: 'water_municipal', periodStart: '2026-01-15', periodEnd: '2026-06-10', quantity: 777.7 };
    const total = monthsBetween('2026-01-01', '2026-06-30').reduce((a, [f, t]) => a + allocate(e, f, t), 0);
    expect(total).toBeCloseTo(777.7, 6);
  });
  it('sums by metric and reports how many days a metric is covered, counting overlaps once', () => {
    const entries = [
      { metric: 'fuel_diesel', periodStart: '2026-01-01', periodEnd: '2026-01-31', quantity: 310 },
      { metric: 'fuel_diesel', periodStart: '2026-01-20', periodEnd: '2026-02-10', quantity: 220 },
      { metric: 'fuel_petrol', periodStart: '2026-01-01', periodEnd: '2026-01-10', quantity: 50 },
    ];
    expect(sumByMetric(entries, '2026-01-01', '2026-01-31').fuel_petrol).toBe(50);
    expect(coveredDays(entries, 'fuel_diesel', '2026-01-01', '2026-02-28')).toBe(41);
  });
});

describe('figures from several metrics', () => {
  it('works out renewable share, reuse rate and waste diversion', () => {
    const k = kpis({ electricity_grid: 750, electricity_solar: 250, water_municipal: 300, water_borehole: 100, water_reused: 100, waste_general: 400, waste_recycled: 300, waste_organic: 200, waste_hazardous: 100 });
    expect(k.renewableShare).toBeCloseTo(25, 6);
    expect(k.waterWithdrawn).toBe(400);
    expect(k.waterReuseRate).toBeCloseTo(20, 6);
    expect(k.diversion).toBeCloseTo(50, 6);
  });
  it('says nothing when there is nothing to divide', () => {
    const k = kpis({});
    expect([k.renewableShare, k.waterReuseRate, k.diversion]).toEqual([null, null, null]);
    expect(targetValue('waste_diversion', {}, null)).toBeNull();
  });
});

describe('meter registers', () => {
  it('takes the difference between readings and refuses a reading that goes backwards', () => {
    expect(consumptionFromRegister(null, 1200)).toEqual({ quantity: null });
    expect(consumptionFromRegister(1200, 1325.5).quantity).toBe(125.5);
    expect(consumptionFromRegister(1200, 1100).problem).toMatch(/lower than the last one/);
  });
});

describe('targets', () => {
  const base = { metric: 'electricity_grid', good: 'down' as const, changePct: 10, baseline: 100, baselineTo: '2026-01-01', dueOn: '2026-12-31' };
  it('sets the goal from the baseline, by share for quantities and by points for percentages', () => {
    expect(goalOf(base, false)).toBeCloseTo(90, 6);
    expect(goalOf({ baseline: 40, changePct: 15, good: 'up' }, true)).toBe(55);
    expect(goalOf({ baseline: 95, changePct: 15, good: 'up' }, true)).toBe(100);
  });
  it('judges progress against a straight path and says when there is not enough data', () => {
    expect(targetProgress(base, false, 89, '2026-03-01', true).status).toBe('achieved');
    expect(targetProgress(base, false, 98, '2026-03-01', true).status).toBe('on_track');
    expect(targetProgress(base, false, 100, '2026-11-01', true).status).toBe('behind');
    expect(targetProgress(base, false, 80, '2026-06-01', false).status).toBe('no_data');
    expect(targetProgress(base, false, null, '2026-06-01', true).status).toBe('no_data');
  });
});

describe('carbon footprint', () => {
  const f = mergeFactors([]);
  it('groups fuel as scope 1, electricity as scope 2 and the rest as scope 3, and ignores what is not an emission', () => {
    const fp = computeFootprint({ fuel_diesel: 100, electricity_grid: 1000, waste_general: 200, waste_recycled: 5000, water_harvested: 900, electricity_solar: 4000 }, f);
    expect(fp.byScope[1]).toBeCloseTo(100 * 2.68, 3);
    expect(fp.byScope[2]).toBeCloseTo(1000 * 0.2, 3);
    expect(fp.byScope[3]).toBeCloseTo(200 * 0.45, 3);
    expect(fp.totalKg).toBeCloseTo(fp.byScope[1] + fp.byScope[2] + fp.byScope[3], 2);
    expect(fp.lines.map((l) => l.metric)).not.toContain('waste_recycled');
  });
  it('uses an organisation’s own factor and marks it, and flags activity with no factor', () => {
    const own = mergeFactors([{ metric: 'electricity_grid', kgCo2ePerUnit: 0.5, source: 'Auditor’s table' }]);
    const fp = computeFootprint({ electricity_grid: 1000 }, own);
    expect(fp.totalKg).toBe(500);
    expect(fp.lines[0]).toMatchObject({ overridden: true, source: 'Auditor’s table' });
    const missing = computeFootprint({ fuel_diesel: 10 }, f.filter((x) => x.metric !== 'fuel_diesel'));
    expect(missing.missingFactor).toEqual(['fuel_diesel']);
    expect(missing.totalKg).toBe(0);
  });
  it('labels the grid factor as a placeholder, so nobody takes it for an official figure', () => {
    expect(DEFAULT_FACTORS.find((x) => x.metric === 'electricity_grid')!.source).toMatch(/placeholder/i);
  });
});
