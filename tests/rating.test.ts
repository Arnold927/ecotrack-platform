import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { combine, ecoRating, esgScore, enforcementScore, gradeOf, certificateSummary, checkRules, DEFAULT_RULES, ECO_WEIGHTS, ESG_WEIGHTS, ESG_PILLAR_WEIGHTS, type RatingInputs, type RatingRules } from '@/domain/rating';
import { orgInputs, scorecard, league, issueCertificate, facilityRatings, currentRules, setRules, rulesHistory, trend, reconstruct, snapshotAll, TREND_DAYS } from '@/server/ratings';
import { resolveToken, reportHash } from '@/server/verify';

const sum = (o: Record<string, number | undefined>) => Object.values(o).reduce((a: number, b) => a + (b ?? 0), 0);
const zero = { minor: 0, major: 0, critical: 0 };
const full: RatingInputs = {
  recovery: { good: 900, total: 1000, n: 10 }, verification: { good: 8, total: 10 }, segregation: { good: 950, total: 1000, n: 40 }, custody: { good: 19, total: 20 },
  limits: { good: 10, total: 10 }, idling: { good: 90, total: 100, n: 40 }, safety: { good: 18, total: 20 }, training: { good: 5, total: 8 }, informal_pay: { good: 9, total: 10 },
  permits: { good: 7, total: 8 }, compliance_tasks: { good: 6, total: 8 }, inspections: { good: 3, total: 3 }, enforcement: { open: zero, closed: zero },
};

describe('rating method', () => {
  it('weights add up to 100 where they should', () => {
    expect(sum(ECO_WEIGHTS)).toBe(100);
    for (const p of ['E', 'S', 'G'] as const) expect(sum(ESG_WEIGHTS[p])).toBe(100);
    expect(sum(ESG_PILLAR_WEIGHTS)).toBe(100);
  });
  it('grades on the published bands', () => {
    expect([100, 85, 84.9, 70, 55, 40, 39.9, 0].map((s) => gradeOf(s).grade)).toEqual(['A', 'A', 'B', 'B', 'C', 'D', 'E', 'E']);
    expect(gradeOf(85).stars).toBe(5); expect(gradeOf(10).stars).toBe(1);
  });
  it('computes the eco rating by hand-checkable arithmetic', () => {
    // recovery 90 (w40), segregation 95 (w20), custody 95 (w25), verification 80 (w15)
    const r = ecoRating(full);
    expect(r.score).toBeCloseTo((90 * 40 + 95 * 20 + 95 * 25 + 80 * 15) / 100, 1);
    expect(r.grade).toBe('A'); expect(r.stars).toBe(5); expect(r.coverage).toBe(1); expect(r.certifiable).toBe(true);
  });
  it('never treats missing evidence as zero or as full marks: weight is shared out and coverage drops', () => {
    const { segregation, ...rest } = full; void segregation;
    const r = ecoRating(rest);
    expect(r.coverage).toBe(0.8);
    expect(r.score).toBeCloseTo((90 * 40 + 95 * 25 + 80 * 15) / 80, 1);
    expect(r.certifiable).toBe(true);
  });
  it('requires a minimum number of records per measure', () => {
    const thin = combine({ recovery: 40 }, { recovery: { good: 100, total: 100, n: 2 } });
    expect(thin.score).toBeNull(); expect(thin.measures[0].detail).toMatch(/Not enough records yet: 2 of 3/);
  });
  it('does not rate, or certify, a thin record', () => {
    const none = ecoRating({}); expect(none.rated).toBe(false); expect(none.score).toBeNull(); expect(none.label).toBe('Not rated yet');
    const half = ecoRating({ recovery: full.recovery }); // 40% of the method
    expect(half.rated).toBe(false);
    const most = ecoRating({ recovery: full.recovery, custody: full.custody }); // 65%
    expect(most.rated).toBe(true); expect(most.certifiable).toBe(false);
  });
  it('scores enforcement from open and closed cases by severity', () => {
    expect(enforcementScore({ open: zero, closed: zero })).toBe(100);
    expect(enforcementScore({ open: { minor: 1, major: 1, critical: 0 }, closed: zero })).toBe(55);
    expect(enforcementScore({ open: zero, closed: { minor: 0, major: 0, critical: 3 } })).toBe(50);
    expect(enforcementScore({ open: { minor: 0, major: 0, critical: 3 }, closed: zero })).toBe(0);
  });
  it('combines E, S and G by their pillar weights', () => {
    const r = esgScore(full);
    const [e, s, g] = r.pillars.map((p) => p.score as number);
    expect(e).toBeCloseTo((90 * 40 + 95 * 15 + 100 * 25 + 90 * 20) / 100, 1);
    expect(s).toBeCloseTo((90 * 35 + 62.5 * 30 + 90 * 35) / 100, 1);
    expect(g).toBeCloseTo((87.5 * 30 + 75 * 25 + 100 * 25 + 100 * 20) / 100, 1);
    expect(r.score).toBeCloseTo(e * 0.4 + s * 0.3 + g * 0.3, 1);
    expect(r.coverage).toBe(1);
    // same inputs, different pillar weights
    const tilted: RatingRules = { ...DEFAULT_RULES, pillars: { E: 100, S: 0, G: 0 } };
    expect(esgScore(full, tilted).score).toBeCloseTo(e, 1);
  });
  it('counts a pillar with no records as missing coverage, not as zero', () => {
    const { permits, compliance_tasks, inspections, enforcement, ...noGov } = full; void permits; void compliance_tasks; void inspections; void enforcement;
    const r = esgScore(noGov);
    expect(r.pillars[2].score).toBeNull();
    expect(r.coverage).toBe(0.7);
    expect(r.score).toBeCloseTo((r.pillars[0].score! * 40 + r.pillars[1].score! * 30) / 70, 1);
  });
  it('scores idling beyond the allowance only, and needs enough engine hours', () => {
    expect(combine({ idling: 100 }, { idling: { good: 100, total: 100, n: 5 } }).score).toBeNull();
    expect(combine({ idling: 100 }, { idling: { good: 90, total: 100, n: 40 } }).score).toBe(90);
  });
  it('checks proposed weights', () => {
    const ok = structuredClone(DEFAULT_RULES);
    expect(checkRules(ok)).toEqual([]);
    expect(checkRules({ ...ok, eco: { ...ok.eco, recovery: 50 } })[0]).toMatch(/Eco rating: weights add up to 110/);
    expect(checkRules({ ...ok, pillars: { E: 50, S: 30, G: 30 } })[0]).toMatch(/Pillars: weights add up to 110/);
    expect(checkRules({ ...ok, eco: { recovery: 60, segregation: 20, custody: 20, verification: 0 } })).toEqual([]); // zero switches a measure off
    expect(checkRules({ ...ok, eco: { ...ok.eco, recovery: -5 } as never }).join(' ')).toMatch(/whole number/);
    expect(checkRules({ ...ok, eco: { ...ok.eco, recovery: 40.5 } as never }).join(' ')).toMatch(/whole number/);
    expect(checkRules({ ...ok, eco: { ...ok.eco, bogus: 0 } as never }).join(' ')).toMatch(/does not belong/);
  });
  it('leaves out a measure with weight 0 and re-shares the rest', () => {
    const r = ecoRating(full, { recovery: 100 });
    expect(r.measures.map((m) => m.key)).toEqual(['recovery']);
    expect(r.score).toBe(90);
  });
  it('flattens to a certificate summary that names the method version', () => {
    const s = certificateSummary('eco', ecoRating(full), { days: 90, asOf: '2026-10-27', version: 3 });
    expect(s['Grade']).toBe('A'); expect(String(s['Method'])).toMatch(/v3/);
    expect(Object.values(s).every((v) => typeof v === 'string' || typeof v === 'number')).toBe(true);
  });
});

async function mk(orgId: string | null, role: SessionUser['role'], email: string, orgType: SessionUser['orgType']): Promise<SessionUser> {
  const [u] = await db.insert(t.users).values({ orgId, name: email, email: `${email}@rating.test`, passwordHash: 'x', role }).returning();
  return { id: u.id, name: email, email: u.email, role, orgId, orgName: 'x', orgType, points: 0 };
}

describe('ratings from records', () => {
  let orgId: string, facId: string, admin: SessionUser, other: SessionUser, nema: SessionUser, outsider: SessionUser, recyclerOrgId: string;
  beforeAll(async () => {
    const [o] = await db.insert(t.organizations).values({ type: 'operator', name: 'Rating Test Haulers', slug: 'rating-test-haulers' }).returning();
    const [r] = await db.insert(t.organizations).values({ type: 'recycler', name: 'Rating Test Recycler', slug: 'rating-test-recycler' }).returning();
    orgId = o.id; recyclerOrgId = r.id;
    const [f] = await db.insert(t.facilities).values({ orgId: r.id, type: 'recycling', name: 'Rating Plant', accepts: ['recyclable'] }).returning();
    facId = f.id;
    admin = await mk(orgId, 'administrator', 'rating-admin', 'operator');
    other = await mk(r.id, 'administrator', 'rating-other', 'recycler');
    nema = await mk(null, 'nema_officer', 'rating-nema', null);
    outsider = await mk(orgId, 'waste_collector', 'rating-collector', 'operator');
    const now = new Date();
    // 10 pickups, 1 rejected (100 kg of 1000)
    for (let i = 0; i < 10; i++) await db.insert(t.collections).values({ code: `RT-C${i}`, orgId, stream: 'recyclable', weightKg: 100, collectedAt: now, clientRef: `rt-${i}`, tagToken: `TRT${String(i).padStart(9, '0')}`, status: i === 0 ? 'rejected' : 'collected' });
    // 4 manifests to the recycler's plant: 3 within tolerance, 1 off by 20%
    for (let i = 0; i < 4; i++) await db.insert(t.manifests).values({ code: `RT-M${i}`, orgId, originText: 'x', destinationFacilityId: facId, stream: 'recyclable', declaredKg: 1000, receivedKg: i === 3 ? 800 : 1000, status: 'delivered', verifyToken: `rtmanifest${i}xxxx` });
    // 4 batches: 3 verified, 1 processed; residue 10%
    for (let i = 0; i < 4; i++) await db.insert(t.processingBatches).values({ code: `RT-B${i}`, orgId: recyclerOrgId, facilityId: facId, stream: 'recyclable', material: 'PET', receivedKg: 1000, method: 'baling', outputKg: 900, residueKg: 100, status: i < 3 ? 'verified' : 'processed', processedAt: now, verifyToken: `rtbatch${i}xxxxxx` });
  });

  it('counts the facts for an organisation from its own records', async () => {
    const op = await orgInputs(orgId, 90);
    expect(op.segregation).toEqual({ good: 900, total: 1000, n: 10 });
    expect(op.custody).toEqual({ good: 3, total: 4 });
    const rc = await orgInputs(recyclerOrgId, 90);
    expect(rc.recovery).toEqual({ good: 3600, total: 4000, n: 4 });
    expect(rc.verification).toEqual({ good: 3, total: 4 });
    expect(rc.custody).toEqual({ good: 3, total: 4 }); // the recycler receives those manifests
    expect(rc.segregation?.total).toBe(0);
  });
  it('gives each organisation only its own figures', async () => {
    const op = await orgInputs(orgId, 90);
    expect(op.recovery?.n).toBe(0);
  });
  it('scores the recycler and applies access rules', async () => {
    const c = (await scorecard(other, recyclerOrgId, 90))!;
    expect(c.eco.measures.find((m) => m.key === 'recovery')!.score).toBe(90);
    expect(c.eco.measures.find((m) => m.key === 'verification')!.score).toBe(75);
    await expect(scorecard(admin, recyclerOrgId, 90)).rejects.toThrow(/own organisation/);
    expect(await scorecard(nema, recyclerOrgId, 90)).not.toBeNull();
    await expect(scorecard(outsider, orgId, 90)).rejects.toThrow(/permission/i);
  });
  it('lists the league only for roles allowed to compare', async () => {
    expect((await league(admin, 90)).length).toBe(0);
    const rows = await league(nema, 90);
    expect(rows.map((r) => r.name)).toContain('Rating Test Recycler');
    expect(rows.every((r) => ['operator', 'recycler'].includes(r.type))).toBe(true);
  });
  it('rates a single facility from what happened there', async () => {
    const r = (await facilityRatings(nema, [facId]))[facId];
    expect(r.measures.find((m) => m.key === 'recovery')!.score).toBe(90);
    expect(r.rated).toBe(true); // recovery + custody + verification = 80% of the method
  });
  it('refuses to certify a score without enough of the method behind it, then certifies one that has, and detects tampering', async () => {
    await expect(issueCertificate(outsider, { kind: 'eco', days: 90 })).rejects.toThrow(/permission/i);
    // the operator has custody + segregation only (45%), so it is not rated and cannot be certified
    await expect(issueCertificate(admin, { kind: 'eco', days: 90 })).rejects.toThrow(/not enough records/);
    await expect(issueCertificate(admin, { kind: 'esg', days: 90 })).rejects.toThrow(/not enough records/);
    const cert = await issueCertificate(other, { kind: 'eco', days: 90 });
    // recycler administrator has recovery 40 + custody 25 + verification 15 = 80% -> certifiable
    expect(cert.verifyToken).toBeTruthy();
    const proof = await resolveToken(cert.verifyToken);
    expect(proof?.kind).toBe('report');
    if (proof?.kind === 'report') { expect(proof.data!.intact).toBe(true); expect(proof.data!.summary['Grade']).toBe('B'); }
    await db.update(t.savedReports).set({ summary: { ...(cert.summary as object), Grade: 'A' } }).where(eq(t.savedReports.id, cert.id));
    const tampered = await resolveToken(cert.verifyToken);
    if (tampered?.kind === 'report') expect(tampered.data!.intact).toBe(false);
    expect(reportHash({ kind: cert.kind, title: cert.title, params: cert.params, summary: cert.summary })).toBe(cert.contentHash);
  });
});


describe('weights, history and fleet idling', () => {
  let orgId: string, vehId: string, admin: SessionUser, nema: SessionUser, nemaOrg: string;
  beforeAll(async () => {
    const [o] = await db.insert(t.organizations).values({ type: 'operator', name: 'Idle Test Haulers', slug: 'idle-test-haulers' }).returning();
    orgId = o.id;
    const [v] = await db.insert(t.vehicles).values({ orgId, reg: 'KZZ 001Z' }).returning(); vehId = v.id;
    admin = await mk(orgId, 'administrator', 'idle-admin', 'operator');
    const [no] = await db.insert(t.organizations).values({ type: 'regulator', name: 'Rating Regulator', slug: 'rating-regulator' }).returning(); nemaOrg = no.id;
    nema = await mk(no.id, 'nema_officer', 'idle-nema', 'regulator');
    // Ten hours of engine-on time at one fix a minute, three hours of it idle (30%): 15% allowed, so 15% of engine time counts against.
    const start = Date.now() - 5 * 864e5;
    const rows = [];
    for (let m = 0; m < 600; m++) rows.push({ vehicleId: vehId, at: new Date(start + m * 60_000), lat: -1.28, lon: 36.8 + m * 0.0001, speedKmh: m < 180 ? 0 : 30, ignition: true });
    await db.insert(t.vehiclePositions).values(rows);
    for (let k = 0; k < 4; k++) await db.insert(t.vehicleInspections).values({ orgId, vehicleId: vehId, passed: true, items: {} });
  });

  it('measures idling from the fixes, with the allowance', async () => {
    const i = await orgInputs(orgId, 30);
    // 599 intervals of 60 s: 180 idle (the first 180 fixes, 179 intervals + the one ending at the 181st fix = 180 idle intervals) of 599 on
    const idleShare = i.idling!.total ? 1 - i.idling!.good / i.idling!.total : 0;
    expect(i.idling!.n).toBe(10);
    expect(idleShare).toBeGreaterThan(0.14); expect(idleShare).toBeLessThan(0.16);
  });
  it('does not count a quiet tracker as a running engine', async () => {
    const [v2] = await db.insert(t.vehicles).values({ orgId, reg: 'KZZ 002Z' }).returning();
    const base = Date.now() - 2 * 864e5;
    await db.insert(t.vehiclePositions).values([{ vehicleId: v2.id, at: new Date(base), lat: -1.28, lon: 36.8, speedKmh: 0, ignition: true }, { vehicleId: v2.id, at: new Date(base + 6 * 3600e3), lat: -1.28, lon: 36.8, speedKmh: 0, ignition: true }]);
    const i = await orgInputs(orgId, 30);
    expect(i.idling!.total).toBeLessThan(600 * 60 + 901); // at most 15 minutes credited for the six-hour silence
    await db.delete(t.vehicles).where(eq(t.vehicles.id, v2.id));
  });
  it('only a regulator can change the weights, and a change is a new version that keeps the old', async () => {
    const cur = await currentRules(); expect(cur.version).toBe(1);
    const next = { eco: { recovery: 50, segregation: 10, custody: 25, verification: 15 }, E: DEFAULT_RULES.esg.E, S: DEFAULT_RULES.esg.S, G: DEFAULT_RULES.esg.G, pillars: DEFAULT_RULES.pillars, note: 'Recovery matters most to funders.' };
    await expect(setRules(admin, next)).rejects.toThrow(/permission/i);
    await expect(setRules(nema, { ...next, note: 'x' })).rejects.toThrow();
    await expect(setRules(nema, { ...next, eco: { ...next.eco, recovery: 60 } })).rejects.toThrow(/add up to 110/);
    await expect(setRules(nema, { ...next, eco: DEFAULT_RULES.eco, note: 'No change at all here.' })).rejects.toThrow(/already in force/);
    expect((await setRules(nema, next)).version).toBe(2);
    const now = await currentRules(); expect(now.version).toBe(2); expect(now.rules.eco.recovery).toBe(50);
    const hist = await rulesHistory(nema); expect(hist.map((h) => h.version)).toEqual([2, 1]);
    const [aud] = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'rating.rules_changed'));
    expect(aud).toBeTruthy();
  });
  it('scores with the version in force and a certificate names it', async () => {
    const c = (await scorecard(admin, orgId, 90))!;
    expect(c.version).toBe(2);
    expect(c.eco.measures.find((m) => m.key === 'recovery')!.weight).toBe(50);
    // restore the defaults so later tests start from version 1 weights
    await setRules(nema, { eco: DEFAULT_RULES.eco, E: DEFAULT_RULES.esg.E, S: DEFAULT_RULES.esg.S, G: DEFAULT_RULES.esg.G, pillars: DEFAULT_RULES.pillars, note: 'Back to the shipped weights.' });
    expect((await currentRules()).version).toBe(3);
  });
  it('records one reading a day and refreshes it rather than duplicating', async () => {
    await scorecard(admin, orgId, TREND_DAYS); await scorecard(admin, orgId, TREND_DAYS);
    const rows = await db.select().from(t.ratingSnapshots).where(eq(t.ratingSnapshots.orgId, orgId));
    expect(rows.filter((r) => r.source === 'recorded').length).toBe(1);
  });
  it('rebuilds past weeks from dated records without overwriting a recorded reading', async () => {
    const made = await reconstruct(orgId, 4); expect(made).toBe(4);
    const rows = await db.select().from(t.ratingSnapshots).where(eq(t.ratingSnapshots.orgId, orgId));
    expect(rows.filter((r) => r.source === 'reconstructed').length).toBe(4);
    const before = rows.find((r) => r.source === 'recorded')!;
    await reconstruct(orgId, 4);
    const [after] = await db.select().from(t.ratingSnapshots).where(eq(t.ratingSnapshots.id, before.id));
    expect(after.source).toBe('recorded');
    // an old window really does exclude newer records: 2 weeks ago the positions (5 days old) do not exist yet, a window ending now has them
    const then = await orgInputs(orgId, 30, new Date(Date.now() - 14 * 864e5));
    expect(then.idling!.n).toBe(0);
  });
  it('serves a trend, and the cron path covers every rated organisation', async () => {
    const pts = await trend(admin, orgId);
    expect(pts.length).toBeGreaterThanOrEqual(5); expect(pts.map((p) => p.date)).toEqual([...pts.map((p) => p.date)].sort());
    expect(await snapshotAll()).toBeGreaterThan(0);
    await expect(trend(await mk(null, 'funder', 'idle-funder', null), orgId)).resolves.toBeTruthy();
    void nemaOrg;
  });
});
