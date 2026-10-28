import { and, eq, sql } from 'drizzle-orm';
import { db, t } from '../../src/db';
import { issueInvoice } from '../../src/server/finance/invoices';
import { applyPayment } from '../../src/server/finance/payments';
import { createBill, approveBill, payBill } from '../../src/server/finance/bills';
import { post } from '../../src/server/finance/ledger';
import { addDays, as } from './util';
import type { Seeded } from './core';

const PHONES = ['+254712300101', '+254712300102', '+254712300103', '+254712300104', '+254712300105', '+254712300106'];

export async function seedFinance(s: Seeded) {
  const vwm = s.orgs.vwm;
  const accountant = await as('accountant@ecotrack.test'), fleet = await as('fleet@ecotrack.test'), admin = await as('administrator@ecotrack.test');
  const clients = await db.select({ c: t.clients, p: t.servicePlans }).from(t.clients).innerJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId)).where(eq(t.clients.orgId, vwm)).orderBy(t.clients.name);
  for (const [i, { c }] of clients.entries()) await db.update(t.clients).set({ contactPhone: PHONES[i % PHONES.length], contactEmail: `office${i + 1}@client.example`, contactName: c.contactName }).where(eq(t.clients.id, c.id));

  // Opening position: owners put money in so cash is not negative once bills are paid.
  await db.transaction(async (tx) => {
    await post(tx, { orgId: vwm, date: addDays(new Date(), -120), memo: 'Opening capital', source: 'manual', userId: admin.id, lines: [{ code: '1000', debit: 500000 }, { code: '1010', debit: 600000 }, { code: '1500', debit: 4200000 }, { code: '3000', credit: 5300000 }] });
  });

  // Three months of invoices. Earlier months are mostly paid; the latest has some late ones.
  const now = new Date();
  for (let back = 3; back >= 1; back--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const period = d.toISOString().slice(0, 7);
    const issued = addDays(d, 1);
    for (const [i, { c, p }] of clients.entries()) {
      await db.transaction(async (tx) => {
        const inv = await issueInvoice(tx, { orgId: vwm, kind: 'client', clientId: c.id, billToName: c.name, lines: [{ description: `${p.name}, ${period}`, qty: 1, unitPrice: p.priceKes }], taxRatePct: 16, dueInDays: 14, notes: `Service period ${period}`, userId: accountant.id, issueDate: issued });
        const roll = (i + back) % 6;
        if (back >= 2 || roll < 3) await applyPayment(tx, { invoiceId: inv.id, amount: inv.total, method: roll % 2 ? 'mpesa' : 'bank', reference: roll % 2 ? `SEED${period.replace('-', '')}${i}M` : `BK-${1000 + i}`, userId: accountant.id });
        else if (roll === 3) await applyPayment(tx, { invoiceId: inv.id, amount: Math.round(inv.total / 2), method: 'mpesa', reference: `SEED${i}PART`, userId: accountant.id });
      });
    }
  }

  // Supplier bills: a mix of settled, approved, waiting and one big bill that needs two people.
  const veh = await db.select().from(t.vehicles).where(eq(t.vehicles.orgId, vwm)).orderBy(t.vehicles.reg);
  const mk = async (v: Parameters<typeof createBill>[1]) => createBill(accountant, v);
  const dueIn = (n: number) => addDays(new Date(), n).toISOString().slice(0, 10);
  const b1 = await mk({ vendorName: 'Rubis Energies Kasarani', number: 'RB-88231', category: 'fuel', amount: 38400, dueDate: dueIn(-12), vehicleId: veh[0]?.id });
  const b2 = await mk({ vendorName: 'Rhino Cars Garage', number: 'RC-1042', category: 'maintenance', amount: 27650, dueDate: dueIn(-5), vehicleId: veh[1]?.id });
  const b3 = await mk({ vendorName: 'Jubilee Insurance', number: 'JI-77310', category: 'insurance', amount: 118000, dueDate: dueIn(9) });
  const b4 = await mk({ vendorName: 'Kasarani Plaza Management', number: 'KP-1011', category: 'rent', amount: 85000, dueDate: dueIn(4) });
  await mk({ vendorName: 'Rubis Energies Kasarani', number: 'RB-88790', category: 'fuel', amount: 41200, dueDate: dueIn(12), vehicleId: veh[0]?.id });
  for (const b of [b1, b2]) { await approveBill(admin, b.id); await payBill(accountant, { billId: b.id, method: 'mpesa', reference: `SEEDPAY${b.number}` }); }
  await approveBill(fleet, b3.id);        // first of two approvals; the administrator still has to sign
  await approveBill(admin, b4.id);        // approved, ready to pay
  await db.update(t.organizations).set({ settings: { vatPct: 16, billApprovalThreshold: 50000 } }).where(and(eq(t.organizations.id, vwm)));
}

// ───────── Fleet, routes and smart bins ─────────
import { logExpense } from '../../src/server/fleet/vehicles';
import { planRoute } from '../../src/server/fleet/routes';
import { binStatus } from '../../src/domain/routing';
import { sha256 } from '../../src/server/crypto';
import { rng, eat } from './util';

export const DEMO_BIN_KEY = 'ebk_demo_sensor_key_b001';

export async function seedFleet(s: Seeded) {
  const vwm = s.orgs.vwm, r = rng(77);
  const fleet = await as('fleet@ecotrack.test');
  const veh = await db.select().from(t.vehicles).where(eq(t.vehicles.orgId, vwm)).orderBy(t.vehicles.reg);
  const iso = (n: number) => addDays(new Date(), n).toISOString().slice(0, 10);

  // Running costs: fuel every ~10 days with odometer, a service and a repair.
  for (const [vi, v] of veh.entries()) {
    let odo = v.odometerKm - 1800;
    await db.update(t.vehicles).set({ odometerKm: odo }).where(eq(t.vehicles.id, v.id));   // roll back so history can be logged in order
    for (let k = 6; k >= 0; k--) {
      odo += 250 + Math.round(r() * 60);
      await logExpense(fleet, { vehicleId: v.id, type: 'fuel', amountKes: 9000 + Math.round(r() * 3000) + vi * 800, litres: 62 + Math.round(r() * 12), odometerKm: Math.min(odo, v.odometerKm), spentOn: iso(-k * 11 - vi) });
    }
    await db.update(t.vehicles).set({ odometerKm: v.odometerKm }).where(eq(t.vehicles.id, v.id));
  }
  await logExpense(fleet, { vehicleId: veh[0].id, type: 'maintenance', amountKes: 18500, spentOn: iso(-40), note: 'Service and oil change' });
  await logExpense(fleet, { vehicleId: veh[2].id, type: 'maintenance', amountKes: 7200, spentOn: iso(-18), note: 'Replaced rear tyre' });
  const driver = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, 'collector@ecotrack.test'));
  const items = { brakes: true, tyres: true, lights: true, leaks: true, compactor: true, ppe: true, firstaid: true, clean: true };
  for (const [vi, v] of veh.entries()) {
    for (const k of [14, 7, 2]) await db.insert(t.vehicleInspections).values({ orgId: vwm, vehicleId: v.id, driverId: driver[0].id, items, passed: true, createdAt: addDays(eat(new Date(), 7), -k - vi) });
  }
  await db.insert(t.vehicleInspections).values({ orgId: vwm, vehicleId: veh[2].id, driverId: driver[0].id, items: { ...items, tyres: false }, passed: false, notes: 'Rear tyre worn through. Replaced the same day.', createdAt: addDays(eat(new Date(), 7), -19) });

  // Bins with two days of readings.
  const spots: [string, string, number, number, 'general' | 'recyclable' | 'organic'][] = [
    ['B-001', 'Zimmerman gate', -1.2118, 36.8932, 'general'], ['B-002', 'Roysambu market', -1.2192, 36.8885, 'organic'], ['B-003', 'Githurai 44 stage', -1.2093, 36.9120, 'general'],
    ['B-004', 'Kasarani stadium road', -1.2250, 36.9001, 'recyclable'], ['B-005', 'Mwiki primary school', -1.2002, 36.9210, 'recyclable'], ['B-006', 'Clay City estate', -1.2310, 36.9060, 'general'],
    ['B-007', 'Kahawa West shops', -1.1840, 36.9250, 'organic'], ['B-008', 'Thika Road mall', -1.2200, 36.8830, 'general'],
  ];
  const rates = [2.6, 3.4, 1.4, 0.9, 1.8, 3.9, 0.6, 2.1];
  for (const [i, [code, location, lat, lon, stream]] of spots.entries()) {
    const key = i === 0 ? DEMO_BIN_KEY : `ebk_seed_${code}_${Math.round(r() * 1e9)}`;
    const [bin] = await db.insert(t.bins).values({ orgId: vwm, code, location, lat, lon, stream, capacityKg: 240, apiKeyHash: sha256(key), status: 'ok' }).returning();
    let fill = Math.round(r() * 25);
    const readings = [];
    for (let h = 48; h >= 0; h -= 3) {
      fill += rates[i] * 3 * (0.7 + r() * 0.6);
      if (fill > 96) fill = 8 + Math.round(r() * 10);          // emptied
      readings.push({ binId: bin.id, fillPct: Math.round(Math.min(100, fill)), batteryPct: 92 - i * 4, at: addDays(new Date(), -h / 24) });
    }
    await db.insert(t.binReadings).values(readings);
    const last = readings[readings.length - 1];
    const off = i === 6;      // one sensor has gone quiet
    if (off) await db.delete(t.binReadings).where(and(eq(t.binReadings.binId, bin.id), sql`${t.binReadings.at} > now() - interval '40 hours'`));
    const lastAt = off ? addDays(new Date(), -2) : last.at;
    await db.update(t.bins).set({ fillPct: last.fillPct, lastReadingAt: lastAt, status: binStatus(last.fillPct, lastAt) }).where(eq(t.bins.id, bin.id));
  }

  // Routes: two a week for the last three weeks (completed), one for today, one for tomorrow.
  const clients = await db.select().from(t.clients).where(eq(t.clients.orgId, vwm)).orderBy(t.clients.name);
  const coll = await db.select({ id: t.users.id, e: t.users.email }).from(t.users).where(eq(t.users.orgId, vwm));
  const drv = (e: string) => coll.find((c) => c.e === e)!.id;
  const trucks = [...veh].sort((a, b) => b.capacityKg - a.capacityKg);
  let n = 0;
  for (const back of [20, 17, 13, 10, 6, 3]) {
    const route = await planRoute(fleet, { name: `Kasarani ${back % 2 ? 'Tuesday' : 'Friday'} run`, plannedFor: iso(-back), vehicleId: trucks[n % 2].id, driverId: drv(n % 2 ? 'collector2@ecotrack.test' : 'collector@ecotrack.test'), goal: 'shortest', clientIds: clients.map((c) => c.id), binIds: [], requestIds: [] });
    await db.update(t.routeStops).set({ status: 'done', doneAt: addDays(eat(new Date(), 11), -back) }).where(eq(t.routeStops.routeId, route.id));
    await db.update(t.routes).set({ status: 'completed', startedAt: addDays(eat(new Date(), 8), -back), completedAt: addDays(eat(new Date(), 13), -back) }).where(eq(t.routes.id, route.id));
    n++;
  }
  const bins = await db.select().from(t.bins).where(eq(t.bins.orgId, vwm));
  await planRoute(fleet, { name: 'Kasarani morning run', plannedFor: iso(0), vehicleId: trucks[0].id, driverId: drv('collector@ecotrack.test'), goal: 'shortest', clientIds: clients.slice(0, 4).map((c) => c.id), binIds: bins.filter((b) => b.fillPct >= 60).slice(0, 2).map((b) => b.id), requestIds: [] });
  await planRoute(fleet, { name: 'Embakasi and market run', plannedFor: iso(1), vehicleId: trucks[1].id, driverId: drv('collector2@ecotrack.test'), goal: 'fullest_first', clientIds: clients.slice(2).map((c) => c.id), binIds: [], requestIds: [] });

  // Client pickup requests from the portal.
  const portal = clients.find((c) => c.portalUserId);
  if (portal) await db.insert(t.pickupRequests).values([
    { orgId: vwm, clientId: portal.id, requestedBy: portal.portalUserId, preferredDate: iso(2), stream: 'general', estKg: 300, note: 'Extra bulky waste after the estate clean-up day.' },
  ]);
  const other = clients.find((c) => !c.portalUserId && c.name.includes('School'));
  if (other) await db.insert(t.pickupRequests).values({ orgId: vwm, clientId: other.id, preferredDate: iso(3), stream: 'recyclable', estKg: 180, note: 'Paper and plastic from the end-of-term clearout.' });
}

// ───────── People, payroll and inventory ─────────
import { createEmployee } from '../../src/server/hr/people';
import { requestAdvance, decideAdvance, requestLeave, decideLeave, postJob, addCandidate, moveCandidate } from '../../src/server/hr/people';
import { createRun, approveRun, markRunPaid } from '../../src/server/hr/payroll';
import { createAsset } from '../../src/server/business/inventory';

export async function seedHr(s: Seeded) {
  const vwm = s.orgs.vwm;
  const admin = await as('administrator@ecotrack.test'), acct = await as('accountant@ecotrack.test');
  const iso = (n: number) => addDays(new Date(), n).toISOString().slice(0, 10);
  const staff: { email?: string; name: string; title: string; dept: string; pay: number; start: number; contract?: 'permanent' | 'contract' | 'casual'; phone: string }[] = [
    { email: 'administrator@ecotrack.test', name: 'Amina Wekesa', title: 'Managing director', dept: 'Management', pay: 125000, start: -900, phone: '+254711000001' },
    { email: 'fleet@ecotrack.test', name: 'Brian Kiptoo', title: 'Fleet manager', dept: 'Operations', pay: 70000, start: -700, phone: '+254711000002' },
    { email: 'accountant@ecotrack.test', name: 'Grace Njeri', title: 'Accountant', dept: 'Finance', pay: 62000, start: -600, phone: '+254711000003' },
    { email: 'clients@ecotrack.test', name: 'Samuel Mutua', title: 'Client manager', dept: 'Sales', pay: 52000, start: -500, phone: '+254711000004' },
    { email: 'collector@ecotrack.test', name: 'Peter Otieno', title: 'Driver and collector', dept: 'Operations', pay: 32000, start: -450, phone: '+254711000005' },
    { email: 'collector2@ecotrack.test', name: 'Mary Wanjiku', title: 'Driver and collector', dept: 'Operations', pay: 30000, start: -300, phone: '+254711000006' },
    { email: 'collector3@ecotrack.test', name: 'Hassan Abdi', title: 'Collector', dept: 'Operations', pay: 25000, start: -200, phone: '+254711000007' },
    { name: 'Joyce Atieno', title: 'Sorting supervisor', dept: 'Operations', pay: 28000, start: -380, phone: '+254712000010' },
    { name: 'Dennis Mburu', title: 'Loader', dept: 'Operations', pay: 18000, start: -150, contract: 'contract', phone: '+254712000011' },
    { name: 'Lilian Chepkoech', title: 'Office assistant', dept: 'Management', pay: 20000, start: -90, contract: 'casual', phone: '+254712000012' },
  ];
  const ids: Record<string, string> = {};
  for (const [i, p] of staff.entries()) {
    const e = await createEmployee(admin, { name: p.name, jobTitle: p.title, department: p.dept, contractType: p.contract ?? 'permanent', grossSalaryKes: p.pay, startDate: iso(p.start), phone: p.phone, kraPin: `A00${1234500 + i}Z`, nssfNo: `${20000100 + i}`, shaNo: `SHA${3000100 + i}`, userId: p.email ? s.byEmail[p.email] : undefined });
    ids[p.name] = e.id;
  }

  // Attendance: weekdays over the last four weeks, with a few absences and late arrivals.
  const r = rng(77);
  const rows: (typeof t.attendance.$inferInsert)[] = [];
  for (let back = 1; back <= 28; back++) {
    const day = addDays(new Date(), -back);
    if ([0, 6].includes(day.getUTCDay())) continue;
    for (const id of Object.values(ids)) {
      if (r() < 0.07) continue;
      const inM = Math.floor(r() * 50);
      rows.push({ employeeId: id, workDate: day.toISOString().slice(0, 10), clockIn: eat(day, 7, inM), clockOut: eat(day, 16, Math.floor(r() * 60)), method: 'app' });
    }
  }
  await db.insert(t.attendance).values(rows);

  // Payroll: two months completed. An advance is approved between them and recovered in the second.
  const month = (back: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - back, 1)).toISOString().slice(0, 7);
  const run1 = await createRun(acct, { period: month(2) });
  await approveRun(admin, run1.id); await markRunPaid(acct, { runId: run1.id, method: 'mpesa' });

  const collector = await as('collector@ecotrack.test');
  const adv = await requestAdvance(collector, { amountKes: 8000, reason: 'School fees top-up for my daughter.' });
  await decideAdvance(acct, adv.id, 'approved');

  const run2 = await createRun(acct, { period: month(1) });
  await approveRun(admin, run2.id); await markRunPaid(acct, { runId: run2.id, method: 'mpesa' });
  await createRun(acct, { period: month(0) }); // left as a draft for the demo

  // Leave and a pending advance.
  const l1 = await requestLeave(await as('collector2@ecotrack.test'), { type: 'annual', fromDate: iso(14), toDate: iso(18), reason: 'Family visit upcountry.' });
  await decideLeave(admin, l1.id, 'approved');
  await requestLeave(await as('collector3@ecotrack.test'), { type: 'annual', fromDate: iso(21), toDate: iso(23), reason: 'Moving house.' });
  await requestLeave(await as('fleet@ecotrack.test'), { type: 'sick', fromDate: iso(0), toDate: iso(0), reason: 'Clinic appointment.' });
  await requestAdvance(await as('collector2@ecotrack.test'), { amountKes: 6000, reason: 'Medical bill for my mother.' });

  // Hiring.
  const j1 = await postJob(admin, { title: 'Truck driver (Class C licence)', department: 'Operations' });
  for (const [n, c, st] of [['Kelvin Odhiambo', '0722 100 200', 'interview'], ['Alice Muthoni', 'alice.m@mail.example', 'screening'], ['Brian Langat', '0733 400 500', 'applied'], ['Fatuma Hassan', '0711 222 333', 'offer']] as const) {
    await addCandidate(admin, { jobId: j1.id, name: n, contact: c });
  }
  const cands = await db.select().from(t.candidates).where(eq(t.candidates.jobId, j1.id));
  for (const [n, st] of [['Kelvin Odhiambo', 'interview'], ['Alice Muthoni', 'screening'], ['Fatuma Hassan', 'offer']] as const) await moveCandidate(admin, cands.find((c) => c.name === n)!.id, st);
  const j2 = await postJob(admin, { title: 'Sorting assistant', department: 'Operations' });
  await addCandidate(admin, { jobId: j2.id, name: 'Rose Wambui', contact: '0700 111 000' });

  // Inventory
  const fleet = await as('fleet@ecotrack.test');
  const items: Parameters<typeof createAsset>[1][] = [
    { name: 'Hi-vis vests', category: 'Protective gear', quantity: 24, condition: 'good', status: 'available', location: 'Kasarani depot' },
    { name: 'Heavy-duty gloves (pairs)', category: 'Protective gear', quantity: 4, condition: 'good', status: 'available', location: 'Kasarani depot' },
    { name: 'Gumboots', category: 'Protective gear', quantity: 18, condition: 'fair', status: 'in_use', location: 'Kasarani depot' },
    { name: 'Platform scale, 300 kg', category: 'Equipment', model: 'Camry EQB-300', serial: 'CS-30088', quantity: 1, condition: 'good', status: 'in_use', location: 'Weighbridge shed' },
    { name: 'Handheld scanner', category: 'IT and phones', model: 'Zebra TC21', serial: 'ZB-77120', quantity: 1, condition: 'good', status: 'in_use', location: 'Operations office', assignedTo: s.byEmail['collector@ecotrack.test'] },
    { name: 'Handheld scanner', category: 'IT and phones', model: 'Zebra TC21', serial: 'ZB-77121', quantity: 1, condition: 'fair', status: 'in_use', location: 'Operations office', assignedTo: s.byEmail['collector2@ecotrack.test'] },
    { name: '240 L wheelie bins', category: 'Containers and bins', quantity: 40, condition: 'good', status: 'available', location: 'Kasarani depot' },
    { name: 'Colour-coded sorting bags (rolls)', category: 'Consumable', quantity: 3, condition: 'good', status: 'available', location: 'Kasarani depot' },
    { name: 'Hydraulic pallet jack', category: 'Equipment', model: 'Unicraft 2.5T', serial: 'HP-4410', quantity: 1, condition: 'poor', status: 'maintenance', location: 'Sorting yard' },
    { name: 'Office laptop', category: 'IT and phones', model: 'Lenovo ThinkPad E14', serial: 'LN-2291', quantity: 1, condition: 'good', status: 'in_use', location: 'Finance office', assignedTo: s.byEmail['accountant@ecotrack.test'] },
  ];
  for (const it of items) await createAsset(fleet, it);
}

// ───────── Support, marketing, marketplace and tasks ─────────
import { createTicket, createPortalTicket, replyTicket, setTicketStatus, rateTicket } from '../../src/server/business/support';
import { sendBroadcast } from '../../src/server/business/marketing';
import { createListing, placeOrder, setOrderStatus, recordOrderPayment } from '../../src/server/business/marketplace';
import { createTask, setTaskStatus } from '../../src/server/business/tasks';
import { generateReport } from '../../src/server/reports';

export async function seedWork(s: Seeded) {
  const cm = await as('clients@ecotrack.test'), admin = await as('administrator@ecotrack.test'), portal = await as('client@ecotrack.test');
  const clients = await db.select().from(t.clients).where(eq(t.clients.orgId, s.orgs.vwm)).orderBy(t.clients.name);
  const iso = (n: number) => addDays(new Date(), n).toISOString().slice(0, 10);

  const t1 = await createPortalTicket(portal, { subject: 'Bins were not emptied on Tuesday', category: 'missed_pickup', body: 'The green bins at the Zimmerman gate were still full on Tuesday evening. Please send the truck back.' });
  await replyTicket(cm, { ticketId: t1.id, body: 'Sorry about that. The truck was held up by the Thika Road closure. We will collect tomorrow morning before 10.' });
  await replyTicket(portal, { ticketId: t1.id, body: 'Thank you, please confirm once done.' });
  await setTicketStatus(cm, { id: t1.id, status: 'resolved' });
  await rateTicket(portal, { id: t1.id, rating: 4 });
  const t2 = await createPortalTicket(portal, { subject: 'Question about this month’s invoice', category: 'billing', body: 'The invoice shows two extra pickups. Can you share the dates?' });
  await replyTicket(cm, { ticketId: t2.id, body: 'Checking the route sheets now. We will send the dates today.' });
  await createTicket(cm, { subject: 'Request for two extra 240 L bins', category: 'bin_request', priority: 'normal', clientId: clients[1].id, body: 'Client called to ask for two more bins for the new tenant block.' });
  const t4 = await createTicket(cm, { subject: 'Overflowing skip at the market', category: 'complaint', priority: 'urgent', clientId: clients[clients.length - 1].id, body: 'Market manager reports the skip has been full for three days and is attracting dogs.' });
  await replyTicket(cm, { ticketId: t4.id, body: 'Added to tomorrow’s run as the first stop.', internal: 'true' });

  await sendBroadcast(cm, { type: 'service_alert', audience: 'all', channel: 'in_app', subject: 'Collection times move for the public holiday', body: 'Pickups planned for the holiday will happen the day after. No action needed from you.' });
  await sendBroadcast(cm, { type: 'reminder', audience: 'overdue', channel: 'sms', subject: 'Invoice reminder', body: 'Your Virgin Waste Man invoice is past due. Pay by M-Pesa from your portal or reply to this message for help.' }, { recordOnly: true });

  const krw = await as('recycler@ecotrack.test'), mpr = await as('recycler2@ecotrack.test'), ngo = await as('ngo@ecotrack.test');
  const l1 = await createListing(krw, { title: 'Baled PET bottles, clear', category: 'PET plastic', grade: 'Baled, label removed', pricePerTonneKes: 38000, quantityTonnes: 6.5, location: 'Kasarani', description: 'Sorted and baled at our Kasarani plant. Delivery within Nairobi can be arranged.' });
  await createListing(krw, { title: 'Cardboard, compressed bales', category: 'Paper and cardboard', grade: 'OCC grade 2', pricePerTonneKes: 14500, quantityTonnes: 12, location: 'Kasarani' });
  await createListing(mpr, { title: 'HDPE crates, washed and shredded', category: 'HDPE plastic', grade: 'Flake', pricePerTonneKes: 52000, quantityTonnes: 3.2, location: 'Mukuru kwa Njenga' });
  await createListing(ngo, { title: 'Glass cullet from community drop-offs', category: 'Glass', grade: 'Mixed colour', pricePerTonneKes: 6000, quantityTonnes: 4, location: 'Mukuru', description: 'Collected by the youth collective. Proceeds fund collector payments.' });
  const o1 = await placeOrder(mpr, { listingId: l1.id, quantityTonnes: 2, delivery: 'self_collect', contactName: 'Moses Karanja', contactPhone: '+254722000002' });
  await recordOrderPayment(krw, { id: o1.id, method: 'mpesa', reference: 'SIMPAY001' });
  const o2 = await placeOrder(mpr, { listingId: l1.id, quantityTonnes: 1.5, delivery: 'delivery', address: 'Mukuru kwa Njenga, Plot 14', contactName: 'Moses Karanja', contactPhone: '+254722000002' });
  void o2; void setOrderStatus;

  const people = await db.select({ id: t.users.id, e: t.users.email }).from(t.users).where(eq(t.users.orgId, s.orgs.vwm));
  const id = (e: string) => people.find((p) => p.e === e)!.id;
  const k1 = await createTask(admin, { title: 'Renew NEMA transporter licence', assigneeId: id('administrator@ecotrack.test'), priority: 'high', dueDate: iso(10), description: 'Application window opens next month. Gather insurance and vehicle documents.' });
  await createTask(admin, { title: 'Order 60 hi-vis vests before the new hires start', assigneeId: id('fleet@ecotrack.test'), dueDate: iso(5), priority: 'normal' });
  const k3 = await createTask(admin, { title: 'Reconcile September M-Pesa statement', assigneeId: id('accountant@ecotrack.test'), dueDate: iso(-2), priority: 'high' });
  const k4 = await createTask(admin, { title: 'Call the three clients with unpaid invoices', assigneeId: id('clients@ecotrack.test'), dueDate: iso(2), priority: 'normal' });
  await setTaskStatus(admin, k1.id, 'doing'); await setTaskStatus(admin, k4.id, 'done'); void k3;

  // One open invoice for the portal client, so paying by M-Pesa can be tried from the portal.
  const [zim] = await db.select().from(t.clients).where(and(eq(t.clients.orgId, s.orgs.vwm), sql`${t.clients.name} ilike 'Zimmerman%'`));
  if (zim) {
    const acct = await as('accountant@ecotrack.test');
    await db.transaction((tx) => issueInvoice(tx, { orgId: s.orgs.vwm, kind: 'client', clientId: zim.id, billToName: zim.name, lines: [{ description: `Estate shared collection, ${iso(0).slice(0, 7)}`, qty: 1, unitPrice: 60000 }], taxRatePct: 16, dueInDays: 14, notes: 'Current service period', userId: acct.id, issueDate: addDays(new Date(), -3) }));
  }

  // Saved reports with public check links, as an administrator, accountant, municipal officer and funder would run them.
  const from = iso(-56), to = iso(0);
  for (const [email, kind] of [['administrator@ecotrack.test', 'chain'], ['accountant@ecotrack.test', 'finance'], ['municipality@ecotrack.test', 'impact'], ['funder@ecotrack.test', 'impact']] as const) {
    await generateReport(await as(email), { kind, from, to });
  }
}
