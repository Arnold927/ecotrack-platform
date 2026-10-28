import 'server-only';
import { and, eq, gte, inArray, sql, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { distanceM } from '@/domain/regulation';

export const contractInput = z.object({
  contractorOrgId: z.string().uuid('Choose the contractor.'),
  zoneId: z.string().uuid().optional(),
  scope: z.string().min(5, 'Describe the scope of work.').max(500),
  startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a start date.'),
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick an end date.'),
  targetResponseHours: z.coerce.number().int().min(1).max(720).default(24),
  targetCoveragePct: z.coerce.number().int().min(1).max(100).default(95),
  annualFeeKes: z.coerce.number().min(0).default(0),
});

export async function createContract(user: SessionUser, raw: z.input<typeof contractInput>) {
  ensure(user, 'municipal:manage');
  const i = contractInput.parse(raw);
  if (!user.orgId) throw new UserError('Contracts belong to a municipality.');
  if (i.endsOn <= i.startsOn) throw new UserError('The end date must be after the start date.');
  const [c] = await db.select().from(t.organizations).where(eq(t.organizations.id, i.contractorOrgId));
  if (!c || !['operator', 'cbo'].includes(c.type)) throw new UserError('Contractors are waste operators or community groups.');
  const [row] = await db.insert(t.contracts).values({ municipalityOrgId: user.orgId, contractorOrgId: c.id, zoneId: i.zoneId ?? null, scope: i.scope, startsOn: i.startsOn, endsOn: i.endsOn, targetResponseHours: i.targetResponseHours, targetCoveragePct: i.targetCoveragePct, annualFeeKes: i.annualFeeKes, status: 'active' }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'contract.created', entity: 'contract', entityId: row.id, detail: { contractor: c.name, scope: i.scope } });
  await notify({ orgId: c.id, title: 'New service contract', body: i.scope, href: '/compliance', kind: 'contract' });
  return row;
}

const hours = (a: Date | null, b: Date | null) => (a && b ? (a.getTime() - b.getTime()) / 36e5 : null);

/** Contractor performance against the targets written into the contract, from real report and route data. */
export async function contractPerformance(user: SessionUser) {
  ensure(user, 'municipal:manage');
  const rows = await db.select({ c: t.contracts, org: t.organizations.name, zone: t.zones.name }).from(t.contracts)
    .innerJoin(t.organizations, eq(t.organizations.id, t.contracts.contractorOrgId)).leftJoin(t.zones, eq(t.zones.id, t.contracts.zoneId))
    .where(user.role === 'platform_admin' ? sql`true` : eq(t.contracts.municipalityOrgId, user.orgId ?? '00000000-0000-0000-0000-000000000000')).orderBy(desc(t.contracts.startsOn));
  const since = new Date(Date.now() - 90 * 864e5);
  const out = [];
  for (const r of rows) {
    const reports = await db.select().from(t.citizenReports).where(and(eq(t.citizenReports.assignedOrgId, r.c.contractorOrgId), gte(t.citizenReports.createdAt, since)));
    const responded = reports.map((x) => hours(x.firstResponseAt, x.createdAt)).filter((h): h is number => h != null);
    const avgResponse = responded.length ? responded.reduce((a, b) => a + b, 0) / responded.length : null;
    const withinTarget = responded.length ? responded.filter((h) => h <= r.c.targetResponseHours).length / responded.length : null;
    const [stops] = await db.select({ done: sql<number>`count(*) filter (where ${t.routeStops.status} = 'done')::int`, total: sql<number>`count(*)::int` }).from(t.routeStops)
      .innerJoin(t.routes, eq(t.routes.id, t.routeStops.routeId)).where(and(eq(t.routes.orgId, r.c.contractorOrgId), gte(t.routes.plannedFor, since.toISOString().slice(0, 10))));
    const coverage = stops.total ? stops.done / stops.total : null;
    out.push({ ...r, reports: reports.length, open: reports.filter((x) => !['resolved', 'rejected'].includes(x.status)).length, avgResponse, withinTarget, coverage,
      breached: (avgResponse != null && avgResponse > r.c.targetResponseHours) || (coverage != null && coverage * 100 < r.c.targetCoveragePct) });
  }
  return out;
}

/** Waste per head, recovery share and open problems for each zone, so a city can see where its resources are needed. */
export async function zoneAnalysis(user: SessionUser) {
  ensure(user, 'municipal:manage');
  const zones = await db.select().from(t.zones).orderBy(t.zones.name);
  if (!zones.length) return [];
  const since = new Date(Date.now() - 30 * 864e5);
  const cols = await db.select({ lat: t.collections.lat, lon: t.collections.lon, kg: t.collections.weightKg, stream: t.collections.stream }).from(t.collections).where(and(gte(t.collections.collectedAt, since), sql`${t.collections.lat} is not null`));
  const reports = await db.select({ zoneId: t.citizenReports.zoneId, status: t.citizenReports.status }).from(t.citizenReports);
  const bins = await db.select({ lat: t.bins.lat, lon: t.bins.lon, fill: t.bins.fillPct }).from(t.bins);
  return zones.map((z) => {
    const near = (p: { lat: number | null; lon: number | null }) => p.lat != null && p.lon != null && z.lat != null && z.lon != null && distanceM({ lat: p.lat, lon: p.lon }, { lat: z.lat, lon: z.lon }) <= Math.max(z.radiusM, 1500);
    const c = cols.filter(near); const kg = c.reduce((a, b) => a + b.kg, 0); const rec = c.filter((x) => x.stream !== 'general').reduce((a, b) => a + b.kg, 0);
    const b = bins.filter(near);
    return { ...z, kg, kgPerCapita: z.population ? kg / z.population : null, recoveryShare: kg ? rec / kg : null,
      openReports: reports.filter((r) => r.zoneId === z.id && !['resolved', 'rejected'].includes(r.status)).length, fullBins: b.filter((x) => x.fill >= 80).length, bins: b.length };
  });
}

export async function controlRoom(user: SessionUser) {
  ensure(user, 'municipal:manage');
  const all = await db.select({ r: t.citizenReports, zone: t.zones.name }).from(t.citizenReports).leftJoin(t.zones, eq(t.zones.id, t.citizenReports.zoneId));
  const open = all.filter((x) => !['resolved', 'rejected'].includes(x.r.status));
  const slaHours = 48;
  const now = Date.now();
  const unacknowledged = open.filter((x) => x.r.status === 'new' && now - x.r.createdAt.getTime() > 24 * 36e5);
  const resolved = all.filter((x) => x.r.status === 'resolved' && x.r.resolvedAt);
  const avgResolveH = resolved.length ? resolved.reduce((a, x) => a + (x.r.resolvedAt!.getTime() - x.r.createdAt.getTime()) / 36e5, 0) / resolved.length : null;
  const ratings = all.map((x) => x.r.feedbackRating).filter((n): n is number => n != null);
  const byType = new Map<string, number>(); for (const x of open) byType.set(x.r.type, (byType.get(x.r.type) ?? 0) + 1);
  return { all, open, unacknowledged, avgResolveH, rating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null, ratingCount: ratings.length, byType: [...byType.entries()].sort((a, b) => b[1] - a[1]), slaHours,
    overdue: open.filter((x) => now - x.r.createdAt.getTime() > slaHours * 36e5) };
}
export { inArray };
