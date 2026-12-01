import { describe, it, expect } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { hashPassword } from '@/server/crypto';
import { assertOrgAccess } from '@/server/env/access';
import { createClient, createShareCode, endLink, portfolio, redeemShareCode } from '@/server/env/consultancy';
import { createMeter, createSite, createTarget, deleteEntry, environmentOverview, ingestMeterReading, listEntries, recordEntry } from '@/server/env/data';
import { attachEvidence, listEvidence, loadEvidence } from '@/server/env/evidence';
import { footprintReport, setFactor } from '@/server/env/footprint';
import { addCheck, addActivity, addHabitat, biodiversityOverview } from '@/server/env/bio';
import { addFinding, closeFinding, createAspect, createAudit, emsOverview } from '@/server/env/ems';
import { createAction, setActionStatus } from '@/server/env/register';
import { lastFullPeriod, runScheduledReports, setSchedule } from '@/server/env/reports';
import { generateReport, reportDetail, reportsOverview, saveEnvReport } from '@/server/reports';
import { DEMO_METER_KEY } from '../scripts/seed/environment';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const day = (offset: number) => new Date(Date.now() + 3 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
/** A new client organisation set up by the seeded consultancy, plus a manager account inside it, so tests do not disturb the demo data. */
async function freshClient(name: string) {
  const consultant = await as('consultant@ecotrack.test');
  const { orgId } = await createClient(consultant, { name });
  const [u] = await db.insert(t.users).values({ email: `mgr-${orgId.slice(0, 8)}@ecotrack.test`, name: `${name} manager`, role: 'env_manager', orgId, passwordHash: await hashPassword('x'.repeat(12)) }).returning();
  const manager: SessionUser = { id: u.id, name: u.name, email: u.email, role: 'env_manager', orgId, orgName: name, orgType: 'business', points: 0 };
  return { consultant, manager, orgId };
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

describe('who can reach whose records', () => {
  it('lets a consultant into a linked client and no one else', async () => {
    const consultant = await as('consultant@ecotrack.test');
    const dairy = (await as('envmanager@ecotrack.test')).orgId!;
    await expect(assertOrgAccess(consultant, dairy)).resolves.toMatchObject({ id: dairy });
    const savanna = (await as('producer@ecotrack.test')).orgId!;
    await expect(assertOrgAccess(consultant, savanna)).rejects.toThrow(/not found/);
    await expect(listEntries(consultant, savanna)).rejects.toThrow(/not found/);
    await expect(recordEntry(consultant, savanna, { siteId: dairy, metric: 'fuel_diesel', periodStart: day(-30), periodEnd: day(-1), quantity: 5 })).rejects.toThrow(/not found/);
  });
  it('keeps one business out of another, even for its own manager', async () => {
    const dairyMgr = await as('envmanager@ecotrack.test');
    const hotel = (await as('hotel@ecotrack.test')).orgId!;
    await expect(listEntries(dairyMgr, hotel)).rejects.toThrow(/not found/);
    await expect(createSite(dairyMgr, hotel, { name: 'Sneaky site' })).rejects.toThrow(/not found/);
  });
  it('refuses roles that have no environment permission', async () => {
    const collector = await as('collector@ecotrack.test');
    await expect(listEntries(collector, collector.orgId!)).rejects.toThrow();
    const funder = await as('funder@ecotrack.test');
    await expect(createSite(funder, funder.orgId!, { name: 'Nope' })).rejects.toThrow();
  });
  it('lets the platform admin look at any organisation', async () => {
    const admin = await as('admin@ecotrack.test');
    const hotel = (await as('hotel@ecotrack.test')).orgId!;
    await expect(assertOrgAccess(admin, hotel)).resolves.toBeTruthy();
  });
});

describe('consent and linking', () => {
  it('links through a one-time code, refuses a second use, and stops access when the client ends it', async () => {
    const { consultant, manager, orgId } = await freshClient('Link test client');
    // set up as if the client already existed on its own: end the created link first
    const links = await db.select().from(t.consultantLinks).where(and(eq(t.consultantLinks.clientOrgId, orgId), eq(t.consultantLinks.status, 'active')));
    await endLink(manager, links[0].id);
    await expect(assertOrgAccess(consultant, orgId)).rejects.toThrow(/not found/);
    await expect(createShareCode(consultant, orgId)).rejects.toThrow();

    const { code } = await createShareCode(manager, orgId);
    await expect(redeemShareCode(consultant, 'ECO-ZZZZ-ZZZZ')).rejects.toThrow(/not valid/);
    await expect(redeemShareCode(consultant, 'not a code')).rejects.toThrow(/not a sharing code/);
    await expect(redeemShareCode(manager, code)).rejects.toThrow();
    const r = await redeemShareCode(consultant, code.toLowerCase());
    expect(r).toMatchObject({ orgId, already: false });
    await expect(redeemShareCode(consultant, code)).rejects.toThrow(/not valid/);
    await expect(assertOrgAccess(consultant, orgId)).resolves.toBeTruthy();

    const [stored] = await db.select().from(t.shareCodes).where(eq(t.shareCodes.orgId, orgId));
    expect(stored.codeHash).not.toContain(code);
    const [link] = await db.select().from(t.consultantLinks).where(and(eq(t.consultantLinks.clientOrgId, orgId), eq(t.consultantLinks.status, 'active')));
    await endLink(manager, link.id);
    await expect(assertOrgAccess(consultant, orgId)).rejects.toThrow(/not found/);
    await expect(endLink(manager, link.id)).rejects.toThrow(/already ended/);
  });
  it('does not let an unrelated person end a link', async () => {
    const link = (await db.select().from(t.consultantLinks).where(eq(t.consultantLinks.status, 'active')))[0];
    await expect(endLink(await as('producer@ecotrack.test'), link.id)).rejects.toThrow(/not found/);
  });
  it('shows a consultancy only its own clients', async () => {
    const consultant = await as('consultant@ecotrack.test');
    const names = (await portfolio(consultant)).map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Rift Valley Dairies Ltd', 'Lakeview Lodge Ltd']));
    expect(names).not.toContain('Savanna Drinks Ltd');
  });
});

describe('recording consumption', () => {
  it('refuses overlapping dates, future periods and impossible values, and marks what a consultant entered', async () => {
    const { consultant, manager, orgId } = await freshClient('Entries client');
    const site = await createSite(manager, orgId, { name: 'Head office', kind: 'office', headcount: 20 });
    const base = { siteId: site.id, metric: 'electricity_grid', periodStart: day(-60), periodEnd: day(-31), quantity: 3000 };
    await recordEntry(manager, orgId, base);
    await expect(recordEntry(manager, orgId, { ...base, periodStart: day(-40), periodEnd: day(-10) })).rejects.toThrow(/overlaps/);
    await expect(recordEntry(manager, orgId, { ...base, periodStart: day(-5), periodEnd: day(5) })).rejects.toThrow(/future/);
    await expect(recordEntry(manager, orgId, { ...base, periodStart: day(-9), periodEnd: day(-12) })).rejects.toThrow(/before the first day/);
    await expect(recordEntry(manager, orgId, { ...base, periodStart: day(-30), periodEnd: day(-20), quantity: -1 })).rejects.toThrow(/negative/);
    await expect(recordEntry(manager, orgId, { ...base, periodStart: day(-30), periodEnd: day(-20), metric: 'unobtainium' })).rejects.toThrow(/what was measured/);
    const e = await recordEntry(consultant, orgId, { siteId: site.id, metric: 'water_municipal', periodStart: day(-30), periodEnd: day(-1), quantity: 90 });
    expect(e.entry?.source).toBe('consultant');
    const [audit] = await db.select().from(t.auditLog).where(and(eq(t.auditLog.orgId, orgId), eq(t.auditLog.action, 'env.entry'), eq(t.auditLog.userId, consultant.id)));
    expect(audit).toBeTruthy();
  });
  it('works consumption out of a running meter and keeps the register honest', async () => {
    const { manager, orgId } = await freshClient('Register client');
    const site = await createSite(manager, orgId, { name: 'Plant' });
    const { meter } = await createMeter(manager, orgId, { siteId: site.id, name: 'Borehole', code: 'wa-1', metric: 'water_borehole', mode: 'register' });
    expect(meter.code).toBe('WA-1');
    await expect(createMeter(manager, orgId, { siteId: site.id, name: 'Again', code: 'WA-1', metric: 'water_borehole', mode: 'register' })).rejects.toThrow(/already exists/);
    expect((await recordEntry(manager, orgId, { meterId: meter.id, reading: 1000, readOn: day(-40) })).started).toBe(true);
    const second = await recordEntry(manager, orgId, { meterId: meter.id, reading: 1250, readOn: day(-10) });
    expect(second.entry).toMatchObject({ quantity: 250, periodStart: day(-39), periodEnd: day(-10) });
    await expect(recordEntry(manager, orgId, { meterId: meter.id, reading: 1200, readOn: day(-5) })).rejects.toThrow(/lower than the last one/);
    await expect(recordEntry(manager, orgId, { meterId: meter.id, reading: 1300, readOn: day(-20) })).rejects.toThrow(/after that day/);
    const third = await recordEntry(manager, orgId, { meterId: meter.id, reading: 1400, readOn: day(-2) });
    await expect(deleteEntry(manager, orgId, second.entry!.id)).rejects.toThrow(/latest reading/);
    await deleteEntry(manager, orgId, third.entry!.id);
    const [m] = await db.select().from(t.envMeters).where(eq(t.envMeters.id, meter.id));
    expect(m).toMatchObject({ lastReading: 1250, lastReadingOn: day(-10) });
  });
  it('accepts a reading from a meter with the right key and refuses anything else', async () => {
    const [m] = await db.select().from(t.envMeters).where(eq(t.envMeters.code, 'WA-01')).limit(1);
    const dairy = (await as('envmanager@ecotrack.test')).orgId!;
    const [wa] = await db.select().from(t.envMeters).where(and(eq(t.envMeters.orgId, dairy), eq(t.envMeters.code, 'WA-01')));
    expect(m).toBeTruthy();
    await expect(ingestMeterReading('emk_wrong', { code: 'WA-01', reading: 99999 })).rejects.toThrow(/Unknown meter or key/);
    await expect(ingestMeterReading(DEMO_METER_KEY, { code: 'EL-01', reading: 99999 })).rejects.toThrow(/Unknown meter or key/);
    await expect(ingestMeterReading(DEMO_METER_KEY, { code: 'WA-01' })).rejects.toThrow(/reading/);
    const r = await ingestMeterReading(DEMO_METER_KEY, { code: 'WA-01', reading: (wa.lastReading ?? 0) + 40 });
    expect(r.code).toBe('WA-01');
    const [after] = await db.select().from(t.envMeters).where(eq(t.envMeters.id, wa.id));
    expect(after.lastSeenAt).toBeTruthy();
  });
});

describe('targets and the footprint', () => {
  it('needs real baseline records, then judges progress and the footprint from the entries', async () => {
    const { manager, orgId } = await freshClient('Target client');
    const site = await createSite(manager, orgId, { name: 'Office' });
    const goal = { title: 'Cut diesel by 20%', metric: 'fuel_diesel', changePct: 20, baselineFrom: day(-120), baselineTo: day(-31), dueOn: day(200) };
    await expect(createTarget(manager, orgId, goal)).rejects.toThrow(/not enough records/);
    await recordEntry(manager, orgId, { siteId: site.id, metric: 'fuel_diesel', periodStart: day(-120), periodEnd: day(-31), quantity: 900 });
    await expect(createTarget(manager, orgId, { ...goal, baselineTo: day(-100) })).rejects.toThrow(/at least 30 days|not enough/);
    await expect(createTarget(manager, orgId, { ...goal, dueOn: day(-60) })).rejects.toThrow(/after the baseline/);
    const g = await createTarget(manager, orgId, goal);
    expect(g.baseline).toBeCloseTo(10, 6); // 900 L over 90 days
    const fp = await footprintReport(manager, orgId, day(-120), day(-31));
    expect(fp.footprint.byScope[1]).toBeCloseTo(900 * 2.68, 2);
    await setFactor(manager, orgId, { metric: 'fuel_diesel', kgCo2ePerUnit: 3, source: 'Test table 2026' });
    expect((await footprintReport(manager, orgId, day(-120), day(-31))).footprint.byScope[1]).toBeCloseTo(2700, 2);
    await expect(setFactor(manager, orgId, { metric: 'fuel_diesel', kgCo2ePerUnit: 3, source: '' })).rejects.toThrow();
    // the 90 days before those records have none, so there is nothing fair to compare with
    expect((await footprintReport(manager, orgId, day(-120), day(-31))).previous.coverage).toBe(0);
    expect((await footprintReport(manager, orgId, day(-30), day(-1))).previous.coverage).toBeGreaterThan(0.9);
    const ov = await environmentOverview(manager, orgId);
    expect(ov.hasData).toBe(true);
  });
});

describe('evidence files', () => {
  it('accepts a real PDF, refuses a disguised or oversized file, and follows organisation access on download', async () => {
    const { consultant, manager, orgId } = await freshClient('Evidence client');
    const site = await createSite(manager, orgId, { name: 'Shop' });
    const e = (await recordEntry(manager, orgId, { siteId: site.id, metric: 'electricity_grid', periodStart: day(-30), periodEnd: day(-1), quantity: 800 })).entry!;
    const f = await attachEvidence(manager, orgId, { entity: 'entry', entityId: e.id, note: 'KPLC bill' }, { name: 'bill.pdf', type: 'application/pdf', size: PDF.length, bytes: PDF });
    expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    await expect(attachEvidence(manager, orgId, { entity: 'general' }, { name: 'virus.pdf', type: 'application/pdf', size: 20, bytes: Buffer.from('MZ\x90\x00 not a pdf....') })).rejects.toThrow(/does not look like a real PDF/);
    await expect(attachEvidence(manager, orgId, { entity: 'general' }, { name: 'tool.exe', type: 'application/octet-stream', size: 5, bytes: Buffer.from('MZ...') })).rejects.toThrow(/not accepted/);
    await expect(attachEvidence(manager, orgId, { entity: 'general' }, { name: 'a.pdf', type: 'image/png', size: PDF.length, bytes: PDF })).rejects.toThrow(/not accepted/);
    await expect(attachEvidence(manager, orgId, { entity: 'general' }, { name: 'big.pdf', type: 'application/pdf', size: 6 * 1024 * 1024, bytes: PDF })).rejects.toThrow(/larger than 5 MB/);
    await expect(attachEvidence(manager, orgId, { entity: 'entry', entityId: crypto.randomUUID() }, { name: 'bill.pdf', type: 'application/pdf', size: PDF.length, bytes: PDF })).rejects.toThrow(/not found/);
    // a file cannot be hung on another organisation's record
    const dairySite = (await db.select().from(t.envSites).where(eq(t.envSites.name, 'Gilgil dairy farm')))[0];
    const dairyEntry = (await db.select().from(t.envEntries).where(eq(t.envEntries.siteId, dairySite.id)).limit(1))[0];
    await expect(attachEvidence(manager, orgId, { entity: 'entry', entityId: dairyEntry.id }, { name: 'bill.pdf', type: 'application/pdf', size: PDF.length, bytes: PDF })).rejects.toThrow(/not found/);

    expect(await loadEvidence(consultant, f.id)).toBeTruthy();
    expect(await loadEvidence(await as('hotel@ecotrack.test'), f.id)).toBeNull();
    expect(await loadEvidence(await as('envmanager@ecotrack.test'), f.id)).toBeNull();
    expect((await listEvidence(manager, orgId)).length).toBe(1);
    await deleteEntry(manager, orgId, e.id);
    expect((await listEvidence(manager, orgId)).length).toBe(0);
  });
});

describe('management system and biodiversity', () => {
  it('scores aspects, tracks findings to closure, and checks tree survival against what was planted', async () => {
    const { manager, orgId } = await freshClient('EMS client');
    await createAspect(manager, orgId, { activity: 'Boiler', aspect: 'Diesel burned', impact: 'Air pollution', severity: 4, likelihood: 3 });
    await createAspect(manager, orgId, { activity: 'Office', aspect: 'Paper', impact: 'Waste', severity: 2, likelihood: 2 });
    await expect(createAspect(manager, orgId, { activity: 'x', aspect: 'y', impact: 'z', severity: 9, likelihood: 1 })).rejects.toThrow();
    let ems = await emsOverview(manager, orgId);
    expect(ems.aspects.map((a) => [a.aspect, a.score, a.significant])).toEqual([['Diesel burned', 12, true], ['Paper', 4, false]]);
    const audit = await createAudit(manager, orgId, { kind: 'internal_audit', title: 'Annual audit', heldOn: day(-3) });
    const f = await addFinding(manager, orgId, { auditId: audit.id, kind: 'minor_nc', description: 'Legal register is out of date', dueOn: day(-1) });
    ems = await emsOverview(manager, orgId);
    expect(ems.open).toHaveLength(1); expect(ems.overdue).toBe(1);
    await expect(closeFinding(manager, orgId, { id: f.id, closeNote: '' })).rejects.toThrow();
    // A nonconformity cannot be closed on a note alone: it needs a corrective action, finished, and checked to have worked.
    await expect(closeFinding(manager, orgId, { id: f.id, closeNote: 'Register updated and approved' })).rejects.toThrow(/needs at least one corrective action/);
    const act = await createAction(manager, orgId, { findingId: f.id, description: 'Update the register and approve it', dueOn: day(5) });
    await expect(closeFinding(manager, orgId, { id: f.id, closeNote: 'Register updated and approved' })).rejects.toThrow(/not finished/);
    await setActionStatus(manager, orgId, { id: act.id, status: 'done' });
    await expect(closeFinding(manager, orgId, { id: f.id, closeNote: 'Register updated and approved' })).rejects.toThrow(/nobody has checked/);
    await expect(setActionStatus(manager, orgId, { id: act.id, status: 'verified', effectiveness: '' })).rejects.toThrow(/how you checked/);
    await setActionStatus(manager, orgId, { id: act.id, status: 'verified', effectiveness: 'Register reviewed by the auditor' });
    await closeFinding(manager, orgId, { id: f.id, closeNote: 'Register updated and approved' });
    expect((await emsOverview(manager, orgId)).open).toHaveLength(0);

    const site = await createSite(manager, orgId, { name: 'Estate' });
    const habitat = await addHabitat(manager, orgId, { siteId: site.id, name: 'River bank', type: 'riparian', areaHa: 2 });
    const planting = await addActivity(manager, orgId, { siteId: site.id, habitatId: habitat.id, kind: 'tree_planting', title: 'Bank planting', doneOn: day(-90), quantity: 200 });
    await expect(addCheck(manager, orgId, { activityId: planting.id, checkedOn: day(-30), alive: 250 })).rejects.toThrow(/Only 200 trees/);
    await expect(addCheck(manager, orgId, { activityId: planting.id, checkedOn: day(-100), alive: 100 })).rejects.toThrow(/before the planting/);
    await addCheck(manager, orgId, { activityId: planting.id, checkedOn: day(-30), alive: 150 });
    const bio = await biodiversityOverview(manager, orgId, day(-364), day(0));
    expect(bio.restoration.survival).toBeCloseTo(0.75, 6);
    await expect(addActivity(manager, orgId, { siteId: site.id, kind: 'tree_planting', title: 'Future', doneOn: day(5), quantity: 5 })).rejects.toThrow(/future/);
  });
});

describe('reports', () => {
  it('lets a consultant make a client’s report with a fingerprint, and no one else’s', async () => {
    const consultant = await as('consultant@ecotrack.test');
    const dairy = (await as('envmanager@ecotrack.test')).orgId!;
    const row = await generateReport(consultant, { kind: 'environment', from: day(-364), to: day(-1) }, dairy);
    expect(row.orgId).toBe(dairy);
    const d = await reportDetail(consultant, row.id);
    expect(d?.intact).toBe(true);
    expect(await reportDetail(await as('hotel@ecotrack.test'), row.id)).toBeNull();
    expect(await reportDetail(await as('envmanager@ecotrack.test'), row.id)).toBeTruthy();
    const savanna = (await as('producer@ecotrack.test')).orgId!;
    await expect(generateReport(consultant, { kind: 'footprint', from: day(-30), to: day(-1) }, savanna)).rejects.toThrow(/not found/);
    await expect(generateReport(await as('producer@ecotrack.test'), { kind: 'environment', from: day(-30), to: day(-1) })).rejects.toThrow();
    const list = await reportsOverview(consultant, dairy);
    expect(list.rows.some((r) => r.id === row.id)).toBe(true);
    expect(list.kinds).toEqual(expect.arrayContaining(['environment', 'footprint', 'biodiversity', 'ems_review']));
  });
  it('works out the last finished period and makes each scheduled report once', async () => {
    expect(lastFullPeriod('monthly', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(lastFullPeriod('monthly', '2026-01-02')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(lastFullPeriod('annual', '2026-03-15')).toEqual({ from: '2025-01-01', to: '2025-12-31' });
    const { manager, orgId } = await freshClient('Schedule client');
    await createSite(manager, orgId, { name: 'Office' });
    await setSchedule(manager, orgId, { kind: 'footprint', frequency: 'monthly', active: true });
    await expect(setSchedule(manager, orgId, { kind: 'chain', frequency: 'monthly', active: true })).rejects.toThrow(/Choose a report/);
    await expect(setSchedule(manager, orgId, { kind: 'footprint', frequency: 'weekly', active: true })).rejects.toThrow(/monthly or annual/);
    const made: string[] = [];
    const save = async (a: Parameters<typeof saveEnvReport>[0]) => { if (a.orgId === orgId) made.push(`${a.kind} ${a.from} ${a.to}`); await saveEnvReport(a); };
    await runScheduledReports('2026-03-15', save);
    await runScheduledReports('2026-03-20', save);
    expect(made).toEqual(['footprint 2026-02-01 2026-02-28']);
    await runScheduledReports('2026-04-02', save);
    expect(made).toHaveLength(2);
    await setSchedule(manager, orgId, { kind: 'footprint', frequency: 'monthly', active: false });
    await runScheduledReports('2026-05-02', save);
    expect(made).toHaveLength(2);
  });
});
