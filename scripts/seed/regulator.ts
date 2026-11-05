import { eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { audit } from '../../src/server/audit';
import { issueInvoice } from '../../src/server/finance/invoices';
import { mintCreditForBatch } from '../../src/server/epr/credits';
import { verifyToken } from '../../src/domain/codes';
import type { Seeded } from './core';
import { addDays } from './util';

const day = (n: number) => addDays(new Date(), n).toISOString().slice(0, 10);

export async function seedRegulator(s: Seeded) {
  const { vwm, mtaani, krw, mpr, ncc, nema, mukuru } = s.orgs;
  const nemaUser = s.byEmail['nema@ecotrack.test'], muniUser = s.byEmail['municipality@ecotrack.test'], resident = s.byEmail['resident@ecotrack.test'];

  // Zones the city is divided into
  const zones = await db.insert(t.zones).values([
    { orgId: ncc, name: 'Kisauni', population: 28000, areaKm2: 19, lat: -4.0050, lon: 39.7050, radiusM: 2800 },
    { orgId: ncc, name: 'Kongowea', population: 21000, areaKm2: 12, lat: -4.0044, lon: 39.6923, radiusM: 2200 },
    { orgId: ncc, name: 'Bamburi and Mtopanga', population: 34000, areaKm2: 15, lat: -3.9914, lon: 39.7183, radiusM: 2500 },
    { orgId: ncc, name: 'Changamwe', population: 42000, areaKm2: 26, lat: -4.0220, lon: 39.6100, radiusM: 3500 },
    { orgId: ncc, name: 'Likoni', population: 55000, areaKm2: 9, lat: -4.0900, lon: 39.6600, radiusM: 2000 },
  ]).returning();
  const zone = (n: string) => zones.find((z) => z.name.startsWith(n))!.id;

  // Licences. One is close to expiry and one has already lapsed, so the attention lists have something real to show.
  const lic = async (orgId: string, type: string, number: string, issued: number, expires: number, status = 'active') =>
    (await db.insert(t.licenses).values({ number, orgId, licenseType: type, status, issuedAt: day(issued), expiresAt: day(expires), verifyToken: verifyToken() }).returning())[0];
  await lic(vwm, 'transporter', 'NEMA/TL/2024/0418', -341, 24);
  await lic(mtaani, 'transporter', 'NEMA/TL/2023/0231', -165, 200);
  await lic(krw, 'facility', 'NEMA/RF/2024/0102', -65, 300);
  await lic(mpr, 'facility', 'NEMA/RF/2023/0077', -375, -10);
  await lic(ncc, 'disposal', 'NEMA/DS/2022/0009', -200, 165);

  // Applications: one renewal waiting on NEMA, one sent back for more information
  await db.insert(t.licenseApplications).values([
    { code: 'LA-' + day(-3).slice(2).replace(/-/g, '') + '-K7PD', applicantOrgId: vwm, licenseType: 'transporter', kind: 'renewal', status: 'submitted', details: { activity: 'Collect and transport mixed municipal waste in Kisauni, Kongowea and Bamburi.', premises: 'Kisauni, Mombasa', fleetSize: 3 }, submittedBy: s.byEmail['administrator@ecotrack.test'], createdAt: addDays(new Date(), -3) },
    { code: 'LA-' + day(-9).slice(2).replace(/-/g, '') + '-M3XW', applicantOrgId: mpr, licenseType: 'facility', kind: 'renewal', status: 'more_info', details: { activity: 'Sort, bale and shred post-consumer plastics.', premises: 'Ukunda, Kwale' }, decisionNote: 'Please attach the latest effluent test results and the fire safety certificate.', decidedBy: nemaUser, decidedAt: addDays(new Date(), -5), submittedBy: s.byEmail['recycler2@ecotrack.test'], createdAt: addDays(new Date(), -9) },
  ]);

  // Inspections
  const facilities = await db.select().from(t.facilities);
  const mrf = facilities.find((f) => f.type === 'mrf')!;
  const plant = facilities.find((f) => f.name.startsWith('Ukunda'))!;
  const mk = (code: string, org: string, facility: string | null, inspector: string, when: number, status: string, result: string | null, checklist: Record<string, boolean>, findings: string | null, actions: string | null) =>
    ({ code, targetOrgId: org, facilityId: facility, inspectorId: inspector, scheduledFor: day(when), status, result, checklist, findings, actions, completedAt: status === 'completed' ? addDays(new Date(), when) : null });
  const OP = ['Transporter licence displayed and valid', 'Every vehicle carries a current NEMA permit', 'Waste is separated at source', 'Signed manifests travel with each load', 'Crew wear protective equipment', 'Vehicles are covered and do not spill'];
  const RF = ['Facility licence displayed and valid', 'Weighbridge is calibrated', 'Incoming loads are recorded against manifests', 'Residue is stored and disposed of lawfully', 'Fire safety equipment is in place', 'Staff have protective equipment and training', 'Effluent and runoff are controlled'];
  const all = (items: string[], miss: number[] = []) => Object.fromEntries(items.map((k, i) => [k, !miss.includes(i)]));
  const [, , insFail] = await db.insert(t.inspections).values([
    mk('INS-' + day(-60).slice(2).replace(/-/g, '') + '-A4RT', vwm, null, nemaUser, -60, 'completed', 'pass', all(OP), 'Fleet and records in order.', null),
    mk('INS-' + day(-35).slice(2).replace(/-/g, '') + '-H9WE', mtaani, null, nemaUser, -35, 'completed', 'conditional', all(OP, [1, 5]), 'Two vehicles without a displayed permit. One truck leaking.', 'Display permits in every cab and repair the tailgate seal within 14 days.'),
    mk('INS-' + day(-12).slice(2).replace(/-/g, '') + '-P2NB', mpr, plant.id, nemaUser, -12, 'completed', 'fail', all(RF, [3, 4, 6]), 'Residue stacked outside the shed, no working extinguishers, runoff reaching the drain.', 'Move residue under cover, service extinguishers and install a settling pit.'),
    mk('INS-' + day(9).slice(2).replace(/-/g, '') + '-C6YT', krw, mrf.id, nemaUser, 9, 'scheduled', null, {}, null, null),
    mk('INS-' + day(-2).slice(2).replace(/-/g, '') + '-D8QK', krw, mrf.id, muniUser, -2, 'scheduled', null, {}, null, null),
  ]).returning();

  // Enforcement: the failed inspection led to a case and an invoiced penalty
  const [cs] = await db.insert(t.enforcementCases).values({
    code: 'ENF-' + day(-11).slice(2).replace(/-/g, '') + '-W5LM', targetOrgId: mpr, inspectionId: insFail.id, violation: 'Residue stored in the open, no working fire extinguishers, runoff reaching the public drain.', severity: 'major', status: 'notice_issued', penaltyKes: 50000, dueAt: day(3),
    timeline: [{ at: addDays(new Date(), -11).toISOString(), by: 'Daniel Mwangi', event: 'Case opened' }, { at: addDays(new Date(), -10).toISOString(), by: 'Daniel Mwangi', event: 'Notice issued: fix within 14 days' }, { at: addDays(new Date(), -6).toISOString(), by: 'Moses Karanja', event: 'Reply from operator: extinguishers serviced, shed roof ordered.' }],
  }).returning();
  await db.insert(t.enforcementCases).values({
    code: 'ENF-' + day(-70).slice(2).replace(/-/g, '') + '-B2CN', targetOrgId: mtaani, violation: 'Operated a vehicle without a displayed permit.', severity: 'minor', status: 'resolved', penaltyKes: 0, dueAt: day(-56), resolution: 'Penalty waived. Permit shown on later inspection.',
    timeline: [{ at: addDays(new Date(), -70).toISOString(), by: 'Daniel Mwangi', event: 'Case opened' }, { at: addDays(new Date(), -58).toISOString(), by: 'Daniel Mwangi', event: 'Penalty waived: first offence, permit shown.' }],
  });
  void cs;

  // City contracts
  await db.insert(t.contracts).values([
    { municipalityOrgId: ncc, contractorOrgId: vwm, zoneId: zone('Kisauni'), scope: 'Door-to-door collection and transport of segregated waste, Kisauni and Kongowea', startsOn: day(-200), endsOn: day(165), targetResponseHours: 24, targetCoveragePct: 95, annualFeeKes: 4_800_000 },
    { municipalityOrgId: ncc, contractorOrgId: mtaani, zoneId: zone('Changamwe'), scope: 'Collection of market and estate waste in Changamwe', startsOn: day(-120), endsOn: day(245), targetResponseHours: 48, targetCoveragePct: 90, annualFeeKes: 3_600_000 },
    { municipalityOrgId: ncc, contractorOrgId: mukuru, zoneId: zone('Likoni'), scope: 'Community collection and sorting, Likoni', startsOn: day(-60), endsOn: day(305), targetResponseHours: 48, targetCoveragePct: 85, annualFeeKes: 1_200_000 },
  ]);

  // Citizen reports
  const R = (n: number, h = 0) => new Date(Date.now() - n * 864e5 - h * 36e5);
  const rows: { type: string; loc: string; lat: number; lon: number; zone: string; status: string; priority: string; assigned?: string; ageD: number; respH?: number; resolveH?: number; rating?: number; details?: string }[] = [
    { type: 'illegal_dumping', loc: 'Behind Mtopanga market stalls', lat: -3.9963, lon: 39.7238, zone: 'Bamburi', status: 'in_progress', priority: 'normal', assigned: vwm, ageD: 2, respH: 5 },
    { type: 'overflowing_bin', loc: 'Mkomani roundabout', lat: -3.9916, lon: 39.6932, zone: 'Kongowea', status: 'assigned', priority: 'normal', assigned: vwm, ageD: 1, respH: 3 },
    { type: 'burning', loc: 'Mtopanga riverbank', lat: -3.9862, lon: 39.7094, zone: 'Bamburi', status: 'new', priority: 'high', ageD: 3 },
    { type: 'missed_pickup', loc: 'Sea View Flats gate', lat: -4.0096, lon: 39.7075, zone: 'Kisauni', status: 'acknowledged', priority: 'normal', ageD: 2, respH: 20 },
    { type: 'blocked_drain', loc: 'Kisauni Road near the stadium', lat: -4.0085, lon: 39.7040, zone: 'Kisauni', status: 'assigned', priority: 'high', assigned: vwm, ageD: 1, respH: 2 },
    { type: 'illegal_dumping', loc: 'Changamwe Magongo estate, lane 4', lat: -4.0213, lon: 39.6162, zone: 'Changamwe', status: 'resolved', priority: 'normal', assigned: mtaani, ageD: 9, respH: 8, resolveH: 52, rating: 4 },
    { type: 'overflowing_bin', loc: 'Likoni market', lat: -4.0869, lon: 39.6675, zone: 'Likoni', status: 'resolved', priority: 'normal', assigned: mukuru, ageD: 12, respH: 30, resolveH: 70, rating: 5 },
    { type: 'hazardous', loc: 'Kongowea, near the garage', lat: -4.0042, lon: 39.6895, zone: 'Kongowea', status: 'new', priority: 'high', ageD: 0, details: 'Used oil drums left by the roadside.' },
    { type: 'missed_pickup', loc: 'Bamburi Court Apartments', lat: -3.9873, lon: 39.7146, zone: 'Bamburi', status: 'resolved', priority: 'normal', assigned: vwm, ageD: 6, respH: 4, resolveH: 20, rating: 5 },
    { type: 'illegal_dumping', loc: 'Likoni, near the stage', lat: -4.0918, lon: 39.6588, zone: 'Likoni', status: 'in_progress', priority: 'normal', assigned: mukuru, ageD: 5, respH: 40 },
    { type: 'other', loc: 'Kisauni Secondary School gate', lat: -4.0135, lon: 39.7012, zone: 'Kisauni', status: 'resolved', priority: 'low', assigned: vwm, ageD: 14, respH: 6, resolveH: 30, rating: 3, details: 'Recycling bins removed after a clean-up day.' },
  ];
  for (const [i, r] of rows.entries()) {
    const created = R(r.ageD, i);
    const [rep] = await db.insert(t.citizenReports).values({
      code: `CR-${created.toISOString().slice(2, 10).replace(/-/g, '')}-${['K2NT', 'R8WD', 'F4HM', 'Z9CB', 'N3PX', 'T7JA', 'Q5VE', 'W2LG', 'D6SK', 'X8RN', 'G4YC'][i]}`,
      municipalityOrgId: ncc, reporterId: resident, contactEmail: 'resident@ecotrack.test', type: r.type, details: r.details ?? null, locationText: r.loc, lat: r.lat, lon: r.lon, status: r.status, priority: r.priority,
      zoneId: zone(r.zone), assignedOrgId: r.assigned ?? null, firstResponseAt: r.respH != null ? new Date(created.getTime() + r.respH * 36e5) : null,
      resolvedAt: r.resolveH != null ? new Date(created.getTime() + r.resolveH * 36e5) : null, feedbackRating: r.rating ?? null, createdAt: created,
    }).returning();
    const ev = [{ event: 'Report received', at: created }];
    if (r.respH != null) ev.push({ event: 'Acknowledged', at: new Date(created.getTime() + r.respH * 36e5) });
    if (r.assigned) ev.push({ event: 'Assigned for action', at: new Date(created.getTime() + (r.respH ?? 1) * 36e5 + 3600e3) });
    if (r.resolveH != null) ev.push({ event: 'Marked resolved', at: new Date(created.getTime() + r.resolveH * 36e5) });
    await db.insert(t.reportEvents).values(ev.map((e) => ({ reportId: rep.id, event: e.event, by: e.event === 'Report received' ? resident : muniUser, createdAt: e.at })));
  }
  const resolved = rows.filter((r) => r.status === 'resolved').length;
  await db.update(t.users).set({ points: resolved * 20 + 60 }).where(eq(t.users.id, resident));
  await db.insert(t.pointsLedger).values(Array.from({ length: resolved }, (_, k) => ({ userId: resident, delta: 20, reason: 'Report resolved', refId: String(k) })).concat([{ userId: resident, delta: 60, reason: 'Recyclables dropped off at a collection point', refId: 'dropoff-1' }]));

  // Landfill monitoring at the dumpsite
  const landfill = facilities.find((f) => f.type === 'landfill')!;
  const series = (kind: string, parameter: string, unit: string, limit: number, values: number[]) => values.map((v, k) => ({ facilityId: landfill.id, kind, parameter, value: v, unit, limitValue: limit, readAt: addDays(new Date(), -(values.length - 1 - k) * 7), recordedBy: muniUser }));
  await db.insert(t.landfillReadings).values([
    ...series('leachate', 'COD', 'mg/L', 250, [182, 205, 214, 231, 226, 248, 267, 281]),
    ...series('groundwater', 'Nitrate', 'mg/L', 45, [31, 33, 32, 36, 38, 37, 40, 41]),
    ...series('gas', 'Methane', '% LEL', 25, [14, 16, 15, 19, 18, 22, 21, 23]),
    ...series('air', 'PM10', 'µg/m³', 150, [96, 110, 104, 121, 118, 126, 131, 124]),
  ]);
  await db.insert(t.landfillLogs).values([
    { facilityId: landfill.id, kind: 'incident', note: 'Small surface fire on the northern slope, put out within an hour.', loggedAt: addDays(new Date(), -18), loggedBy: muniUser },
    { facilityId: landfill.id, kind: 'cover', note: 'Daily soil cover applied to cell 14.', loggedAt: addDays(new Date(), -3), loggedBy: muniUser },
    { facilityId: landfill.id, kind: 'waste_pickers', note: 'About 40 pickers on the working face. Outreach on a formal sorting yard under way.', loggedAt: addDays(new Date(), -6), loggedBy: muniUser },
  ]);
  await audit({ orgId: nema, userId: nemaUser, action: 'regulator.seeded', entity: 'system', detail: { note: 'Licences, inspections, enforcement, contracts, citizen reports and landfill readings loaded.' } });

  // Compliance obligations, documents, training
  await db.insert(t.complianceTasks).values([
    { orgId: vwm, authority: 'NEMA', title: 'Annual environmental audit report', relatedTo: 'Kisauni base', dueDate: day(40), status: 'upcoming' },
    { orgId: vwm, authority: 'County government', title: 'Single business permit renewal', dueDate: day(-4), status: 'upcoming' },
    { orgId: vwm, authority: 'KRA', title: 'VAT return for last month', dueDate: day(12), status: 'upcoming' },
    { orgId: vwm, authority: 'NSSF', title: 'Monthly contributions', dueDate: day(-20), status: 'done', completedAt: addDays(new Date(), -22) },
    { orgId: krw, authority: 'NEMA', title: 'Quarterly waste returns', relatedTo: 'Kisauni MRF', dueDate: day(21), status: 'upcoming' },
  ]);
  await db.insert(t.regDocuments).values([
    { kind: 'guidance', title: 'Waste transporter requirements', body: 'What every licensed transporter must carry and display.', audience: 'all', uploadedBy: nemaUser },
    { kind: 'guidance', title: 'How to complete a waste manifest', body: 'Step by step, with common mistakes.', audience: 'all', uploadedBy: nemaUser },
    { kind: 'notice', title: 'Extended producer responsibility: first reporting period', body: 'Producers must declare packaging placed on the market for the period.', audience: 'all', uploadedBy: nemaUser },
  ]);
  await db.insert(t.trainingEvents).values([
    { kind: 'workshop', title: 'Safe handling of mixed waste', description: 'For crews and supervisors', startsAt: addDays(new Date(), 12), audience: 'operator' },
    { kind: 'webinar', title: 'Preparing for a NEMA inspection', description: 'Checklist walk-through', startsAt: addDays(new Date(), 20), audience: 'all' },
    { kind: 'course', title: 'Manifest and weighbridge practice', description: 'Self-paced', audience: 'all' },
  ]);

  // Recovery credits for every verified recovery batch
  const verified = await db.select().from(t.processingBatches).where(eq(t.processingBatches.status, 'verified'));
  await db.transaction(async (tx) => { for (const b of verified) await mintCreditForBatch(tx, b, muniUser); });

  // A licence-fee invoice to show the fee flow on the finance side
  await db.transaction(async (tx) => {
    await issueInvoice(tx, { orgId: nema, kind: 'licence_fee', billToName: 'Kisauni Recovery Works', payerOrgId: krw, revenueAccount: '4200', userId: nemaUser, dueInDays: 30, lines: [{ description: 'Treatment or recycling facility licence NEMA/RF/2024/0102', qty: 1, unitPrice: 10000 }], issueDate: addDays(new Date(), -65) });
  });
}
