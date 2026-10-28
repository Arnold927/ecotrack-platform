import 'server-only';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { notify } from '../notify';
import { manifestCode, ticketNo, verifyToken } from '@/domain/codes';
import { manifestContentHash, signatureHash, type ManifestContent } from '@/domain/manifest';
import { netWeight, weightVariancePct } from '@/domain/carbon';
import { ensure } from '../auth/guard';

export const createManifestInput = z.object({
  collectionIds: z.preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : [v]), z.array(z.string().uuid()).min(1, 'Choose at least one pickup.')),
  destinationFacilityId: z.string().uuid('Choose where the load is going.'),
  vehicleId: z.string().uuid('Choose a vehicle.'),
  driverId: z.string().uuid().optional().nullable(),
  containers: z.coerce.number().int().min(1).max(500).optional(),
  physicalNature: z.string().max(80).optional(),
  originText: z.string().max(200).optional(),
});

const today = () => new Date().toISOString().slice(0, 10);

export async function createManifest(user: SessionUser, raw: z.input<typeof createManifestInput>) {
  ensure(user, 'manifests:write');
  const input = createManifestInput.parse(raw);
  if (!user.orgId) throw new UserError('Your account is not linked to an organisation.');
  const orgId = user.orgId;

  return db.transaction(async (tx) => {
    const cols = await tx.select().from(t.collections).where(and(inArray(t.collections.id, input.collectionIds), eq(t.collections.orgId, orgId))).for('update');
    if (cols.length !== new Set(input.collectionIds).size) throw new UserError('Some pickups were not found in your organisation.');
    if (cols.some((c) => c.manifestId || c.status !== 'collected')) throw new UserError('Some pickups are already on a manifest.');
    const streams = new Set(cols.map((c) => c.stream));
    if (streams.size > 1) throw new UserError('A manifest carries one waste stream. Split mixed streams into separate manifests.');
    const stream = cols[0].stream;

    const [fac] = await tx.select().from(t.facilities).where(eq(t.facilities.id, input.destinationFacilityId)).limit(1);
    if (!fac || fac.status !== 'operational') throw new UserError('That facility is not accepting loads.');
    if (!fac.accepts.includes(stream)) throw new UserError(`${fac.name} does not accept ${stream} waste.`);

    const [veh] = await tx.select().from(t.vehicles).where(and(eq(t.vehicles.id, input.vehicleId), eq(t.vehicles.orgId, orgId))).limit(1);
    if (!veh) throw new UserError('That vehicle is not in your fleet.');
    if (veh.status !== 'active') throw new UserError(`${veh.reg} is not active.`);
    if (veh.nemaPermitExpiry && veh.nemaPermitExpiry < today()) throw new UserError(`${veh.reg} has an expired NEMA permit (${veh.nemaPermitExpiry}). Renew it before dispatch.`);

    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, orgId)).limit(1);
    let driverName = user.name, driverId: string | null = user.id;
    if (input.driverId) {
      const [d] = await tx.select().from(t.users).where(and(eq(t.users.id, input.driverId), eq(t.users.orgId, orgId))).limit(1);
      if (!d) throw new UserError('That driver is not in your organisation.');
      driverName = d.name; driverId = d.id;
    }

    const declaredKg = Math.round(cols.reduce((a, c) => a + c.weightKg, 0) * 1000) / 1000;
    if (declaredKg > veh.capacityKg * 1.1 && veh.capacityKg > 0) throw new UserError(`The load is ${declaredKg} kg but ${veh.reg} carries ${veh.capacityKg} kg.`);

    const now = new Date();
    const code = manifestCode(now);
    const origin = input.originText ?? ([...new Set(cols.map((c) => c.sourceName).filter(Boolean))].slice(0, 4).join(', ') || org.address || 'Collection round');
    const content: ManifestContent = {
      code, origin, destinationFacilityId: fac.id, stream, physicalNature: input.physicalNature ?? (stream === 'organic' ? 'Wet organic waste' : 'Loose solid waste'),
      containers: input.containers ?? Math.max(1, Math.ceil(declaredKg / 120)), declaredKg, vehicleReg: veh.reg, driverName,
      transporterLicense: org.licenseNo ?? null, collectionCodes: cols.map((c) => c.code),
    };
    const contentHash = manifestContentHash(content);
    const at = now.toISOString();
    const [m] = await tx.insert(t.manifests).values({
      code, orgId, vehicleId: veh.id, vehicleReg: veh.reg, driverId, driverName, transporterLicense: content.transporterLicense,
      originText: origin, destinationFacilityId: fac.id, stream, physicalNature: content.physicalNature, containers: content.containers,
      declaredKg, hazardous: stream === 'hazardous', status: 'in_transit', dispatchedAt: now,
      carrierSignature: { name: user.name, userId: user.id, at, hash: signatureHash(contentHash, 'carrier', user.name, at) },
      verifyToken: verifyToken(), contentHash, createdBy: user.id,
    }).returning();
    await tx.update(t.collections).set({ manifestId: m.id, status: 'in_transit' }).where(inArray(t.collections.id, cols.map((c) => c.id)));
    await audit({ orgId, userId: user.id, action: 'manifest.dispatched', entity: 'manifest', entityId: m.id, detail: { code, declaredKg, stream, destination: fac.name, collections: cols.length } }, tx);
    await notify({ orgId: fac.orgId, title: `Incoming load ${code}`, body: `${declaredKg} kg of ${stream} from ${org.name}`, href: `/manifests/${m.id}`, kind: 'incoming' }, tx);
    return m;
  });
}

export const receiveInput = z.object({
  manifestId: z.string().uuid(),
  grossKg: z.coerce.number().positive('Enter the gross weight.'),
  tareKg: z.coerce.number().min(0, 'Tare cannot be negative.'),
  note: z.string().max(300).optional(),
});

/** Weigh a load in at the destination facility and sign for it. */
export async function receiveManifest(user: SessionUser, raw: z.input<typeof receiveInput>) {
  ensure(user, 'manifests:receive');
  const input = receiveInput.parse(raw);
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, input.manifestId)).for('update');
    if (!m) throw new UserError('Manifest not found.');
    const [fac] = await tx.select().from(t.facilities).where(eq(t.facilities.id, m.destinationFacilityId));
    if (user.role !== 'platform_admin' && fac.orgId !== user.orgId) throw new UserError('This load is addressed to a different facility.');
    if (m.status !== 'in_transit') throw new UserError(`This manifest is ${m.status.replace('_', ' ')} and cannot be received.`);

    let net: number;
    try { net = netWeight(input.grossKg, input.tareKg); } catch (e) { throw new UserError((e as Error).message); }

    const now = new Date(), at = now.toISOString();
    const hash = signatureHash(m.contentHash!, 'disposer', user.name, at, { receivedKg: net });
    await tx.insert(t.weighbridgeTickets).values({
      ticketNo: ticketNo(now), facilityId: fac.id, manifestId: m.id, vehicleReg: m.vehicleReg ?? 'unknown', carrierName: null,
      wasteType: m.stream, grossKg: input.grossKg, tareKg: input.tareKg, netKg: net, operatorId: user.id, weighedAt: now,
    });
    const [u] = await tx.update(t.manifests).set({
      receivedKg: net, status: 'delivered', deliveredAt: now, disposerSignature: { name: user.name, userId: user.id, at, hash },
    }).where(eq(t.manifests.id, m.id)).returning();
    await tx.update(t.collections).set({ status: 'received' }).where(eq(t.collections.manifestId, m.id));
    const variance = weightVariancePct(m.declaredKg, net);
    await audit({ orgId: user.orgId, userId: user.id, action: 'manifest.received', entity: 'manifest', entityId: m.id, detail: { code: m.code, declaredKg: m.declaredKg, receivedKg: net, variancePct: variance } }, tx);
    await notify({ orgId: m.orgId, title: `${m.code} received`, body: `${net} kg weighed in at ${fac.name} (${variance > 0 ? '+' : ''}${variance}% vs declared)`, href: `/manifests/${m.id}`, kind: 'received' }, tx);
    return { manifest: u, variancePct: variance };
  });
}

export async function disputeManifest(user: SessionUser, manifestId: string, reason: string) {
  if (reason.trim().length < 5) throw new UserError('Say what is wrong in a few words.');
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, manifestId)).for('update');
    if (!m) throw new UserError('Manifest not found.');
    const [fac] = await tx.select().from(t.facilities).where(eq(t.facilities.id, m.destinationFacilityId));
    const involved = user.role === 'platform_admin' || user.role === 'nema_officer' || user.orgId === m.orgId || user.orgId === fac.orgId;
    if (!involved) throw new UserError('Only the carrier, the receiving facility or the regulator can dispute a manifest.');
    if (!['in_transit', 'delivered'].includes(m.status)) throw new UserError('Only manifests in transit or delivered can be disputed.');
    await tx.update(t.manifests).set({ status: 'disputed', disputeReason: reason.trim() }).where(eq(t.manifests.id, m.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'manifest.disputed', entity: 'manifest', entityId: m.id, detail: { code: m.code, reason: reason.trim() } }, tx);
    for (const orgId of new Set([m.orgId, fac.orgId])) if (orgId !== user.orgId) await notify({ orgId, title: `${m.code} disputed`, body: reason.trim(), href: `/manifests/${m.id}`, kind: 'dispute' }, tx);
  });
}

export async function resolveDispute(user: SessionUser, manifestId: string, outcome: 'delivered' | 'cancelled', note: string) {
  if (!['nema_officer', 'platform_admin', 'administrator'].includes(user.role)) throw new UserError('You cannot resolve disputes.');
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, manifestId)).for('update');
    if (!m || m.status !== 'disputed') throw new UserError('This manifest is not in dispute.');
    if (user.role === 'administrator' && user.orgId !== m.orgId) throw new UserError('Only the carrier organisation or the regulator can resolve this.');
    const next = outcome === 'delivered' && m.receivedKg == null ? 'in_transit' : outcome;
    await tx.update(t.manifests).set({ status: next, disputeReason: `${m.disputeReason ?? ''} | Resolved: ${note}`.trim() }).where(eq(t.manifests.id, m.id));
    if (outcome === 'cancelled') await tx.update(t.collections).set({ status: 'collected', manifestId: null }).where(eq(t.collections.manifestId, m.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'manifest.dispute_resolved', entity: 'manifest', entityId: m.id, detail: { outcome: next, note } }, tx);
  });
}

/** For general waste that ends in disposal: the site operator confirms it landed, which closes the record. */
export async function confirmDisposal(user: SessionUser, manifestId: string) {
  ensure(user, 'manifests:receive');
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, manifestId)).for('update');
    if (!m || m.status !== 'delivered') throw new UserError('Only delivered manifests can be confirmed.');
    const [fac] = await tx.select().from(t.facilities).where(eq(t.facilities.id, m.destinationFacilityId));
    if (fac.type !== 'landfill') throw new UserError('Recovery loads are closed when their processing batch is verified.');
    if (user.role !== 'platform_admin' && user.orgId !== fac.orgId && user.role !== 'nema_officer') throw new UserError('Only the disposal site operator or the regulator can confirm disposal.');
    await tx.update(t.manifests).set({ status: 'verified', verifiedAt: new Date() }).where(eq(t.manifests.id, m.id));
    await tx.update(t.facilities).set({ usedCapacityTonnes: sql`${t.facilities.usedCapacityTonnes} + ${(m.receivedKg ?? 0) / 1000}` }).where(eq(t.facilities.id, fac.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'manifest.disposal_confirmed', entity: 'manifest', entityId: m.id, detail: { code: m.code } }, tx);
  });
}
