import { eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { computeBatch, netWeight } from '../../src/domain/carbon';
import { manifestContentHash, signatureHash } from '../../src/domain/manifest';
import { collectionCode, manifestCode, batchCode, ticketNo, tagToken, verifyToken } from '../../src/domain/codes';
import type { Seeded } from './core';
import { rng, mondayOf, addDays, eat } from './util';
import { audit } from '../../src/server/audit';

/**
 * The 8-week Kasarani pilot, entered exactly as written on the data collection sheets:
 * two collection runs per week, three streams. [recyclables, compost, landfill] in kg.
 * Stream totals: recyclables 4,577, compost 6,771, landfill 6,451.
 * The weekly totals handwritten on the sheets contain a few addition slips; the individual entries are the source of truth.
 */
const SHEETS: [number, number, number][][] = [
  [[246, 285, 324], [382, 350, 252]],
  [[327, 385, 408], [287, 473, 509]],
  [[386, 470, 418], [203, 500, 216]],
  [[588, 494, 370], [185, 565, 741]],
  [[318, 410, 267], [185, 395, 283]],
  [[227, 294, 589], [273, 170, 400]],
  [[211, 476, 421], [105, 424, 603]],
  [[343, 478, 354], [311, 602, 296]],
];

const STREAMS = ['recyclable', 'organic', 'general'] as const;

const SOURCES = [
  { name: 'Mwiki Market Traders', segment: 'market', lat: -1.2105, lon: 36.9170, plan: 'Market cluster' },
  { name: 'Githurai Court Apartments', segment: 'residential', lat: -1.2020, lon: 36.9080, plan: 'Estate shared' },
  { name: 'Zimmerman Estate Residents', segment: 'residential', lat: -1.2060, lon: 36.8870, plan: 'Estate shared' },
  { name: 'Kasarani Secondary School', segment: 'institution', lat: -1.2280, lon: 36.8950, plan: 'Institution' },
  { name: 'Sports View Flats', segment: 'residential', lat: -1.2240, lon: 36.9010, plan: 'Estate shared' },
  { name: 'Roysambu Food Hub', segment: 'commercial', lat: -1.2190, lon: 36.8860, plan: 'Commercial' },
];

export async function seedPilot(s: Seeded) {
  const rand = rng(20260826);
  const vwm = s.orgs.vwm, krw = s.orgs.krw, ncc = s.orgs.ncc;

  // Facilities
  const [mrf] = await db.insert(t.facilities).values({
    orgId: krw, type: 'mrf', name: 'Kasarani materials recovery facility', county: 'Nairobi', address: 'Kasarani, Nairobi',
    lat: -1.2210, lon: 36.8990, capacityKgPerDay: 12000, licenseNo: 'NEMA/RF/2024/0102', accepts: ['recyclable'],
  }).returning();
  const [compost] = await db.insert(t.facilities).values({
    orgId: krw, type: 'compost', name: 'Kasarani compost plant', county: 'Nairobi', address: 'Kasarani, Nairobi',
    lat: -1.2225, lon: 36.9005, capacityKgPerDay: 9000, licenseNo: 'NEMA/RF/2024/0103', accepts: ['organic'],
  }).returning();
  const [landfill] = await db.insert(t.facilities).values({
    orgId: ncc, type: 'landfill', name: 'Dandora dumpsite', county: 'Nairobi', address: 'Dandora, Nairobi',
    lat: -1.2480, lon: 36.8960, totalCapacityTonnes: 4_000_000, usedCapacityTonnes: 3_650_000, accepts: ['general'],
  }).returning();
  await db.insert(t.facilities).values({
    orgId: s.orgs.mpr, type: 'recycling', name: 'Mukuru plastics plant', county: 'Nairobi', address: 'Mukuru kwa Njenga, Nairobi',
    lat: -1.3070, lon: 36.8680, capacityKgPerDay: 6000, licenseNo: 'NEMA/RF/2023/0077', accepts: ['recyclable'],
  });
  const dest = { recyclable: mrf, organic: compost, general: landfill } as const;

  // Plans, clients, vehicles
  const plans = await db.insert(t.servicePlans).values([
    { orgId: vwm, name: 'Estate shared', segment: 'residential', priceKes: 60000, billing: 'per month', description: 'Weekly pickups of three streams for an estate or block.', features: ['Two pickups a week', 'Three-stream sorting', 'Monthly verified report'] },
    { orgId: vwm, name: 'Market cluster', segment: 'market', priceKes: 88000, billing: 'per month', description: 'For markets and traders associations.', features: ['Daily organics pickup', 'Recyclables buy-back'] },
    { orgId: vwm, name: 'Institution', segment: 'institution', priceKes: 72000, billing: 'per month', description: 'Schools and colleges, with learner awareness sessions.', features: ['Two pickups a week', 'Awareness session each term'] },
    { orgId: vwm, name: 'Commercial', segment: 'commercial', priceKes: 48000, billing: 'per month', description: 'Restaurants, offices and retail.', features: ['Pickups on request', 'Verified diversion report'] },
  ]).returning();
  const planId = (n: string) => plans.find((p) => p.name === n)!.id;

  const clients = await db.insert(t.clients).values(SOURCES.map((c) => ({
    orgId: vwm, name: c.name, segment: c.segment, planId: planId(c.plan), location: 'Kasarani, Nairobi', lat: c.lat, lon: c.lon,
    contactName: c.name.split(' ')[0] + ' office', contactEmail: null, contactPhone: null,
    portalUserId: c.name === 'Zimmerman Estate Residents' ? s.byEmail['client@ecotrack.test'] : null,
  }))).returning();

  const [truck] = await db.insert(t.vehicles).values([
    { orgId: vwm, reg: 'KDK 482T', type: 'truck', make: 'Isuzu', model: 'NQR', capacityKg: 5000, odometerKm: 84210, nemaPermitNo: 'NEMA/VP/2026/0345', nemaPermitExpiry: '2027-03-31', inspectionExpiry: '2027-01-15', insuranceExpiry: '2027-02-28', lat: -1.2196, lon: 36.8987 },
    { orgId: vwm, reg: 'KDM 117H', type: 'truck', make: 'Isuzu', model: 'FRR', capacityKg: 7000, odometerKm: 61430, nemaPermitNo: 'NEMA/VP/2026/0346', nemaPermitExpiry: '2027-03-31', inspectionExpiry: '2026-12-10', insuranceExpiry: '2027-02-28' },
    { orgId: vwm, reg: 'KCZ 903B', type: 'pickup', make: 'Toyota', model: 'Hilux', capacityKg: 1000, odometerKm: 132900, nemaPermitNo: 'NEMA/VP/2026/0347', nemaPermitExpiry: '2026-11-30', inspectionExpiry: '2026-11-20', insuranceExpiry: '2027-02-28' },
  ]).returning();

  const collectors = [s.byEmail['collector@ecotrack.test'], s.byEmail['collector2@ecotrack.test'], s.byEmail['collector3@ecotrack.test']];
  const collectorName = ['Peter Otieno', 'Mary Wanjiku', 'Hassan Abdi'];
  const recyclerUser = s.byEmail['recycler@ecotrack.test'];
  const verifier = s.byEmail['municipality@ecotrack.test'];
  const [factorMixed] = await db.select().from(t.emissionFactors).where(eq(t.emissionFactors.key, 'mixed_recyclables'));
  const [factorCompost] = await db.select().from(t.emissionFactors).where(eq(t.emissionFactors.key, 'organic_compost'));

  const start = addDays(mondayOf(new Date()), -56);
  const TARE = 4350;
  let pick = 0;

  for (let w = 0; w < 8; w++) {
    const tue = eat(addDays(start, w * 7 + 1), 9);
    const fri = eat(addDays(start, w * 7 + 4), 9);
    const runs = [tue, fri];

    for (let si = 0; si < 3; si++) {
      const stream = STREAMS[si];
      const f = dest[stream];
      const rows: { id: string; code: string; kg: number }[] = [];

      for (let r = 0; r < 2; r++) {
        const src = SOURCES[pick % SOURCES.length];
        const cl = clients[pick % clients.length];
        const who = pick % 3;
        pick++;
        const at = new Date(runs[r].getTime() + si * 25 * 60e3);
        const kgv = SHEETS[w][r][si];
        const code = collectionCode(at);
        const [c] = await db.insert(t.collections).values({
          code, orgId: vwm, clientId: cl.id, sourceName: src.name, collectorId: collectors[who], vehicleId: truck.id,
          stream, material: stream === 'recyclable' ? 'Mixed recyclables' : stream === 'organic' ? 'Food and garden waste' : 'Residual waste',
          weightKg: kgv, lat: src.lat + (rand() - 0.5) * 0.004, lon: src.lon + (rand() - 0.5) * 0.004, accuracyM: Math.round(8 + rand() * 17),
          collectedAt: at, syncedAt: at, clientRef: `pilot-w${w + 1}-r${r + 1}-${stream}`, tagToken: tagToken(), status: 'received', createdAt: at,
        }).returning({ id: t.collections.id });
        rows.push({ id: c.id, code, kg: kgv });
      }

      // One manifest per stream per week, covering both runs.
      const declared = rows.reduce((a, b) => a + b.kg, 0);
      const dispatched = new Date(runs[1].getTime() + 4 * 3600e3 + si * 40 * 60e3);
      const delivered = new Date(dispatched.getTime() + 55 * 60e3);
      const driver = collectorName[w % 3];
      const mcode = manifestCode(dispatched);
      const origin = 'Kasarani collection circuit: Mwiki, Githurai, Zimmerman, Roysambu';
      const content = {
        code: mcode, origin, destinationFacilityId: f.id, stream, physicalNature: stream === 'organic' ? 'Wet organic waste' : 'Loose solid waste',
        containers: Math.ceil(declared / 120), declaredKg: declared, vehicleReg: truck.reg, driverName: driver,
        transporterLicense: 'NEMA/TL/2024/0418', collectionCodes: rows.map((r) => r.code),
      };
      const contentHash = manifestContentHash(content);
      const factor = 0.985 + rand() * 0.027;
      const received = Math.round(declared * factor * 1000) / 1000;
      const batchVerified = w < 6; // the latest two weeks are still waiting for the independent check
      const isGeneral = stream === 'general';
      const closed = isGeneral || batchVerified;
      const verifiedAt = isGeneral ? new Date(delivered.getTime() + 20 * 60e3) : new Date(delivered.getTime() + (stream === 'organic' ? 3 : 1) * 864e5 + 2 * 864e5);
      const carrierAt = dispatched.toISOString();
      const disposerAt = delivered.toISOString();

      const [m] = await db.insert(t.manifests).values({
        code: mcode, orgId: vwm, vehicleId: truck.id, vehicleReg: truck.reg, driverId: collectors[w % 3], driverName: driver,
        transporterLicense: content.transporterLicense, originText: origin, originLat: -1.2196, originLon: 36.8987,
        destinationFacilityId: f.id, stream, physicalNature: content.physicalNature, containers: content.containers,
        declaredKg: declared, receivedKg: received, hazardous: false, status: closed ? 'verified' : 'delivered',
        dispatchedAt: dispatched, deliveredAt: delivered, verifiedAt: closed ? verifiedAt : null,
        carrierSignature: { name: driver, userId: collectors[w % 3], at: carrierAt, hash: signatureHash(contentHash, 'carrier', driver, carrierAt) },
        disposerSignature: { name: stream === 'general' ? 'Dandora gate clerk' : 'Janet Achieng', userId: stream === 'general' ? undefined : recyclerUser, at: disposerAt, hash: signatureHash(contentHash, 'disposer', stream === 'general' ? 'Dandora gate clerk' : 'Janet Achieng', disposerAt, { receivedKg: received }) },
        verifyToken: verifyToken(), contentHash, createdBy: collectors[w % 3], createdAt: dispatched,
      }).returning({ id: t.manifests.id });
      await audit({ orgId: vwm, userId: collectors[w % 3], action: 'manifest.dispatched', entity: 'manifest', entityId: m.id, detail: { code: mcode, declaredKg: declared, stream, destination: f.name, collections: rows.length }, at: dispatched });
      await audit({ orgId: f.orgId, userId: stream === 'general' ? null : recyclerUser, action: 'manifest.received', entity: 'manifest', entityId: m.id, detail: { code: mcode, declaredKg: declared, receivedKg: received }, at: delivered });
      if (stream === 'general') await audit({ orgId: ncc, userId: verifier, action: 'manifest.disposal_confirmed', entity: 'manifest', entityId: m.id, detail: { code: mcode }, at: new Date(delivered.getTime() + 20 * 60e3) });

      for (const r of rows) await db.update(t.collections).set({ manifestId: m.id, status: isGeneral ? 'received' : batchVerified ? 'processed' : 'received' }).where(eq(t.collections.id, r.id));

      await db.insert(t.weighbridgeTickets).values({
        ticketNo: ticketNo(delivered), facilityId: f.id, manifestId: m.id, vehicleReg: truck.reg, carrierName: 'Virgin Waste Man Ltd',
        wasteType: stream, grossKg: TARE + received, tareKg: TARE, netKg: netWeight(TARE + received, TARE), operatorId: stream === 'general' ? null : recyclerUser, weighedAt: delivered,
      });

      if (stream === 'general') continue; // disposal: no recovery batch

      // Processing batch for the two recovery streams.
      const isOrg = stream === 'organic';
      const residueShare = isOrg ? 0.05 + rand() * 0.03 : 0.1 + rand() * 0.06;
      const outShare = isOrg ? 0.38 + rand() * 0.06 : 0.84 - residueShare - rand() * 0.03;
      const residueKg = Math.round(received * residueShare * 1000) / 1000;
      const outputKg = Math.round(received * outShare * 1000) / 1000;
      const res = computeBatch({ receivedKg: received, outputKg, residueKg, factor: isOrg ? factorCompost : factorMixed });
      const verified = batchVerified;
      const done = new Date(delivered.getTime() + (isOrg ? 3 : 1) * 864e5);
      const bcode = batchCode(done);
      const [bt] = await db.insert(t.processingBatches).values({
        code: bcode, orgId: krw, facilityId: f.id, manifestId: m.id, supplierName: 'Virgin Waste Man Ltd', stream,
        material: isOrg ? 'Food and garden waste' : 'Mixed recyclables', receivedKg: received,
        method: isOrg ? 'Windrow composting' : 'Manual sort and bale',
        outputProduct: isOrg ? 'Finished compost' : 'Sorted bales (PET, HDPE, paper, metal)', outputKg, residueKg,
        residueReason: isOrg ? 'Non-compostable contamination' : 'Contaminated and mixed plastics', energyKwh: Math.round(received * (isOrg ? 0.02 : 0.05) * 10) / 10,
        diversionRate: res.diversionRate, co2eAvoidedKg: res.co2eAvoidedKg, ecoGrade: res.ecoGrade,
        status: verified ? 'verified' : 'processed', processedBy: recyclerUser, processedAt: done,
        verifiedBy: verified ? verifier : null, verifiedAt: verified ? new Date(done.getTime() + 2 * 864e5) : null, verifyToken: verifyToken(), createdAt: done,
      }).returning({ id: t.processingBatches.id });
      await audit({ orgId: krw, userId: recyclerUser, action: 'batch.recorded', entity: 'batch', entityId: bt.id, detail: { code: bcode, receivedKg: received, outputKg, residueKg, diversion: res.diversionRate }, at: done });
      if (verified) await audit({ orgId: ncc, userId: verifier, action: 'batch.verified', entity: 'batch', entityId: bt.id, detail: { code: bcode }, at: new Date(done.getTime() + 2 * 864e5) });
    }
  }
}
