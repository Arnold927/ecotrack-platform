import { activityExport } from './fleet/tracking';
import 'server-only';
import { and, desc, eq, ilike, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, t } from '@/db';
import { ensure } from './auth/guard';
import type { SessionUser } from './auth/session';
import { UserError } from './errors';
import { all, chainScope, ownOrg } from './scope';
import type { Permission } from './rbac';
import { parseListParams, type ListParams, type ListSpec, type Option, type SearchParams, type ServerState } from '@/lib/list-params';

/**
 * Server-driven lists. Each source turns the URL's search, filters, date range, sort and page into one scoped query,
 * and returns that page of rows together with the totals the table needs. The CSV export runs the same function
 * with paging switched off, so what you download is exactly what you were looking at, and nothing outside your scope.
 */

export const EXPORT_CAP = 20000;
const TZ = 'Africa/Nairobi';

type Row = Record<string, unknown>;
export type ListPage<R extends Row> = { rows: R[]; state: ServerState; params: ListParams };
export type RunOpts = { all?: boolean };

const escLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
const like = (cols: AnyColumn[], q: string): SQL | undefined => (q ? or(...cols.map((c) => ilike(c, `%${escLike(q)}%`))) : undefined);
const eqEnum = <C extends AnyColumn & { enumValues: string[] }>(col: C, v: string | undefined) => (v && col.enumValues.includes(v) ? sql`${col} = ${v}` : undefined);
const eqText = (col: AnyColumn, v: string | undefined) => (v ? eq(col, v) : undefined);
/** inclusive day range, read in Nairobi time so "today" means today for the person looking */
const days = (col: AnyColumn, p: ListParams): SQL | undefined =>
  and(p.from ? sql`(${col} at time zone ${TZ})::date >= ${p.from}::date` : undefined, p.to ? sql`(${col} at time zone ${TZ})::date <= ${p.to}::date` : undefined);
const dateOnly = (col: AnyColumn, p: ListParams): SQL | undefined =>
  and(p.from ? sql`${col} >= ${p.from}::date` : undefined, p.to ? sql`${col} <= ${p.to}::date` : undefined);
const order = (map: Record<string, AnyColumn | SQL>, p: ListParams, tie: AnyColumn) => {
  const col = map[p.sort];
  return [p.dir === 'asc' ? sql`${col} asc nulls last` : sql`${col} desc nulls last`, desc(tie)];
};
const opts = (values: readonly string[]): Option[] => values.map((value) => ({ value }));
const page = (p: ListParams, o: RunOpts) => (o.all ? { limit: EXPORT_CAP, offset: 0 } : { limit: p.size, offset: (p.page - 1) * p.size });

function state(p: ListParams, spec: ListSpec, s: Pick<ServerState, 'total' | 'unfiltered' | 'options'> & Partial<ServerState>, exportKind?: string): ServerState {
  return {
    page: p.page, size: p.size, q: p.q, sort: p.sort, dir: p.dir, from: p.from, to: p.to, f: p.f,
    sorts: spec.sorts, defaultSort: { key: spec.sort, dir: spec.dir ?? 'desc' }, defaultSize: spec.size ?? 25,
    exportHref: exportKind ? `/api/export/${exportKind}` : undefined, ...s,
  };
}

/* ───────────────────────── collections ───────────────────────── */

const carrierOrg = alias(t.organizations, 'list_carrier_org');
const facilityOrg = alias(t.organizations, 'list_facility_org');

export const COLLECTIONS_SPEC: ListSpec = { filters: ['stream', 'status'], sorts: ['collectedAt', 'code', 'stream', 'source', 'weightKg', 'collector', 'status', 'manifestCode'], sort: 'collectedAt' };

export async function collectionsList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'collections:read');
  const p = parseListParams(sp, COLLECTIONS_SPEC);
  const c = t.collections;
  const scope = chainScope(u, c.orgId);
  const agg = (w: SQL | undefined) => db.select({ n: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${c.weightKg}),0)::float` }).from(c)
    .leftJoin(t.users, eq(t.users.id, c.collectorId)).leftJoin(t.manifests, eq(t.manifests.id, c.manifestId)).innerJoin(carrierOrg, eq(carrierOrg.id, c.orgId)).where(w);
  const where = all(scope, like([c.code, c.sourceName, t.users.name, t.manifests.code], p.q), eqEnum(c.stream, p.f.stream), eqEnum(c.status, p.f.status), days(c.collectedAt, p));
  const sorts = { collectedAt: c.collectedAt, code: c.code, stream: c.stream, source: c.sourceName, weightKg: c.weightKg, collector: t.users.name, status: c.status, manifestCode: t.manifests.code };
  const pg = page(p, o);
  const [rows, [m], [un]] = await Promise.all([
    db.select({ id: c.id, code: c.code, collectedAt: c.collectedAt, stream: c.stream, weightKg: c.weightKg, source: c.sourceName, collector: t.users.name, status: c.status, manifestId: c.manifestId, manifestCode: t.manifests.code, operator: carrierOrg.name }).from(c)
      .leftJoin(t.users, eq(t.users.id, c.collectorId)).leftJoin(t.manifests, eq(t.manifests.id, c.manifestId)).innerJoin(carrierOrg, eq(carrierOrg.id, c.orgId))
      .where(where).orderBy(...order(sorts, p, c.collectedAt)).limit(pg.limit).offset(pg.offset),
    agg(where),
    db.select({ n: sql<number>`count(*)::int` }).from(c).where(scope),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, collectedAt: r.collectedAt.toISOString() })),
    params: p,
    state: state(p, COLLECTIONS_SPEC, { total: m.n, unfiltered: un.n, totals: { weightKg: m.kg }, dateLabel: 'Collected', options: { stream: opts(c.stream.enumValues), status: opts(c.status.enumValues) } }, 'collections'),
  } satisfies ListPage<Row>;
}

/** Headline figures for the whole scope, independent of whatever filter the table has on. */
export async function collectionsSummary(u: SessionUser) {
  ensure(u, 'collections:read');
  const c = t.collections;
  const scope = chainScope(u, c.orgId);
  const [[s], byStream] = await Promise.all([
    db.select({
      n: sql<number>`count(*)::int`, kg: sql<number>`coalesce(sum(${c.weightKg}),0)::float`,
      diverted: sql<number>`coalesce(sum(case when ${c.stream} <> 'general' then ${c.weightKg} else 0 end),0)::float`,
      open: sql<number>`(count(*) filter (where ${c.status} = 'collected'))::int`, sources: sql<number>`count(distinct ${c.sourceName})::int`,
    }).from(c).where(scope),
    db.select({ stream: c.stream, kg: sql<number>`coalesce(sum(${c.weightKg}),0)::float` }).from(c).where(scope).groupBy(c.stream),
  ]);
  return { ...s, byStream };
}

/* ───────────────────────── manifests ───────────────────────── */

export const MANIFESTS_SPEC: ListSpec = { filters: ['status', 'stream'], sorts: ['createdAt', 'code', 'stream', 'carrier', 'destination', 'declaredKg', 'receivedKg', 'status'], sort: 'createdAt' };

export async function manifestsList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'manifests:read');
  const p = parseListParams(sp, MANIFESTS_SPEC);
  const m = t.manifests;
  const scope = chainScope(u, m.orgId, facilityOrg.id);
  const count = (w: SQL | undefined) => db.select({ n: sql<number>`count(*)::int` }).from(m)
    .innerJoin(carrierOrg, eq(carrierOrg.id, m.orgId)).innerJoin(t.facilities, eq(t.facilities.id, m.destinationFacilityId)).innerJoin(facilityOrg, eq(facilityOrg.id, t.facilities.orgId)).where(w);
  const where = all(scope, like([m.code, carrierOrg.name, t.facilities.name, m.vehicleReg], p.q), eqEnum(m.status, p.f.status), eqEnum(m.stream, p.f.stream), days(m.createdAt, p));
  const sorts = { createdAt: m.createdAt, code: m.code, stream: m.stream, carrier: carrierOrg.name, destination: t.facilities.name, declaredKg: m.declaredKg, receivedKg: m.receivedKg, status: m.status };
  const pg = page(p, o);
  const [rows, [n], [un]] = await Promise.all([
    db.select({ id: m.id, code: m.code, stream: m.stream, status: m.status, declaredKg: m.declaredKg, receivedKg: m.receivedKg, dispatchedAt: m.dispatchedAt, createdAt: m.createdAt, carrier: carrierOrg.name, destination: t.facilities.name, vehicleReg: m.vehicleReg }).from(m)
      .innerJoin(carrierOrg, eq(carrierOrg.id, m.orgId)).innerJoin(t.facilities, eq(t.facilities.id, m.destinationFacilityId)).innerJoin(facilityOrg, eq(facilityOrg.id, t.facilities.orgId))
      .where(where).orderBy(...order(sorts, p, m.createdAt)).limit(pg.limit).offset(pg.offset),
    count(where),
    count(scope),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), dispatchedAt: r.dispatchedAt?.toISOString() ?? null })),
    params: p,
    state: state(p, MANIFESTS_SPEC, { total: n.n, unfiltered: un.n, dateLabel: 'Created', options: { status: opts(m.status.enumValues), stream: opts(m.stream.enumValues) } }, 'manifests'),
  } satisfies ListPage<Row>;
}

export async function manifestsSummary(u: SessionUser) {
  ensure(u, 'manifests:read');
  const m = t.manifests;
  const rows = await db.select({
    status: m.status, n: sql<number>`count(*)::int`,
    declaredWeighed: sql<number>`coalesce(sum(case when ${m.receivedKg} is not null then ${m.declaredKg} else 0 end),0)::float`,
    received: sql<number>`coalesce(sum(${m.receivedKg}),0)::float`,
  }).from(m).innerJoin(t.facilities, eq(t.facilities.id, m.destinationFacilityId)).innerJoin(facilityOrg, eq(facilityOrg.id, t.facilities.orgId))
    .where(chainScope(u, m.orgId, facilityOrg.id)).groupBy(m.status);
  const count = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  return { count, declared: rows.reduce((a, r) => a + r.declaredWeighed, 0), received: rows.reduce((a, r) => a + r.received, 0) };
}

/* ───────────────────────── processing batches ───────────────────────── */

export const BATCHES_SPEC: ListSpec = { filters: ['status', 'stream'], sorts: ['processedAt', 'code', 'material', 'facility', 'receivedKg', 'outputKg', 'diversionRate', 'ecoGrade', 'status'], sort: 'processedAt' };

const batchScope = (u: SessionUser) => (u.role === 'producer' ? eq(t.processingBatches.status, 'verified') : chainScope(u, t.processingBatches.orgId, t.manifests.orgId));

export async function batchesList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'processing:read');
  const p = parseListParams(sp, BATCHES_SPEC);
  const b = t.processingBatches;
  const scope = batchScope(u);
  const agg = (w: SQL | undefined) => db.select({ n: sql<number>`count(*)::int`, out: sql<number>`coalesce(sum(${b.outputKg}),0)::float` }).from(b)
    .innerJoin(t.facilities, eq(t.facilities.id, b.facilityId)).innerJoin(t.organizations, eq(t.organizations.id, b.orgId)).leftJoin(t.manifests, eq(t.manifests.id, b.manifestId)).where(w);
  const where = all(scope, like([b.code, b.material, b.method, t.facilities.name, t.manifests.code], p.q), eqText(b.status, p.f.status), eqEnum(b.stream, p.f.stream), days(b.processedAt, p));
  const sorts = { processedAt: b.processedAt, code: b.code, material: b.material, facility: t.facilities.name, receivedKg: b.receivedKg, outputKg: b.outputKg, diversionRate: b.diversionRate, ecoGrade: b.ecoGrade, status: b.status };
  const pg = page(p, o);
  const [rows, [n], [un], statuses] = await Promise.all([
    db.select({ id: b.id, code: b.code, stream: b.stream, material: b.material, method: b.method, receivedKg: b.receivedKg, outputKg: b.outputKg, residueKg: b.residueKg, diversionRate: b.diversionRate, ecoGrade: b.ecoGrade, status: b.status, processedAt: b.processedAt, facility: t.facilities.name, manifestCode: t.manifests.code }).from(b)
      .innerJoin(t.facilities, eq(t.facilities.id, b.facilityId)).innerJoin(t.organizations, eq(t.organizations.id, b.orgId)).leftJoin(t.manifests, eq(t.manifests.id, b.manifestId))
      .where(where).orderBy(...order(sorts, p, b.createdAt)).limit(pg.limit).offset(pg.offset),
    agg(where),
    agg(scope),
    db.selectDistinct({ s: b.status }).from(b).innerJoin(t.facilities, eq(t.facilities.id, b.facilityId)).leftJoin(t.manifests, eq(t.manifests.id, b.manifestId)).where(scope),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, processedAt: r.processedAt?.toISOString() ?? null })),
    params: p,
    state: state(p, BATCHES_SPEC, { total: n.n, unfiltered: un.n, totals: { outputKg: n.out }, dateLabel: 'Processed', options: { status: opts(statuses.map((s) => s.s).sort()), stream: opts(b.stream.enumValues) } }, 'processing'),
  } satisfies ListPage<Row>;
}

export async function batchesSummary(u: SessionUser) {
  ensure(u, 'processing:read');
  const b = t.processingBatches;
  const [s] = await db.select({
    verified: sql<number>`(count(*) filter (where ${b.status} = 'verified'))::int`, awaiting: sql<number>`(count(*) filter (where ${b.status} = 'processed'))::int`,
    received: sql<number>`coalesce(sum(case when ${b.status} = 'verified' then ${b.receivedKg} end),0)::float`, output: sql<number>`coalesce(sum(case when ${b.status} = 'verified' then ${b.outputKg} end),0)::float`,
    residue: sql<number>`coalesce(sum(case when ${b.status} = 'verified' then ${b.residueKg} end),0)::float`, co2e: sql<number>`coalesce(sum(case when ${b.status} = 'verified' then ${b.co2eAvoidedKg} end),0)::float`,
  }).from(b).innerJoin(t.facilities, eq(t.facilities.id, b.facilityId)).leftJoin(t.manifests, eq(t.manifests.id, b.manifestId)).where(batchScope(u));
  return s;
}

/* ───────────────────────── invoices ───────────────────────── */

export const INVOICES_SPEC: ListSpec = { filters: ['status', 'kind'], sorts: ['issueDate', 'number', 'billToName', 'kind', 'dueDate', 'total', 'owed', 'displayStatus'], sort: 'issueDate' };
const INVOICE_STATUS = ['draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void', 'discarded'];
const OPEN = sql`('sent','partially_paid')`;

export async function invoicesList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'finance:read');
  if (!u.orgId) throw new UserError('Open this page from an organisation account.');
  const p = parseListParams(sp, INVOICES_SPEC);
  const i = t.invoices;
  const scope = eq(i.orgId, u.orgId);
  const overdue = sql`(${i.status} in ${OPEN} and ${i.dueDate} < (now() at time zone ${TZ})::date)`;
  const status = p.f.status === 'overdue' ? overdue : p.f.status && INVOICE_STATUS.includes(p.f.status) ? (p.f.status === 'sent' ? sql`(${i.status} = 'sent' and not ${overdue})` : p.f.status === 'partially_paid' ? sql`(${i.status} = 'partially_paid' and not ${overdue})` : eq(i.status, p.f.status)) : undefined;
  const where = all(scope, like([i.number, i.billToName], p.q), status, eqText(i.kind, p.f.kind), dateOnly(i.issueDate, p));
  const owedSql = sql`(${i.total} - ${i.amountPaid})`;
  const displayStatus = sql<string>`case when ${overdue} then 'overdue' else ${i.status} end`;
  const sorts = { issueDate: i.issueDate, number: i.number, billToName: i.billToName, kind: i.kind, dueDate: i.dueDate, total: i.total, owed: owedSql, displayStatus };
  const pg = page(p, o);
  const [rows, [n], [un], kinds] = await Promise.all([
    db.select({ id: i.id, number: i.number, kind: i.kind, billToName: i.billToName, issueDate: i.issueDate, dueDate: i.dueDate, status: i.status, total: i.total, amountPaid: i.amountPaid, owed: sql<number>`round((${i.total} - ${i.amountPaid})::numeric, 2)::float`, displayStatus })
      .from(i).where(where).orderBy(...order(sorts, p, i.number)).limit(pg.limit).offset(pg.offset),
    db.select({ n: sql<number>`count(*)::int`, total: sql<number>`coalesce(sum(case when ${i.status} not in ('draft','discarded') then ${i.total} else 0 end),0)::float`, owed: sql<number>`coalesce(sum(case when ${i.status} in ${OPEN} then ${i.total} - ${i.amountPaid} else 0 end),0)::float` }).from(i).where(where),
    db.select({ n: sql<number>`count(*)::int` }).from(i).where(scope),
    db.selectDistinct({ k: i.kind }).from(i).where(scope),
  ]);
  return {
    rows,
    params: p,
    state: state(p, INVOICES_SPEC, { total: n.n, unfiltered: un.n, totals: { total: n.total, owed: n.owed }, dateLabel: 'Issued', options: { status: opts(INVOICE_STATUS), kind: opts(kinds.map((k) => k.k).sort()) } }, 'invoices'),
  } satisfies ListPage<Row>;
}

export async function invoicesSummary(u: SessionUser) {
  ensure(u, 'finance:read');
  if (!u.orgId) throw new UserError('Open this page from an organisation account.');
  const i = t.invoices;
  const [s] = await db.select({
    month: sql<number>`coalesce(sum(case when to_char(${i.issueDate},'YYYY-MM') = to_char(now() at time zone ${TZ},'YYYY-MM') and ${i.status} not in ('void','draft','discarded') then ${i.total} else 0 end),0)::float`,
    open: sql<number>`coalesce(sum(case when ${i.status} in ${OPEN} then ${i.total} - ${i.amountPaid} else 0 end),0)::float`,
    late: sql<number>`coalesce(sum(case when ${i.status} in ${OPEN} and ${i.dueDate} < (now() at time zone ${TZ})::date then ${i.total} - ${i.amountPaid} else 0 end),0)::float`,
    lateN: sql<number>`(count(*) filter (where ${i.status} in ${OPEN} and ${i.dueDate} < (now() at time zone ${TZ})::date))::int`,
    paid: sql<number>`coalesce(sum(${i.amountPaid}),0)::float`,
  }).from(i).where(eq(i.orgId, u.orgId));
  return s;
}

/* ───────────────────────── journal ───────────────────────── */

export const JOURNAL_SPEC: ListSpec = { filters: ['source'], sorts: ['date', 'memo', 'source', 'debit'], sort: 'date', size: 30 };

export async function journalList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'finance:read');
  if (!u.orgId) throw new UserError('Open this page from an organisation account.');
  const p = parseListParams(sp, JOURNAL_SPEC);
  const e = t.journalEntries, l = t.journalLines;
  const scope = eq(e.orgId, u.orgId);
  const where = all(scope, like([e.memo, e.source], p.q), eqText(e.source, p.f.source), dateOnly(e.entryDate, p));
  const debit = sql<number>`coalesce(sum(${l.debit}),0)::float`;
  const sorts = { date: e.entryDate, memo: e.memo, source: e.source, debit };
  const pg = page(p, o);
  const [rows, [n], [un], sources] = await Promise.all([
    db.select({ id: e.id, date: e.entryDate, memo: e.memo, source: e.source, debit }).from(e).innerJoin(l, eq(l.entryId, e.id)).where(where).groupBy(e.id).orderBy(...order(sorts, p, e.createdAt)).limit(pg.limit).offset(pg.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(e).where(where),
    db.select({ n: sql<number>`count(*)::int` }).from(e).where(scope),
    db.selectDistinct({ s: e.source }).from(e).where(scope),
  ]);
  // The stored source is a code such as payroll_payment; people read "Payroll payment".
  const say = (x: string) => { const w = x.replace(/_/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1); };
  return { rows: o.all ? rows : rows.map((r) => ({ ...r, source: say(r.source) })), params: p, state: state(p, JOURNAL_SPEC, { total: n.n, unfiltered: un.n, dateLabel: 'Entry date', options: { source: sources.map((s) => s.s).sort().map((value) => ({ value, label: say(value) })) } }, 'journal') } satisfies ListPage<Row>;
}

/* ───────────────────────── audit trail ───────────────────────── */

export const AUDIT_SPEC: ListSpec = { filters: ['entity'], sorts: ['ts', 'who', 'action', 'entity'], sort: 'ts', size: 30 };

export async function auditList(u: SessionUser, sp: SearchParams, o: RunOpts = {}) {
  ensure(u, 'audit:read');
  const p = parseListParams(sp, AUDIT_SPEC);
  const a = t.auditLog;
  const scope = ownOrg(u, a.orgId);
  const where = all(scope, like([a.action, a.entity, a.entityId, t.users.name], p.q), eqText(a.entity, p.f.entity), days(a.ts, p));
  const sorts = { ts: a.seq, who: t.users.name, action: a.action, entity: a.entity };
  const pg = page(p, o);
  const [rows, [n], [un], entities] = await Promise.all([
    db.select({ a, who: t.users.name }).from(a).leftJoin(t.users, eq(t.users.id, a.userId)).where(where).orderBy(...order(sorts, p, a.seq)).limit(pg.limit).offset(pg.offset),
    db.select({ n: sql<number>`count(*)::int` }).from(a).leftJoin(t.users, eq(t.users.id, a.userId)).where(where),
    db.select({ n: sql<number>`count(*)::int` }).from(a).where(scope),
    db.selectDistinct({ e: a.entity }).from(a).where(scope),
  ]);
  return {
    rows: rows.map(({ a: r, who }) => ({
      id: String(r.seq), seq: r.seq, ts: r.ts.toISOString(), who: who ?? 'System', action: r.action, entity: r.entity, ref: r.entityId ?? '',
      detail: Object.entries(r.detail).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(', '), hash: r.hash.slice(0, 10),
    })),
    params: p,
    state: state(p, AUDIT_SPEC, { total: n.n, unfiltered: un.n, dateLabel: 'When', options: { entity: opts(entities.map((e) => e.e).sort()) } }, 'audit'),
  } satisfies ListPage<Row>;
}

/* ───────────────────────── CSV export registry ───────────────────────── */

type Exportable = { perm: Permission; run: (u: SessionUser, sp: SearchParams, o: RunOpts) => Promise<{ rows: Row[] }>; columns: { key: string; header: string }[] };

export const EXPORTS: Record<string, Exportable> = {
  collections: { perm: 'collections:read', run: collectionsList, columns: [{ key: 'code', header: 'Code' }, { key: 'collectedAt', header: 'Collected' }, { key: 'stream', header: 'Stream' }, { key: 'source', header: 'Source' }, { key: 'weightKg', header: 'Weight (kg)' }, { key: 'collector', header: 'Collector' }, { key: 'operator', header: 'Operator' }, { key: 'status', header: 'Status' }, { key: 'manifestCode', header: 'Manifest' }] },
  manifests: { perm: 'manifests:read', run: manifestsList, columns: [{ key: 'code', header: 'Manifest' }, { key: 'createdAt', header: 'Created' }, { key: 'dispatchedAt', header: 'Dispatched' }, { key: 'stream', header: 'Stream' }, { key: 'carrier', header: 'Carrier' }, { key: 'vehicleReg', header: 'Vehicle' }, { key: 'destination', header: 'Destination' }, { key: 'declaredKg', header: 'Declared (kg)' }, { key: 'receivedKg', header: 'Weighed in (kg)' }, { key: 'status', header: 'Status' }] },
  processing: { perm: 'processing:read', run: batchesList, columns: [{ key: 'code', header: 'Batch' }, { key: 'processedAt', header: 'Processed' }, { key: 'stream', header: 'Stream' }, { key: 'material', header: 'Material' }, { key: 'method', header: 'Method' }, { key: 'facility', header: 'Facility' }, { key: 'receivedKg', header: 'Received (kg)' }, { key: 'outputKg', header: 'Recovered (kg)' }, { key: 'residueKg', header: 'Residue (kg)' }, { key: 'diversionRate', header: 'Diversion' }, { key: 'ecoGrade', header: 'Grade' }, { key: 'status', header: 'Status' }] },
  invoices: { perm: 'finance:read', run: invoicesList, columns: [{ key: 'number', header: 'Invoice' }, { key: 'billToName', header: 'Billed to' }, { key: 'kind', header: 'Type' }, { key: 'issueDate', header: 'Issued' }, { key: 'dueDate', header: 'Due' }, { key: 'total', header: 'Total (KES)' }, { key: 'amountPaid', header: 'Paid (KES)' }, { key: 'owed', header: 'Balance (KES)' }, { key: 'displayStatus', header: 'Status' }] },
  journal: { perm: 'finance:read', run: journalList, columns: [{ key: 'date', header: 'Date' }, { key: 'memo', header: 'Memo' }, { key: 'source', header: 'Source' }, { key: 'debit', header: 'Amount (KES)' }] },
  'vehicle-activity': { perm: 'fleet:read', run: (u, sp) => activityExport(u, sp as Record<string, string | undefined>), columns: [{ key: 'vehicle', header: 'Vehicle' }, { key: 'from', header: 'From' }, { key: 'to', header: 'To' }, { key: 'daysWithData', header: 'Days with data' }, { key: 'distanceKm', header: 'Distance (km)' }, { key: 'drivingMin', header: 'Driving (min)' }, { key: 'stoppedMin', header: 'Stopped (min)' }, { key: 'idleMin', header: 'Engine on while stopped (min)' }, { key: 'stops', header: 'Stops' }, { key: 'maxKmh', header: 'Fastest (km/h)' }, { key: 'speedingEvents', header: 'Speeding events' }, { key: 'speedLimitKmh', header: 'Speed limit (km/h)' }, { key: 'atDepotMin', header: 'At depots (min)' }, { key: 'atDumpsiteMin', header: 'At dumpsites (min)' }, { key: 'atOtherPlacesMin', header: 'At other places (min)' }, { key: 'quietGaps', header: 'Quiet gaps' }] },
  audit: { perm: 'audit:read', run: auditList, columns: [{ key: 'ts', header: 'When' }, { key: 'who', header: 'Who' }, { key: 'action', header: 'Action' }, { key: 'entity', header: 'Entity' }, { key: 'ref', header: 'Reference' }, { key: 'detail', header: 'Detail' }, { key: 'hash', header: 'Fingerprint' }] },
};
