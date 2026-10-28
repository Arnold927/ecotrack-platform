import { describe, it, expect } from 'vitest';
import { calcDeclaration, creditCovers, quarterOf, quarterRange, type Rate } from '@/domain/epr';

const rates: Rate[] = [
  { material: 'PET', ratePerTonneKes: 6000, targetRecoveryPct: 40 },
  { material: 'HDPE', ratePerTonneKes: 5000, targetRecoveryPct: 35 },
  { material: 'E-waste', ratePerTonneKes: 12000, targetRecoveryPct: 30 },
];

describe('EPR declaration maths', () => {
  it('charges the rate on the whole target when no credits are held', () => {
    const c = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates);
    expect(c.obligationTonnes).toBe(40);
    expect(c.feeKes).toBe(240000);
    expect(c.shortfallTonnes).toBe(40);
  });
  it('credits reduce the fee and are spent on the highest-rate material first', () => {
    const c = calcDeclaration([{ material: 'PET', tonnes: 100 }, { material: 'HDPE', tonnes: 100 }], rates, [{ tonnes: 30, stream: 'recyclable' }]);
    const pet = c.lines.find((l) => l.material === 'PET')!, hdpe = c.lines.find((l) => l.material === 'HDPE')!;
    expect(pet.coveredTonnes).toBe(30); expect(hdpe.coveredTonnes).toBe(0);
    expect(c.feeKes).toBe(10 * 6000 + 35 * 5000);
    expect(c.creditTonnesUnused).toBe(0);
  });
  it('never lets a credit cover more than the target, and reports leftovers', () => {
    const c = calcDeclaration([{ material: 'PET', tonnes: 10 }], rates, [{ tonnes: 50, stream: 'recyclable' }]);
    expect(c.feeKes).toBe(0); expect(c.coveredTonnes).toBe(4); expect(c.creditTonnesUnused).toBe(46);
  });
  it('recyclable credits do not cover e-waste and vice versa; organics cover nothing', () => {
    expect(creditCovers('recyclable', 'E-waste')).toBe(false);
    expect(creditCovers('ewaste', 'PET')).toBe(false);
    expect(creditCovers('organic', 'PET')).toBe(false);
    const c = calcDeclaration([{ material: 'E-waste', tonnes: 10 }], rates, [{ tonnes: 5, stream: 'recyclable' }]);
    expect(c.coveredTonnes).toBe(0); expect(c.feeKes).toBe(3 * 12000);
  });
  it('rejects unknown materials and negative tonnes', () => {
    expect(() => calcDeclaration([{ material: 'Unobtainium', tonnes: 1 }], rates)).toThrow(/No rate/);
    expect(() => calcDeclaration([{ material: 'PET', tonnes: -1 }], rates)).toThrow(/zero or more/);
  });
  it('merges repeated lines and works out quarters', () => {
    expect(calcDeclaration([{ material: 'PET', tonnes: 5 }, { material: 'PET', tonnes: 5 }], rates).placedTonnes).toBe(10);
    expect(quarterOf(new Date('2026-10-26T10:00:00Z'))).toBe('2026-Q4');
    expect(quarterRange('2026-Q4').to.toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(() => quarterRange('2026-5')).toThrow();
  });
});

import { DEFAULT_POLICY, describePolicy, policyProblem } from '@/domain/epr';

describe('EPR fee rules set by the regulator', () => {
  it('the default rules are pay-or-prove and match the old behaviour', () => {
    const a = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [{ tonnes: 10, stream: 'recyclable' }]);
    const b = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [{ tonnes: 10, stream: 'recyclable' }], DEFAULT_POLICY);
    expect(b).toEqual(a);
    expect(a.feeKes).toBe(30 * 6000);
  });
  it('charging on every tonne placed ignores the recovery target', () => {
    const c = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [], { ...DEFAULT_POLICY, basis: 'placed' });
    expect(c.obligationTonnes).toBe(100); expect(c.feeKes).toBe(600000);
    const d = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [{ tonnes: 25, stream: 'recyclable' }], { ...DEFAULT_POLICY, basis: 'placed' });
    expect(d.feeKes).toBe(75 * 6000); expect(d.creditTonnesUnused).toBe(0);
  });
  it('credits can be switched off, and are then neither used nor counted', () => {
    const c = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [{ tonnes: 40, stream: 'recyclable' }], { ...DEFAULT_POLICY, creditsOffset: false });
    expect(c.feeKes).toBe(240000); expect(c.creditTonnesUsed).toBe(0); expect(c.creditTonnesUnused).toBe(0);
  });
  it('a small producer under the limit owes nothing, and exactly at the limit is not exempt', () => {
    const p = { ...DEFAULT_POLICY, exemptBelowTonnes: 5 };
    const small = calcDeclaration([{ material: 'PET', tonnes: 2 }, { material: 'HDPE', tonnes: 2 }], rates, [{ tonnes: 5, stream: 'recyclable' }], p);
    expect(small.exempt).toBe(true); expect(small.feeKes).toBe(0); expect(small.creditTonnesUsed).toBe(0);
    expect(calcDeclaration([{ material: 'PET', tonnes: 5 }], rates, [], p).exempt).toBe(false);
  });
  it('a minimum fee tops up a small fee but never charges someone who has covered their target', () => {
    const p = { ...DEFAULT_POLICY, minimumFeeKes: 5000 };
    const tiny = calcDeclaration([{ material: 'PET', tonnes: 1 }], rates, [], p); // 0.4 t x 6000 = 2400
    expect(tiny.feeKes).toBe(5000); expect(tiny.minimumApplied).toBe(true);
    const covered = calcDeclaration([{ material: 'PET', tonnes: 1 }], rates, [{ tonnes: 1, stream: 'recyclable' }], p);
    expect(covered.feeKes).toBe(0); expect(covered.minimumApplied).toBe(false);
    const big = calcDeclaration([{ material: 'PET', tonnes: 100 }], rates, [], p);
    expect(big.feeKes).toBe(240000); expect(big.minimumApplied).toBe(false);
  });
  it('rejects nonsense rules and describes the ones in force', () => {
    expect(policyProblem({ ...DEFAULT_POLICY, minimumFeeKes: -1 })).toMatch(/minimum fee/);
    expect(policyProblem({ ...DEFAULT_POLICY, exemptBelowTonnes: -2 })).toMatch(/exemption/);
    expect(policyProblem({ ...DEFAULT_POLICY, basis: 'x' as never })).toMatch(/charged on/);
    expect(policyProblem(DEFAULT_POLICY)).toBeNull();
    const text = describePolicy({ basis: 'placed', creditsOffset: false, exemptBelowTonnes: 2, minimumFeeKes: 1000 }).join(' ');
    expect(text).toMatch(/every tonne/); expect(text).toMatch(/do not reduce/); expect(text).toMatch(/less than 2 t/); expect(text).toMatch(/at least KES 1,000/);
  });
});
