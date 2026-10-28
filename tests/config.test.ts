import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { registerProducer, reviewProducer, addProduct } from '@/server/epr/producers';
import { submitDeclaration, reviewDeclaration } from '@/server/epr/declarations';
import { getPolicy, savePolicy } from '@/server/epr/policy';
import { saveSettings, savePayeBands, loadSettings } from '@/server/admin/settings';
import { ratesFor } from '@/server/hr/payroll';
import { DEFAULT_POLICY } from '@/domain/epr';
import { DEFAULT_RATES } from '@/domain/payroll';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const policyForm = (o: Partial<{ basis: 'shortfall' | 'placed'; creditsOffset: boolean; exemptBelowTonnes: number; minimumFeeKes: number }> = {}) => ({ basis: 'shortfall' as const, creditsOffset: true, exemptBelowTonnes: 0, minimumFeeKes: 0, ...o });

describe('EPR fee rules end to end', () => {
  let nema: SessionUser, farm: SessionUser, savanna: SessionUser;
  beforeAll(async () => {
    nema = await as('nema@ecotrack.test'); savanna = await as('producer@ecotrack.test');
    const org = (await db.insert(t.organizations).values({ type: 'producer', name: 'Rules Test Foods', slug: 'rules-test-foods' }).returning())[0];
    const [u] = await db.insert(t.users).values({ orgId: org.id, name: 'Rae', email: 'rae@rules.test', passwordHash: 'x', role: 'producer' }).returning();
    farm = { id: u.id, name: u.name, email: u.email, role: 'producer', orgId: org.id, orgName: org.name, orgType: 'producer', points: 0 };
    const p = await registerProducer(farm, { brands: 'Rules Cola', category: 'Drinks' });
    await reviewProducer(nema, p.id, 'active');
    await addProduct(farm, { sku: 'R1', name: 'Bottle', material: 'PET', annualVolumeKg: 4000, recyclabilityScore: 60 });
  });
  afterAll(async () => { await savePolicy(nema, policyForm()); });

  it('starts as pay or prove and only the regulator can change it', async () => {
    expect(await getPolicy()).toEqual(DEFAULT_POLICY);
    await expect(savePolicy(farm, policyForm({ basis: 'placed' }))).rejects.toThrow(/permission/);
    await expect(savePolicy(savanna, policyForm({ basis: 'placed' }))).rejects.toThrow(/permission/);
    await expect(savePolicy(nema, policyForm({ minimumFeeKes: -5 }))).rejects.toThrow();
    await expect(savePolicy(nema, { ...policyForm(), basis: 'everything' as never })).rejects.toThrow();
    expect(await getPolicy()).toEqual(DEFAULT_POLICY);
  });

  it('a saved change is audited and applies to new declarations only', async () => {
    const [rate] = await db.select().from(t.eprFeeRates).where(eq(t.eprFeeRates.material, 'PET'));
    const before = await submitDeclaration(farm, { period: '2019-Q1', lines: [{ material: 'PET', tonnes: 10 }], creditIds: [] });
    expect(before.feeKes).toBeCloseTo(10 * (rate.targetRecoveryPct / 100) * rate.ratePerTonneKes, 2);
    await savePolicy(nema, policyForm({ basis: 'placed' }));
    expect((await getPolicy()).basis).toBe('placed');
    const [again] = await db.select().from(t.eprDeclarations).where(eq(t.eprDeclarations.id, before.id));
    expect(again.feeKes).toBe(before.feeKes);
    const log = await db.select().from(t.auditLog).where(eq(t.auditLog.action, 'epr.policy_set'));
    expect(log.length).toBeGreaterThan(0);
    const after = await submitDeclaration(farm, { period: '2019-Q2', lines: [{ material: 'PET', tonnes: 10 }], creditIds: [] });
    expect(after.feeKes).toBeCloseTo(10 * rate.ratePerTonneKes, 2);
    expect(after.lines.policy?.basis).toBe('placed');
  });

  it('an approved declaration is invoiced for exactly the fee, in the wording of the rules it was made under', async () => {
    const [rate] = await db.select().from(t.eprFeeRates).where(eq(t.eprFeeRates.material, 'PET'));
    await savePolicy(nema, policyForm({ basis: 'placed', minimumFeeKes: 10_000_000 }));
    const d = await submitDeclaration(farm, { period: '2019-Q3', lines: [{ material: 'PET', tonnes: 1 }], creditIds: [] });
    expect(d.feeKes).toBe(10_000_000); expect(d.lines.minimumApplied).toBe(true);
    await savePolicy(nema, policyForm()); // the rules change again before review; the stored workings still decide the invoice
    const r = await reviewDeclaration(nema, d.id, 'approve');
    const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, r.invoiceId!));
    const lines = inv.lines;
    const subtotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
    expect(subtotal).toBeCloseTo(10_000_000, 2);
    expect(lines.some((l) => /placed on the market/.test(l.description))).toBe(true);
    expect(lines.some((l) => /Minimum fee/.test(l.description))).toBe(true);
    expect(rate.ratePerTonneKes).toBeGreaterThan(0);
  });

  it('exempt producers owe nothing and are told to take credits out; credits are refused when they do not count', async () => {
    await savePolicy(nema, policyForm({ exemptBelowTonnes: 50 }));
    const d = await submitDeclaration(farm, { period: '2019-Q4', lines: [{ material: 'PET', tonnes: 3 }], creditIds: [] });
    expect(d.feeKes).toBe(0); expect(d.lines.exempt).toBe(true);
    const r = await reviewDeclaration(nema, d.id, 'approve');
    expect(r.invoiceId).toBeNull();
    // A fresh, unspent credit owned by this producer, cloned from an existing recyclable batch.
    const [src] = await db.select().from(t.processingBatches).where(eq(t.processingBatches.stream, 'recyclable')).limit(1);
    const { id: _drop, ...rest } = src;
    const [batch] = await db.insert(t.processingBatches).values({ ...rest, code: `CFG-${Date.now()}`, verifyToken: `cfg-${Date.now()}` }).returning();
    const [cred] = await db.insert(t.recoveryCredits).values({ serial: `CFG-RC-${Date.now()}`, recyclerOrgId: batch.orgId, batchId: batch.id, material: 'PET', tonnes: 5, ownerOrgId: farm.orgId!, status: 'issued' }).returning();
    await expect(submitDeclaration(farm, { period: '2018-Q1', lines: [{ material: 'PET', tonnes: 3 }], creditIds: [cred.id] })).rejects.toThrow(/no fee is due/);
    await savePolicy(nema, policyForm({ creditsOffset: false }));
    await expect(submitDeclaration(farm, { period: '2018-Q2', lines: [{ material: 'PET', tonnes: 3 }], creditIds: [cred.id] })).rejects.toThrow(/do not count/);
    // Refused declarations leave the credit unspent.
    expect((await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, cred.id)))[0].status).toBe('issued');
  });
});

describe('payroll settings end to end', () => {
  let admin: SessionUser, clerk: SessionUser;
  beforeAll(async () => { admin = await as('administrator@ecotrack.test'); clerk = await as('collector@ecotrack.test'); });
  const base = (o: Record<string, unknown> = {}) => ({ name: admin.orgName!, ...o });

  it('custom PAYE bands are validated, stored, used by payroll, and survive saving the other settings', async () => {
    await expect(savePayeBands(clerk, { bands: [{ upTo: null, ratePct: 10 }] })).rejects.toThrow(/permission/);
    await expect(savePayeBands(admin, { bands: [{ upTo: 50000, ratePct: 10 }] })).rejects.toThrow(/last band/);
    await expect(savePayeBands(admin, { bands: [{ upTo: 50000, ratePct: 10 }, { upTo: 40000, ratePct: 20 }, { upTo: null, ratePct: 30 }] })).rejects.toThrow(/higher than/);
    await savePayeBands(admin, { bands: [{ upTo: 50000, ratePct: 10 }, { upTo: null, ratePct: 20 }] });
    expect((await ratesFor(admin.orgId!)).paye).toEqual([{ upTo: 50000, rate: 0.1 }, { upTo: null, rate: 0.2 }]);
    await saveSettings(admin, base({ shifMinimum: 450 }));
    const r = await ratesFor(admin.orgId!);
    expect(r.paye).toEqual([{ upTo: 50000, rate: 0.1 }, { upTo: null, rate: 0.2 }]);
    expect(r.shifMinimum).toBe(450);
  });

  it('going back to the built-in bands removes the override', async () => {
    await savePayeBands(admin, { reset: true, bands: [] });
    const r = await ratesFor(admin.orgId!);
    expect(r.paye).toEqual(DEFAULT_RATES.paye);
    expect((await loadSettings(admin))!.rates.paye).toBeUndefined();
    await saveSettings(admin, base());
    expect((await ratesFor(admin.orgId!)).shifMinimum).toBe(DEFAULT_RATES.shifMinimum);
  });
});
