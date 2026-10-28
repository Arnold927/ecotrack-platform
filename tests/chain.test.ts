import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { recordCollection } from '@/server/chain/collections';
import { createManifest, receiveManifest, disputeManifest, resolveDispute } from '@/server/chain/manifests';
import { recordBatch, verifyBatch } from '@/server/chain/processing';
import { verifyAuditChain } from '@/server/audit';
import { manifestContentHash, signatureHash } from '@/domain/manifest';
import { computeBatch, validateBatch, netWeight, gradeFor } from '@/domain/carbon';

async function userByEmail(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('domain maths', () => {
  it('computes diversion, avoided emissions and grade deterministically', () => {
    const r = computeBatch({ receivedKg: 1000, outputKg: 800, residueKg: 100, factor: { key: 'x', avoidedKgCo2ePerKg: 1.5 } });
    expect(r).toEqual({ diversionRate: 0.9, co2eAvoidedKg: 1200, ecoGrade: 'A' });
    expect(gradeFor(0.3)).toBe('E');
    expect(computeBatch({ receivedKg: 500, outputKg: 0, residueKg: 500 }).diversionRate).toBe(0);
  });
  it('rejects batches that create mass', () => {
    expect(validateBatch({ receivedKg: 100, outputKg: 90, residueKg: 30 })?.message).toMatch(/more than was received/);
    expect(validateBatch({ receivedKg: 100, outputKg: 80, residueKg: 10 })).toBeNull();
  });
  it('requires gross to exceed tare', () => {
    expect(netWeight(5000, 4350)).toBe(650);
    expect(() => netWeight(4000, 4350)).toThrow();
  });
  it('binds signatures to content so edits are detectable', () => {
    const c = { code: 'M1', origin: 'A', destinationFacilityId: 'F', stream: 'organic', physicalNature: 'x', containers: 1, declaredKg: 100, vehicleReg: 'K', driverName: 'D', transporterLicense: 'L', collectionCodes: ['b', 'a'] };
    const h = manifestContentHash(c);
    expect(manifestContentHash({ ...c, collectionCodes: ['a', 'b'] })).toBe(h);
    expect(manifestContentHash({ ...c, declaredKg: 101 })).not.toBe(h);
    expect(signatureHash(h, 'carrier', 'D', 't')).not.toBe(signatureHash(manifestContentHash({ ...c, declaredKg: 101 }), 'carrier', 'D', 't'));
  });
});

describe('chain of custody end to end', () => {
  let collector: SessionUser, admin: SessionUser, recycler: SessionUser, city: SessionUser, nema: SessionUser, vehicleId: string, mrfId: string, landfillId: string;
  beforeAll(async () => {
    collector = await userByEmail('collector@ecotrack.test'); admin = await userByEmail('administrator@ecotrack.test');
    recycler = await userByEmail('recycler@ecotrack.test'); city = await userByEmail('municipality@ecotrack.test'); nema = await userByEmail('nema@ecotrack.test');
    vehicleId = (await db.select().from(t.vehicles).where(eq(t.vehicles.reg, 'KDK 482T')))[0].id;
    mrfId = (await db.select().from(t.facilities).where(eq(t.facilities.type, 'mrf')))[0].id;
    landfillId = (await db.select().from(t.facilities).where(eq(t.facilities.type, 'landfill')))[0].id;
  });

  it('records a pickup once even when the phone retries', async () => {
    const ref = 'test-ref-' + Math.random().toString(36).slice(2);
    const a = await recordCollection(collector, { clientRef: ref, stream: 'recyclable', weightKg: 120.5 });
    const b = await recordCollection(collector, { clientRef: ref, stream: 'recyclable', weightKg: 120.5 });
    expect(a.duplicate).toBe(false); expect(b.duplicate).toBe(true);
    expect(b.row.id).toBe(a.row.id);
    expect(a.row.tagToken).toMatch(/^T[A-Z0-9]{9}$/);
  });
  it('rejects absurd or future-dated pickups', async () => {
    await expect(recordCollection(collector, { clientRef: 'x'.repeat(10) + 'a', stream: 'general', weightKg: 0 })).rejects.toThrow();
    await expect(recordCollection(collector, { clientRef: 'y'.repeat(10) + 'b', stream: 'general', weightKg: 100, collectedAt: new Date(Date.now() + 3600e3).toISOString() })).rejects.toThrow(/future/);
  });

  it('runs collect → manifest → weigh → process → verify → credit', async () => {
    const c1 = await recordCollection(collector, { clientRef: 'e2e-1-' + Date.now(), stream: 'recyclable', weightKg: 300 });
    const c2 = await recordCollection(collector, { clientRef: 'e2e-2-' + Date.now(), stream: 'recyclable', weightKg: 200 });
    const m = await createManifest(collector, { collectionIds: [c1.row.id, c2.row.id], destinationFacilityId: mrfId, vehicleId });
    expect(m.declaredKg).toBe(500);
    expect(m.status).toBe('in_transit');
    expect(m.carrierSignature?.hash).toHaveLength(64);

    // the same pickups cannot go on a second manifest
    await expect(createManifest(collector, { collectionIds: [c1.row.id], destinationFacilityId: mrfId, vehicleId })).rejects.toThrow(/already on a manifest/);
    // processing before weighing is refused
    await expect(recordBatch(recycler, { manifestId: m.id, material: 'xx', method: 'yy', receivedKg: 500, outputKg: 400, residueKg: 50 })).rejects.toThrow(/Weigh the load in/);
    // a different organisation cannot receive it
    await expect(receiveManifest(await userByEmail('recycler2@ecotrack.test'), { manifestId: m.id, grossKg: 5000, tareKg: 4500 })).rejects.toThrow(/different facility/);

    const rec = await receiveManifest(recycler, { manifestId: m.id, grossKg: 4850, tareKg: 4350 });
    expect(rec.manifest.receivedKg).toBe(500);
    expect(rec.variancePct).toBe(0);
    await expect(receiveManifest(recycler, { manifestId: m.id, grossKg: 4850, tareKg: 4350 })).rejects.toThrow(/cannot be received/);

    const b = await recordBatch(recycler, { manifestId: m.id, material: 'Mixed recyclables', method: 'Sort and bale', receivedKg: 500, outputKg: 430, residueKg: 60 });
    expect(b.diversionRate).toBe(0.88);
    expect(b.ecoGrade).toBe('B');
    expect(b.co2eAvoidedKg).toBe(602);
    // can't take more than was received across batches
    await expect(recordBatch(recycler, { manifestId: m.id, material: 'xx', method: 'yy', receivedKg: 100, outputKg: 50, residueKg: 10 })).rejects.toThrow(/left to process/);

    // no credit before verification
    expect(await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.batchId, b.id))).toHaveLength(0);
    // the processor cannot verify its own batch
    await expect(verifyBatch(recycler, b.id)).rejects.toThrow(/permission/);
    await expect(verifyBatch(admin, b.id)).rejects.toThrow(/permission/);
    // even someone with verify rights cannot verify a batch their own organisation processed
    const insider: SessionUser = { ...nema, id: nema.id, orgId: recycler.orgId };
    await expect(verifyBatch(insider, b.id)).rejects.toThrow(/outside the organisation/);
    const v = await verifyBatch(city, b.id);
    expect(v.status).toBe('verified');
    const credits = await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.batchId, b.id));
    expect(credits).toHaveLength(1);
    expect(credits[0].tonnes).toBe(0.43);
    await expect(verifyBatch(city, b.id)).rejects.toThrow(/already verified/);

    const [mm] = await db.select().from(t.manifests).where(eq(t.manifests.id, m.id));
    expect(mm.status).toBe('verified');
    const cols = await db.select().from(t.collections).where(eq(t.collections.manifestId, m.id));
    expect(cols.every((c) => c.status === 'processed')).toBe(true);
    expect((await verifyAuditChain()).ok).toBe(true);
  });

  it('refuses expired vehicle permits, wrong-stream destinations and mixed streams', async () => {
    const o = await recordCollection(collector, { clientRef: 'mix-1-' + Date.now(), stream: 'organic', weightKg: 50 });
    const r = await recordCollection(collector, { clientRef: 'mix-2-' + Date.now(), stream: 'recyclable', weightKg: 50 });
    await expect(createManifest(collector, { collectionIds: [o.row.id, r.row.id], destinationFacilityId: mrfId, vehicleId })).rejects.toThrow(/one waste stream/);
    await expect(createManifest(collector, { collectionIds: [o.row.id], destinationFacilityId: mrfId, vehicleId })).rejects.toThrow(/does not accept/);
    await db.update(t.vehicles).set({ nemaPermitExpiry: '2020-01-01' }).where(eq(t.vehicles.id, vehicleId));
    await expect(createManifest(collector, { collectionIds: [r.row.id], destinationFacilityId: mrfId, vehicleId })).rejects.toThrow(/expired NEMA permit/);
    await db.update(t.vehicles).set({ nemaPermitExpiry: '2027-03-31' }).where(eq(t.vehicles.id, vehicleId));
  });

  it('handles disputes and keeps disposal separate from recovery', async () => {
    const g = await recordCollection(collector, { clientRef: 'disp-1-' + Date.now(), stream: 'general', weightKg: 400 });
    const m = await createManifest(collector, { collectionIds: [g.row.id], destinationFacilityId: landfillId, vehicleId });
    await expect(disputeManifest(await userByEmail('funder@ecotrack.test'), m.id, 'not my business')).rejects.toThrow(/Only the carrier/);
    await disputeManifest(collector, m.id, 'Scale reading looks wrong');
    await expect(resolveDispute(collector, m.id, 'delivered', 'x')).rejects.toThrow(/cannot resolve/);
    await resolveDispute(nema, m.id, 'delivered', 'Re-weighed');
    const [back] = await db.select().from(t.manifests).where(eq(t.manifests.id, m.id));
    expect(back.status).toBe('in_transit');
    await receiveManifest(city, { manifestId: m.id, grossKg: 4770, tareKg: 4350 });
    await expect(recordBatch({ ...city, role: 'platform_admin' }, { manifestId: m.id, material: 'xx', method: 'yy', receivedKg: 400, outputKg: 0, residueKg: 400 })).rejects.toThrow(/Disposal sites/);
  });
});
