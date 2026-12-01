import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { hashPassword } from '@/server/crypto';
import { assertOrgAccess } from '@/server/env/access';
import { createClient, createShareCode, redeemShareCode } from '@/server/env/consultancy';
import { createMeter, createSite, listEntries, recordEntry } from '@/server/env/data';
import { importEntries, importTemplate } from '@/server/env/import';
import { confirmHandover, createHandover, disputeHandover, listHandovers, receiverQueue, traceSummary } from '@/server/env/handovers';
import { approveReport, publicAssurance, signoffsFor, verificationQueue, verifyReport } from '@/server/env/signoff';
import { attentionItems, DIGEST_MAX_ITEMS, digestEmail, digestSms, emailOrgAlerts, emailPreference, runEnvAlerts, setEmailPreference, setSmsSettings, SMS_MAX_CHARS, smsOrgAlerts, smsSettings, type Attention } from '@/server/env/alerts';
import type { Email } from '@/server/integrations/email';
import type { SmsResult } from '@/server/integrations/sms';
import { createAction, createDocument, createObligation, createReadiness, createRisk, registers, renewObligation } from '@/server/env/register';
import { getBranding, saveBranding } from '@/server/env/branding';
import { attachEvidence, listEvidence } from '@/server/env/evidence';
import { addActivity, addHabitat, addObservation, biodiversityOverview } from '@/server/env/bio';
import { footprintReport, setFactor } from '@/server/env/footprint';
import { envReportPdf } from '@/server/pdf/envreport';
import { reportDetail, saveEnvReport } from '@/server/reports';
import { reportHash } from '@/server/verify';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const day = (offset: number) => new Date(Date.now() + 3 * 3600e3 + offset * 864e5).toISOString().slice(0, 10);
async function freshClient(name: string) {
  const consultant = await as('consultant@ecotrack.test');
  const { orgId } = await createClient(consultant, { name });
  const [u] = await db.insert(t.users).values({ email: `mgr-${orgId.slice(0, 8)}@ecotrack.test`, name: `${name} manager`, role: 'env_manager', orgId, passwordHash: await hashPassword('x'.repeat(12)) }).returning();
  const manager: SessionUser = { id: u.id, name: u.name, email: u.email, role: 'env_manager', orgId, orgName: name, orgType: 'business', points: 0 };
  const site = await createSite(manager, orgId, { name: 'Main site' });
  return { consultant, manager, orgId, site };
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

describe('verifier access', () => {
  it('reads only the clients that gave it a verifier code, and cannot change anything', async () => {
    const { manager, orgId, site } = await freshClient('Verifier client');
    const verifier = await as('verifier@ecotrack.test');
    await expect(assertOrgAccess(verifier, orgId)).rejects.toThrow(/not found/);
    const code = await createShareCode(manager, orgId, 'read');
    await redeemShareCode(verifier, code.code);
    await expect(assertOrgAccess(verifier, orgId)).resolves.toMatchObject({ id: orgId });
    await expect(listEntries(verifier, orgId)).resolves.toEqual([]);
    await expect(recordEntry(verifier, orgId, { siteId: site.id, metric: 'fuel_diesel', periodStart: day(-30), periodEnd: day(-1), quantity: 5 })).rejects.toThrow();
    await expect(createSite(verifier, orgId, { name: 'Nope' })).rejects.toThrow();
    // A verifier's link says "read", so it cannot see the hotel it was never given.
    const hotel = (await as('hotel@ecotrack.test')).orgId!;
    await expect(assertOrgAccess(verifier, hotel)).rejects.toThrow(/not found/);
  });
  it('matches the code to the role: a consultancy cannot use a verifier code and the reverse', async () => {
    const { manager, orgId } = await freshClient('Code client');
    const consultant = await as('consultant@ecotrack.test');
    const verifier = await as('verifier@ecotrack.test');
    const readCode = await createShareCode(manager, orgId, 'read');
    await expect(redeemShareCode(consultant, readCode.code)).rejects.toThrow(/for a verifier/);
    const writeCode = await createShareCode(manager, orgId, 'write');
    await expect(redeemShareCode(verifier, writeCode.code)).rejects.toThrow(/for a consultancy/);
    await expect(createShareCode(consultant, orgId, 'write')).rejects.toThrow();
  });
});

describe('measured and estimated records, and unusual readings', () => {
  it('records quality, and flags an amount far from the usual level without refusing it', async () => {
    const { manager, orgId, site } = await freshClient('Flag client');
    for (let m = 6; m >= 2; m--) await recordEntry(manager, orgId, { siteId: site.id, metric: 'electricity_grid', periodStart: day(-m * 30), periodEnd: day(-m * 30 + 29), quantity: 3000 });
    const high = await recordEntry(manager, orgId, { siteId: site.id, metric: 'electricity_grid', periodStart: day(-29), periodEnd: day(0), quantity: 9000, quality: 'estimated' });
    const rows = await listEntries(manager, orgId);
    const e = rows.find((r) => r.id === high.entry!.id)!;
    expect(e.flag).toBe('high'); expect(e.quality).toBe('estimated');
    expect(rows.filter((r) => r.flag).length).toBe(1);
  });
});

describe('importing past bills', () => {
  it('checks a file without saving, reports every bad row, then imports a good file as one audited batch', async () => {
    const { manager, orgId, consultant } = await freshClient('Import client');
    await createMeter(manager, orgId, { siteId: (await db.select().from(t.envSites).where(eq(t.envSites.orgId, orgId)))[0].id, name: 'Main', code: 'el-01', metric: 'electricity_grid', mode: 'period' });
    const head = 'site,metric,period_start,period_end,quantity,cost_kes,quality,meter,note\n';
    const bad = head + 'Main site,electricity_grid,2025-01-01,2025-01-31,1000,,measured,EL-01,ok\nNowhere,electricity_grid,2025-02-01,2025-02-28,1,,,,\nMain site,nonsense,2025-02-01,2025-02-28,1,,,,\nMain site,fuel_diesel,2025-03-10,2025-03-01,5,,,,\nMain site,fuel_diesel,2025-03-01,2025-03-31,-4,,,,\nMain site,fuel_diesel,2025-04-01,2025-04-30,50,,guess,,\n';
    const checked = await importEntries(manager, orgId, { csv: bad, checkOnly: true });
    expect(checked.imported).toBe(0); expect(checked.errors.map((x) => x.row)).toEqual([3, 4, 5, 6, 7]);
    expect((await importEntries(manager, orgId, { csv: bad })).imported).toBe(0);
    expect(await listEntries(manager, orgId)).toHaveLength(0);
    const good = head + 'Main site,electricity_grid,2025-01-01,2025-01-31,1000,26000,measured,EL-01,KPLC\nMain site,electricity_grid,2025-02-01,2025-02-28,900,,measured,EL-01,\nMain site,fuel_diesel,2025-01-01,2025-01-31,80,,estimated,,generator hours\n';
    const overlap = good + 'Main site,electricity_grid,2025-02-15,2025-03-10,10,,measured,EL-01,\n';
    expect((await importEntries(manager, orgId, { csv: overlap, checkOnly: true })).errors[0].message).toMatch(/overlap row 3/);
    const done = await importEntries(consultant, orgId, { csv: good });
    expect(done).toMatchObject({ total: 3, imported: 3, errors: [] });
    const rows = await listEntries(manager, orgId);
    expect(rows.map((r) => r.quality).sort()).toEqual(['estimated', 'measured', 'measured']);
    expect(rows.every((r) => r.source === 'consultant')).toBe(true);
    // The same file again overlaps what is now in the records.
    expect((await importEntries(manager, orgId, { csv: good })).errors).toHaveLength(3);
    const log = await db.select().from(t.auditLog).where(eq(t.auditLog.orgId, orgId));
    expect(log.some((l) => l.action === 'env.entries_imported')).toBe(true);
    expect(importTemplate()).toMatch(/^site,metric,period_start/);
    await expect(importEntries(manager, orgId, { csv: 'a,b\n1,2\n' })).rejects.toThrow(/"site" column/);
  });
});

describe('tracing a business’s own waste', () => {
  it('records an estimate, lets the receiver weigh it, and takes it out again if it is disputed', async () => {
    const { manager, orgId, site } = await freshClient('Waste client');
    const krw = (await as('recycler@ecotrack.test'));
    const h = await createHandover(manager, orgId, { siteId: site.id, handedOn: day(-3), metric: 'waste_recycled', declaredKg: 500, receiverOrgId: krw.orgId!, reference: 'T-1' });
    let entry = (await listEntries(manager, orgId)).find((e) => e.handoverId === h.id)!;
    expect(entry).toMatchObject({ quantity: 500, quality: 'estimated' });
    expect((await receiverQueue(krw)).rows.some((x) => x.id === h.id)).toBe(true);
    // Only the named receiver may answer, never another organisation.
    await expect(confirmHandover(await as('recycler2@ecotrack.test'), { id: h.id, confirmedKg: 400 })).rejects.toThrow(/not found/);
    await expect(confirmHandover(manager, { id: h.id, confirmedKg: 400 })).rejects.toThrow();
    await confirmHandover(krw, { id: h.id, confirmedKg: 470 });
    entry = (await listEntries(manager, orgId)).find((e) => e.handoverId === h.id)!;
    expect(entry).toMatchObject({ quantity: 470, quality: 'measured' });
    await expect(confirmHandover(krw, { id: h.id, confirmedKg: 470 })).rejects.toThrow(/already confirmed/);
    expect(traceSummary((await listHandovers(manager, orgId)).map((x) => ({ kg: x.kg, status: x.status, batchVerified: x.batchVerified, recoveredKg: x.recoveredKg })))).toMatchObject({ });

    const h2 = await createHandover(manager, orgId, { siteId: site.id, handedOn: day(-2), metric: 'waste_general', declaredKg: 200, receiverOrgId: krw.orgId! });
    await disputeHandover(krw, { id: h2.id, reason: 'We never received this load' });
    expect((await listEntries(manager, orgId)).some((e) => e.handoverId === h2.id)).toBe(false);
    expect((await listHandovers(manager, orgId)).find((x) => x.id === h2.id)!.status).toBe('disputed');
  });
  it('will not count the same days twice', async () => {
    const { manager, orgId, site } = await freshClient('Double count client');
    await recordEntry(manager, orgId, { siteId: site.id, metric: 'waste_general', periodStart: day(-30), periodEnd: day(0), quantity: 900 });
    await expect(createHandover(manager, orgId, { siteId: site.id, handedOn: day(-5), metric: 'waste_general', declaredKg: 100, receiverName: 'Local collector' })).rejects.toThrow(/counted twice/);
    await expect(createHandover(manager, orgId, { siteId: site.id, handedOn: day(5), metric: 'waste_recycled', declaredKg: 100, receiverName: 'Local collector' })).rejects.toThrow(/future/);
  });
});

describe('prepared, approved, verified', () => {
  it('moves a report through the organisation and then an outside verifier, in that order only', async () => {
    const { manager, orgId, consultant, site } = await freshClient('Assurance client');
    const verifier = await as('verifier@ecotrack.test');
    await redeemShareCode(verifier, (await createShareCode(manager, orgId, 'read')).code);
    await recordEntry(manager, orgId, { siteId: site.id, metric: 'electricity_grid', periodStart: day(-60), periodEnd: day(-31), quantity: 3000 });
    const r = await saveEnvReport({ orgId, userId: consultant.id, kind: 'environment', from: day(-90), to: day(-1), preparedBy: { orgId: consultant.orgId!, name: consultant.orgName! } });
    expect((await signoffsFor(r.id)).state).toBe('prepared');
    // Not yet approved: the verifier has nothing to do, and the consultancy that prepared it cannot approve it either.
    await expect(verifyReport(verifier, { reportId: r.id, decision: 'signed' })).rejects.toThrow(/not approved/);
    await expect(approveReport(consultant, { reportId: r.id })).rejects.toThrow();
    // It is listed, but under "not approved yet": there is nothing for the verifier to do.
    expect((await verificationQueue(verifier)).find((x) => x.id === r.id)?.state).toBe('prepared');
    await approveReport(manager, { reportId: r.id, note: 'Checked against bills' });
    expect((await signoffsFor(r.id)).state).toBe('approved');
    await expect(approveReport(manager, { reportId: r.id })).rejects.toThrow(/already approved/);
    expect((await verificationQueue(verifier)).find((x) => x.id === r.id)).toMatchObject({ state: 'approved', org: 'Assurance client' });
    // The organisation cannot sign as its own verifier.
    await expect(verifyReport(manager, { reportId: r.id, decision: 'signed' })).rejects.toThrow();
    await expect(verifyReport(verifier, { reportId: r.id, decision: 'rejected' })).rejects.toThrow(/Say what is wrong/);
    await verifyReport(verifier, { reportId: r.id, decision: 'signed', note: 'Sampled three bills' });
    const pub = await publicAssurance(r.id);
    expect(pub.state).toBe('verified');
    expect(pub.verified).toMatchObject({ by: verifier.name, org: verifier.orgName });
    await expect(verifyReport(verifier, { reportId: r.id, decision: 'signed' })).rejects.toThrow(/already verified/);
    expect((await reportDetail(verifier, r.id))?.r.id).toBe(r.id);
    // A verifier with no link to the client cannot reach its report at all.
    const other = await freshClient('Unlinked client');
    const r2 = await saveEnvReport({ orgId: other.orgId, userId: other.manager.id, kind: 'environment', from: day(-90), to: day(-1) });
    await approveReport(other.manager, { reportId: r2.id });
    await expect(verifyReport(verifier, { reportId: r2.id, decision: 'signed' })).rejects.toThrow(/not found/);
  });
  it('sends a report back with a reason, and refuses to sign one whose figures were changed', async () => {
    const { manager, orgId, consultant } = await freshClient('Returned client');
    const verifier = await as('verifier@ecotrack.test');
    await redeemShareCode(verifier, (await createShareCode(manager, orgId, 'read')).code);
    const r = await saveEnvReport({ orgId, userId: consultant.id, kind: 'environment', from: day(-90), to: day(-1) });
    await approveReport(manager, { reportId: r.id });
    await verifyReport(verifier, { reportId: r.id, decision: 'rejected', note: 'Diesel for March is missing' });
    expect((await signoffsFor(r.id)).state).toBe('returned');
    const r2 = await saveEnvReport({ orgId, userId: consultant.id, kind: 'footprint', from: day(-90), to: day(-1) });
    await db.update(t.savedReports).set({ summary: { ...(r2.summary as object), 'Total (t CO2e)': 1 } }).where(eq(t.savedReports.id, r2.id));
    await expect(approveReport(manager, { reportId: r2.id })).rejects.toThrow(/no longer matches/);
    expect(reportHash({ kind: r2.kind, title: r2.title, params: r2.params, summary: r2.summary })).toBe(r2.contentHash);
  });
});

describe('client report PDF', () => {
  it('draws a PDF with the consultancy’s name and logo, and rejects a logo that is not a real image', async () => {
    const consultant = await as('consultant@ecotrack.test');
    await expect(saveBranding(consultant, { footerText: 'x' }, { name: 'logo.png', type: 'image/png', size: 4, bytes: Buffer.from('nope') })).rejects.toThrow(/real PNG/);
    await expect(saveBranding(consultant, {}, { name: 'logo.gif', type: 'image/gif', size: 4, bytes: Buffer.from('GIF8') })).rejects.toThrow(/PNG or JPG/);
    await expect(saveBranding(consultant, {}, { name: 'big.png', type: 'image/png', size: 400 * 1024, bytes: Buffer.alloc(400 * 1024) })).rejects.toThrow(/300 KB/);
    await saveBranding(consultant, { footerText: 'GreenAudit, Westlands' }, { name: 'logo.png', type: 'image/png', size: PNG.length, bytes: PNG });
    expect(await getBranding(consultant)).toMatchObject({ hasLogo: true, footerText: 'GreenAudit, Westlands' });
    await expect(getBranding(await as('envmanager@ecotrack.test'))).rejects.toThrow();
    const buf = await envReportPdf({
      title: 'Environmental report', kind: 'environment', org: 'Client Ltd', by: 'Dennis', createdAt: new Date(), verifyToken: 'tok123', contentHash: 'abc',
      summary: { 'Grid electricity (kWh)': 12000, 'Waste to disposal (kg)': 340.5 },
      charts: [{ id: 'electricity', title: 'Electricity', unit: 'kWh', labels: ['Jan', 'Feb', 'Mar'], series: [{ name: 'Grid', values: [100, 200, 150] }] }],
      preparedBy: { name: 'GreenAudit Kenya Ltd', footerText: 'GreenAudit, Westlands', logo: null },
      assurance: { state: 'approved', approved: { by: 'Joyce', org: 'Client Ltd', at: new Date() }, verified: null, returned: null },
    }, 'http://localhost:9002');
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(buf.length).toBeGreaterThan(2000);
  });
});

describe('permits, risks, documents, training and corrective actions', () => {
  it('keeps the registers, tells the organisation once about an expiry and again when the date changes', async () => {
    const { manager, orgId } = await freshClient('Register client');
    const permit = await createObligation(manager, orgId, { kind: 'permit', title: 'Effluent discharge licence', authority: 'NEMA', expiresOn: day(12) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Old licence', expiresOn: day(-3) });
    await createObligation(manager, orgId, { kind: 'law', title: 'Waste regulations', reviewEveryMonths: 12 });
    await expect(createObligation(manager, orgId, { kind: 'permit', title: 'x' })).rejects.toThrow();
    await createRisk(manager, orgId, { kind: 'risk', title: 'Flooding of the store', likelihood: 4, impact: 4 });
    await expect(createRisk(manager, orgId, { kind: 'risk', title: 'Bad', likelihood: 9, impact: 1 })).rejects.toThrow();
    await createDocument(manager, orgId, { title: 'Environmental policy', kind: 'policy', reviewDueOn: day(-2) });
    await createReadiness(manager, orgId, { kind: 'drill', title: 'Fire drill', heldOn: day(-400), nextDueOn: day(-20) });
    await createAction(manager, orgId, { description: 'Replace the cracked bund', dueOn: day(-1) });
    const reg = await registers(manager, orgId);
    expect(reg.obligations).toHaveLength(3); expect(reg.risks).toHaveLength(1); expect(reg.documents).toHaveLength(1); expect(reg.readiness).toHaveLength(1);

    const items = await attentionItems(orgId);
    const titles = items.map((i) => i.title);
    expect(titles).toContain('Effluent discharge licence expires on ' + new Date(day(12) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }));
    expect(titles).toContain('Old licence has expired');
    expect(titles.some((x) => x.startsWith('Drill due'))).toBe(true);
    expect(titles.some((x) => x.includes('Environmental policy is due for review'))).toBe(true);
    expect(titles.some((x) => x.startsWith('Corrective action is overdue'))).toBe(true);
    expect(items[0].tone).toBe('danger');

    // Daily job: each item once. Run twice and the second run says nothing new.
    const first = await runEnvAlerts();
    expect(first).toBeGreaterThanOrEqual(items.length);
    expect(await runEnvAlerts()).toBe(0);
    // Renewing the permit moves its date, so the new expiry is announced when it comes round, and the old one is no longer shown.
    await renewObligation(manager, orgId, { id: permit.id, expiresOn: day(400) });
    expect((await attentionItems(orgId)).some((i) => i.title.startsWith('Effluent discharge licence'))).toBe(false);
    await db.update(t.emsObligations).set({ expiresOn: day(10) }).where(eq(t.emsObligations.id, permit.id));
    expect(await runEnvAlerts()).toBe(1);
  });
  it('reports a meter that has stopped sending', async () => {
    const { manager, orgId, site } = await freshClient('Quiet meter client');
    const m = await createMeter(manager, orgId, { siteId: site.id, name: 'Borehole', code: 'wa-01', metric: 'water_borehole', mode: 'register', deviceKey: true });
    const id = m.meter.id;
    await db.update(t.envMeters).set({ lastSeenAt: new Date(Date.now() - 80 * 3600e3) }).where(eq(t.envMeters.id, id));
    expect((await attentionItems(orgId)).some((i) => i.title === 'Meter WA-01 has gone quiet')).toBe(true);
    await db.update(t.envMeters).set({ lastSeenAt: new Date() }).where(eq(t.envMeters.id, id));
    expect((await attentionItems(orgId)).some((i) => i.title.includes('gone quiet'))).toBe(false);
  });
});

describe('habitats on a map, files on records, and the full footprint', () => {
  it('stores habitat positions and lets files be attached to species records, activities and habitats', async () => {
    const { manager, orgId, site } = await freshClient('Bio client');
    const habitat = await addHabitat(manager, orgId, { siteId: site.id, name: 'Wetland', type: 'wetland', lat: -0.75, lon: 36.4 });
    await expect(addHabitat(manager, orgId, { siteId: site.id, name: 'Off the map', type: 'wetland', lat: 120, lon: 0 })).rejects.toThrow();
    const obs = await addObservation(manager, orgId, { siteId: site.id, habitatId: habitat.id, observedOn: day(-2), taxon: 'bird', commonName: 'Grey crowned crane', iucn: 'EN', lat: -0.751, lon: 36.401 });
    const act = await addActivity(manager, orgId, { siteId: site.id, habitatId: habitat.id, kind: 'tree_planting', title: 'Reed planting', doneOn: day(-10), quantity: 50 });
    for (const [entity, id] of [['observation', obs.id], ['activity', act.id], ['habitat', habitat.id]] as const) {
      await attachEvidence(manager, orgId, { entity, entityId: id }, { name: 'photo.pdf', type: 'application/pdf', size: PDF.length, bytes: PDF });
    }
    const bio = await biodiversityOverview(manager, orgId, day(-364), day(0));
    expect(bio.habitats[0]).toMatchObject({ lat: -0.75, lon: 36.4, files: 1 });
    expect(bio.observations[0]).toMatchObject({ lat: -0.751, files: 1 });
    expect(bio.activities[0]).toMatchObject({ files: 1 });
    expect((await listEvidence(manager, orgId, { entity: 'habitat', entityId: habitat.id })).length).toBe(1);
    // A file cannot be pinned to a record in a different organisation.
    const other = await freshClient('Other bio client');
    await expect(attachEvidence(other.manager, other.orgId, { entity: 'habitat', entityId: habitat.id }, { name: 'a.pdf', type: 'application/pdf', size: PDF.length, bytes: PDF })).rejects.toThrow();
  });
  it('counts refrigerant leaks and freight once the organisation sets a factor, and says so until it does', async () => {
    const { manager, orgId, site } = await freshClient('Scope client');
    await recordEntry(manager, orgId, { siteId: site.id, metric: 'refrigerant_loss', periodStart: day(-20), periodEnd: day(-20), quantity: 2 });
    await recordEntry(manager, orgId, { siteId: site.id, metric: 'freight_tkm', periodStart: day(-20), periodEnd: day(-10), quantity: 1000 });
    let r = await footprintReport(manager, orgId, day(-30), day(0));
    expect(r.footprint.missingFactor).toEqual(['refrigerant_loss']);
    expect(r.footprint.byScope[3]).toBeCloseTo(110, 6);
    await setFactor(manager, orgId, { metric: 'refrigerant_loss', kgCo2ePerUnit: 1430, source: 'R134a, 100-year warming potential, IPCC AR4' });
    r = await footprintReport(manager, orgId, day(-30), day(0));
    expect(r.footprint.missingFactor).toEqual([]);
    expect(r.footprint.byScope[1]).toBeCloseTo(2860, 6);
    expect(r.footprint.byScope[3]).toBeCloseTo(110, 6);
  });
});

describe('emailed reminders', () => {
  const taken = (box: Email[]) => async (m: Email) => { box.push(m); return { id: 'x', status: 'sent' as const }; };

  it('emails each new item once, to the people who manage the records, and not again', async () => {
    const { manager, orgId } = await freshClient('Digest client');
    // A second manager who has switched the emails off, and a colleague without environmental duties, are not written to.
    await db.insert(t.users).values({ email: `off-${orgId.slice(0, 8)}@ecotrack.test`, name: 'Opted Out', role: 'env_manager', orgId, passwordHash: await hashPassword('x'.repeat(12)), envAlertEmails: false });
    await db.insert(t.users).values({ email: `col-${orgId.slice(0, 8)}@ecotrack.test`, name: 'Collector', role: 'waste_collector', orgId, passwordHash: await hashPassword('x'.repeat(12)) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Effluent discharge licence', expiresOn: day(12) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Old licence', expiresOn: day(-3) });
    await runEnvAlerts();
    const box: Email[] = [];
    const r = await emailOrgAlerts(orgId, undefined, undefined, taken(box));
    expect(r).toMatchObject({ items: 2, recipients: 1, delivered: 1, failed: 0 });
    expect(box).toHaveLength(1);
    expect(box[0].to).toBe(manager.email);
    expect(box[0].subject).toBe('Digest client: 2 environmental items need attention');
    expect(box[0].text).toMatch(/Hello Digest/);
    expect(box[0].text.indexOf('Needs action now')).toBeLessThan(box[0].text.indexOf('Coming up or worth a look'));
    expect(box[0].text).toContain('Old licence has expired');
    expect(box[0].text).toMatch(/Effluent discharge licence expires on/);
    expect(box[0].text).toContain('/ems/legal');
    expect(box[0].text).toContain('/account');
    // Nothing new, nothing sent.
    const again: Email[] = [];
    expect(await emailOrgAlerts(orgId, undefined, undefined, taken(again))).toMatchObject({ items: 0, delivered: 0 });
    expect(again).toHaveLength(0);
    // A later item goes out alone, and the in-app notification was never replaced by the email.
    await createObligation(manager, orgId, { kind: 'permit', title: 'Air licence', expiresOn: day(5) });
    await runEnvAlerts();
    const next: Email[] = [];
    await emailOrgAlerts(orgId, undefined, undefined, taken(next));
    expect(next).toHaveLength(1);
    expect(next[0].subject).toBe('Digest client: 1 environmental item needs attention');
    expect(next[0].text).toContain('Air licence expires on'); expect(next[0].text).not.toContain('Old licence');
    expect((await db.select().from(t.notifications).where(eq(t.notifications.orgId, orgId))).length).toBeGreaterThanOrEqual(3);
  });

  it('tries again the next day when every send fails, and marks the items only once one is accepted', async () => {
    const { manager, orgId } = await freshClient('Retry client');
    await createObligation(manager, orgId, { kind: 'permit', title: 'Borehole permit', expiresOn: day(-1) });
    await runEnvAlerts();
    const down = async () => ({ id: 'x', status: 'failed' as const, error: 'the mail server did not answer in time' });
    expect(await emailOrgAlerts(orgId, undefined, undefined, down)).toMatchObject({ items: 1, recipients: 1, delivered: 0, failed: 1 });
    const box: Email[] = [];
    expect(await emailOrgAlerts(orgId, undefined, undefined, taken(box))).toMatchObject({ items: 1, delivered: 1 });
    expect(box[0].text).toContain('Borehole permit has expired');
    expect(await emailOrgAlerts(orgId, undefined, undefined, taken([]))).toMatchObject({ items: 0 });
  });

  it('lets each person switch their own emails off and on without touching anyone else or the in-app list', async () => {
    const { manager, orgId } = await freshClient('Opt-out client');
    expect(await emailPreference(manager.id)).toBe(true);
    await setEmailPreference(manager, false);
    expect(await emailPreference(manager.id)).toBe(false);
    await createObligation(manager, orgId, { kind: 'permit', title: 'Waste licence', expiresOn: day(-2) });
    await runEnvAlerts();
    const none: Email[] = [];
    // Nobody to write to: nothing is sent and nothing is marked, so the item is still waiting.
    expect(await emailOrgAlerts(orgId, undefined, undefined, taken(none))).toMatchObject({ items: 1, recipients: 0, delivered: 0 });
    expect(none).toHaveLength(0);
    expect((await attentionItems(orgId)).some((i) => i.title === 'Waste licence has expired')).toBe(true);
    await setEmailPreference(manager, true);
    const box: Email[] = [];
    expect(await emailOrgAlerts(orgId, undefined, undefined, taken(box))).toMatchObject({ items: 1, delivered: 1 });
    expect(box[0].to).toBe(manager.email);
    const log = await db.select().from(t.auditLog).where(eq(t.auditLog.userId, manager.id));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['env.alert_emails_off', 'env.alert_emails_on']));
    await expect(setEmailPreference(await as('funder@ecotrack.test'), false)).rejects.toThrow();
  });

  it('writes the real message to the outbox when no mail server is connected', async () => {
    const { manager, orgId } = await freshClient('Outbox client');
    await createObligation(manager, orgId, { kind: 'permit', title: 'Stack emission licence', expiresOn: day(-4) });
    await runEnvAlerts();
    const r = await emailOrgAlerts(orgId);
    expect(r).toMatchObject({ items: 1, delivered: 1 });
    const rows = await db.select().from(t.messageOutbox).where(eq(t.messageOutbox.toAddress, manager.email));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: 'email', status: 'logged' });
    expect(rows[0].body).toContain('Stack emission licence has expired');
  });

  it('keeps the email short for a long list and reads correctly for one item', () => {
    const many = Array.from({ length: DIGEST_MAX_ITEMS + 5 }, (_, i) => ({ key: `k${i}`, tone: 'warn' as const, title: `Item ${i}`, detail: 'Detail', href: '/ems/legal', urgent: false }));
    const long = digestEmail({ org: 'Org', name: 'Joyce Wambui', items: many, baseUrl: 'https://app.example' });
    expect(long.subject).toBe(`Org: ${many.length} environmental items need attention`);
    expect(long.text).toContain('Hello Joyce,'); expect(long.text).toContain('And 5 more.');
    expect(long.text).toContain('https://app.example/ems/legal');
    expect(long.text).not.toContain(`Item ${DIGEST_MAX_ITEMS + 1}\n`);
    const one = digestEmail({ org: 'Org', name: '', items: [many[0]], baseUrl: 'https://app.example' });
    expect(one.text).toContain('Hello there,'); expect(one.text).toContain('One environmental item needs attention at Org. You have not been emailed about it before.');
  });
});

describe('texted urgent items', () => {
  type Sent = { to: string; body: string };
  const taken = (box: Sent[], status: SmsResult['status'] = 'sent') => async (m: Sent & { orgId: string }) => { box.push({ to: m.to, body: m.body }); return { id: 'x', to: m.to, status } as SmsResult };
  const item = (title: string, urgent = true): Attention => ({ key: title, tone: urgent ? 'danger' : 'warn', title, detail: 'd', href: '/ems/legal', urgent });

  it('marks expired, overdue and about-to-lapse items as urgent, and nothing else', async () => {
    const { manager, orgId } = await freshClient('Urgency client');
    await createObligation(manager, orgId, { kind: 'permit', title: 'Expired licence', expiresOn: day(-2) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Lapses in five days', expiresOn: day(5) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Lapses in three weeks', expiresOn: day(21) });
    const by = Object.fromEntries((await attentionItems(orgId)).map((i) => [i.title.replace(/ (has expired|expires on.*)$/, ''), i.urgent]));
    expect(by['Expired licence']).toBe(true);
    expect(by['Lapses in five days']).toBe(true);
    expect(by['Lapses in three weeks']).toBe(false);
  });

  it('texts each urgent item once, to people with a number who have not opted out, and not again', async () => {
    const { manager, orgId } = await freshClient('Text client');
    await setSmsSettings(manager, { phone: '0759 123 456', on: true });
    const hash = await hashPassword('x'.repeat(12));
    await db.insert(t.users).values({ email: `sms-off-${orgId.slice(0, 8)}@ecotrack.test`, name: 'No texts', role: 'env_manager', orgId, passwordHash: hash, phone: '0711000111', envAlertSms: false });
    await db.insert(t.users).values({ email: `sms-none-${orgId.slice(0, 8)}@ecotrack.test`, name: 'No number', role: 'env_manager', orgId, passwordHash: hash });
    await db.insert(t.users).values({ email: `sms-col-${orgId.slice(0, 8)}@ecotrack.test`, name: 'Collector', role: 'waste_collector', orgId, passwordHash: hash, phone: '0711000222' });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Effluent licence', expiresOn: day(-1) });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Far-off licence', expiresOn: day(20) });
    await runEnvAlerts();
    const box: Sent[] = [];
    expect(await smsOrgAlerts(orgId, undefined, undefined, taken(box))).toMatchObject({ items: 1, recipients: 1, delivered: 1, failed: 0 });
    expect(box).toEqual([{ to: '254759123456', body: expect.stringContaining('Effluent licence has expired') }]);
    expect(box[0].body).not.toContain('Far-off');
    expect(box[0].body).toContain('/environment');
    expect(box[0].body.length).toBeLessThanOrEqual(SMS_MAX_CHARS);
    const again: Sent[] = [];
    expect(await smsOrgAlerts(orgId, undefined, undefined, taken(again))).toMatchObject({ items: 0, delivered: 0 });
    expect(again).toHaveLength(0);
    // The email digest is a separate channel: it still has both items to send.
    const mail: Email[] = [];
    expect(await emailOrgAlerts(orgId, undefined, undefined, async (m) => { mail.push(m); return { id: 'x', status: 'sent' }; })).toMatchObject({ items: 2 });
  });

  it('tries again at the next run when every text fails, and marks nothing when there is nobody to text', async () => {
    const { manager, orgId } = await freshClient('Retry text client');
    await createObligation(manager, orgId, { kind: 'permit', title: 'Stack licence', expiresOn: day(-5) });
    await runEnvAlerts();
    const none: Sent[] = [];
    expect(await smsOrgAlerts(orgId, undefined, undefined, taken(none))).toMatchObject({ items: 1, recipients: 0, delivered: 0 });
    expect(none).toHaveLength(0);
    await setSmsSettings(manager, { phone: '0722333444', on: true });
    const bad: Sent[] = [];
    expect(await smsOrgAlerts(orgId, undefined, undefined, taken(bad, 'failed'))).toMatchObject({ items: 1, recipients: 1, delivered: 0, failed: 1 });
    const good: Sent[] = [];
    expect(await smsOrgAlerts(orgId, undefined, undefined, taken(good))).toMatchObject({ items: 1, delivered: 1 });
    expect(good).toHaveLength(1);
  });

  it('records the text in the outbox when no SMS provider is connected', async () => {
    const { manager, orgId } = await freshClient('Outbox text client');
    await setSmsSettings(manager, { phone: '+254733555666', on: true });
    await createObligation(manager, orgId, { kind: 'permit', title: 'Boiler certificate', expiresOn: day(-1) });
    await runEnvAlerts();
    expect(await smsOrgAlerts(orgId)).toMatchObject({ items: 1, delivered: 1 });
    const rows = await db.select().from(t.messageOutbox).where(eq(t.messageOutbox.toAddress, '254733555666'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ channel: 'sms', status: 'logged' });
    expect(rows[0].body).toContain('Boiler certificate has expired');
  });

  it('keeps each person in charge of their own number and switch', async () => {
    const { manager, orgId } = await freshClient('Settings client');
    expect(await smsSettings(manager.id)).toEqual({ phone: null, on: true });
    await expect(setSmsSettings(manager, { phone: '12345', on: true })).rejects.toThrow(/Kenyan mobile/);
    await setSmsSettings(manager, { phone: '0759 123 456', on: false });
    expect(await smsSettings(manager.id)).toEqual({ phone: '254759123456', on: false });
    await setSmsSettings(manager, { phone: '', on: false });
    expect((await smsSettings(manager.id)).phone).toBeNull();
    const log = await db.select().from(t.auditLog).where(eq(t.auditLog.userId, manager.id));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['user.phone_set', 'user.phone_removed', 'env.alert_sms_off']));
    expect(JSON.stringify(log)).not.toContain('254759123456');
    await expect(setSmsSettings(await as('funder@ecotrack.test'), { phone: '0759123456', on: true })).rejects.toThrow();
    void orgId;
  });

  it('writes a short text, names what fits, and counts the rest', () => {
    const one = digestSms({ org: 'Org', items: [item('Waste licence has expired')], baseUrl: 'https://app.example' });
    expect(one).toBe('EcoImpact: 1 urgent item at Org: Waste licence has expired. https://app.example/environment');
    const many = Array.from({ length: 12 }, (_, i) => item(`Corrective action is overdue: fix number ${i} on the loading bay`));
    const long = digestSms({ org: 'Org', items: many, baseUrl: 'https://app.example' });
    expect(long.length).toBeLessThanOrEqual(SMS_MAX_CHARS);
    expect(long).toContain('12 urgent items');
    expect(long).toMatch(/\+\d+ more\./);
    expect(long.endsWith('https://app.example/environment')).toBe(true);
    const cut = digestSms({ org: 'Org', items: [item('Corrective action is overdue: Add the discharge licence conditions to the legal register and assign an owner')], baseUrl: 'https://app.example' });
    expect(cut).toContain('…'); expect(cut).not.toMatch(/ \w\.\s/);
    const huge = digestSms({ org: 'Org', items: [item('x'.repeat(500))], baseUrl: 'https://app.example' });
    expect(huge.length).toBeLessThanOrEqual(SMS_MAX_CHARS);
    expect(huge).toContain('…');
  });
});
