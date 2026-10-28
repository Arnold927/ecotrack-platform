import { and, eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import type { SessionUser } from '../../src/server/auth/session';
import { listCreditForSale, buyCredit } from '../../src/server/epr/market';
import { submitDeclaration, reviewDeclaration } from '../../src/server/epr/declarations';
import { recordPayment } from '../../src/server/finance/payments';
import { recordSubmission, registerCollector, verifySubmission, markPaid } from '../../src/server/epr/informal';
import { quarterOf } from '../../src/domain/epr';
import type { Seeded } from './core';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

export async function seedEpr(s: Seeded) {
  const { savanna, nuru, pro, krw, mpr, mukuru, greenbelt } = s.orgs;
  const nema = await as('nema@ecotrack.test'), savannaU = await as('producer@ecotrack.test'), recycler = await as('recycler@ecotrack.test'), cbo = await as('ngo@ecotrack.test'), recycler2 = await as('recycler2@ecotrack.test');

  const [proRow] = await db.insert(t.pros).values({ orgId: pro, wasteStreams: ['plastics', 'paper'], status: 'active' }).returning();
  const [pSav, pNuru] = await db.insert(t.producers).values([
    { orgId: savanna, brands: ['Savanna Cola', 'Savanna Water'], category: 'Beverages', proId: proRow.id, status: 'active', registeredAt: new Date(Date.now() - 200 * 864e5) },
    { orgId: nuru, brands: ['Nuru Soap', 'Nuru Care'], category: 'Household and personal care', proId: proRow.id, status: 'active', registeredAt: new Date(Date.now() - 150 * 864e5) },
  ]).returning();
  await db.insert(t.eprProducts).values([
    { producerId: pSav.id, sku: 'SAV-500', name: 'Savanna water 500 ml', material: 'PET', packagingType: 'Bottle', recyclabilityScore: 85, annualVolumeKg: 18000, hsCode: '3923.30' },
    { producerId: pSav.id, sku: 'SAV-CAP', name: 'Bottle caps', material: 'HDPE', packagingType: 'Cap', recyclabilityScore: 70, annualVolumeKg: 6000 },
    { producerId: pSav.id, sku: 'SAV-CAN', name: 'Savanna Cola 330 ml can', material: 'Aluminium', packagingType: 'Can', recyclabilityScore: 95, annualVolumeKg: 4000 },
    { producerId: pNuru.id, sku: 'NUR-SAC', name: 'Nuru detergent sachet', material: 'Multilayer / sachet', packagingType: 'Sachet', recyclabilityScore: 15, annualVolumeKg: 9000 },
    { producerId: pNuru.id, sku: 'NUR-BTL', name: 'Nuru liquid soap 1 L', material: 'HDPE', packagingType: 'Bottle', recyclabilityScore: 75, annualVolumeKg: 5000 },
  ]);
  await db.insert(t.fundAllocations).values([
    { category: 'Recovery infrastructure', sharePct: 40, note: 'Sorting lines, balers, composting capacity' },
    { category: 'Collection and logistics', sharePct: 30, note: 'Routes, vehicles, bins' },
    { category: 'Informal sector support', sharePct: 20, note: 'Payments, protective equipment, training' },
    { category: 'Awareness and administration', sharePct: 10 },
  ]);
  await db.insert(t.rewardCatalog).values([
    { name: 'Airtime KES 100', pointsCost: 100, kesValue: 100 }, { name: 'Protective gloves and boots', pointsCost: 250, kesValue: 800 },
    { name: 'Unga 2 kg', pointsCost: 150, kesValue: 280 }, { name: 'School stationery pack', pointsCost: 200, kesValue: 450 },
  ]);

  // Credits: the recycler lists some; Savanna buys four and uses them on last quarter's declaration.
  const now = new Date();
  const lastQ = quarterOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1)));
  const credits = await db.select({ c: t.recoveryCredits, stream: t.processingBatches.stream }).from(t.recoveryCredits).innerJoin(t.processingBatches, eq(t.processingBatches.id, t.recoveryCredits.batchId)).where(and(eq(t.recoveryCredits.ownerOrgId, krw), eq(t.recoveryCredits.status, 'issued'))).orderBy(t.recoveryCredits.createdAt);
  const rec = credits.filter((c) => c.stream === 'recyclable');
  for (const c of rec.slice(0, 5)) await listCreditForSale(recycler, c.c.id, 9500);
  const bought: string[] = [];
  for (const c of rec.slice(0, 4)) { await buyCredit(savannaU, c.c.id); bought.push(c.c.id); }
  const d1 = await submitDeclaration(savannaU, { period: lastQ, creditIds: bought, lines: [{ material: 'PET', tonnes: 4.5 }, { material: 'HDPE', tonnes: 1.5 }, { material: 'Aluminium', tonnes: 1 }] });
  await reviewDeclaration(nema, d1.id, 'approve');
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, (await db.select().from(t.eprDeclarations).where(eq(t.eprDeclarations.id, d1.id)))[0].invoiceId!));
  await recordPayment(nema, { invoiceId: inv.id, amount: Math.round(inv.total * 0.6), method: 'bank', reference: 'RTGS-88421' });
  // Nuru has declared and is waiting for review
  const nuruU = await as('producer2@ecotrack.test');
  await submitDeclaration(nuruU, { period: lastQ, creditIds: [], lines: [{ material: 'Multilayer / sachet', tonnes: 2.25 }, { material: 'HDPE', tonnes: 1.25 }] });

  // Informal sector: the Mukuru collective and its pickers
  const names: [string, string, 'waste_picker' | 'aggregator' | 'youth_group'][] = [
    ['Joseph Kamau', '0712 400 101', 'waste_picker'], ['Beatrice Atieno', '0722 400 102', 'waste_picker'], ['Hassan Mohamed', '0733 400 103', 'aggregator'], ['Mukuru Girls Cleanup Group', '0710 400 104', 'youth_group'], ['Samuel Kioko', '0701 400 105', 'waste_picker'], ['Lucy Wanjiru', '0745 400 106', 'waste_picker'],
  ];
  const cols = [];
  for (const [n, p, ty] of names) cols.push(await registerCollector(cbo, { name: n, phone: p, type: ty, location: 'Mukuru kwa Njenga' }));
  const facs = await db.select().from(t.facilities);
  const plant = facs.find((f) => f.orgId === mpr)!, mrf = facs.find((f) => f.type === 'mrf')!;
  const mats = ['PET', 'HDPE', 'Aluminium', 'Paper', 'LDPE film', 'PET', 'Mixed recyclables', 'Glass'];
  const done: string[] = [];
  for (let i = 0; i < 14; i++) {
    const c = cols[i % cols.length], m = mats[i % mats.length], kg = 18 + ((i * 37) % 160);
    const sub = await recordSubmission(i % 2 ? cbo : recycler2, { collectorId: c.id, facilityId: i % 3 === 0 ? mrf.id : plant.id, material: m, weightKg: kg + i / 10 });
    if (i < 11) { await verifySubmission(i % 3 === 0 ? recycler : recycler2, sub.id, 'verify'); if (i < 6) done.push(sub.id); }
  }
  await markPaid(cbo, done, 'MPESA-QJ41X9');

  // Partnerships
  const [o1, o2] = await db.insert(t.partnerOpportunities).values([
    { producerOrgId: savanna, title: 'Bottle take-back at Kasarani schools', description: 'We want a weekly PET and cap collection at ten schools in Kasarani, with an awareness session each term. We will pay per verified kilogram.', status: 'open' },
    { producerOrgId: nuru, title: 'Sachet collection and sorting hub', description: 'Looking for a community group to run a sorting point for detergent sachets in Mukuru, with transport to a processor.', status: 'open' },
  ]).returning();
  await db.insert(t.partnerApplications).values([
    { opportunityId: o1.id, orgId: greenbelt, kind: 'awareness', supportType: 'Schools programme, 12 trainers', message: 'We already run environmental clubs in 30 schools and can deliver the awareness sessions each term.', status: 'accepted' },
    { opportunityId: o2.id, orgId: mukuru, kind: 'sorting', supportType: '20 collectors and a sorting yard', message: 'Our collective has a yard in Mukuru kwa Njenga and 20 registered collectors, and we are ready to sort sachets.', status: 'pending' },
  ]);
}
