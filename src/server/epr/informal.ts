import 'server-only';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { INFORMAL_RATES, POINTS_PER_KG } from '@/domain/epr';

const phoneRe = /^(?:\+?254|0)([17]\d{8})$/;
export const normalisePhone = (p: string) => { const m = phoneRe.exec(p.replace(/[\s-]/g, '')); return m ? `+254${m[1]}` : null; };
const isAll = (u: SessionUser) => ['nema_officer', 'platform_admin'].includes(u.role);

export const collectorInput = z.object({
  name: z.string().min(2, 'Enter the collector’s name.').max(100),
  phone: z.string().refine((v) => normalisePhone(v) != null, 'Use a Kenyan mobile number, such as 0712 345 678.'),
  type: z.enum(['waste_picker', 'aggregator', 'youth_group', 'household']),
  location: z.string().max(120).optional(),
});

export async function registerCollector(user: SessionUser, raw: z.input<typeof collectorInput>) {
  ensure(user, 'informal:manage');
  if (!user.orgId) throw new UserError('Collectors are registered under an organisation.');
  const i = collectorInput.parse(raw);
  const phone = normalisePhone(i.phone)!;
  const [dup] = await db.select({ id: t.informalCollectors.id }).from(t.informalCollectors).where(eq(t.informalCollectors.phone, phone));
  if (dup) throw new UserError('Someone with this phone number is already registered.');
  const [c] = await db.insert(t.informalCollectors).values({ cboId: user.orgId, name: i.name, phone, type: i.type, location: i.location ?? null, status: 'active', registeredBy: user.id }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'informal.registered', entity: 'informal_collector', entityId: c.id, detail: { type: i.type } });
  return c;
}

export const submissionInput = z.object({
  collectorId: z.string().uuid('Choose a collector.'),
  facilityId: z.string().uuid('Choose where it was delivered.'),
  material: z.enum(Object.keys(INFORMAL_RATES) as [string, ...string[]], { message: 'Choose a material.' }),
  weightKg: z.coerce.number().positive('Enter the weight in kilograms.').max(2000, 'That is more than one submission can carry. Split it up or check the figure.'),
});

export async function recordSubmission(user: SessionUser, raw: z.input<typeof submissionInput>) {
  ensure(user, 'informal:manage');
  const i = submissionInput.parse(raw);
  const [c] = await db.select().from(t.informalCollectors).where(eq(t.informalCollectors.id, i.collectorId));
  if (!c || (!isAll(user) && c.cboId !== user.orgId && user.orgType !== 'recycler')) throw new UserError('Collector not found.');
  if (c.status !== 'active') throw new UserError('This collector is suspended.');
  const [f] = await db.select().from(t.facilities).where(eq(t.facilities.id, i.facilityId));
  if (!f || f.type === 'landfill') throw new UserError('Choose a recovery facility.');
  const recent = await db.select().from(t.informalSubmissions).where(and(eq(t.informalSubmissions.collectorId, c.id), eq(t.informalSubmissions.material, i.material), eq(t.informalSubmissions.weightKg, i.weightKg), sql`${t.informalSubmissions.createdAt} > now() - interval '10 minutes'`));
  if (recent.length) throw new UserError('The same weight was just recorded for this collector. Check for a duplicate.');
  const [s] = await db.insert(t.informalSubmissions).values({ collectorId: c.id, facilityId: f.id, material: i.material, weightKg: i.weightKg, status: 'pending', pointsAwarded: 0, payoutKes: 0 }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'informal.submitted', entity: 'informal_submission', entityId: s.id, detail: { material: i.material, weightKg: i.weightKg, facility: f.name } });
  await notify({ orgId: f.orgId, title: `Delivery from ${c.name} waiting for weighing check`, body: `${i.weightKg} kg ${i.material}`, href: '/informal', kind: 'informal' });
  return s;
}

/** Only the facility that received the material can confirm it. Confirming sets the payout and the points. */
export async function verifySubmission(user: SessionUser, submissionId: string, decision: 'verify' | 'reject') {
  ensure(user, 'informal:manage');
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(t.informalSubmissions).where(eq(t.informalSubmissions.id, submissionId)).for('update');
    if (!s) throw new UserError('Submission not found.');
    if (s.status !== 'pending') throw new UserError('This delivery has already been checked.');
    const [f] = await tx.select().from(t.facilities).where(eq(t.facilities.id, s.facilityId!));
    if (!isAll(user) && f.orgId !== user.orgId) throw new UserError('Only the receiving facility can confirm this delivery.');
    if (decision === 'reject') { await tx.update(t.informalSubmissions).set({ status: 'rejected', verifiedBy: user.id }).where(eq(t.informalSubmissions.id, s.id)); await audit({ orgId: user.orgId, userId: user.id, action: 'informal.rejected', entity: 'informal_submission', entityId: s.id, detail: {} }, tx); return { payoutKes: 0, points: 0 }; }
    const rate = INFORMAL_RATES[s.material] ?? 0;
    const payout = Math.round(s.weightKg * rate * 100) / 100, points = Math.floor(s.weightKg * POINTS_PER_KG);
    await tx.update(t.informalSubmissions).set({ status: 'verified', payoutKes: payout, pointsAwarded: points, verifiedBy: user.id }).where(eq(t.informalSubmissions.id, s.id));
    await tx.update(t.informalCollectors).set({ points: sql`${t.informalCollectors.points} + ${points}` }).where(eq(t.informalCollectors.id, s.collectorId));
    await audit({ orgId: user.orgId, userId: user.id, action: 'informal.verified', entity: 'informal_submission', entityId: s.id, detail: { weightKg: s.weightKg, payoutKes: payout, points } }, tx);
    return { payoutKes: payout, points };
  });
}

export async function markPaid(user: SessionUser, submissionIds: string[], reference?: string) {
  ensure(user, 'informal:manage');
  if (!submissionIds.length) throw new UserError('Choose at least one delivery to pay.');
  return db.transaction(async (tx) => {
    let total = 0;
    for (const id of submissionIds) {
      const [s] = await tx.select().from(t.informalSubmissions).where(eq(t.informalSubmissions.id, id)).for('update');
      if (!s || s.status !== 'verified') throw new UserError('Only verified deliveries can be paid.');
      const [f] = s.facilityId ? await tx.select().from(t.facilities).where(eq(t.facilities.id, s.facilityId)) : [];
      const [c] = await tx.select().from(t.informalCollectors).where(eq(t.informalCollectors.id, s.collectorId));
      if (!isAll(user) && f?.orgId !== user.orgId && c.cboId !== user.orgId) throw new UserError('You cannot pay this delivery.');
      await tx.update(t.informalSubmissions).set({ status: 'paid' }).where(eq(t.informalSubmissions.id, id));
      total += s.payoutKes;
    }
    await audit({ orgId: user.orgId, userId: user.id, action: 'informal.paid', entity: 'informal_submission', entityId: submissionIds[0], detail: { count: submissionIds.length, totalKes: total, reference: reference ?? null } }, tx);
    return { total };
  });
}

export async function redeemReward(user: SessionUser, collectorId: string, rewardId: string) {
  ensure(user, 'informal:manage');
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.informalCollectors).where(eq(t.informalCollectors.id, collectorId)).for('update');
    const [r] = await tx.select().from(t.rewardCatalog).where(eq(t.rewardCatalog.id, rewardId));
    if (!c || !r || !r.active) throw new UserError('Reward not available.');
    if (!isAll(user) && c.cboId !== user.orgId) throw new UserError('Collector not found.');
    if (c.points < r.pointsCost) throw new UserError(`${c.name} has ${c.points} points. This reward costs ${r.pointsCost}.`);
    await tx.update(t.informalCollectors).set({ points: c.points - r.pointsCost }).where(eq(t.informalCollectors.id, c.id));
    const [row] = await tx.insert(t.rewardRedemptions).values({ collectorId: c.id, rewardId: r.id, status: 'requested' }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'informal.reward_requested', entity: 'reward_redemption', entityId: row.id, detail: { reward: r.name, points: r.pointsCost } }, tx);
    return row;
  });
}

export async function fulfilReward(user: SessionUser, redemptionId: string, reference?: string) {
  ensure(user, 'informal:manage');
  const [r] = await db.select().from(t.rewardRedemptions).where(eq(t.rewardRedemptions.id, redemptionId));
  if (!r || r.status !== 'requested') throw new UserError('Request not found.');
  await db.update(t.rewardRedemptions).set({ status: 'fulfilled', mpesaRef: reference ?? null }).where(eq(t.rewardRedemptions.id, r.id));
  await audit({ orgId: user.orgId, userId: user.id, action: 'informal.reward_fulfilled', entity: 'reward_redemption', entityId: r.id, detail: { reference: reference ?? null } });
}

export async function informalOverview(user: SessionUser) {
  ensure(user, 'informal:manage');
  const own = isAll(user) ? sql`true` : user.orgType === 'recycler' ? sql`(${t.informalCollectors.cboId} = ${user.orgId} or ${t.informalSubmissions.facilityId} in (select id from facilities where org_id = ${user.orgId}))` : sql`${t.informalCollectors.cboId} = ${user.orgId}`;
  const collectors = await db.select({ c: t.informalCollectors, org: t.organizations.name }).from(t.informalCollectors).leftJoin(t.organizations, eq(t.organizations.id, t.informalCollectors.cboId))
    .where(isAll(user) ? sql`true` : sql`${t.informalCollectors.cboId} = ${user.orgId} or ${t.informalCollectors.id} in (select collector_id from informal_submissions where facility_id in (select id from facilities where org_id = ${user.orgId}))`).orderBy(desc(t.informalCollectors.createdAt));
  const submissions = await db.select({ s: t.informalSubmissions, collector: t.informalCollectors.name, facility: t.facilities.name, facilityOrg: t.facilities.orgId }).from(t.informalSubmissions)
    .innerJoin(t.informalCollectors, eq(t.informalCollectors.id, t.informalSubmissions.collectorId)).leftJoin(t.facilities, eq(t.facilities.id, t.informalSubmissions.facilityId)).where(own).orderBy(desc(t.informalSubmissions.createdAt)).limit(300);
  const rewards = await db.select().from(t.rewardCatalog).where(eq(t.rewardCatalog.active, true)).orderBy(t.rewardCatalog.pointsCost);
  const redemptions = await db.select({ r: t.rewardRedemptions, collector: t.informalCollectors.name, reward: t.rewardCatalog.name, cost: t.rewardCatalog.pointsCost, kes: t.rewardCatalog.kesValue }).from(t.rewardRedemptions)
    .innerJoin(t.informalCollectors, eq(t.informalCollectors.id, t.rewardRedemptions.collectorId)).innerJoin(t.rewardCatalog, eq(t.rewardCatalog.id, t.rewardRedemptions.rewardId))
    .where(isAll(user) ? sql`true` : sql`${t.informalCollectors.cboId} = ${user.orgId}`).orderBy(desc(t.rewardRedemptions.createdAt)).limit(50);
  const facilities = await db.select({ id: t.facilities.id, name: t.facilities.name, orgId: t.facilities.orgId }).from(t.facilities).where(sql`${t.facilities.type} <> 'landfill'`);
  return { collectors, submissions, rewards, redemptions, facilities };
}
