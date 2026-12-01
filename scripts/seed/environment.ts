/**
 * Demo data for the environment modules: two businesses with a year of bills, meters, targets, a management system,
 * species records and planting, and a consultancy linked to both. Dates are relative to the day the seed runs, so the demo always looks current.
 */
import { eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { sha256 } from '../../src/server/crypto';
import { addDaysStr, monthEnd } from '../../src/domain/environment';
import { computeTargets } from '../../src/server/env/data';
import { saveEnvReport } from '../../src/server/reports';
import type { Seeded } from './core';
import { rng } from './util';

export const DEMO_METER_KEY = 'emk_demo_meter_key_m01';
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const monthsAgoStart = (n: number) => { const d = new Date(today() + 'T00:00:00Z'); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 10); };

type Row = typeof t.envEntries.$inferInsert;

export async function seedEnvironment(s: Seeded) {
  const rand = rng(14001);
  const wobble = (base: number, amp = 0.12) => base * (1 + (rand() - 0.5) * 2 * amp);
  const uid = (email: string) => s.byEmail[email];
  const dairy = s.orgs.dairy, hotel = s.orgs.hotel, firm = s.orgs.greenaudit, assure = s.orgs.assure, krw = s.orgs.krw;

  // ---------------------------------------------------------------- sites and meters
  const [factory, farm] = await db.insert(t.envSites).values([
    { orgId: dairy, name: 'Naivasha processing plant', kind: 'factory', address: 'Naivasha, Nakuru County', headcount: 86, floorAreaM2: 3200, lat: -0.7172, lon: 36.4310 },
    { orgId: dairy, name: 'Gilgil dairy farm', kind: 'farm', address: 'Gilgil, Nakuru County', headcount: 24, lat: -0.4960, lon: 36.3170 },
  ]).returning();
  const [lodge] = await db.insert(t.envSites).values([{ orgId: hotel, name: 'Lakeview Lodge', kind: 'hotel', address: 'Naivasha, Nakuru County', headcount: 58, floorAreaM2: 5400, lat: -0.7650, lon: 36.3700 }]).returning();

  const meters = await db.insert(t.envMeters).values([
    { orgId: dairy, siteId: factory.id, code: 'EL-01', name: 'KPLC main meter', metric: 'electricity_grid', mode: 'period' },
    { orgId: dairy, siteId: factory.id, code: 'SO-01', name: 'Rooftop solar', metric: 'electricity_solar', mode: 'period' },
    { orgId: dairy, siteId: factory.id, code: 'WA-01', name: 'Borehole meter', metric: 'water_borehole', mode: 'register', apiKeyHash: sha256(DEMO_METER_KEY) },
    { orgId: dairy, siteId: factory.id, code: 'DI-01', name: 'Boiler diesel tank', metric: 'fuel_diesel', mode: 'period' },
    { orgId: hotel, siteId: lodge.id, code: 'EL-01', name: 'KPLC main meter', metric: 'electricity_grid', mode: 'period' },
    { orgId: hotel, siteId: lodge.id, code: 'WA-01', name: 'County water meter', metric: 'water_municipal', mode: 'period' },
  ]).returning();
  const M = Object.fromEntries(meters.map((m) => [`${m.orgId === dairy ? 'd' : 'h'}-${m.code}`, m]));

  // ---------------------------------------------------------------- twelve finished months of entries
  const rows: Row[] = [];
  const add = (orgId: string, siteId: string, metric: string, from: string, to: string, quantity: number, extra: Partial<Row> = {}) =>
    rows.push({ orgId, siteId, metric, periodStart: from, periodEnd: to, quantity: Math.round(quantity * 10) / 10, source: 'manual', enteredBy: null, ...extra });
  let borehole = 41250;
  for (let n = 12; n >= 1; n--) {
    const from = monthsAgoStart(n), to = monthEnd(from);
    const season = 1 + 0.12 * Math.sin((n / 12) * Math.PI * 2); // wetter and cooler months need less cooling
    const trend = 1 - (12 - n) * 0.006;                          // slow improvement over the year, so targets have something to show
    add(dairy, factory.id, 'electricity_grid', from, to, wobble(31000 * season * trend), { meterId: M['d-EL-01'].id, costKes: Math.round(wobble(31000 * 27)) });
    add(dairy, factory.id, 'electricity_solar', from, to, wobble(9000 * (n < 7 ? 1.25 : 1), 0.08), { meterId: M['d-SO-01'].id });
    add(dairy, factory.id, 'fuel_diesel', from, to, wobble(2600 * trend), { meterId: M['d-DI-01'].id, costKes: Math.round(wobble(2600 * 182)) });
    const draw = wobble(520); add(dairy, factory.id, 'water_borehole', from, to, draw, { meterId: M['d-WA-01'].id, reading: Math.round((borehole += draw) * 10) / 10 });
    add(dairy, factory.id, 'water_reused', from, to, wobble(95 + (12 - n) * 4));
    add(dairy, factory.id, 'wastewater_discharged', from, to, wobble(380));
    add(dairy, factory.id, 'waste_general', from, to, wobble(3200 * trend)); add(dairy, factory.id, 'waste_recycled', from, to, wobble(2100 + (12 - n) * 60)); add(dairy, factory.id, 'waste_organic', from, to, wobble(5200)); add(dairy, factory.id, 'waste_hazardous', from, to, wobble(60, 0.3));
    add(dairy, farm.id, 'fuel_diesel', from, to, wobble(900)); add(dairy, farm.id, 'electricity_grid', from, to, wobble(4200)); add(dairy, farm.id, 'water_borehole', from, to, wobble(310));
    add(hotel, lodge.id, 'electricity_grid', from, to, wobble(27500 * (1 + 0.15 * Math.cos((n / 12) * Math.PI * 2))), { meterId: M['h-EL-01'].id, costKes: Math.round(wobble(27500 * 27)) });
    add(hotel, lodge.id, 'water_municipal', from, to, wobble(1150), { meterId: M['h-WA-01'].id }); add(hotel, lodge.id, 'water_harvested', from, to, wobble(160));
    add(hotel, lodge.id, 'fuel_lpg', from, to, wobble(1300)); add(hotel, lodge.id, 'waste_general', from, to, wobble(3900)); add(hotel, lodge.id, 'waste_recycled', from, to, wobble(900)); add(hotel, lodge.id, 'waste_organic', from, to, wobble(2600));
    add(hotel, lodge.id, 'wastewater_discharged', from, to, wobble(980));
  }
  await db.insert(t.envEntries).values(rows);
  await db.update(t.envMeters).set({ lastReading: Math.round(borehole * 10) / 10, lastReadingOn: monthEnd(monthsAgoStart(1)) }).where(eq(t.envMeters.id, M['d-WA-01'].id));

  // ---------------------------------------------------------------- targets (baseline = the first six months, judged on the last 90 days)
  const baseFrom = monthsAgoStart(12), baseTo = monthEnd(monthsAgoStart(7));
  const dueOn = addDaysStr(today(), 200);
  const mkTarget = async (orgId: string, title: string, metric: string, good: 'down' | 'up', changePct: number, baseline: number, owner: string, createdBy: string, siteId?: string) =>
    db.insert(t.envTargets).values({ orgId, siteId: siteId ?? null, title, metric, good, changePct, baselineFrom: baseFrom, baselineTo: baseTo, baseline, dueOn, owner, createdBy }).returning().then((r) => r[0]);
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
  const sumOf = (orgId: string, siteId: string | null, metric: string) => rows.filter((r) => r.orgId === orgId && (!siteId || r.siteId === siteId) && r.metric === metric && r.periodStart >= baseFrom && r.periodEnd <= baseTo).reduce((a, r) => a + r.quantity, 0);
  const d = days(baseFrom, baseTo);
  const tgElec = await mkTarget(dairy, 'Cut grid electricity by 10%', 'electricity_grid', 'down', 10, (sumOf(dairy, null, 'electricity_grid')) / d, 'Plant engineer', uid('envmanager@ecotrack.test'));
  await mkTarget(dairy, 'Cut diesel use by 15%', 'fuel_diesel', 'down', 15, sumOf(dairy, null, 'fuel_diesel') / d, 'Boiler supervisor', uid('envmanager@ecotrack.test'));
  await mkTarget(hotel, 'Cut grid electricity by 8%', 'electricity_grid', 'down', 8, sumOf(hotel, null, 'electricity_grid') / d, 'Maintenance manager', uid('hotel@ecotrack.test'));

  // ---------------------------------------------------------------- management system
  const [a1, a2, a3] = await db.insert(t.emsAspects).values([
    { orgId: dairy, activity: 'Pasteurisation and boiler operation', aspect: 'Diesel burned in the boiler', impact: 'Air pollution and greenhouse gases', severity: 4, likelihood: 4, controls: 'Monthly tank log, boiler tuning every quarter', owner: 'Boiler supervisor', createdBy: uid('envmanager@ecotrack.test') },
    { orgId: dairy, activity: 'Plant cleaning', aspect: 'Wastewater with milk solids', impact: 'Pollution of the stream below the plant', severity: 5, likelihood: 3, controls: 'Settling tank, quarterly effluent test', owner: 'Quality manager', createdBy: uid('envmanager@ecotrack.test') },
    { orgId: dairy, activity: 'Packaging', aspect: 'Plastic and carton offcuts', impact: 'Waste to landfill', severity: 2, likelihood: 4, controls: 'Sorted at source, collected by a licensed recycler', owner: 'Stores', createdBy: uid('envmanager@ecotrack.test') },
  ]).returning();
  await db.insert(t.emsObjectives).values([
    { orgId: dairy, title: 'Cut grid electricity by 10%', aspectId: a1.id, targetId: tgElec.id, owner: 'Plant engineer', dueOn, status: 'in_progress', createdBy: uid('envmanager@ecotrack.test') },
    { orgId: dairy, title: 'Keep effluent within the discharge licence limits', aspectId: a2.id, owner: 'Quality manager', dueOn: addDaysStr(today(), 120), status: 'in_progress', createdBy: uid('envmanager@ecotrack.test') },
    { orgId: dairy, title: 'Recycle 70% of packaging waste', aspectId: a3.id, owner: 'Stores', dueOn: addDaysStr(today(), -20), status: 'achieved', createdBy: uid('envmanager@ecotrack.test') },
  ]);
  const [auditA] = await db.insert(t.emsAudits).values([
    { orgId: dairy, kind: 'internal_audit', title: 'Internal audit, processing plant', heldOn: addDaysStr(today(), -95), auditor: 'GreenAudit Kenya Ltd', scope: 'Clauses 6 to 9', summary: 'Records were in good order. Two gaps in legal-requirements tracking and one in calibration of the boiler flow meter.', status: 'done', createdBy: uid('consultant@ecotrack.test') },
    { orgId: dairy, kind: 'management_review', title: 'Management review, first half', heldOn: addDaysStr(today(), -60), auditor: 'Managing director', scope: 'Whole system', summary: 'Targets reviewed. Resources approved for solar expansion.', status: 'done', createdBy: uid('envmanager@ecotrack.test') },
    { orgId: dairy, kind: 'external_audit', title: 'Certification audit, stage 1', heldOn: addDaysStr(today(), 45), auditor: 'Certification body', scope: 'Documentation review', status: 'planned', createdBy: uid('envmanager@ecotrack.test') },
  ]).returning();
  const findings = await db.insert(t.emsFindings).values([
    { orgId: dairy, auditId: auditA.id, kind: 'minor_nc', clause: '6.1.3', description: 'The register of legal requirements does not list the effluent discharge licence conditions.', owner: 'Quality manager', dueOn: addDaysStr(today(), -10), status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'minor_nc', clause: '7.1', description: 'The boiler flow meter has no calibration record.', owner: 'Plant engineer', dueOn: addDaysStr(today(), 25), status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'opportunity', clause: '9.1.1', description: 'Water use could be tracked by production line.', owner: 'Plant engineer', status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'observation', clause: '8.2', description: 'Emergency drill for a chemical spill was done but not recorded.', owner: 'Safety officer', dueOn: addDaysStr(today(), -50), status: 'closed', closedOn: addDaysStr(today(), -52), closeNote: 'Drill record written up and filed with the safety file.' },
  ]).returning();

  // ---------------------------------------------------------------- biodiversity
  const [riverbank, wood] = await db.insert(t.bioHabitats).values([
    { orgId: hotel, siteId: lodge.id, name: 'Lake shore papyrus fringe', type: 'wetland', areaHa: 3.2, condition: 'fair', lat: -0.7632, lon: 36.3655, note: 'Grazed by hippo at night. Buffer fencing planned.' },
    { orgId: hotel, siteId: lodge.id, name: 'Acacia woodland', type: 'woodland', areaHa: 11.5, condition: 'good', lat: -0.7690, lon: 36.3745 },
  ]).returning();
  await db.insert(t.bioHabitats).values([{ orgId: dairy, siteId: farm.id, name: 'Stream bank below the farm', type: 'riparian', areaHa: 1.8, condition: 'poor', lat: -0.4985, lon: 36.3190, note: 'Eroded where cattle cross.' }]);
  const seen = (n: number) => addDaysStr(today(), -n);
  await db.insert(t.bioObservations).values([
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, observedOn: seen(12), taxon: 'bird', lat: -0.7640, lon: 36.3660, commonName: 'African fish eagle', scientificName: 'Icthyophaga vocifer', count: 2, iucn: 'LC', method: 'walk', observer: 'Lodge ranger' },
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, observedOn: seen(20), taxon: 'mammal', lat: -0.7628, lon: 36.3650, commonName: 'Hippopotamus', scientificName: 'Hippopotamus amphibius', count: 5, iucn: 'VU', method: 'camera_trap', observer: 'Lodge ranger', note: 'Counted on the shore at dusk.' },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, observedOn: seen(33), taxon: 'bird', lat: -0.7680, lon: 36.3730, commonName: 'Grey crowned crane', scientificName: 'Balearica regulorum', count: 3, iucn: 'EN', method: 'survey', observer: 'Visiting ornithologist' },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, observedOn: seen(41), taxon: 'mammal', lat: -0.7700, lon: 36.3760, commonName: 'Plains zebra', scientificName: 'Equus quagga', count: 14, iucn: 'NT', method: 'walk', observer: 'Lodge ranger' },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, observedOn: seen(70), taxon: 'tree', commonName: 'Yellow fever acacia', scientificName: 'Vachellia xanthophloea', count: 40, iucn: 'LC', method: 'survey', observer: 'Lodge ranger' },
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, observedOn: seen(100), taxon: 'bird', commonName: 'Hadada ibis', scientificName: 'Bostrychia hagedash', count: 9, iucn: 'LC', method: 'walk', observer: 'Lodge guest' },
  ]);
  const [plant1, plant2] = await db.insert(t.bioActivities).values([
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, kind: 'tree_planting', title: 'Papyrus and reed edge planting', doneOn: seen(200), quantity: 600, plannedQuantity: 600, costKes: 84000, enteredBy: uid('hotel@ecotrack.test') },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, kind: 'tree_planting', title: 'Acacia infill, north block', doneOn: seen(110), quantity: 400, plannedQuantity: 500, costKes: 56000, enteredBy: uid('hotel@ecotrack.test') },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, kind: 'invasive_removal', title: 'Clearing of Opuntia cactus', doneOn: seen(80), quantity: 2.5, plannedQuantity: 3, costKes: 38000, enteredBy: uid('hotel@ecotrack.test') },
  ]).returning();
  await db.insert(t.bioChecks).values([
    { orgId: hotel, activityId: plant1.id, checkedOn: seen(100), alive: 468, note: 'Replacement planting done where gaps appeared.', enteredBy: uid('hotel@ecotrack.test') },
    { orgId: hotel, activityId: plant2.id, checkedOn: seen(30), alive: 352, enteredBy: uid('hotel@ecotrack.test') },
  ]);

  // ---------------------------------------------------------------- links, schedules
  await db.insert(t.consultantLinks).values([
    { consultantOrgId: firm, clientOrgId: dairy, status: 'active', via: 'created', createdBy: uid('consultant@ecotrack.test') },
    { consultantOrgId: firm, clientOrgId: hotel, status: 'active', via: 'code', createdBy: uid('consultant@ecotrack.test') },
    { consultantOrgId: assure, clientOrgId: dairy, status: 'active', via: 'code', access: 'read', createdBy: uid('envmanager@ecotrack.test') },
  ]);
  await db.insert(t.orgBranding).values({ orgId: firm, footerText: 'GreenAudit Kenya Ltd, Westlands, Nairobi. ISO 14001 consultants.', updatedBy: uid('consultant@ecotrack.test') });
  await db.insert(t.reportSchedules).values([{ orgId: dairy, kind: 'environment', frequency: 'monthly', active: true, createdBy: uid('envmanager@ecotrack.test') }]);

  // ---------------------------------------------------------------- legal register, risks, documents, readiness, corrective actions
  const em = uid('envmanager@ecotrack.test');
  await db.insert(t.emsObligations).values([
    { orgId: dairy, kind: 'permit', title: 'Effluent discharge licence', authority: 'NEMA', reference: 'NEMA/EDL/2025/0412', requirement: 'Discharge within the limits set in the licence. Test the effluent every quarter.', appliesTo: 'Processing plant', owner: 'Quality manager', issuedOn: addDaysStr(today(), -347), expiresOn: addDaysStr(today(), 18), reviewEveryMonths: 6, lastReviewedOn: addDaysStr(today(), -200), createdBy: em },
    { orgId: dairy, kind: 'permit', title: 'Air emission licence (boiler)', authority: 'NEMA', reference: 'NEMA/AEL/2024/0199', requirement: 'Keep stack emissions within the licensed limits. Annual stack test.', appliesTo: 'Boiler house', owner: 'Boiler supervisor', issuedOn: addDaysStr(today(), -740), expiresOn: addDaysStr(today(), -9), createdBy: em },
    { orgId: dairy, kind: 'law', title: 'Environmental Management and Co-ordination (Waste Management) Regulations, 2006', authority: 'Government of Kenya', requirement: 'Segregate waste at source and use licensed transporters and disposal sites.', appliesTo: 'All sites', owner: 'Stores', reviewEveryMonths: 12, lastReviewedOn: addDaysStr(today(), -150), createdBy: em },
    { orgId: dairy, kind: 'customer', title: 'Retailer supplier code: annual environmental declaration', authority: 'Main retail customer', requirement: 'Send a signed declaration of energy, water and waste each year.', appliesTo: 'Processing plant', owner: 'Managing director', expiresOn: addDaysStr(today(), 70), createdBy: em },
    { orgId: hotel, kind: 'permit', title: 'Water abstraction permit', authority: 'Water Resources Authority', reference: 'WRA/NK/2025/0088', requirement: 'Abstract no more than the permitted volume and keep a monthly meter record.', appliesTo: 'Lakeview Lodge', owner: 'Maintenance manager', expiresOn: addDaysStr(today(), 240), createdBy: uid('hotel@ecotrack.test') },
  ]);
  await db.insert(t.emsRisks).values([
    { orgId: dairy, kind: 'risk', title: 'Effluent over the licence limit after a heavy wash-down', description: 'The settling tank is close to capacity in the busy season.', likelihood: 4, impact: 4, action: 'Add a second settling tank. Test after each large wash.', owner: 'Quality manager', status: 'treated', reviewOn: addDaysStr(today(), 60), createdBy: em },
    { orgId: dairy, kind: 'risk', title: 'Grid price rises and outages', likelihood: 3, impact: 3, action: 'Extend rooftop solar. Service the standby generator.', owner: 'Plant engineer', status: 'open', reviewOn: addDaysStr(today(), -15), createdBy: em },
    { orgId: dairy, kind: 'opportunity', title: 'Sell whey and organic waste as feed or biogas input', likelihood: 3, impact: 4, action: 'Pilot with two farms nearby.', owner: 'Operations manager', status: 'open', reviewOn: addDaysStr(today(), 90), createdBy: em },
  ]);
  await db.insert(t.emsDocuments).values([
    { orgId: dairy, title: 'Environmental policy', kind: 'policy', version: '2.0', owner: 'Managing director', approvedOn: addDaysStr(today(), -300), reviewDueOn: addDaysStr(today(), 65), createdBy: em },
    { orgId: dairy, title: 'Effluent sampling and testing procedure', kind: 'procedure', version: '1.3', owner: 'Quality manager', approvedOn: addDaysStr(today(), -420), reviewDueOn: addDaysStr(today(), -30), createdBy: em },
    { orgId: dairy, title: 'Emergency response plan: chemical spill and boiler fire', kind: 'plan', version: '1.1', owner: 'Safety officer', approvedOn: addDaysStr(today(), -200), reviewDueOn: addDaysStr(today(), 165), createdBy: em },
  ]);
  await db.insert(t.emsReadiness).values([
    { orgId: dairy, kind: 'training', title: 'Environmental awareness for all staff', heldOn: addDaysStr(today(), -140), nextDueOn: addDaysStr(today(), 225), participants: 'Production, stores and dispatch teams', headcount: 61, trainer: 'GreenAudit Kenya Ltd', outcome: 'Attendance recorded. Short quiz passed by 58 of 61.', createdBy: em },
    { orgId: dairy, kind: 'training', title: 'Spill response for the boiler house team', heldOn: addDaysStr(today(), -400), nextDueOn: addDaysStr(today(), -35), participants: 'Boiler house shift teams', headcount: 12, trainer: 'Safety officer', createdBy: em },
    { orgId: dairy, kind: 'drill', title: 'Chemical spill drill', heldOn: addDaysStr(today(), -52), nextDueOn: addDaysStr(today(), 130), participants: 'Cleaning and stores teams', headcount: 18, trainer: 'Safety officer', outcome: 'Spill contained in 9 minutes. The absorbent stock was found low and has been topped up.', createdBy: em },
  ]);
  const open = findings.filter((f) => f.status === 'open' && f.kind === 'minor_nc');
  await db.insert(t.emsActions).values([
    { orgId: dairy, findingId: open[0].id, source: 'finding', description: 'Add the discharge licence conditions to the legal register and assign an owner for each.', rootCause: 'The register was built from the statutes only and permits were never added.', owner: 'Quality manager', dueOn: addDaysStr(today(), -4), status: 'in_progress', createdBy: em },
    { orgId: dairy, findingId: open[1].id, source: 'finding', description: 'Calibrate the boiler flow meter and file the certificate.', owner: 'Plant engineer', dueOn: addDaysStr(today(), 20), status: 'open', createdBy: em },
    { orgId: dairy, findingId: null, source: 'incident', description: 'Fit a drip tray under the effluent pump after a small leak on the plant floor.', rootCause: 'Worn pump seal.', owner: 'Plant engineer', dueOn: addDaysStr(today(), -25), status: 'verified', doneOn: addDaysStr(today(), -27), effectiveness: 'No leak at the next three weekly checks.', createdBy: em },
  ]);

  // ---------------------------------------------------------------- waste handovers, a meter that has gone quiet, and a report awaiting a verifier
  const handover = async (siteId: string, ago: number, metric: string, declared: number, confirmed: number | null, ref: string) => {
    const handedOn = addDaysStr(today(), -ago);
    const [h] = await db.insert(t.wasteHandovers).values({ orgId: dairy, siteId, handedOn, metric, declaredKg: declared, receiverOrgId: krw, receiverName: 'Kisauni Recovery Works', reference: ref, status: confirmed == null ? 'declared' : 'confirmed', confirmedKg: confirmed, confirmedBy: confirmed == null ? null : uid('recycler@ecotrack.test'), confirmedAt: confirmed == null ? null : new Date(Date.now() - (ago - 1) * 864e5), enteredBy: em }).returning();
    await db.insert(t.envEntries).values({ orgId: dairy, siteId, metric, periodStart: handedOn, periodEnd: handedOn, quantity: confirmed ?? declared, quality: confirmed == null ? 'estimated' : 'measured', handoverId: h.id, note: `Handover to Kisauni Recovery Works, ref ${ref}`, enteredBy: em });
  };
  await handover(farm.id, 40, 'waste_recycled', 350, 342, 'KRW-0412');
  await handover(farm.id, 20, 'waste_general', 900, null, 'KRW-0455');
  await db.update(t.envMeters).set({ lastSeenAt: new Date(Date.now() - 5 * 864e5) }).where(eq(t.envMeters.id, M['d-WA-01'].id));
  const rep = await saveEnvReport({ orgId: dairy, userId: uid('consultant@ecotrack.test'), kind: 'environment', from: monthsAgoStart(12), to: monthEnd(monthsAgoStart(1)), preparedBy: { orgId: firm, name: 'GreenAudit Kenya Ltd' } });
  await db.insert(t.reportSignoffs).values({ orgId: dairy, reportId: rep.id, stage: 'approved', decision: 'signed', userId: em, signerName: 'Joyce Wambui', signerOrg: 'Rift Valley Dairies Ltd', note: 'Figures checked against the bills.', hashAtSign: rep.contentHash });
  await computeTargets(dairy); // fails loudly here, rather than on someone's first visit, if the targets cannot be worked out
}
