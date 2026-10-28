import 'server-only';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import { notify } from './notify';
import { datedCode } from '@/domain/codes';
import { listReports } from './regulator/citizen';

export async function communityHome(user: SessionUser) {
  ensure(user, 'citizen:report');
  const [me] = await db.select({ points: t.users.points }).from(t.users).where(eq(t.users.id, user.id));
  const mine = await listReports(user, { mine: true });
  const [city] = await db.select({ total: sql<number>`count(*)::int`, resolved: sql<number>`count(*) filter (where ${t.citizenReports.status} = 'resolved')::int`, hours: sql<string>`coalesce(avg(extract(epoch from (${t.citizenReports.resolvedAt} - ${t.citizenReports.createdAt}))/3600) filter (where ${t.citizenReports.resolvedAt} is not null), 0)` }).from(t.citizenReports).where(sql`${t.citizenReports.createdAt} > now() - interval '90 days'`);
  return { points: me?.points ?? 0, mine, city: { total: city.total, resolved: city.resolved, avgHours: Number(city.hours) } };
}

export async function communityRewards(user: SessionUser) {
  ensure(user, 'citizen:report');
  const [me] = await db.select({ points: t.users.points }).from(t.users).where(eq(t.users.id, user.id));
  const catalog = await db.select().from(t.rewardCatalog).where(eq(t.rewardCatalog.active, true)).orderBy(t.rewardCatalog.pointsCost);
  const ledger = await db.select().from(t.pointsLedger).where(eq(t.pointsLedger.userId, user.id)).orderBy(desc(t.pointsLedger.createdAt)).limit(30);
  return { points: me?.points ?? 0, catalog, ledger };
}

/** Spends points on a reward. Fulfilment is done by the county team, who are notified with the redemption code. */
export async function redeemPoints(user: SessionUser, rewardId: string) {
  ensure(user, 'citizen:report');
  z.string().uuid().parse(rewardId);
  return db.transaction(async (tx) => {
    const [reward] = await tx.select().from(t.rewardCatalog).where(eq(t.rewardCatalog.id, rewardId));
    if (!reward || !reward.active) throw new UserError('That reward is not available.');
    const [u] = await tx.select({ points: t.users.points }).from(t.users).where(eq(t.users.id, user.id)).for('update');
    if (!u || u.points < reward.pointsCost) throw new UserError(`You need ${reward.pointsCost} points and have ${u?.points ?? 0}.`);
    const code = datedCode('RW', new Date());
    await tx.update(t.users).set({ points: u.points - reward.pointsCost }).where(eq(t.users.id, user.id));
    await tx.insert(t.pointsLedger).values({ userId: user.id, delta: -reward.pointsCost, reason: `Redeemed ${reward.name}`, refId: code });
    const [muni] = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'municipality')).limit(1);
    if (muni) await notify({ orgId: muni.id, title: `Reward to fulfil: ${reward.name}`, body: `${user.name} redeemed ${reward.pointsCost} points. Code ${code}.`, href: '/citizen-reports', kind: 'reward' }, tx);
    await audit({ orgId: user.orgId, userId: user.id, action: 'points.redeemed', entity: 'reward', entityId: reward.id, detail: { code, points: reward.pointsCost } }, tx);
    return { code, name: reward.name };
  });
}

export async function dropOffPoints() {
  const rows = await db.select({ f: t.facilities, org: t.organizations.name }).from(t.facilities).innerJoin(t.organizations, eq(t.organizations.id, t.facilities.orgId)).where(sql`${t.facilities.lat} is not null and ${t.facilities.type} <> 'landfill' and ${t.facilities.status} = 'operational'`).orderBy(t.facilities.name);
  return rows.map(({ f, org }) => ({ id: f.id, name: f.name, org, type: f.type, address: f.address, lat: f.lat!, lon: f.lon!, accepts: f.accepts }));
}
