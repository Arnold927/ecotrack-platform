/**
 * Eco rating and ESG score.
 *
 * Deterministic on purpose, like the batch maths in carbon.ts: the same counts always give the same score, so a figure on
 * a certificate can be re-derived by anyone from the records behind it. Nothing here is estimated by AI.
 *
 * The method follows the pillars named in the EcoImpact framework document (segregation at source, recycling and
 * processing performance, hazardous and disposal handling, monitoring and continuous improvement, transparent reporting).
 * That document gives the pillars but no weights, so the weights below are EcoImpact's own, published on the Eco rating page
 * and stamped on every certificate with the method version. The weights can be changed in the app by a regulator; each change
 * is saved as a new version, never overwritten, so a certificate can always be checked against the weights it was issued under.
 *
 * A measure only counts when there is enough evidence behind it. Missing evidence is never scored as zero and never as
 * full marks: the measure is left out, its weight is shared among the measures that remain, and coverage says how much
 * of the method the score rests on.
 */
export type Group = 'eco' | 'E' | 'S' | 'G';
export type MeasureKey =
  | 'recovery' | 'segregation' | 'custody' | 'verification' | 'limits' | 'idling'
  | 'safety' | 'training' | 'informal_pay'
  | 'permits' | 'compliance_tasks' | 'inspections' | 'enforcement';

export type MeasureDef = { key: MeasureKey; label: string; how: string; minEvidence: number; unit: string };

/** What each measure means. Weights live in the tables below because the same measure carries a different weight in each score. */
export const MEASURES: Record<MeasureKey, MeasureDef> = {
  recovery: { key: 'recovery', label: 'Material recovery', how: 'Share of the weight taken into processing that was kept out of disposal (received minus residue, divided by received), over processed and verified batches. For a collector this follows the loads it delivered.', minEvidence: 3, unit: 'batches' },
  segregation: { key: 'segregation', label: 'Segregation at source', how: 'Share of collected weight that was accepted at receipt. Loads rejected for contamination or wrong category count against it.', minEvidence: 5, unit: 'pickups' },
  custody: { key: 'custody', label: 'Chain-of-custody integrity', how: 'Share of delivered manifests whose weighed-in weight is within 5% of the declared weight and that were not disputed.', minEvidence: 3, unit: 'manifests' },
  verification: { key: 'verification', label: 'Independent verification', how: 'Share of processed batches that an independent reviewer has verified, so the figures are not self-reported. For a collector this follows the loads it delivered.', minEvidence: 3, unit: 'batches' },
  limits: { key: 'limits', label: 'Monitoring within limits', how: 'Share of landfill gas, leachate and groundwater readings that stayed inside their legal limit.', minEvidence: 3, unit: 'readings' },
  idling: { key: 'idling', label: 'Fleet idling', how: 'Share of engine-on time that was not spent idle. Idling means engine on and moving slower than 5 km/h. Idling up to 15% of engine-on time is allowed, because trucks wait at pickups and weighbridges; only idling beyond that counts against the score. Needs vehicle trackers that report the ignition.', minEvidence: 10, unit: 'engine hours' },
  safety: { key: 'safety', label: 'Vehicle safety checks', how: 'Share of pre-trip vehicle inspections that passed.', minEvidence: 3, unit: 'inspections' },
  training: { key: 'training', label: 'Staff training', how: 'Share of active staff registered for at least one training event in the last 12 months.', minEvidence: 3, unit: 'staff' },
  informal_pay: { key: 'informal_pay', label: 'Informal collectors paid', how: 'Share of verified deliveries from informal collectors that have been paid out.', minEvidence: 3, unit: 'deliveries' },
  permits: { key: 'permits', label: 'Licences and permits in date', how: 'Share of NEMA licences and vehicle permits, insurance and inspection certificates that are valid today.', minEvidence: 1, unit: 'documents' },
  compliance_tasks: { key: 'compliance_tasks', label: 'Compliance tasks on time', how: 'Share of compliance tasks that fell due in the period and were completed by their due date.', minEvidence: 3, unit: 'tasks' },
  inspections: { key: 'inspections', label: 'Regulator inspections passed', how: 'Share of completed regulator inspections in the period with a pass result.', minEvidence: 2, unit: 'inspections' },
  enforcement: { key: 'enforcement', label: 'Enforcement record', how: 'Starts at 100. Each open case costs 15 points (minor), 30 (major) or 50 (critical). Cases closed in the period cost a third of that.', minEvidence: 0, unit: 'cases' },
};

/** Idling up to this share of engine-on time is not counted against a fleet. */
export const IDLING_ALLOWANCE = 0.15;

type Pillar = 'E' | 'S' | 'G';
export type Weights = Partial<Record<MeasureKey, number>>;
/** The weights in force: the eco rating's measures, each ESG pillar's measures, and how the three pillars combine. Each set adds to 100. */
export type RatingRules = { eco: Weights; esg: Record<Pillar, Weights>; pillars: Record<Pillar, number> };

/** Which measures each score may use. Rules outside this are refused, so a typo cannot add a measure with no data behind it. */
export const ALLOWED: { eco: MeasureKey[]; esg: Record<Pillar, MeasureKey[]> } = {
  eco: ['recovery', 'segregation', 'custody', 'verification'],
  esg: { E: ['recovery', 'segregation', 'limits', 'idling'], S: ['safety', 'training', 'informal_pay'], G: ['permits', 'compliance_tasks', 'inspections', 'enforcement'] },
};

/** Version 1: the weights EcoImpact ships with. */
export const DEFAULT_RULES: RatingRules = {
  eco: { recovery: 40, segregation: 20, custody: 25, verification: 15 },
  esg: {
    E: { recovery: 40, segregation: 15, limits: 25, idling: 20 },
    S: { safety: 35, training: 30, informal_pay: 35 },
    G: { permits: 30, compliance_tasks: 25, inspections: 25, enforcement: 20 },
  },
  pillars: { E: 40, S: 30, G: 30 },
};
export const ECO_WEIGHTS = DEFAULT_RULES.eco;
export const ESG_PILLAR_WEIGHTS = DEFAULT_RULES.pillars;
export const ESG_WEIGHTS = DEFAULT_RULES.esg;

/** Checks a proposed set of weights. Returns plain-language problems, empty when it is usable. */
export function checkRules(r: RatingRules): string[] {
  const out: string[] = [];
  const check = (name: string, w: Weights, allowed: MeasureKey[]) => {
    let total = 0;
    for (const k of allowed) {
      const v = w[k];
      if (v == null || !Number.isInteger(v) || v < 0 || v > 100) { out.push(`${name}: ${MEASURES[k].label} must be a whole number from 0 to 100.`); continue; }
      total += v;
    }
    for (const k of Object.keys(w)) if (!allowed.includes(k as MeasureKey)) out.push(`${name}: ${k} does not belong here.`);
    if (total !== 100) out.push(`${name}: weights add up to ${total}, not 100.`);
  };
  check('Eco rating', r.eco, ALLOWED.eco);
  for (const p of ['E', 'S', 'G'] as const) check({ E: 'Environmental', S: 'Social', G: 'Governance' }[p], r.esg[p], ALLOWED.esg[p]);
  const pw = r.pillars, pt = (['E', 'S', 'G'] as const).reduce((a, p) => a + (Number.isInteger(pw[p]) && pw[p] >= 0 ? pw[p] : NaN), 0);
  if (Number.isNaN(pt)) out.push('Pillars: each must be a whole number from 0 up.'); else if (pt !== 100) out.push(`Pillars: weights add up to ${pt}, not 100.`);
  return out;
}

/** Only scores with at least this much of the method behind them are called a rating, and only those can be certified. */
export const MIN_COVERAGE_TO_RATE = 0.5;
export const MIN_COVERAGE_TO_CERTIFY = 0.75;

export type Grade = 'A' | 'B' | 'C' | 'D' | 'E';
export const GRADE_BANDS: { grade: Grade; min: number; stars: number; label: string }[] = [
  { grade: 'A', min: 85, stars: 5, label: 'Excellent' },
  { grade: 'B', min: 70, stars: 4, label: 'Good' },
  { grade: 'C', min: 55, stars: 3, label: 'Fair' },
  { grade: 'D', min: 40, stars: 2, label: 'Weak' },
  { grade: 'E', min: 0, stars: 1, label: 'Poor' },
];
export const gradeOf = (score: number) => GRADE_BANDS.find((b) => score >= b.min) ?? GRADE_BANDS[GRADE_BANDS.length - 1];

/** Raw facts, already counted from the records. good/total pairs are shares; enforcement carries its own penalty. */
/** good/total is the share that counts; n is how many records stand behind it when total is a weight rather than a count. */
export type Tally = { good: number; total: number; n?: number };
export type RatingInputs = Partial<Record<Exclude<MeasureKey, 'enforcement'>, Tally>> & {
  enforcement?: { open: Record<'minor' | 'major' | 'critical', number>; closed: Record<'minor' | 'major' | 'critical', number> };
};

export type MeasureResult = {
  key: MeasureKey; label: string; how: string; unit: string;
  weight: number;            // as published for this score
  score: number | null;      // 0..100, null when there is not enough evidence
  evidence: number;          // records behind it
  needed: number;
  detail: string;
};

const round = (n: number, dp = 0) => Math.round(n * 10 ** dp) / 10 ** dp;
const pct = (t: Tally) => (t.total > 0 ? Math.min(1, Math.max(0, t.good / t.total)) * 100 : 0);
const PENALTY = { minor: 15, major: 30, critical: 50 } as const;

export function enforcementScore(e: NonNullable<RatingInputs['enforcement']>): number {
  let s = 100;
  for (const k of ['minor', 'major', 'critical'] as const) s -= e.open[k] * PENALTY[k] + (e.closed[k] * PENALTY[k]) / 3;
  return round(Math.max(0, s), 1);
}

export function measure(key: MeasureKey, weight: number, inputs: RatingInputs): MeasureResult {
  const def = MEASURES[key];
  const base = { key, label: def.label, how: def.how, unit: def.unit, weight, needed: def.minEvidence };
  if (key === 'enforcement') {
    const e = inputs.enforcement;
    if (!e) return { ...base, score: null, evidence: 0, detail: 'No regulator records available.' };
    const open = e.open.minor + e.open.major + e.open.critical, closed = e.closed.minor + e.closed.major + e.closed.critical;
    return { ...base, score: enforcementScore(e), evidence: open + closed, detail: open + closed === 0 ? 'No enforcement cases.' : `${open} open, ${closed} closed in the period.` };
  }
  const tally = inputs[key];
  const n = tally ? (tally.n ?? tally.total) : 0;
  if (!tally || n < def.minEvidence || tally.total === 0) {
    return { ...base, score: null, evidence: n, detail: `Not enough records yet: ${n} of ${def.minEvidence} ${def.unit} needed.` };
  }
  const weighed = tally.n != null;
  return { ...base, score: round(pct(tally), 1), evidence: n, detail: weighed ? `${round(pct(tally))}% across ${n} ${def.unit}.` : `${tally.good} of ${tally.total} ${def.unit}.` };
}

export type Combined = { score: number | null; coverage: number; measures: MeasureResult[] };

/** Weighted mean of the measures that have evidence. Weights of missing measures are shared out, and coverage records how much was missing. */
export function combine(weights: Partial<Record<MeasureKey, number>>, inputs: RatingInputs): Combined {
  const measures = (Object.entries(weights) as [MeasureKey, number][]).filter(([, w]) => w > 0).map(([k, w]) => measure(k, w, inputs));
  const total = measures.reduce((a, m) => a + m.weight, 0);
  const used = measures.filter((m) => m.score != null);
  const usedWeight = used.reduce((a, m) => a + m.weight, 0);
  if (!used.length || total === 0) return { score: null, coverage: 0, measures };
  const score = used.reduce((a, m) => a + (m.score as number) * m.weight, 0) / usedWeight;
  return { score: round(score, 1), coverage: round(usedWeight / total, 2), measures };
}

export type EcoRating = { score: number | null; grade: Grade | null; stars: number | null; label: string; coverage: number; rated: boolean; certifiable: boolean; measures: MeasureResult[] };

export function ecoRating(inputs: RatingInputs, weights: Weights = DEFAULT_RULES.eco): EcoRating {
  const c = combine(weights, inputs);
  const rated = c.score != null && c.coverage >= MIN_COVERAGE_TO_RATE;
  const band = rated ? gradeOf(c.score as number) : null;
  return { score: rated ? c.score : null, grade: band?.grade ?? null, stars: band?.stars ?? null, label: band?.label ?? 'Not rated yet', coverage: c.coverage, rated, certifiable: rated && c.coverage >= MIN_COVERAGE_TO_CERTIFY, measures: c.measures };
}

export type PillarResult = { pillar: 'E' | 'S' | 'G'; weight: number; score: number | null; coverage: number; measures: MeasureResult[] };
export type EsgScore = { score: number | null; grade: Grade | null; label: string; coverage: number; rated: boolean; certifiable: boolean; pillars: PillarResult[] };

export function esgScore(inputs: RatingInputs, rules: RatingRules = DEFAULT_RULES): EsgScore {
  const pillars: PillarResult[] = (['E', 'S', 'G'] as const).map((p) => {
    const c = combine(rules.esg[p], inputs);
    return { pillar: p, weight: rules.pillars[p], score: c.score, coverage: c.coverage, measures: c.measures };
  });
  const have = pillars.filter((p) => p.score != null && p.weight > 0);
  if (!have.length) return { score: null, grade: null, label: 'Not rated yet', coverage: 0, rated: false, certifiable: false, pillars };
  const w = have.reduce((a, p) => a + p.weight, 0);
  const score = round(have.reduce((a, p) => a + (p.score as number) * p.weight, 0) / w, 1);
  // Overall coverage is the weight-weighted coverage of all three pillars, so a missing pillar counts as zero.
  const coverage = round(pillars.reduce((a, p) => a + p.weight * p.coverage, 0) / 100, 2);
  const rated = coverage >= MIN_COVERAGE_TO_RATE;
  const band = rated ? gradeOf(score) : null;
  return { score: rated ? score : null, grade: band?.grade ?? null, label: band?.label ?? 'Not rated yet', coverage, rated, certifiable: rated && coverage >= MIN_COVERAGE_TO_CERTIFY, pillars };
}

/** Flat key/value form used on certificates, which are stored and fingerprinted as saved reports. */
export function certificateSummary(kind: 'eco' | 'esg', r: EcoRating | EsgScore, meta: { days: number; asOf: string; version: number }): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  if (kind === 'eco') {
    const e = r as EcoRating;
    out['Eco rating (0-100)'] = e.score ?? 0; out['Grade'] = e.grade ?? '-'; out['Stars (of 5)'] = e.stars ?? 0; out['Result'] = e.label;
    for (const m of e.measures) out[`${m.label} (weight ${m.weight})`] = m.score == null ? 'Not enough records' : `${m.score} · ${m.detail}`;
  } else {
    const s = r as EsgScore;
    out['ESG score (0-100)'] = s.score ?? 0; out['Grade'] = s.grade ?? '-'; out['Result'] = s.label;
    for (const p of s.pillars) {
      out[`${{ E: 'Environmental', S: 'Social', G: 'Governance' }[p.pillar]} (weight ${p.weight})`] = p.score ?? 'Not enough records';
      for (const m of p.measures) out[`  ${m.label}`] = m.score == null ? 'Not enough records' : `${m.score} · ${m.detail}`;
    }
  }
  out['Share of the method with evidence'] = `${Math.round(r.coverage * 100)}%`;
  out['Records counted over the last (days)'] = meta.days;
  out['Counted as of'] = meta.asOf;
  out['Method'] = `EcoImpact ${kind === 'eco' ? 'eco rating' : 'ESG score'} v${meta.version}`;
  return out;
}
