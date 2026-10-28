import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { applyForLicense, decideApplication, listApplications } from '@/server/regulator/licensing';
import { completeInspection, listInspections, scheduleInspection } from '@/server/regulator/inspections';
import { advanceCase, listCases, openCase, respondToCase } from '@/server/regulator/enforcement';
import { recordReading, landfillOverview } from '@/server/regulator/landfill';
import { submitReport, triageReport, contractorUpdate, giveFeedback } from '@/server/regulator/citizen';
import { trialBalance } from '@/server/finance/ledger';
import { resolveToken } from '@/server/verify';
import { inspectionResult } from '@/domain/regulation';
import { verifyAuditChain } from '@/server/audit';

async function userByEmail(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const org = async (name: string) => (await db.select().from(t.organizations).where(eq(t.organizations.name, name)))[0];

describe('licensing', () => {
  let nema: SessionUser, mtaaniAdmin: SessionUser, vwmAdmin: SessionUser, recycler: SessionUser;
  beforeAll(async () => {
    nema = await userByEmail('nema@ecotrack.test'); vwmAdmin = await userByEmail('administrator@ecotrack.test'); recycler = await userByEmail('recycler@ecotrack.test');
    // Mtaani has no admin user in the seed; act as platform admin on their behalf only for application plumbing.
    mtaaniAdmin = { ...(await userByEmail('admin@ecotrack.test')), orgId: (await org('Mtaani Haulers Ltd')).id, orgType: 'operator' };
  });

  it('only the right kind of organisation can apply for a licence type', async () => {
    await expect(applyForLicense(recycler, { licenseType: 'transporter', kind: 'new', activity: 'Haul waste around town', premises: 'Kasarani' })).rejects.toThrow(/permission|different type/);
    await expect(applyForLicense(vwmAdmin, { licenseType: 'facility', kind: 'new', activity: 'Run a recycling plant', premises: 'Kasarani' })).rejects.toThrow(/different type/);
  });
  it('blocks a second open application of the same type', async () => {
    await expect(applyForLicense(vwmAdmin, { licenseType: 'transporter', kind: 'renewal', activity: 'Renew my licence now', premises: 'Kasarani' })).rejects.toThrow(/already have an open application/);
  });
  it('approval issues a numbered licence, a fee invoice and balanced books; operators cannot decide', async () => {
    const a = await applyForLicense(mtaaniAdmin, { licenseType: 'transporter', kind: 'renewal', activity: 'Collect waste in Embakasi', premises: 'Embakasi', fleetSize: 4 });
    await expect(decideApplication(vwmAdmin, { applicationId: a.id, decision: 'approve' })).rejects.toThrow(/permission/);
    await expect(decideApplication(nema, { applicationId: a.id, decision: 'reject' })).rejects.toThrow(/reason/);
    const r = await decideApplication(nema, { applicationId: a.id, decision: 'approve', note: 'Documents complete.' });
    expect(r.status).toBe('approved');
    const [lic] = await db.select().from(t.licenses).where(eq(t.licenses.id, r.licenseId!));
    expect(lic.number).toMatch(/^NEMA\/TL\/\d{4}\/\d{4}$/);
    const old = await db.select().from(t.licenses).where(and(eq(t.licenses.orgId, lic.orgId), eq(t.licenses.status, 'renewed')));
    expect(old.length).toBeGreaterThan(0);
    const [inv] = await db.select().from(t.invoices).where(and(eq(t.invoices.payerOrgId, lic.orgId), eq(t.invoices.kind, 'licence_fee')));
    expect(inv.total).toBe(5000);
    const tb = await trialBalance(db, nema.orgId!);
    expect(tb.reduce((s, x) => s + x.debit, 0)).toBeCloseTo(tb.reduce((s, x) => s + x.credit, 0), 2);
    await expect(decideApplication(nema, { applicationId: a.id, decision: 'reject', note: 'again' })).rejects.toThrow(/already been decided/);
  });
  it('operators only see their own applications', async () => {
    const mine = await listApplications(vwmAdmin);
    expect(mine.every((x) => x.a.applicantOrgId === vwmAdmin.orgId)).toBe(true);
    expect((await listApplications(nema)).length).toBeGreaterThan(mine.length);
  });
  it('licence numbers verify publicly and expose only the register data', async () => {
    const [lic] = await db.select().from(t.licenses).where(eq(t.licenses.number, 'NEMA/RF/2023/0077'));
    const v = await resolveToken(lic.verifyToken);
    expect(v?.kind).toBe('licence');
    if (v?.kind === 'licence') { expect(v.data!.status).toBe('expired'); expect(Object.keys(v.data!)).not.toContain('email'); }
  });
});

describe('inspections and enforcement', () => {
  let nema: SessionUser, city: SessionUser, vwmAdmin: SessionUser, recyclerKrw: SessionUser;
  beforeAll(async () => { nema = await userByEmail('nema@ecotrack.test'); city = await userByEmail('municipality@ecotrack.test'); vwmAdmin = await userByEmail('administrator@ecotrack.test'); recyclerKrw = await userByEmail('recycler@ecotrack.test'); });

  it('scores a checklist as pass, conditional or fail', () => {
    expect(inspectionResult({ a: true, b: true })).toBe('pass');
    expect(inspectionResult({ a: true, b: false })).toBe('conditional');
    expect(inspectionResult({ a: false, b: false, c: false, d: true })).toBe('fail');
  });
  it('refuses to schedule in the past or inspect the wrong kind of organisation', async () => {
    const target = await org('Virgin Waste Man Ltd');
    await expect(scheduleInspection(nema, { targetOrgId: target.id, scheduledFor: '2020-01-01' })).rejects.toThrow(/today or a later date/);
    await expect(scheduleInspection(nema, { targetOrgId: (await org('NEMA Kenya')).id, scheduledFor: '2099-01-01' })).rejects.toThrow(/inspected/);
    await expect(scheduleInspection(vwmAdmin, { targetOrgId: target.id, scheduledFor: '2099-01-01' })).rejects.toThrow(/permission/);
  });
  it('a failed inspection opens an enforcement case; the case follows its flow and invoices the penalty once', async () => {
    const target = await org('Virgin Waste Man Ltd');
    const ins = await scheduleInspection(nema, { targetOrgId: target.id, scheduledFor: new Date(Date.now() + 864e5).toISOString().slice(0, 10) });
    await expect(completeInspection(nema, { inspectionId: ins.id, checks: { 0: true, 1: false, 2: false, 3: false } })).rejects.toThrow(/actions/);
    const r = await completeInspection(nema, { inspectionId: ins.id, actions: 'Fix everything', findings: 'Poor', checks: { 0: true, 1: false, 2: false, 3: false } });
    expect(r.result).toBe('fail');
    expect(r.caseId).toBeTruthy();
    const [c] = await db.select().from(t.enforcementCases).where(eq(t.enforcementCases.id, r.caseId!));
    expect(c.status).toBe('open'); expect(c.penaltyKes).toBe(50000);
    await expect(advanceCase(nema, { caseId: c.id, action: 'invoice_penalty' })).rejects.toThrow(/not available/);
    await advanceCase(nema, { caseId: c.id, action: 'issue_notice', note: 'Fix in 14 days' });
    await advanceCase(nema, { caseId: c.id, action: 'invoice_penalty' });
    await expect(advanceCase(nema, { caseId: c.id, action: 'invoice_penalty' })).rejects.toThrow(/not available/);
    const penalties = await db.select().from(t.invoices).where(and(eq(t.invoices.payerOrgId, target.id), eq(t.invoices.kind, 'penalty')));
    expect(penalties).toHaveLength(1);
    await respondToCase(vwmAdmin, c.id, 'We have repaired the trucks.');
    await expect(advanceCase(nema, { caseId: c.id, action: 'resolve' })).rejects.toThrow(/note/);
    await advanceCase(nema, { caseId: c.id, action: 'resolve', note: 'Verified on site.' });
    await expect(respondToCase(vwmAdmin, c.id, 'one more thing')).rejects.toThrow(/closed/);
  });
  it('operators cannot read or answer cases against someone else', async () => {
    const visible = await listCases(recyclerKrw);
    expect(visible.every((x) => x.c.targetOrgId === recyclerKrw.orgId)).toBe(true);
    const mprCase = (await listCases(nema)).find((x) => x.org === 'Mukuru Plastics Recyclers')!;
    await expect(respondToCase(recyclerKrw, mprCase.c.id, 'not my case but let me answer')).rejects.toThrow(/not found/i);
    const ins = await listInspections(vwmAdmin);
    expect(ins.every((x) => x.i.targetOrgId === vwmAdmin.orgId)).toBe(true);
  });
  it('only NEMA may open cases', async () => {
    await expect(openCase(city, { targetOrgId: (await org('Mtaani Haulers Ltd')).id, violation: 'Something wrong', severity: 'minor' })).rejects.toThrow(/permission/);
  });
});

describe('landfill and citizen reports', () => {
  let city: SessionUser, nema: SessionUser, resident: SessionUser, vwm: SessionUser, vwmAdmin: SessionUser, landfillId: string;
  beforeAll(async () => {
    city = await userByEmail('municipality@ecotrack.test'); nema = await userByEmail('nema@ecotrack.test'); resident = await userByEmail('resident@ecotrack.test'); vwmAdmin = await userByEmail('administrator@ecotrack.test'); vwm = vwmAdmin;
    landfillId = (await db.select().from(t.facilities).where(eq(t.facilities.type, 'landfill')))[0].id;
  });
  it('flags readings over the limit and tells the regulator', async () => {
    const r = await recordReading(city, { facilityId: landfillId, kind: 'leachate', parameter: 'Ammonia', value: 40, unit: 'mg/L', limitValue: 20 });
    expect(r.breach).toBe(true);
    const n = await db.select().from(t.notifications).where(eq(t.notifications.kind, 'landfill'));
    expect(n.length).toBeGreaterThan(0);
    expect((await recordReading(city, { facilityId: landfillId, kind: 'leachate', parameter: 'Ammonia', value: 10, unit: 'mg/L', limitValue: 20 })).breach).toBe(false);
  });
  it('landfill data is limited to the regulator and the owning municipality', async () => {
    await expect(landfillOverview(vwmAdmin)).rejects.toThrow(/permission/);
    const sites = await landfillOverview(city);
    expect(sites[0].tonnesPerDay).toBeGreaterThan(0);
    expect(sites[0].daysLeft).toBeGreaterThan(0);
  });
  it('a resident report moves through triage to resolved, earns points and can be rated once resolved', async () => {
    const r = await submitReport(resident, { type: 'illegal_dumping', locationText: 'Near Kasarani stadium gate', lat: -1.2231, lon: 36.8977, details: 'Pile of rubble' });
    expect(r.zoneId).toBeTruthy();
    await expect(giveFeedback(resident, r.id, 5)).rejects.toThrow(/resolved/);
    await expect(triageReport(resident, { reportId: r.id, status: 'acknowledged' })).rejects.toThrow(/permission/);
    await expect(triageReport(city, { reportId: r.id, status: 'assigned' })).rejects.toThrow(/who should respond/);
    await triageReport(city, { reportId: r.id, status: 'assigned', assignedOrgId: vwm.orgId!, note: 'Please clear today' });
    await contractorUpdate(vwmAdmin, r.id, 'in_progress');
    const before = (await db.select().from(t.users).where(eq(t.users.id, resident.id)))[0].points;
    await contractorUpdate(vwmAdmin, r.id, 'resolved', 'Cleared');
    const after = (await db.select().from(t.users).where(eq(t.users.id, resident.id)))[0].points;
    expect(after - before).toBe(20);
    await giveFeedback(resident, r.id, 5, 'Fast');
    await expect(triageReport(city, { reportId: r.id, status: 'in_progress' })).rejects.toThrow(/closed/);
    const [row] = await db.select().from(t.citizenReports).where(eq(t.citizenReports.id, r.id));
    expect(row.firstResponseAt).toBeTruthy(); expect(row.feedbackRating).toBe(5);
  });
  it('a contractor cannot touch jobs assigned to someone else', async () => {
    const r = await submitReport(resident, { type: 'missed_pickup', locationText: 'Some gate in town' });
    await expect(contractorUpdate(vwmAdmin, r.id, 'resolved')).rejects.toThrow(/not assigned/);
  });
  it('keeps the audit trail intact after all of that', async () => {
    const rep = await verifyAuditChain();
    expect(rep.ok).toBe(true);
    void nema;
  });
});
