import 'server-only';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db, t } from '@/db';
import type { SessionUser } from '../auth/session';
import { all, chainScope } from '../scope';

const carrierOrg = alias(t.organizations, 'carrier_org');
const facilityOrg = alias(t.organizations, 'facility_org');

export async function listCollections(u: SessionUser, limit = 500) {
  return db.select({
    id: t.collections.id, code: t.collections.code, collectedAt: t.collections.collectedAt, stream: t.collections.stream, weightKg: t.collections.weightKg,
    source: t.collections.sourceName, collector: t.users.name, status: t.collections.status, manifestId: t.collections.manifestId, manifestCode: t.manifests.code, operator: carrierOrg.name,
  }).from(t.collections)
    .leftJoin(t.users, eq(t.users.id, t.collections.collectorId))
    .leftJoin(t.manifests, eq(t.manifests.id, t.collections.manifestId))
    .innerJoin(carrierOrg, eq(carrierOrg.id, t.collections.orgId))
    .where(chainScope(u, t.collections.orgId)).orderBy(desc(t.collections.collectedAt)).limit(limit);
}

export async function getCollection(u: SessionUser, id: string) {
  const [row] = await db.select({ c: t.collections, collector: t.users.name, vehicle: t.vehicles.reg, client: t.clients.name, operator: carrierOrg.name })
    .from(t.collections)
    .leftJoin(t.users, eq(t.users.id, t.collections.collectorId))
    .leftJoin(t.vehicles, eq(t.vehicles.id, t.collections.vehicleId))
    .leftJoin(t.clients, eq(t.clients.id, t.collections.clientId))
    .innerJoin(carrierOrg, eq(carrierOrg.id, t.collections.orgId))
    .where(all(eq(t.collections.id, id), chainScope(u, t.collections.orgId))).limit(1);
  return row ?? null;
}

/** Pickups not yet on a manifest, for the operator's own organisation. */
export async function listUnmanifested(u: SessionUser) {
  return db.select({ id: t.collections.id, code: t.collections.code, stream: t.collections.stream, weightKg: t.collections.weightKg, source: t.collections.sourceName, collectedAt: t.collections.collectedAt })
    .from(t.collections).where(and(eq(t.collections.orgId, u.orgId!), eq(t.collections.status, 'collected'))).orderBy(desc(t.collections.collectedAt));
}

const manifestScope = (u: SessionUser) => chainScope(u, t.manifests.orgId, facilityOrg.id);

export async function listManifests(u: SessionUser, limit = 500) {
  return db.select({
    id: t.manifests.id, code: t.manifests.code, stream: t.manifests.stream, status: t.manifests.status, declaredKg: t.manifests.declaredKg, receivedKg: t.manifests.receivedKg,
    dispatchedAt: t.manifests.dispatchedAt, createdAt: t.manifests.createdAt, carrier: carrierOrg.name, destination: t.facilities.name, vehicleReg: t.manifests.vehicleReg,
  }).from(t.manifests)
    .innerJoin(carrierOrg, eq(carrierOrg.id, t.manifests.orgId))
    .innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .innerJoin(facilityOrg, eq(facilityOrg.id, t.facilities.orgId))
    .where(manifestScope(u)).orderBy(desc(t.manifests.createdAt)).limit(limit);
}

export async function getManifest(u: SessionUser, id: string) {
  const [row] = await db.select({ m: t.manifests, facility: t.facilities, carrier: carrierOrg.name, carrierLicense: carrierOrg.licenseNo, facilityOrgName: facilityOrg.name })
    .from(t.manifests)
    .innerJoin(carrierOrg, eq(carrierOrg.id, t.manifests.orgId))
    .innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .innerJoin(facilityOrg, eq(facilityOrg.id, t.facilities.orgId))
    .where(all(eq(t.manifests.id, id), manifestScope(u))).limit(1);
  if (!row) return null;
  const [cols, tickets, batches, history] = await Promise.all([
    db.select().from(t.collections).where(eq(t.collections.manifestId, id)).orderBy(asc(t.collections.collectedAt)),
    db.select().from(t.weighbridgeTickets).where(eq(t.weighbridgeTickets.manifestId, id)).orderBy(asc(t.weighbridgeTickets.weighedAt)),
    db.select().from(t.processingBatches).where(eq(t.processingBatches.manifestId, id)).orderBy(asc(t.processingBatches.createdAt)),
    db.select({ seq: t.auditLog.seq, ts: t.auditLog.ts, action: t.auditLog.action, detail: t.auditLog.detail, user: t.users.name })
      .from(t.auditLog).leftJoin(t.users, eq(t.users.id, t.auditLog.userId)).where(and(eq(t.auditLog.entity, 'manifest'), eq(t.auditLog.entityId, id))).orderBy(asc(t.auditLog.seq)),
  ]);
  return { ...row, collections: cols, tickets, batches, history };
}

/** Loads heading to facilities the user's organisation runs. */
export async function listIncoming(u: SessionUser) {
  return db.select({
    id: t.manifests.id, code: t.manifests.code, stream: t.manifests.stream, declaredKg: t.manifests.declaredKg, carrier: carrierOrg.name, vehicleReg: t.manifests.vehicleReg,
    driver: t.manifests.driverName, dispatchedAt: t.manifests.dispatchedAt, destination: t.facilities.name, facilityId: t.facilities.id,
  }).from(t.manifests)
    .innerJoin(carrierOrg, eq(carrierOrg.id, t.manifests.orgId))
    .innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .where(all(eq(t.manifests.status, 'in_transit'), u.role === 'platform_admin' ? undefined : eq(t.facilities.orgId, u.orgId!))).orderBy(asc(t.manifests.dispatchedAt));
}

export async function listTickets(u: SessionUser, limit = 100) {
  return db.select({
    id: t.weighbridgeTickets.id, ticketNo: t.weighbridgeTickets.ticketNo, weighedAt: t.weighbridgeTickets.weighedAt, vehicleReg: t.weighbridgeTickets.vehicleReg, wasteType: t.weighbridgeTickets.wasteType,
    grossKg: t.weighbridgeTickets.grossKg, tareKg: t.weighbridgeTickets.tareKg, netKg: t.weighbridgeTickets.netKg, facility: t.facilities.name, manifestId: t.weighbridgeTickets.manifestId, manifestCode: t.manifests.code,
  }).from(t.weighbridgeTickets)
    .innerJoin(t.facilities, eq(t.facilities.id, t.weighbridgeTickets.facilityId))
    .leftJoin(t.manifests, eq(t.manifests.id, t.weighbridgeTickets.manifestId))
    .where(u.role === 'platform_admin' ? undefined : eq(t.facilities.orgId, u.orgId!)).orderBy(desc(t.weighbridgeTickets.weighedAt)).limit(limit);
}

const batchScope = (u: SessionUser) => {
  if (u.role === 'producer') return eq(t.processingBatches.status, 'verified');
  return chainScope(u, t.processingBatches.orgId, t.manifests.orgId);
};

export async function listBatches(u: SessionUser, limit = 500) {
  return db.select({
    id: t.processingBatches.id, code: t.processingBatches.code, stream: t.processingBatches.stream, material: t.processingBatches.material, method: t.processingBatches.method,
    receivedKg: t.processingBatches.receivedKg, outputKg: t.processingBatches.outputKg, residueKg: t.processingBatches.residueKg, diversionRate: t.processingBatches.diversionRate,
    co2eAvoidedKg: t.processingBatches.co2eAvoidedKg, ecoGrade: t.processingBatches.ecoGrade, status: t.processingBatches.status, processedAt: t.processingBatches.processedAt,
    facility: t.facilities.name, manifestCode: t.manifests.code, processor: t.organizations.name,
  }).from(t.processingBatches)
    .innerJoin(t.facilities, eq(t.facilities.id, t.processingBatches.facilityId))
    .innerJoin(t.organizations, eq(t.organizations.id, t.processingBatches.orgId))
    .leftJoin(t.manifests, eq(t.manifests.id, t.processingBatches.manifestId))
    .where(batchScope(u)).orderBy(desc(t.processingBatches.createdAt)).limit(limit);
}

export async function getBatch(u: SessionUser, id: string) {
  const [row] = await db.select({ b: t.processingBatches, facility: t.facilities, processor: t.organizations.name, manifest: t.manifests })
    .from(t.processingBatches)
    .innerJoin(t.facilities, eq(t.facilities.id, t.processingBatches.facilityId))
    .innerJoin(t.organizations, eq(t.organizations.id, t.processingBatches.orgId))
    .leftJoin(t.manifests, eq(t.manifests.id, t.processingBatches.manifestId))
    .where(all(eq(t.processingBatches.id, id), batchScope(u))).limit(1);
  if (!row) return null;
  const [credit] = await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.batchId, id));
  const [verifier] = row.b.verifiedBy ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, row.b.verifiedBy)) : [];
  const [processor] = row.b.processedBy ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, row.b.processedBy)) : [];
  return { ...row, credit: credit ?? null, verifierName: verifier?.name ?? null, processedByName: processor?.name ?? null };
}

/** Delivered loads at the user's facilities that still have material left to process. */
export async function listProcessable(u: SessionUser) {
  const rows = await db.select({
    id: t.manifests.id, code: t.manifests.code, stream: t.manifests.stream, receivedKg: t.manifests.receivedKg, facility: t.facilities.name,
    taken: sql<string>`coalesce((select sum(${t.processingBatches.receivedKg}) from ${t.processingBatches} where ${t.processingBatches.manifestId} = ${t.manifests.id}), 0)`,
  }).from(t.manifests)
    .innerJoin(t.facilities, eq(t.facilities.id, t.manifests.destinationFacilityId))
    .where(all(eq(t.manifests.status, 'delivered'), sql`${t.facilities.type} <> 'landfill'`, u.role === 'platform_admin' ? undefined : eq(t.facilities.orgId, u.orgId!)))
    .orderBy(desc(t.manifests.deliveredAt));
  return rows.map((r) => ({ ...r, remainingKg: Math.max(0, (r.receivedKg ?? 0) - Number(r.taken)) })).filter((r) => r.remainingKg > 0.5);
}

export async function listFacilities(u: SessionUser) {
  const rows = await db.select({ f: t.facilities, org: t.organizations.name }).from(t.facilities).innerJoin(t.organizations, eq(t.organizations.id, t.facilities.orgId)).orderBy(asc(t.facilities.name));
  return rows;
}

export async function facilitiesAccepting(stream: string) {
  return db.select({ id: t.facilities.id, name: t.facilities.name, type: t.facilities.type, org: t.organizations.name })
    .from(t.facilities).innerJoin(t.organizations, eq(t.organizations.id, t.facilities.orgId))
    .where(and(eq(t.facilities.status, 'operational'), sql`${stream} = any(${t.facilities.accepts})`));
}
