/**
 * Demo data for the environment modules: two businesses with a year of bills, meters, targets, a management system,
 * species records and planting, and a consultancy linked to both. Dates are relative to the day the seed runs, so the demo always looks current.
 */
import { eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { sha256 } from '../../src/server/crypto';
import { addDaysStr, monthEnd } from '../../src/domain/environment';
import { computeTargets } from '../../src/server/env/data';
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
  const dairy = s.orgs.dairy, hotel = s.orgs.hotel, firm = s.orgs.greenaudit;

  // ---------------------------------------------------------------- sites and meters
  const [factory, farm] = await db.insert(t.envSites).values([
    { orgId: dairy, name: 'Naivasha processing plant', kind: 'factory', address: 'Naivasha, Nakuru County', headcount: 86, floorAreaM2: 3200 },
    { orgId: dairy, name: 'Gilgil dairy farm', kind: 'farm', address: 'Gilgil, Nakuru County', headcount: 24 },
  ]).returning();
  const [lodge] = await db.insert(t.envSites).values([{ orgId: hotel, name: 'Lakeview Lodge', kind: 'hotel', address: 'Naivasha, Nakuru County', headcount: 58, floorAreaM2: 5400 }]).returning();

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
  await db.insert(t.emsFindings).values([
    { orgId: dairy, auditId: auditA.id, kind: 'minor_nc', clause: '6.1.3', description: 'The register of legal requirements does not list the effluent discharge licence conditions.', owner: 'Quality manager', dueOn: addDaysStr(today(), -10), status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'minor_nc', clause: '7.1', description: 'The boiler flow meter has no calibration record.', owner: 'Plant engineer', dueOn: addDaysStr(today(), 25), status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'opportunity', clause: '9.1.1', description: 'Water use could be tracked by production line.', owner: 'Plant engineer', status: 'open' },
    { orgId: dairy, auditId: auditA.id, kind: 'observation', clause: '8.2', description: 'Emergency drill for a chemical spill was done but not recorded.', owner: 'Safety officer', dueOn: addDaysStr(today(), -50), status: 'closed', closedOn: addDaysStr(today(), -52), closeNote: 'Drill record written up and filed with the safety file.' },
  ]);

  // ---------------------------------------------------------------- biodiversity
  const [riverbank, wood] = await db.insert(t.bioHabitats).values([
    { orgId: hotel, siteId: lodge.id, name: 'Lake shore papyrus fringe', type: 'wetland', areaHa: 3.2, condition: 'fair', note: 'Grazed by hippo at night. Buffer fencing planned.' },
    { orgId: hotel, siteId: lodge.id, name: 'Acacia woodland', type: 'woodland', areaHa: 11.5, condition: 'good' },
  ]).returning();
  await db.insert(t.bioHabitats).values([{ orgId: dairy, siteId: farm.id, name: 'Stream bank below the farm', type: 'riparian', areaHa: 1.8, condition: 'poor', note: 'Eroded where cattle cross.' }]);
  const seen = (n: number) => addDaysStr(today(), -n);
  await db.insert(t.bioObservations).values([
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, observedOn: seen(12), taxon: 'bird', commonName: 'African fish eagle', scientificName: 'Icthyophaga vocifer', count: 2, iucn: 'LC', method: 'walk', observer: 'Lodge ranger' },
    { orgId: hotel, siteId: lodge.id, habitatId: riverbank.id, observedOn: seen(20), taxon: 'mammal', commonName: 'Hippopotamus', scientificName: 'Hippopotamus amphibius', count: 5, iucn: 'VU', method: 'camera_trap', observer: 'Lodge ranger', note: 'Counted on the shore at dusk.' },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, observedOn: seen(33), taxon: 'bird', commonName: 'Grey crowned crane', scientificName: 'Balearica regulorum', count: 3, iucn: 'EN', method: 'survey', observer: 'Visiting ornithologist' },
    { orgId: hotel, siteId: lodge.id, habitatId: wood.id, observedOn: seen(41), taxon: 'mammal', commonName: 'Plains zebra', scientificName: 'Equus quagga', count: 14, iucn: 'NT', method: 'walk', observer: 'Lodge ranger' },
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
  ]);
  await db.insert(t.reportSchedules).values([{ orgId: dairy, kind: 'environment', frequency: 'monthly', active: true, createdBy: uid('envmanager@ecotrack.test') }]);
  await computeTargets(dairy); // fails loudly here, rather than on someone's first visit, if the targets cannot be worked out
}
