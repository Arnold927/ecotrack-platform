import 'server-only';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { isGlobalReader } from '../auth/session';

export const READING_PRESETS: Record<string, { parameter: string; unit: string; limit: number }[]> = {
  leachate: [{ parameter: 'COD', unit: 'mg/L', limit: 250 }, { parameter: 'Ammonia', unit: 'mg/L', limit: 20 }, { parameter: 'Level in pond', unit: '%', limit: 80 }],
  groundwater: [{ parameter: 'Nitrate', unit: 'mg/L', limit: 45 }, { parameter: 'Chloride', unit: 'mg/L', limit: 250 }, { parameter: 'Conductivity', unit: 'µS/cm', limit: 1500 }],
  gas: [{ parameter: 'Methane', unit: '% LEL', limit: 25 }, { parameter: 'Hydrogen sulphide', unit: 'ppm', limit: 10 }],
  air: [{ parameter: 'PM10', unit: 'µg/m³', limit: 150 }, { parameter: 'PM2.5', unit: 'µg/m³', limit: 75 }],
};

async function ownedLandfill(user: SessionUser, facilityId: string) {
  const [f] = await db.select().from(t.facilities).where(eq(t.facilities.id, facilityId));
  if (!f || f.type !== 'landfill') throw new UserError('Disposal site not found.');
  if (!isGlobalReader(user) && f.orgId !== user.orgId) throw new UserError('Disposal site not found.');
  return f;
}

export const readingInput = z.object({
  facilityId: z.string().uuid(),
  kind: z.enum(['leachate', 'groundwater', 'gas', 'air']),
  parameter: z.string().min(1, 'Name the parameter.').max(60),
  value: z.coerce.number({ message: 'Enter a number.' }),
  unit: z.string().min(1).max(20),
  limitValue: z.coerce.number().optional(),
});

export async function recordReading(user: SessionUser, raw: z.input<typeof readingInput>) {
  ensure(user, 'landfill:write');
  const i = readingInput.parse(raw);
  const f = await ownedLandfill(user, i.facilityId);
  return db.transaction(async (tx) => {
    const [r] = await tx.insert(t.landfillReadings).values({ facilityId: f.id, kind: i.kind, parameter: i.parameter, value: i.value, unit: i.unit, limitValue: i.limitValue ?? null, readAt: new Date(), recordedBy: user.id }).returning();
    const breach = i.limitValue != null && i.value > i.limitValue;
    await audit({ orgId: f.orgId, userId: user.id, action: breach ? 'landfill.limit_exceeded' : 'landfill.reading', entity: 'landfill_reading', entityId: r.id, detail: { facility: f.name, parameter: i.parameter, value: i.value, unit: i.unit, limit: i.limitValue ?? null } }, tx);
    if (breach) {
      const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
      for (const g of regs) await notify({ orgId: g.id, title: `${f.name}: ${i.parameter} over the limit`, body: `${i.value} ${i.unit} against a limit of ${i.limitValue}.`, href: '/landfill', kind: 'landfill' }, tx);
    }
    return { breach };
  });
}

export const logInput = z.object({ facilityId: z.string().uuid(), kind: z.enum(['incident', 'cover', 'compaction', 'waste_pickers', 'maintenance']), note: z.string().min(3, 'Write a short note.').max(1000) });
export async function addLog(user: SessionUser, raw: z.input<typeof logInput>) {
  ensure(user, 'landfill:write');
  const i = logInput.parse(raw);
  const f = await ownedLandfill(user, i.facilityId);
  await db.insert(t.landfillLogs).values({ facilityId: f.id, kind: i.kind, note: i.note, loggedAt: new Date(), loggedBy: user.id });
  await audit({ orgId: f.orgId, userId: user.id, action: 'landfill.log', entity: 'facility', entityId: f.id, detail: { kind: i.kind } });
}

export async function landfillOverview(user: SessionUser) {
  ensure(user, 'landfill:read');
  const sites = await db.select({ f: t.facilities, org: t.organizations.name }).from(t.facilities).innerJoin(t.organizations, eq(t.organizations.id, t.facilities.orgId))
    .where(and(eq(t.facilities.type, 'landfill'), isGlobalReader(user) ? undefined : eq(t.facilities.orgId, user.orgId ?? '00000000-0000-0000-0000-000000000000')));
  if (!sites.length) return [];
  const ids = sites.map((s) => s.f.id);
  const since = new Date(Date.now() - 30 * 864e5);
  const intake = await db.select({ id: t.manifests.destinationFacilityId, kg: sql<string>`coalesce(sum(${t.manifests.receivedKg}),0)`, n: sql<number>`count(*)::int` }).from(t.manifests)
    .where(and(inArray(t.manifests.destinationFacilityId, ids), inArray(t.manifests.status, ['delivered', 'verified']), gte(t.manifests.deliveredAt, since))).groupBy(t.manifests.destinationFacilityId);
  const readings = await db.select().from(t.landfillReadings).where(inArray(t.landfillReadings.facilityId, ids)).orderBy(desc(t.landfillReadings.readAt)).limit(400);
  const logs = await db.select({ l: t.landfillLogs, by: t.users.name }).from(t.landfillLogs).leftJoin(t.users, eq(t.users.id, t.landfillLogs.loggedBy)).where(inArray(t.landfillLogs.facilityId, ids)).orderBy(desc(t.landfillLogs.loggedAt)).limit(60);
  return sites.map((s) => {
    const inKg = Number(intake.find((x) => x.id === s.f.id)?.kg ?? 0);
    const tonnesPerDay = inKg / 1000 / 30;
    const total = s.f.totalCapacityTonnes ?? 0, used = s.f.usedCapacityTonnes ?? 0;
    const remaining = Math.max(0, total - used);
    const rs = readings.filter((r) => r.facilityId === s.f.id);
    const latest = new Map<string, typeof rs[number]>();
    for (const r of rs) { const k = `${r.kind}:${r.parameter}`; if (!latest.has(k)) latest.set(k, r); }
    return {
      ...s, total, used, remaining, usedPct: total ? used / total : 0, tonnesPerDay, trackedLoads: intake.find((x) => x.id === s.f.id)?.n ?? 0,
      daysLeft: tonnesPerDay > 0 ? Math.round(remaining / tonnesPerDay) : null,
      latest: [...latest.values()].map((r) => ({ ...r, breach: r.limitValue != null && r.value > r.limitValue })),
      history: rs, logs: logs.filter((l) => l.l.facilityId === s.f.id),
    };
  });
}
