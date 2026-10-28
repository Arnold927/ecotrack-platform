import 'server-only';
import { and, asc, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import type { Role } from './rbac';
import { reportHash } from './verify';
import { verifyToken } from '@/domain/codes';
import { VARIANCE_TOLERANCE_PCT } from '@/domain/carbon';
import { DEFAULT_RULES, IDLING_ALLOWANCE, checkRules, ecoRating, esgScore, certificateSummary, ALLOWED, type RatingInputs, type RatingRules, type EcoRating, type EsgScore } from '@/domain/rating';

/** Who may look at organisations other than their own: the people who regulate, fund, buy from or partner with them. */
export const RATING_VIEW_ALL: Role[] = ['municipality', 'nema_officer', 'funder', 'producer', 'ngo_partner', 'platform_admin'];
export const RATED_ORG_TYPES = ['operator', 'recycler'] as const;
export const PERIODS = [30, 90, 180, 365] as const;
export const DEFAULT_DAYS = 90;
/** The period the stored history uses, so points on the trend line can be compared with each other. */
export const TREND_DAYS = 90;

const n = (v: unknown) => Number(v ?? 0);
const dayOf = (d: Date) => d.toISOString().slice(0, 10);
const today = () => dayOf(new Date());
const BATCHES_COUNTED = sql`('processed','verified')`;

// ---------------------------------------------------------------------------------------------------------------------
// The weights in force
// ---------------------------------------------------------------------------------------------------------------------

export type RulesVersion = { version: number; rules: RatingRules; note: string | null; changedBy: string | null; createdAt: Date | null };

/** The latest saved weights, or the built-in defaults (version 1) if nobody has changed them. */
export async function currentRules(): Promise<RulesVersion> {
  const [row] = await db.select({ r: t.ratingRules, by: t.users.name }).from(t.ratingRules).leftJoin(t.users, eq(t.users.id, t.ratingRules.changedBy)).orderBy(desc(t.ratingRules.version)).limit(1);
  if (!row) return { version: 1, rules: DEFAULT_RULES, note: 'Built-in defaults', changedBy: null, createdAt: null };
  return { version: row.r.version, rules: { eco: row.r.eco, esg: row.r.esg, pillars: row.r.pillars }, note: row.r.note, changedBy: row.by, createdAt: row.r.createdAt };
}

export async function rulesHistory(user: SessionUser): Promise<RulesVersion[]> {
  ensure(user, 'ratings:read');
  const rows = await db.select({ r: t.ratingRules, by: t.users.name }).from(t.ratingRules).leftJoin(t.users, eq(t.users.id, t.ratingRules.changedBy)).orderBy(desc(t.ratingRules.version)).limit(20);
  return [...rows.map(({ r, by }) => ({ version: r.version, rules: { eco: r.eco, esg: r.esg, pillars: r.pillars }, note: r.note, changedBy: by, createdAt: r.createdAt })), { version: 1, rules: DEFAULT_RULES, note: 'Built-in defaults', changedBy: null, createdAt: null }];
}

const weights = (keys: readonly string[]) => z.object(Object.fromEntries(keys.map((k) => [k, z.coerce.number({ message: 'Enter a number.' })])));
export const rulesInput = z.object({
  eco: weights(ALLOWED.eco),
  E: weights(ALLOWED.esg.E), S: weights(ALLOWED.esg.S), G: weights(ALLOWED.esg.G),
  pillars: weights(['E', 'S', 'G']),
  note: z.string().trim().min(8, 'Say why the weights are changing, in a sentence.').max(400),
});

/** Saves a new version of the weights. Old versions stay, so earlier certificates can still be checked against theirs. */
export async function setRules(user: SessionUser, raw: unknown) {
  ensure(user, 'regulator:config');
  const i = rulesInput.parse(raw);
  const rules: RatingRules = { eco: i.eco, esg: { E: i.E, S: i.S, G: i.G }, pillars: i.pillars as RatingRules['pillars'] };
  const problems = checkRules(rules);
  if (problems.length) throw new UserError(problems.join(' '));
  const cur = await currentRules();
  if (JSON.stringify(cur.rules) === JSON.stringify(rules)) throw new UserError('These are the weights already in force. Change at least one.');
  const version = cur.version + 1;
  await db.insert(t.ratingRules).values({ version, eco: rules.eco as Record<string, number>, esg: rules.esg as never, pillars: rules.pillars, note: i.note, changedBy: user.id });
  await audit({ orgId: user.orgId, userId: user.id, action: 'rating.rules_changed', entity: 'rating_rules', entityId: String(version), detail: { version, previous: cur.version, note: i.note, rules } });
  return { version };
}

// ---------------------------------------------------------------------------------------------------------------------
// Counting the facts
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Engine-on time and how much of it was idle, from position fixes. Each fix is credited with the time until the next one,
 * up to 15 minutes, so a tracker that goes quiet is not counted as running for hours.
 */
async function engineTime(orgId: string, since: Date, until: Date) {
  const res = await db.execute<{ on_s: number; idle_s: number }>(sql`
    with p as (
      select vp.at, vp.speed_kmh, vp.ignition, lead(vp.at) over (partition by vp.vehicle_id order by vp.at) as nxt
      from vehicle_positions vp join vehicles v on v.id = vp.vehicle_id
      where v.org_id = ${orgId} and vp.at >= ${since.toISOString()} and vp.at < ${until.toISOString()})
    select coalesce(sum(least(extract(epoch from nxt - at), 900)) filter (where ignition), 0)::float as on_s,
           coalesce(sum(least(extract(epoch from nxt - at), 900)) filter (where ignition and coalesce(speed_kmh, 0) < 5), 0)::float as idle_s
    from p where nxt is not null`);
  return res.rows[0] ?? { on_s: 0, idle_s: 0 };
}

/**
 * Counts the facts for one organisation over the `days` before `asOf` (now by default). Every query is scoped to that organisation only.
 * Recovery and verification follow the material: a recycler is measured on the batches it processes, a collector on what became of the loads it delivered.
 * Records with a date are counted exactly for any past `asOf`. Licences, permits, staff numbers and the state of enforcement cases are read as they stand now,
 * so a score rebuilt for a past date is marked as reconstructed.
 */
export async function orgInputs(orgId: string, days: number, asOf: Date = new Date()): Promise<RatingInputs> {
  const until = asOf, since = new Date(until.getTime() - days * 864e5);
  const sinceDate = dayOf(since), untilDate = dayOf(until), td = today();
  const B = t.processingBatches;

  const [rec] = await db.select({ n: sql<number>`count(*)::int`, rcv: sql<string>`coalesce(sum(${B.receivedKg}),0)`, res: sql<string>`coalesce(sum(${B.residueKg}),0)`, ver: sql<number>`count(*) filter (where ${B.status} = 'verified')::int` })
    .from(B).leftJoin(t.manifests, eq(t.manifests.id, B.manifestId))
    .where(and(sql`(${B.orgId} = ${orgId} or ${t.manifests.orgId} = ${orgId})`, sql`${B.status} in ${BATCHES_COUNTED}`, gte(B.processedAt, since), lt(B.processedAt, until)));
  const [seg] = await db.select({ n: sql<number>`count(*)::int`, kg: sql<string>`coalesce(sum(${t.collections.weightKg}),0)`, bad: sql<string>`coalesce(sum(${t.collections.weightKg}) filter (where ${t.collections.status} = 'rejected'),0)` })
    .from(t.collections).where(and(eq(t.collections.orgId, orgId), gte(t.collections.collectedAt, since), lt(t.collections.collectedAt, until)));

  const tol = VARIANCE_TOLERANCE_PCT / 100;
  const [cus] = await db.select({
    total: sql<number>`count(*)::int`,
    good: sql<number>`count(*) filter (where ${t.manifests.status} <> 'disputed' and ${t.manifests.receivedKg} is not null and ${t.manifests.declaredKg} > 0 and abs(${t.manifests.receivedKg} - ${t.manifests.declaredKg}) / ${t.manifests.declaredKg} <= ${tol})::int`,
  }).from(t.manifests).innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .where(and(sql`${t.manifests.status} in ('delivered','verified','disputed')`, gte(t.manifests.createdAt, since), lt(t.manifests.createdAt, until), sql`(${t.manifests.orgId} = ${orgId} or ${t.facilities.orgId} = ${orgId})`));

  const [lim] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.landfillReadings.value} <= ${t.landfillReadings.limitValue})::int` })
    .from(t.landfillReadings).innerJoin(t.facilities, eq(t.facilities.id, t.landfillReadings.facilityId))
    .where(and(eq(t.facilities.orgId, orgId), sql`${t.landfillReadings.limitValue} is not null`, gte(t.landfillReadings.readAt, since), lt(t.landfillReadings.readAt, until)));

  const eng = await engineTime(orgId, since, until);
  const idleBeyond = Math.max(0, eng.idle_s - IDLING_ALLOWANCE * eng.on_s);

  const [saf] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.vehicleInspections.passed})::int` })
    .from(t.vehicleInspections).where(and(eq(t.vehicleInspections.orgId, orgId), gte(t.vehicleInspections.createdAt, since), lt(t.vehicleInspections.createdAt, until)));

  const [staff] = await db.select({ total: sql<number>`count(*)::int` }).from(t.users).where(and(eq(t.users.orgId, orgId), eq(t.users.status, 'active')));
  const [trained] = await db.select({ good: sql<number>`count(distinct ${t.trainingRegistrations.userId})::int` }).from(t.trainingRegistrations)
    .innerJoin(t.users, eq(t.users.id, t.trainingRegistrations.userId)).where(and(eq(t.users.orgId, orgId), eq(t.users.status, 'active'), gte(t.trainingRegistrations.createdAt, new Date(until.getTime() - 365 * 864e5)), lt(t.trainingRegistrations.createdAt, until)));

  const [inf] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.informalSubmissions.status} = 'paid')::int` })
    .from(t.informalSubmissions).innerJoin(t.facilities, eq(t.facilities.id, t.informalSubmissions.facilityId))
    .where(and(eq(t.facilities.orgId, orgId), sql`${t.informalSubmissions.status} in ('verified','paid')`, gte(t.informalSubmissions.createdAt, since), lt(t.informalSubmissions.createdAt, until)));

  const [lic] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.licenses.status} = 'active' and ${t.licenses.expiresAt} >= ${td})::int` })
    .from(t.licenses).where(and(eq(t.licenses.orgId, orgId), sql`${t.licenses.status} in ('active','expired')`));
  const [veh] = await db.select({
    total: sql<number>`(count(${t.vehicles.nemaPermitExpiry}) + count(${t.vehicles.inspectionExpiry}) + count(${t.vehicles.insuranceExpiry}))::int`,
    good: sql<number>`(count(*) filter (where ${t.vehicles.nemaPermitExpiry} >= ${td}) + count(*) filter (where ${t.vehicles.inspectionExpiry} >= ${td}) + count(*) filter (where ${t.vehicles.insuranceExpiry} >= ${td}))::int`,
  }).from(t.vehicles).where(and(eq(t.vehicles.orgId, orgId), eq(t.vehicles.status, 'active')));

  const dueTo = untilDate < td ? untilDate : td;
  const [ct] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.complianceTasks.status} = 'done' and ${t.complianceTasks.completedAt} < (${t.complianceTasks.dueDate}::date + 1))::int` })
    .from(t.complianceTasks).where(and(eq(t.complianceTasks.orgId, orgId), gte(t.complianceTasks.dueDate, sinceDate), lte(t.complianceTasks.dueDate, dueTo)));

  const [insp] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.inspections.result} = 'pass')::int` })
    .from(t.inspections).where(and(eq(t.inspections.targetOrgId, orgId), eq(t.inspections.status, 'completed'), gte(t.inspections.completedAt, since), lt(t.inspections.completedAt, until)));

  const cases = await db.select({ severity: t.enforcementCases.severity, status: t.enforcementCases.status, c: sql<number>`count(*)::int` }).from(t.enforcementCases)
    .where(and(eq(t.enforcementCases.targetOrgId, orgId), lt(t.enforcementCases.createdAt, until), sql`(${t.enforcementCases.status} <> 'resolved' or ${t.enforcementCases.createdAt} >= ${since.toISOString()})`)).groupBy(t.enforcementCases.severity, t.enforcementCases.status);
  const zero = () => ({ minor: 0, major: 0, critical: 0 });
  const open = zero(), closed = zero();
  for (const c of cases) { const k = (['minor', 'major', 'critical'].includes(c.severity) ? c.severity : 'minor') as 'minor'; (c.status === 'resolved' ? closed : open)[k] += c.c; }

  return {
    recovery: { good: n(rec.rcv) - n(rec.res), total: n(rec.rcv), n: rec.n },
    verification: { good: rec.ver, total: rec.n },
    segregation: { good: n(seg.kg) - n(seg.bad), total: n(seg.kg), n: seg.n },
    custody: { good: cus.good, total: cus.total },
    limits: { good: lim.good, total: lim.total },
    idling: { good: eng.on_s - idleBeyond, total: eng.on_s, n: Math.round(eng.on_s / 3600) },
    safety: { good: saf.good, total: saf.total },
    training: { good: trained.good, total: staff.total },
    informal_pay: { good: inf.good, total: inf.total },
    permits: { good: lic.good + veh.good, total: lic.total + veh.total },
    compliance_tasks: { good: ct.good, total: ct.total },
    inspections: { good: insp.good, total: insp.total },
    enforcement: { open, closed },
  };
}

/** Facility-level facts: only what happens at that site. Segregation, fleet, social and governance belong to the organisation. */
export async function facilityInputs(facilityId: string, days: number): Promise<RatingInputs> {
  const since = new Date(Date.now() - days * 864e5), B = t.processingBatches;
  const [rec] = await db.select({ n: sql<number>`count(*)::int`, rcv: sql<string>`coalesce(sum(${B.receivedKg}),0)`, res: sql<string>`coalesce(sum(${B.residueKg}),0)`, ver: sql<number>`count(*) filter (where ${B.status} = 'verified')::int` })
    .from(B).where(and(eq(B.facilityId, facilityId), sql`${B.status} in ${BATCHES_COUNTED}`, gte(B.processedAt, since)));
  const tol = VARIANCE_TOLERANCE_PCT / 100;
  const [cus] = await db.select({
    total: sql<number>`count(*)::int`,
    good: sql<number>`count(*) filter (where ${t.manifests.status} <> 'disputed' and ${t.manifests.receivedKg} is not null and ${t.manifests.declaredKg} > 0 and abs(${t.manifests.receivedKg} - ${t.manifests.declaredKg}) / ${t.manifests.declaredKg} <= ${tol})::int`,
  }).from(t.manifests).where(and(eq(t.manifests.destinationFacilityId, facilityId), sql`${t.manifests.status} in ('delivered','verified','disputed')`, gte(t.manifests.createdAt, since)));
  const [lim] = await db.select({ total: sql<number>`count(*)::int`, good: sql<number>`count(*) filter (where ${t.landfillReadings.value} <= ${t.landfillReadings.limitValue})::int` })
    .from(t.landfillReadings).where(and(eq(t.landfillReadings.facilityId, facilityId), sql`${t.landfillReadings.limitValue} is not null`, gte(t.landfillReadings.readAt, since)));
  return { recovery: { good: n(rec.rcv) - n(rec.res), total: n(rec.rcv), n: rec.n }, verification: { good: rec.ver, total: rec.n }, custody: { good: cus.good, total: cus.total }, limits: { good: lim.good, total: lim.total } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Scorecards
// ---------------------------------------------------------------------------------------------------------------------

const periodOf = (d?: number) => ((PERIODS as readonly number[]).includes(d ?? 0) ? (d as number) : DEFAULT_DAYS);

async function assertCanView(user: SessionUser, orgId: string) {
  ensure(user, 'ratings:read');
  if (user.orgId !== orgId && !RATING_VIEW_ALL.includes(user.role)) throw new UserError('You can only see the rating for your own organisation.');
}

export type Scorecard = { org: { id: string; name: string; type: string }; days: number; asOf: string; version: number; eco: EcoRating; esg: EsgScore };

export async function scorecard(user: SessionUser, orgId: string, days?: number): Promise<Scorecard | null> {
  await assertCanView(user, orgId);
  const [org] = await db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type }).from(t.organizations).where(eq(t.organizations.id, orgId));
  if (!org || !(RATED_ORG_TYPES as readonly string[]).includes(org.type)) return null;
  const d = periodOf(days);
  const [inputs, rv] = await Promise.all([orgInputs(orgId, d), currentRules()]);
  const card = { org, days: d, asOf: today(), version: rv.version, eco: ecoRating(inputs, rv.rules.eco), esg: esgScore(inputs, rv.rules) };
  if (d === TREND_DAYS) await storeSnapshot(orgId, today(), TREND_DAYS, 'recorded', rv.version, card.eco, card.esg);
  return card;
}

/** Everyone the viewer may compare, best eco rating first. Organisations without enough records are listed last, unrated. */
export async function league(user: SessionUser, days?: number) {
  ensure(user, 'ratings:read');
  if (!RATING_VIEW_ALL.includes(user.role)) return [];
  const d = periodOf(days);
  const rv = await currentRules();
  const orgs = await db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type }).from(t.organizations)
    .where(and(inArray(t.organizations.type, [...RATED_ORG_TYPES]), eq(t.organizations.status, 'active'))).orderBy(t.organizations.name);
  const rows = await Promise.all(orgs.map(async (o) => { const i = await orgInputs(o.id, d); return { ...o, eco: ecoRating(i, rv.rules.eco), esg: esgScore(i, rv.rules) }; }));
  return rows.sort((a, b) => (b.eco.score ?? -1) - (a.eco.score ?? -1) || a.name.localeCompare(b.name));
}

/** Eco rating for each site, from what happened at the site. Used on the Facilities page. */
export async function facilityRatings(user: SessionUser, facilityIds: string[], days = DEFAULT_DAYS): Promise<Record<string, EcoRating>> {
  ensure(user, 'ratings:read');
  const rv = await currentRules();
  const out: Record<string, EcoRating> = {};
  await Promise.all(facilityIds.map(async (id) => { out[id] = ecoRating(await facilityInputs(id, days), rv.rules.eco); }));
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------------------------------------------------

async function storeSnapshot(orgId: string, takenOn: string, days: number, source: 'recorded' | 'reconstructed', version: number, eco: EcoRating, esg: EsgScore) {
  const pillar = (k: 'E' | 'S' | 'G') => esg.pillars.find((p) => p.pillar === k)?.score ?? null;
  const v = { orgId, takenOn, days, source, methodVersion: version, ecoScore: eco.score, ecoCoverage: eco.coverage, esgScore: esg.score, esgCoverage: esg.coverage, eScore: pillar('E'), sScore: pillar('S'), gScore: pillar('G') };
  const ins = db.insert(t.ratingSnapshots).values(v);
  // A reading taken on the day replaces a rebuilt one, and today's reading is refreshed as records arrive. A rebuilt reading never replaces a recorded one.
  if (source === 'recorded') await ins.onConflictDoUpdate({ target: [t.ratingSnapshots.orgId, t.ratingSnapshots.takenOn, t.ratingSnapshots.days], set: { source, methodVersion: version, ecoScore: v.ecoScore, ecoCoverage: v.ecoCoverage, esgScore: v.esgScore, esgCoverage: v.esgCoverage, eScore: v.eScore, sScore: v.sScore, gScore: v.gScore } });
  else await ins.onConflictDoNothing();
}

/** Takes today's reading for every active collection and recycling organisation. Run it daily from cron (npm run db:snapshot-ratings). */
export async function snapshotAll(): Promise<number> {
  const orgs = await db.select({ id: t.organizations.id }).from(t.organizations).where(and(inArray(t.organizations.type, [...RATED_ORG_TYPES]), eq(t.organizations.status, 'active')));
  const rv = await currentRules();
  for (const o of orgs) { const i = await orgInputs(o.id, TREND_DAYS); await storeSnapshot(o.id, today(), TREND_DAYS, 'recorded', rv.version, ecoRating(i, rv.rules.eco), esgScore(i, rv.rules)); }
  return orgs.length;
}

/**
 * Rebuilds weekly readings for the past `weeks` from time-stamped records, with today's weights, so a new organisation has a trend line from day one.
 * Anything already recorded is left alone. Rebuilt rows are marked as such because licences, permits, staff numbers and enforcement case states are read as they stand now.
 */
export async function reconstruct(orgId: string, weeks: number): Promise<number> {
  const rv = await currentRules();
  let made = 0;
  for (let w = weeks; w >= 1; w--) {
    const asOf = new Date(Date.now() - w * 7 * 864e5);
    const i = await orgInputs(orgId, TREND_DAYS, asOf);
    await storeSnapshot(orgId, dayOf(asOf), TREND_DAYS, 'reconstructed', rv.version, ecoRating(i, rv.rules.eco), esgScore(i, rv.rules));
    made++;
  }
  return made;
}

export type TrendPoint = { date: string; eco: number | null; esg: number | null; ecoCoverage: number; esgCoverage: number; version: number; source: string };

/** The organisation's 90-day scores over the last year. The first time anyone asks, the past 12 weeks are rebuilt from the records. */
export async function trend(user: SessionUser, orgId: string): Promise<TrendPoint[]> {
  await assertCanView(user, orgId);
  const cols = { date: t.ratingSnapshots.takenOn, eco: t.ratingSnapshots.ecoScore, esg: t.ratingSnapshots.esgScore, ecoCoverage: t.ratingSnapshots.ecoCoverage, esgCoverage: t.ratingSnapshots.esgCoverage, version: t.ratingSnapshots.methodVersion, source: t.ratingSnapshots.source };
  const q = () => db.select(cols).from(t.ratingSnapshots).where(and(eq(t.ratingSnapshots.orgId, orgId), eq(t.ratingSnapshots.days, TREND_DAYS), gte(t.ratingSnapshots.takenOn, dayOf(new Date(Date.now() - 365 * 864e5))))).orderBy(asc(t.ratingSnapshots.takenOn));
  let rows = await q();
  const [org] = await db.select({ type: t.organizations.type }).from(t.organizations).where(eq(t.organizations.id, orgId));
  if (org && (RATED_ORG_TYPES as readonly string[]).includes(org.type) && rows.filter((r) => r.source === 'reconstructed').length === 0 && rows.length <= 1) { await reconstruct(orgId, 12); rows = await q(); }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Certificates
// ---------------------------------------------------------------------------------------------------------------------

export const issueInput = z.object({ kind: z.enum(['eco', 'esg']), days: z.number().int().refine((d) => (PERIODS as readonly number[]).includes(d), 'Choose a listed period.') });

/**
 * A certificate is a saved report: the figures are frozen, fingerprinted and published at /verify/<token>, so anyone holding
 * the PDF can check it against the live record and see if a single digit was changed. It names the method version it was issued under.
 */
export async function issueCertificate(user: SessionUser, raw: z.input<typeof issueInput>) {
  ensure(user, 'ratings:issue');
  const i = issueInput.parse(raw);
  if (!user.orgId) throw new UserError('Certificates are issued to an organisation account.');
  const card = await scorecard(user, user.orgId, i.days);
  if (!card) throw new UserError('Only collection and recycling organisations are rated.');
  const result = i.kind === 'eco' ? card.eco : card.esg;
  if (!result.rated) throw new UserError('There are not enough records in this period to give a rating yet. Keep recording pickups, manifests and batches.');
  if (!result.certifiable) throw new UserError(`Only ${Math.round(result.coverage * 100)}% of the method has records behind it. A certificate needs at least 75%, so a partial score is not presented as a full one.`);
  const summary = certificateSummary(i.kind, result, { days: card.days, asOf: card.asOf, version: card.version });
  const title = i.kind === 'eco' ? `Eco rating certificate, ${card.org.name}, ${card.asOf}` : `ESG score certificate, ${card.org.name}, ${card.asOf}`;
  const rep = { kind: i.kind === 'eco' ? 'eco_rating' : 'esg_score', title, params: { days: card.days, asOf: card.asOf, method: card.version }, summary };
  const [row] = await db.insert(t.savedReports).values({ orgId: user.orgId, ...rep, verifyToken: verifyToken(), contentHash: reportHash(rep), generatedBy: user.id }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'rating.certified', entity: 'report', entityId: row.id, detail: { kind: i.kind, score: result.score, grade: result.grade, days: card.days, method: card.version } });
  return row;
}

export async function recentCertificates(user: SessionUser) {
  ensure(user, 'ratings:read');
  if (!user.orgId) return [];
  return db.select({ id: t.savedReports.id, title: t.savedReports.title, kind: t.savedReports.kind, createdAt: t.savedReports.createdAt, verifyToken: t.savedReports.verifyToken })
    .from(t.savedReports).where(and(eq(t.savedReports.orgId, user.orgId), inArray(t.savedReports.kind, ['eco_rating', 'esg_score']))).orderBy(desc(t.savedReports.createdAt)).limit(10);
}
