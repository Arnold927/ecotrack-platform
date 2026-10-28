import { describe, it, expect, beforeAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { registerProducer, reviewProducer, addProduct, producerFor } from '@/server/epr/producers';
import { submitDeclaration, reviewDeclaration, ownedCredits } from '@/server/epr/declarations';
import { buyCredit, listCreditForSale, unlistCredit, creditMarket } from '@/server/epr/market';
import { saveAllocations, saveRate, fundSummary } from '@/server/epr/fund';
import { recordSubmission, registerCollector, verifySubmission, markPaid, redeemReward, informalOverview } from '@/server/epr/informal';
import { applyToOpportunity, decideApplication, postOpportunity } from '@/server/epr/partners';
import { recordPayment } from '@/server/finance/payments';
import { trialBalance } from '@/server/finance/ledger';
import { quarterOf } from '@/domain/epr';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const thisQ = quarterOf(new Date());

describe('producers and declarations', () => {
  let nema: SessionUser, savanna: SessionUser, nuru: SessionUser, recycler: SessionUser, vwm: SessionUser;
  beforeAll(async () => { nema = await as('nema@ecotrack.test'); savanna = await as('producer@ecotrack.test'); nuru = await as('producer2@ecotrack.test'); recycler = await as('recycler@ecotrack.test'); vwm = await as('administrator@ecotrack.test'); });

  it('only producers register, once, and NEMA approves', async () => {
    await expect(registerProducer(recycler, { brands: 'x, y', category: 'Plastics' })).rejects.toThrow(/permission/);
    await expect(registerProducer(vwm, { brands: 'Zed', category: 'Anything' })).rejects.toThrow(/Only producers/);
    await expect(registerProducer(savanna, { brands: 'Again', category: 'Beverages' })).rejects.toThrow(/already registered/);
  });
  it('a pending producer cannot declare, and unknown materials cannot be added', async () => {
    const org = (await db.insert(t.organizations).values({ type: 'producer', name: 'Pending Foods Ltd', slug: 'pending-foods' }).returning())[0];
    const [u] = await db.insert(t.users).values({ orgId: org.id, name: 'Pat', email: 'pat@pending.test', passwordHash: 'x', role: 'producer' }).returning();
    const user: SessionUser = { id: u.id, name: u.name, email: u.email, role: 'producer', orgId: org.id, orgName: org.name, orgType: 'producer', points: 0 };
    const p = await registerProducer(user, { brands: 'Pending Cola', category: 'Drinks' });
    await expect(submitDeclaration(user, { period: thisQ, lines: [{ material: 'PET', tonnes: 1 }], creditIds: [] })).rejects.toThrow(/approved/);
    await expect(addProduct(user, { sku: 'P1', name: 'Bottle', material: 'Unobtainium', annualVolumeKg: 100, recyclabilityScore: 50 })).rejects.toThrow(/material/);
    await expect(reviewProducer(user, p.id, 'active')).rejects.toThrow(/permission/);
    await reviewProducer(nema, p.id, 'active');
    expect((await producerFor(user))!.status).toBe('active');
  });
  it('rejects double declarations for one period and credits the producer does not own', async () => {
    const mkt = await creditMarket(nuru);
    const someoneElses = mkt.market[0] ?? (await ownedCredits((await as('recycler@ecotrack.test')).orgId!)).map((c) => ({ c: c.c }))[0];
    await submitDeclaration(savanna, { period: thisQ, lines: [{ material: 'PET', tonnes: 2 }], creditIds: [] }).then(async (d) => {
      await expect(submitDeclaration(savanna, { period: thisQ, lines: [{ material: 'PET', tonnes: 2 }], creditIds: [] })).rejects.toThrow(/already declared/);
      await reviewDeclaration(nema, d.id, 'reject', 'Please include caps.');
    });
    if (someoneElses) await expect(submitDeclaration(savanna, { period: thisQ, lines: [{ material: 'PET', tonnes: 2 }], creditIds: [someoneElses.c.id] })).rejects.toThrow(/own|already been used|cannot cover/);
  });
  it('a rejected declaration hands its credits back; an approved one invoices only the shortfall and the books balance', async () => {
    const listed = (await creditMarket(savanna)).market.find((m) => m.stream === 'recyclable');
    if (listed) await buyCredit(savanna, listed.c.id);
    const held = (await ownedCredits(savanna.orgId!)).filter((c) => c.c.status === 'issued' && c.stream === 'recyclable');
    expect(held.length).toBeGreaterThan(0);
    const pick = held[0];
    const d = await submitDeclaration(savanna, { period: quarterOf(new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1))), lines: [{ material: 'PET', tonnes: 2 }], creditIds: [pick.c.id] });
    expect((await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, pick.c.id)))[0].status).toBe('redeemed');
    await expect(reviewDeclaration(savanna, d.id, 'approve')).rejects.toThrow(/permission/);
    await expect(reviewDeclaration(nema, d.id, 'reject')).rejects.toThrow(/what to correct/);
    await reviewDeclaration(nema, d.id, 'reject', 'Wrong period.');
    expect((await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, pick.c.id)))[0].status).toBe('issued');
    const d2 = await submitDeclaration(savanna, { period: quarterOf(new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1))), lines: [{ material: 'PET', tonnes: 2 }], creditIds: [pick.c.id] });
    expect(d2.feeKes).toBeLessThan(0.4 * 2 * 6000);
    const r = await reviewDeclaration(nema, d2.id, 'approve');
    if (d2.feeKes > 0) { expect(r.invoiceId).toBeTruthy(); const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, r.invoiceId!)); expect(inv.total).toBeCloseTo(d2.feeKes, 2);
      await expect(recordPayment(nema, { invoiceId: inv.id, amount: inv.total + 1, method: 'bank' })).rejects.toThrow(/left to pay/);
      await recordPayment(nema, { invoiceId: inv.id, amount: inv.total, method: 'bank', reference: 'T1' });
      await expect(recordPayment(nema, { invoiceId: inv.id, amount: 1, method: 'bank' })).rejects.toThrow(/already paid/);
      await expect(recordPayment(savanna, { invoiceId: inv.id, amount: 1, method: 'cash' })).rejects.toThrow(/cannot record|already paid/); }
    const tb = await trialBalance(db, nema.orgId!);
    expect(tb.reduce((s, x) => s + x.debit, 0)).toBeCloseTo(tb.reduce((s, x) => s + x.credit, 0), 2);
  });
});

describe('credit market', () => {
  let savanna: SessionUser, recycler: SessionUser, nuru: SessionUser;
  beforeAll(async () => { savanna = await as('producer@ecotrack.test'); recycler = await as('recycler@ecotrack.test'); nuru = await as('producer2@ecotrack.test'); });
  it('lists, unlists and sells credits, moving ownership and invoicing the buyer', async () => {
    const mine = (await ownedCredits(recycler.orgId!)).find((c) => c.c.status === 'issued' && c.stream === 'recyclable')!;
    await expect(listCreditForSale(savanna, mine.c.id, 100)).rejects.toThrow(/not found/);
    await expect(listCreditForSale(recycler, mine.c.id, 0)).rejects.toThrow(/above zero/);
    await listCreditForSale(recycler, mine.c.id, 8000);
    await expect(buyCredit(recycler, mine.c.id)).rejects.toThrow(/already own/);
    await unlistCredit(recycler, mine.c.id);
    await expect(buyCredit(nuru, mine.c.id)).rejects.toThrow(/no longer for sale/);
    await listCreditForSale(recycler, mine.c.id, 8000);
    const r = await buyCredit(nuru, mine.c.id);
    expect(r.total).toBeCloseTo(mine.c.tonnes * 8000, 1);
    expect((await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, mine.c.id)))[0].ownerOrgId).toBe(nuru.orgId);
    await expect(buyCredit(savanna, mine.c.id)).rejects.toThrow(/no longer for sale/);
  });
});

describe('fund and rates', () => {
  it('shares must add to 100 and rate changes are audited', async () => {
    const nema = await as('nema@ecotrack.test'), vwm = await as('administrator@ecotrack.test');
    await expect(saveAllocations(nema, { shares: [{ category: 'Alpha', sharePct: 60 }, { category: 'Beta', sharePct: 30 }] })).rejects.toThrow(/100%/);
    await expect(saveAllocations(vwm, { shares: [{ category: 'Alpha', sharePct: 100 }] })).rejects.toThrow(/permission/);
    await saveAllocations(nema, { shares: [{ category: 'Recovery', sharePct: 70 }, { category: 'Collection', sharePct: 30 }] });
    const f = await fundSummary();
    expect(f.allocations.reduce((a, x) => a + x.amountKes, 0)).toBeCloseTo(f.collected, 0);
    await saveRate(nema, { material: 'PET', ratePerTonneKes: 6500, targetRecoveryPct: 40 });
    const [a] = await db.select().from(t.auditLog).where(and(eq(t.auditLog.action, 'epr.rate_set'), eq(t.auditLog.entityId, 'PET')));
    expect((a.detail as { to: { rate: number } }).to.rate).toBe(6500);
  });
});

describe('informal sector and partnerships', () => {
  let cbo: SessionUser, recycler: SessionUser, recycler2: SessionUser, savanna: SessionUser, ngo: SessionUser;
  beforeAll(async () => { cbo = await as('ngo@ecotrack.test'); recycler = await as('recycler@ecotrack.test'); recycler2 = await as('recycler2@ecotrack.test'); savanna = await as('producer@ecotrack.test'); ngo = await as('greenbelt@ecotrack.test'); });
  it('normalises phones, blocks duplicates, and only the receiving facility confirms and pays', async () => {
    await expect(registerCollector(cbo, { name: 'Bad Phone', phone: '12345', type: 'waste_picker' })).rejects.toThrow(/mobile number/);
    const c = await registerCollector(cbo, { name: 'Test Picker', phone: '0799 123 456', type: 'waste_picker' });
    expect(c.phone).toBe('+254799123456');
    await expect(registerCollector(cbo, { name: 'Dup', phone: '+254799123456', type: 'waste_picker' })).rejects.toThrow(/already registered/);
    const fac = (await db.select().from(t.facilities)).find((f) => f.type === 'mrf')!;
    const s = await recordSubmission(cbo, { collectorId: c.id, facilityId: fac.id, material: 'PET', weightKg: 40 });
    await expect(recordSubmission(cbo, { collectorId: c.id, facilityId: fac.id, material: 'PET', weightKg: 40 })).rejects.toThrow(/duplicate/);
    await expect(verifySubmission(recycler2, s.id, 'verify')).rejects.toThrow(/receiving facility/);
    const v = await verifySubmission(recycler, s.id, 'verify');
    expect(v.payoutKes).toBe(800); expect(v.points).toBe(80);
    await expect(verifySubmission(recycler, s.id, 'verify')).rejects.toThrow(/already been checked/);
    await expect(markPaid(recycler2, [s.id])).rejects.toThrow(/cannot pay/);
    await markPaid(cbo, [s.id], 'MP1');
    await expect(markPaid(cbo, [s.id])).rejects.toThrow(/Only verified/);
    const rewards = (await informalOverview(cbo)).rewards;
    await expect(redeemReward(cbo, c.id, rewards.find((r) => r.pointsCost > 80)!.id)).rejects.toThrow(/points/);
    await redeemReward(cbo, c.id, rewards.find((r) => r.pointsCost <= 80) ? rewards.find((r) => r.pointsCost <= 80)!.id : rewards[0].id).catch((e) => expect(String(e)).toMatch(/points/));
  });
  it('limits each organisation to its own collectors', async () => {
    const o = await informalOverview(cbo);
    expect(o.collectors.every((c) => c.c.cboId === cbo.orgId)).toBe(true);
    const o2 = await informalOverview(ngo);
    expect(o2.collectors.length).toBe(0);
  });
  it('partnership offers go to the producer who posted them and are decided only by them', async () => {
    const opp = await postOpportunity(savanna, { title: 'Test sorting partnership', description: 'We need a sorting partner for bottles in town.' });
    await expect(applyToOpportunity(savanna, { opportunityId: opp.id, kind: 'sorting', message: 'I will help myself with this task today.' })).rejects.toThrow(/own opportunity/);
    const a = await applyToOpportunity(ngo, { opportunityId: opp.id, kind: 'sorting', message: 'We can sort bottles in our yard every day.' });
    await expect(applyToOpportunity(ngo, { opportunityId: opp.id, kind: 'sorting', message: 'We can sort bottles in our yard every day.' })).rejects.toThrow(/already applied/);
    await expect(decideApplication(ngo, a.id, 'accepted')).rejects.toThrow(/not found/);
    await decideApplication(savanna, a.id, 'accepted');
    await expect(decideApplication(savanna, a.id, 'declined')).rejects.toThrow(/already approved or declined/);
  });
});
