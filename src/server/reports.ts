import 'server-only';
import { fmtDate } from '@/lib/utils';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import { can, type Role } from './rbac';
import { all, chainScope, ownOrg } from './scope';
import { reportHash } from './verify';
import { verifyToken } from '@/domain/codes';
import { r2 } from '@/domain/finance';
import { ENV_REPORTS, isEnvReportKind, reportCharts, type EnvReportKind } from './env/reports';
import { assertOrgAccess } from './env/access';

type Summary = Record<string, number | string>;
export const REPORT_KINDS = {
  chain: { title: 'Waste chain summary', blurb: 'What was collected, moved, weighed and verified in the period.', roles: ['administrator', 'waste_recycler', 'municipality', 'nema_officer', 'funder', 'platform_admin'] as Role[] },
  finance: { title: 'Financial summary', blurb: 'Revenue, costs, invoices raised and money received in the period.', roles: ['administrator', 'accountant', 'platform_admin'] as Role[] },
  impact: { title: 'Verified impact', blurb: 'Material recovered, diversion from disposal and emissions avoided, counting only independently verified batches.', roles: ['funder', 'nema_officer', 'municipality', 'producer', 'platform_admin'] as Role[] },
  informal: { title: 'Informal sector payments', blurb: 'Collectors registered and paid through your organisation in the period.', roles: ['ngo_partner', 'platform_admin'] as Role[] },
  environment: { title: ENV_REPORTS.environment.title, blurb: ENV_REPORTS.environment.blurb, roles: ['administrator', 'env_manager', 'consultant', 'platform_admin'] as Role[] },
  footprint: { title: ENV_REPORTS.footprint.title, blurb: ENV_REPORTS.footprint.blurb, roles: ['administrator', 'env_manager', 'consultant', 'platform_admin'] as Role[] },
  biodiversity: { title: ENV_REPORTS.biodiversity.title, blurb: ENV_REPORTS.biodiversity.blurb, roles: ['administrator', 'env_manager', 'consultant', 'platform_admin'] as Role[] },
  ems_review: { title: ENV_REPORTS.ems_review.title, blurb: ENV_REPORTS.ems_review.blurb, roles: ['administrator', 'env_manager', 'consultant', 'platform_admin'] as Role[] },
} as const;
export type ReportKind = keyof typeof REPORT_KINDS;
export const kindsFor = (role: Role) => (Object.keys(REPORT_KINDS) as ReportKind[]).filter((k) => REPORT_KINDS[k].roles.includes(role));

export const reportInput = z.object({
  kind: z.enum(['chain', 'finance', 'impact', 'informal', 'environment', 'footprint', 'biodiversity', 'ems_review']),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the first day.'),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the last day.'),
});

const startOf = (d: string) => new Date(`${d}T00:00:00+03:00`);
const endOf = (d: string) => new Date(new Date(`${d}T00:00:00+03:00`).getTime() + 864e5);
const n = (v: unknown) => Number(v ?? 0);

async function chainSummary(u: SessionUser, from: Date, to: Date): Promise<Summary> {
  const c = and(gte(t.collections.collectedAt, from), lt(t.collections.collectedAt, to), chainScope(u, t.collections.orgId));
  const byStream = await db.select({ stream: t.collections.stream, kg: sql<string>`sum(${t.collections.weightKg})`, n: sql<number>`count(*)::int` }).from(t.collections).where(c).groupBy(t.collections.stream);
  const total = byStream.reduce((a, s) => a + n(s.kg), 0), pickups = byStream.reduce((a, s) => a + s.n, 0);
  const label: Record<string, string> = { general: 'General waste', recyclable: 'Recyclables', organic: 'Organic waste', ewaste: 'E-waste' };
  const out: Summary = { 'Pickups recorded': pickups, 'Total collected (kg)': r2(total) };
  for (const s of byStream) out[`${label[s.stream] ?? s.stream} (kg)`] = r2(n(s.kg));
  const m = and(gte(t.manifests.createdAt, from), lt(t.manifests.createdAt, to), chainScope(u, t.manifests.orgId));
  const [mf] = await db.select({ n: sql<number>`count(*)::int`, declared: sql<string>`coalesce(sum(${t.manifests.declaredKg}),0)`, received: sql<string>`coalesce(sum(${t.manifests.receivedKg}),0)`, disputed: sql<number>`count(*) filter (where ${t.manifests.status} = 'disputed')::int` }).from(t.manifests).where(m);
  out['Manifests issued'] = mf.n; out['Weight declared on manifests (kg)'] = r2(n(mf.declared)); out['Weight confirmed at weighbridge (kg)'] = r2(n(mf.received)); out['Manifests in dispute'] = mf.disputed;
  const b = and(eq(t.processingBatches.status, 'verified'), gte(t.processingBatches.verifiedAt, from), lt(t.processingBatches.verifiedAt, to), ['funder', 'nema_officer', 'platform_admin', 'municipality'].includes(u.role) ? undefined : chainScope(u, t.processingBatches.orgId, t.manifests.orgId));
  const [pb] = await db.select({ n: sql<number>`count(*)::int`, rec: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}),0)`, out: sql<string>`coalesce(sum(${t.processingBatches.outputKg}),0)`, res: sql<string>`coalesce(sum(${t.processingBatches.residueKg}),0)`, co2: sql<string>`coalesce(sum(${t.processingBatches.co2eAvoidedKg}),0)` }).from(t.processingBatches).leftJoin(t.manifests, eq(t.manifests.id, t.processingBatches.manifestId)).where(b);
  out['Batches verified'] = pb.n; out['Material taken into processing (kg)'] = r2(n(pb.rec)); out['Material recovered (kg)'] = r2(n(pb.out)); out['Residue to disposal (kg)'] = r2(n(pb.res));
  out['Diversion rate (%)'] = n(pb.rec) ? r2(((n(pb.rec) - n(pb.res)) / n(pb.rec)) * 100) : 0; out['Emissions avoided (kg CO2e)'] = r2(n(pb.co2));
  return out;
}

async function financeSummary(u: SessionUser, from: Date, to: Date, fromD: string, toD: string): Promise<Summary> {
  if (!u.orgId) throw new UserError('Financial reports belong to an organisation account.');
  const [led] = await db.execute<{ income: number; expense: number }>(sql`
    select coalesce(sum(case when a.type='income' then l.credit - l.debit else 0 end),0)::float as income,
           coalesce(sum(case when a.type='expense' then l.debit - l.credit else 0 end),0)::float as expense
    from journal_lines l join journal_entries e on e.id=l.entry_id join accounts a on a.id=l.account_id
    where e.org_id=${u.orgId} and e.entry_date >= ${fromD} and e.entry_date <= ${toD}`).then((r) => r.rows);
  const [inv] = await db.select({ n: sql<number>`count(*)::int`, sub: sql<string>`coalesce(sum(${t.invoices.subtotal}),0)`, tax: sql<string>`coalesce(sum(${t.invoices.tax}),0)`, total: sql<string>`coalesce(sum(${t.invoices.total}),0)` }).from(t.invoices).where(and(eq(t.invoices.orgId, u.orgId), gte(t.invoices.issueDate, fromD), sql`${t.invoices.issueDate} <= ${toD}`, sql`${t.invoices.status} not in ('void','draft','discarded')`));
  const [pay] = await db.select({ n: sql<number>`count(*)::int`, amt: sql<string>`coalesce(sum(${t.payments.amount}),0)` }).from(t.payments).where(and(eq(t.payments.orgId, u.orgId), eq(t.payments.status, 'succeeded'), gte(t.payments.completedAt, from), lt(t.payments.completedAt, to)));
  const [open] = await db.select({ amt: sql<string>`coalesce(sum(${t.invoices.total} - ${t.invoices.amountPaid}),0)` }).from(t.invoices).where(and(eq(t.invoices.orgId, u.orgId), sql`${t.invoices.status} in ('sent','partially_paid')`));
  const income = r2(led.income), expense = r2(led.expense);
  return { 'Revenue recognised (KES)': income, 'Operating costs (KES)': expense, 'Profit for the period (KES)': r2(income - expense), 'Invoices issued': inv.n, 'Invoiced before VAT (KES)': r2(n(inv.sub)), 'VAT charged (KES)': r2(n(inv.tax)), 'Invoiced including VAT (KES)': r2(n(inv.total)), 'Payments received': pay.n, 'Money received (KES)': r2(n(pay.amt)), 'Still owed by clients today (KES)': r2(n(open.amt)) };
}

async function impactSummary(u: SessionUser, from: Date, to: Date): Promise<Summary> {
  const b = and(eq(t.processingBatches.status, 'verified'), gte(t.processingBatches.verifiedAt, from), lt(t.processingBatches.verifiedAt, to));
  const [pb] = await db.select({ n: sql<number>`count(*)::int`, rec: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}),0)`, out: sql<string>`coalesce(sum(${t.processingBatches.outputKg}),0)`, res: sql<string>`coalesce(sum(${t.processingBatches.residueKg}),0)`, co2: sql<string>`coalesce(sum(${t.processingBatches.co2eAvoidedKg}),0)` }).from(t.processingBatches).where(b);
  const [cr] = await db.select({ n: sql<number>`count(*)::int`, tn: sql<string>`coalesce(sum(${t.recoveryCredits.tonnes}),0)` }).from(t.recoveryCredits).where(and(gte(t.recoveryCredits.createdAt, from), lt(t.recoveryCredits.createdAt, to)));
  const [inf] = await db.select({ kg: sql<string>`coalesce(sum(${t.informalSubmissions.weightKg}),0)`, kes: sql<string>`coalesce(sum(${t.informalSubmissions.payoutKes}),0)` }).from(t.informalSubmissions).where(and(sql`${t.informalSubmissions.status} in ('verified','paid')`, gte(t.informalSubmissions.createdAt, from), lt(t.informalSubmissions.createdAt, to)));
  return { 'Batches verified': pb.n, 'Material taken in (kg)': r2(n(pb.rec)), 'Material recovered (kg)': r2(n(pb.out)), 'Residue to disposal (kg)': r2(n(pb.res)), 'Diversion rate (%)': n(pb.rec) ? r2(((n(pb.rec) - n(pb.res)) / n(pb.rec)) * 100) : 0, 'Emissions avoided (kg CO2e)': r2(n(pb.co2)), 'Recovery credits issued': cr.n, 'Credit weight issued (t)': r2(n(cr.tn)), 'Informal collectors paid (KES)': r2(n(inf.kes)), 'Informal material verified (kg)': r2(n(inf.kg)) };
}

async function informalSummary(u: SessionUser, from: Date, to: Date): Promise<Summary> {
  const cbo = u.role === 'platform_admin' ? undefined : eq(t.informalCollectors.cboId, u.orgId ?? '00000000-0000-0000-0000-000000000000');
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(t.informalCollectors).where(cbo);
  const [s] = await db.select({ n: sql<number>`count(*)::int`, kg: sql<string>`coalesce(sum(${t.informalSubmissions.weightKg}),0)`, kes: sql<string>`coalesce(sum(${t.informalSubmissions.payoutKes}),0)`, pts: sql<string>`coalesce(sum(${t.informalSubmissions.pointsAwarded}),0)`, who: sql<number>`count(distinct ${t.informalSubmissions.collectorId})::int` })
    .from(t.informalSubmissions).innerJoin(t.informalCollectors, eq(t.informalCollectors.id, t.informalSubmissions.collectorId)).where(all(sql`${t.informalSubmissions.status} in ('verified','paid')`, gte(t.informalSubmissions.createdAt, from), lt(t.informalSubmissions.createdAt, to), cbo));
  return { 'Collectors registered': c.n, 'Collectors active in the period': s.who, 'Deliveries verified': s.n, 'Material delivered (kg)': r2(n(s.kg)), 'Paid to collectors (KES)': r2(n(s.kes)), 'Points awarded': n(s.pts) };
}

/**
 * Environmental reports belong to the organisation being reported on, which for a consultant is the client they are working for.
 * `forOrgId` is that organisation; it is checked, so a forged value cannot reach another tenant.
 */
export async function saveEnvReport(a: { orgId: string; userId: string | null; kind: EnvReportKind; from: string; to: string; preparedBy?: { orgId: string; name: string } | null }) {
  const summary = await ENV_REPORTS[a.kind].build(a.orgId, a.from, a.to);
  const title = `${ENV_REPORTS[a.kind].title}, ${fmtDate(a.from)} to ${fmtDate(a.to)}`;
  const charts = await reportCharts(a.kind, a.orgId, a.from, a.to);
  // Both are part of what the fingerprint covers: the charts the PDF draws, and the consultancy whose name and logo it carries.
  const params: Record<string, unknown> = { from: a.from, to: a.to, ...(charts.length ? { charts } : {}), ...(a.preparedBy ? { preparedBy: a.preparedBy } : {}) };
  const report = { kind: a.kind, title, params, summary };
  const [row] = await db.insert(t.savedReports).values({ orgId: a.orgId, ...report, verifyToken: verifyToken(), contentHash: reportHash(report), generatedBy: a.userId }).returning();
  await audit({ orgId: a.orgId, userId: a.userId, action: a.userId ? 'report.generated' : 'report.scheduled', entity: 'report', entityId: row.id, detail: { kind: a.kind, from: a.from, to: a.to } });
  return row;
}

export async function generateReport(user: SessionUser, raw: z.input<typeof reportInput>, forOrgId?: string) {
  ensure(user, 'reports:generate');
  const i = reportInput.parse(raw);
  if (!kindsFor(user.role).includes(i.kind)) throw new UserError('Your role cannot generate this report.');
  if (i.to < i.from) throw new UserError('The last day is before the first day.');
  if (new Date(i.to).getTime() - new Date(i.from).getTime() > 400 * 864e5) throw new UserError('Choose a period of at most 13 months.');
  if (isEnvReportKind(i.kind)) {
    const orgId = forOrgId ?? user.orgId;
    if (!orgId) throw new UserError('Choose an organisation first.');
    await assertOrgAccess(user, orgId);
    const byConsultancy = user.role === 'consultant' && user.orgId && user.orgId !== orgId;
    return saveEnvReport({ orgId, userId: user.id, kind: i.kind, from: i.from, to: i.to, preparedBy: byConsultancy ? { orgId: user.orgId!, name: user.orgName ?? 'Consultant' } : null });
  }
  if (!user.orgId && user.role !== 'platform_admin') throw new UserError('Reports belong to an organisation account.');
  const from = startOf(i.from), to = endOf(i.to);
  const summary = i.kind === 'chain' ? await chainSummary(user, from, to) : i.kind === 'finance' ? await financeSummary(user, from, to, i.from, i.to) : i.kind === 'impact' ? await impactSummary(user, from, to) : await informalSummary(user, from, to);
  const title = `${REPORT_KINDS[i.kind].title}, ${fmtDate(i.from)} to ${fmtDate(i.to)}`;
  const params = { from: i.from, to: i.to };
  const report = { kind: i.kind, title, params, summary };
  const orgId = user.orgId;
  if (!orgId) throw new UserError('Generate reports from an organisation account so they can be attributed.');
  const [row] = await db.insert(t.savedReports).values({ orgId, ...report, verifyToken: verifyToken(), contentHash: reportHash(report), generatedBy: user.id }).returning();
  await audit({ orgId, userId: user.id, action: 'report.generated', entity: 'report', entityId: row.id, detail: { kind: i.kind, from: i.from, to: i.to } });
  return row;
}

export async function reportsOverview(user: SessionUser, forOrgId?: string) {
  ensure(user, 'reports:generate');
  // A consultant sees the reports of the client they are working on, not their own firm's.
  const scope = forOrgId && (user.role === 'consultant' || user.role === 'verifier' || user.role === 'platform_admin') ? (await assertOrgAccess(user, forOrgId), eq(t.savedReports.orgId, forOrgId)) : ownOrg(user, t.savedReports.orgId);
  const rows = await db.select({ r: t.savedReports, by: t.users.name }).from(t.savedReports).leftJoin(t.users, eq(t.users.id, t.savedReports.generatedBy)).where(scope).orderBy(desc(t.savedReports.createdAt)).limit(100);
  return { rows: rows.map(({ r, by }) => ({ ...r, by: by ?? '–', kindLabel: REPORT_KINDS[r.kind as ReportKind]?.title ?? ({ eco_rating: 'Eco rating certificate', esg_score: 'ESG score certificate' } as Record<string, string>)[r.kind] ?? r.kind })), kinds: kindsFor(user.role) };
}

export async function reportDetail(user: SessionUser, id: string) {
  if (!can(user.role, 'signoff:verify')) ensure(user, 'reports:generate');
  const [row] = await db.select({ r: t.savedReports, org: t.organizations.name, by: t.users.name }).from(t.savedReports).innerJoin(t.organizations, eq(t.organizations.id, t.savedReports.orgId)).leftJoin(t.users, eq(t.users.id, t.savedReports.generatedBy)).where(eq(t.savedReports.id, id));
  if (!row) return null;
  // Own organisation, or regulators' usual reach, or an environmental report of a client the consultancy is linked to.
  const own = !ownOrg(user, t.savedReports.orgId) || user.orgId === row.r.orgId;
  if (!own) {
    if (!isEnvReportKind(row.r.kind)) return null;
    try { await assertOrgAccess(user, row.r.orgId); } catch { return null; }
  }
  return { ...row, intact: reportHash(row.r) === row.r.contentHash };
}
