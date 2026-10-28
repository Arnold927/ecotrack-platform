/** Extended producer responsibility arithmetic. Pure, so the same figures appear in the form preview, the server and the tests. */
export type Rate = { material: string; ratePerTonneKes: number; targetRecoveryPct: number };
export type DeclLine = { material: string; tonnes: number };
export type CreditInput = { id?: string; tonnes: number; stream: string };
export type CalcLine = DeclLine & { rate: number; targetPct: number; obligationTonnes: number; coveredTonnes: number; shortfallTonnes: number; feeKes: number };
export type Calc = { exempt?: boolean; policy?: Policy; minimumApplied?: boolean; lines: CalcLine[]; placedTonnes: number; obligationTonnes: number; coveredTonnes: number; shortfallTonnes: number; feeKes: number; creditTonnesUsed: number; creditTonnesUnused: number };

/**
 * The scheme's fee rules, set by the regulator.
 * basis 'shortfall': pay or prove. Each material has a recovery target; the fee is the rate on the part of the target that is not covered.
 * basis 'placed': the fee is the rate on every tonne placed on the market, less whatever recovery credits cover (when credits count).
 */
export type Policy = { basis: 'shortfall' | 'placed'; creditsOffset: boolean; exemptBelowTonnes: number; minimumFeeKes: number };
export const DEFAULT_POLICY: Policy = { basis: 'shortfall', creditsOffset: true, exemptBelowTonnes: 0, minimumFeeKes: 0 };

/** What is wrong with a set of fee rules, or null. */
export function policyProblem(p: Policy): string | null {
  if (p.basis !== 'shortfall' && p.basis !== 'placed') return 'Choose what the fee is charged on.';
  if (!(p.exemptBelowTonnes >= 0 && p.exemptBelowTonnes <= 1_000_000)) return 'The small-producer exemption must be zero or more tonnes.';
  if (!(p.minimumFeeKes >= 0 && p.minimumFeeKes <= 100_000_000)) return 'The minimum fee must be zero or more.';
  return null;
}

/** The fee rules in plain words, for producers and the regulator's own page. */
export function describePolicy(p: Policy): string[] {
  const out = [p.basis === 'placed'
    ? 'The fee is charged on every tonne of packaging you place on the market, at the rate for its material.'
    : 'Each material has a recovery target. The fee is charged on the part of that target you have not covered.'];
  out.push(p.creditsOffset ? 'Verified recovery credits count toward what you owe and reduce the fee.' : 'Recovery credits do not reduce the fee.');
  if (p.exemptBelowTonnes > 0) out.push(`Producers placing less than ${p.exemptBelowTonnes} t in a quarter pay no fee.`);
  if (p.minimumFeeKes > 0) out.push(`Any fee that is due is at least KES ${p.minimumFeeKes.toLocaleString('en-KE')}.`);
  return out;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Which credit streams can count against which material. E-waste credits cover only E-waste; recyclable credits cover every other recoverable material. */
export function creditCovers(stream: string, material: string): boolean {
  if (stream === 'ewaste') return material === 'E-waste';
  if (stream === 'recyclable') return material !== 'E-waste';
  return false;
}

/**
 * Pay or prove: each material has a recovery target (a share of tonnes placed on the market).
 * Verified credits count toward the target, highest-fee materials first so they save the most.
 * The fee is the rate on whatever part of the target is not covered.
 */
export function calcDeclaration(lines: DeclLine[], rates: Rate[], credits: CreditInput[] = [], policy: Policy = DEFAULT_POLICY): Calc {
  const byMat = new Map(rates.map((r) => [r.material, r]));
  const merged = new Map<string, number>();
  for (const l of lines) {
    if (!byMat.has(l.material)) throw new Error(`No rate is set for ${l.material}.`);
    if (!(l.tonnes >= 0)) throw new Error(`Tonnes for ${l.material} must be zero or more.`);
    merged.set(l.material, (merged.get(l.material) ?? 0) + l.tonnes);
  }
  const placedTotal = [...merged.values()].reduce((a, b) => a + b, 0);
  // A producer placing less than the exemption limit owes nothing, and no credits are needed or used.
  const exempt = policy.exemptBelowTonnes > 0 && placedTotal < policy.exemptBelowTonnes;
  const pools: Record<string, number> = {};
  for (const c of policy.creditsOffset && !exempt ? credits : []) pools[c.stream] = (pools[c.stream] ?? 0) + c.tonnes;
  const poolBefore = Object.values(pools).reduce((a, b) => a + b, 0);
  const ordered = [...merged.entries()].map(([material, tonnes]) => ({ material, tonnes, rate: byMat.get(material)! })).sort((a, b) => b.rate.ratePerTonneKes - a.rate.ratePerTonneKes);
  const out: CalcLine[] = ordered.map(({ material, tonnes, rate }) => {
    const obligation = r3((tonnes * (policy.basis === 'placed' ? 100 : rate.targetRecoveryPct)) / 100);
    let covered = 0;
    for (const stream of Object.keys(pools)) {
      if (covered >= obligation) break;
      if (!creditCovers(stream, material)) continue;
      const take = Math.min(pools[stream], obligation - covered);
      pools[stream] -= take; covered += take;
    }
    covered = r3(covered);
    const shortfall = r3(Math.max(0, obligation - covered));
    return { material, tonnes: r3(tonnes), rate: rate.ratePerTonneKes, targetPct: rate.targetRecoveryPct, obligationTonnes: obligation, coveredTonnes: covered, shortfallTonnes: shortfall, feeKes: r2(shortfall * rate.ratePerTonneKes) };
  });
  const poolAfter = Object.values(pools).reduce((a, b) => a + b, 0);
  const lines2: CalcLine[] = exempt ? out.map((l) => ({ ...l, shortfallTonnes: 0, feeKes: 0 })) : out;
  const sum = (k: keyof CalcLine) => lines2.reduce((a, l) => a + (l[k] as number), 0);
  const fee = r2(sum('feeKes'));
  const minimumApplied = !exempt && fee > 0 && fee < policy.minimumFeeKes;
  return { exempt, policy, minimumApplied, lines: lines2, placedTonnes: r3(sum('tonnes')), obligationTonnes: r3(sum('obligationTonnes')), coveredTonnes: r3(sum('coveredTonnes')), shortfallTonnes: r3(sum('shortfallTonnes')), feeKes: minimumApplied ? r2(policy.minimumFeeKes) : fee, creditTonnesUsed: r3(poolBefore - poolAfter), creditTonnesUnused: r3(poolAfter) };
}

/** Calendar quarter label such as 2026-Q4, and its inclusive date range. */
export const quarterOf = (d: Date) => `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
export function quarterRange(period: string): { from: Date; to: Date } {
  const m = /^(\d{4})-Q([1-4])$/.exec(period); if (!m) throw new Error('Period must look like 2026-Q3.');
  const y = Number(m[1]), q = Number(m[2]);
  return { from: new Date(Date.UTC(y, (q - 1) * 3, 1)), to: new Date(Date.UTC(y, q * 3, 0, 23, 59, 59)) };
}

/** What an informal collector is paid per kilogram, by material. Placeholder rates the operator can change in settings. */
export const INFORMAL_RATES: Record<string, number> = { PET: 20, HDPE: 15, 'LDPE film': 6, Aluminium: 90, Paper: 8, Glass: 3, 'Mixed recyclables': 10, 'E-waste': 30 };
export const POINTS_PER_KG = 2;

/** What a declaration stores: the full workings, so a later rate change cannot rewrite history. */
export type DeclarationDetail = Calc & { creditIds: string[] };
