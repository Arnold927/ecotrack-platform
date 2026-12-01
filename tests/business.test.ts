import { describe, it, expect } from 'vitest';
import { and, eq, like, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { post, trialBalance } from '@/server/finance/ledger';
import { issueInvoice } from '@/server/finance/invoices';
import { applyPayment } from '@/server/finance/payments';
import { startMpesaPayment, processMpesaCallback } from '@/server/integrations/mpesa';
import { createRun, approveRun, markRunPaid } from '@/server/hr/payroll';
import { createListing, placeOrder, setOrderStatus } from '@/server/business/marketplace';
import { createTicket, replyTicket } from '@/server/business/support';
import { runImport } from '@/server/admin/import';
import { generateReport } from '@/server/reports';
import { reportHash } from '@/server/verify';
import { submitAccessRequest } from '@/server/access';
import { can, ROLES } from '@/server/rbac';
import { forecast, linearFit } from '@/domain/forecast';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const vwmId = async () => (await as('administrator@ecotrack.test')).orgId!;
async function newInvoice(amount: number) {
  const accountant = await as('accountant@ecotrack.test');
  const [zim] = await db.select().from(t.clients).where(and(eq(t.clients.orgId, accountant.orgId!), like(t.clients.name, 'Mkomani%')));
  return db.transaction((tx) => issueInvoice(tx, { orgId: accountant.orgId!, kind: 'client', clientId: zim.id, billToName: zim.name, lines: [{ description: 'Test service', qty: 1, unitPrice: amount }], taxRatePct: 0, userId: accountant.id }));
}
const callback = (checkoutId: string, code: number, amount: number, receipt = 'QWE123RTY') => ({ Body: { stkCallback: { CheckoutRequestID: checkoutId, ResultCode: code, ResultDesc: code ? 'Request cancelled by user' : 'ok', CallbackMetadata: code ? undefined : { Item: [{ Name: 'Amount', Value: amount }, { Name: 'MpesaReceiptNumber', Value: receipt }, { Name: 'PhoneNumber', Value: 254712300106 }] } } } });

describe('ledger', () => {
  it('refuses an entry whose debits and credits differ', async () => {
    const orgId = await vwmId();
    await expect(db.transaction((tx) => post(tx, { orgId, memo: 'bad', source: 'manual', lines: [{ code: '1000', debit: 100 }, { code: '3000', credit: 99 }] }))).rejects.toThrow(/does not balance/);
  });
  it('keeps the books balanced after the whole demo history', async () => {
    const orgId = await vwmId();
    const tb = await db.transaction((tx) => trialBalance(tx, orgId));
    const dr = tb.reduce((a, r) => a + r.debit, 0), cr = tb.reduce((a, r) => a + r.credit, 0);
    expect(Math.abs(dr - cr)).toBeLessThan(0.01);
    expect(dr).toBeGreaterThan(0);
  });
});

describe('invoices and payments', () => {
  it('moves through partly paid to paid and refuses overpayment or a second payment', async () => {
    const inv = await newInvoice(1000);
    const pay = (amount: number) => db.transaction((tx) => applyPayment(tx, { invoiceId: inv.id, amount, method: 'bank', reference: 'T' + amount }));
    expect((await pay(400)).invoice.status).toBe('partially_paid');
    await expect(pay(700)).rejects.toThrow(/left to pay/);
    expect((await pay(600)).invoice.status).toBe('paid');
    await expect(pay(1)).rejects.toThrow(/already paid/);
  });
});

describe('M-Pesa', () => {
  it('applies a successful callback once and ignores a repeat', async () => {
    const inv = await newInvoice(2000);
    const portal = await as('client@ecotrack.test');
    const start = await startMpesaPayment(portal, { invoiceId: inv.id, phone: '0712300106' });
    expect(start.mode).toBe('simulated'); expect(start.checkoutId).toMatch(/^SIM-/);
    expect((await processMpesaCallback(callback(start.checkoutId, 0, 2000))).status).toBe('applied');
    expect((await processMpesaCallback(callback(start.checkoutId, 0, 2000))).status).toBe('duplicate');
    const [after] = await db.select().from(t.invoices).where(eq(t.invoices.id, inv.id));
    expect(after.status).toBe('paid'); expect(after.amountPaid).toBe(2000);
    const lines = await db.select({ n: sql<number>`count(*)::int` }).from(t.payments).where(and(eq(t.payments.invoiceId, inv.id), eq(t.payments.status, 'succeeded')));
    expect(lines[0].n).toBe(1);
  });
  it('records a cancelled prompt as failed and leaves the invoice open', async () => {
    const inv = await newInvoice(1500);
    const start = await startMpesaPayment(await as('client@ecotrack.test'), { invoiceId: inv.id, phone: '254712300106' });
    expect((await processMpesaCallback(callback(start.checkoutId, 1032, 0))).status).toBe('failed');
    const [after] = await db.select().from(t.invoices).where(eq(t.invoices.id, inv.id));
    expect(after.amountPaid).toBe(0);
  });
  it('ignores callbacks for payments it never started, and rejects junk', async () => {
    expect((await processMpesaCallback(callback('ws_CO_UNKNOWN', 0, 10))).status).toBe('unknown');
    await expect(processMpesaCallback({} as never)).rejects.toThrow(/Not an M-Pesa callback/);
  });
  it('stops people paying invoices that are not theirs and rejects bad phone numbers', async () => {
    const inv = await newInvoice(900);
    await expect(startMpesaPayment(await as('recycler@ecotrack.test'), { invoiceId: inv.id, phone: '0712300106' })).rejects.toThrow(/cannot pay/);
    await expect(startMpesaPayment(await as('client@ecotrack.test'), { invoiceId: inv.id, phone: '12345678901' })).rejects.toThrow(/Kenyan mobile/);
  });
});

describe('payroll approval', () => {
  it('needs a different approver, then posts to the books and can be paid once', async () => {
    const accountant = await as('accountant@ecotrack.test'), admin = await as('administrator@ecotrack.test');
    const run = await createRun(accountant, { period: '2027-01' });
    await expect(approveRun(accountant, run.id)).rejects.toThrow(); // accountants cannot approve at all
    await approveRun(admin, run.id);
    expect((await db.select().from(t.payrollRuns).where(eq(t.payrollRuns.id, run.id)))[0].status).toBe('approved');
    await expect(approveRun(admin, run.id)).rejects.toThrow(/already been approved/);
    const tb = await db.transaction((tx) => trialBalance(tx, admin.orgId!));
    expect(Math.abs(tb.reduce((a, r) => a + r.debit - r.credit, 0))).toBeLessThan(0.01);
    await markRunPaid(accountant, { runId: run.id, method: 'bank' });
    await expect(markRunPaid(accountant, { runId: run.id, method: 'bank' })).rejects.toThrow();
  });
  it('does not let the person who prepared a run approve it, even with permission', async () => {
    const admin = await as('administrator@ecotrack.test');
    const run = await createRun(admin, { period: '2027-02' });
    await expect(approveRun(admin, run.id)).rejects.toThrow(/someone else/);
  });
  it('does not let one organisation read or approve another’s run', async () => {
    const [r] = await db.select().from(t.payrollRuns).limit(1);
    await expect(approveRun(await as('recycler@ecotrack.test'), r.id)).rejects.toThrow();
  });
});

describe('marketplace', () => {
  it('reserves stock, invoices the buyer, and gives both back on cancel', async () => {
    const seller = await as('recycler@ecotrack.test'), buyer = await as('recycler2@ecotrack.test');
    const l = await createListing(seller, { title: 'Test PET bales', category: 'PET plastic', pricePerTonneKes: 30000, quantityTonnes: 10, location: 'Kwale' });
    await expect(placeOrder(seller, { listingId: l.id, quantityTonnes: 1, delivery: 'self_collect', contactName: 'Alice', contactPhone: '0712345678' })).rejects.toThrow(/own listing/);
    await expect(placeOrder(buyer, { listingId: l.id, quantityTonnes: 11, delivery: 'self_collect', contactName: 'Bobby', contactPhone: '0712345678' })).rejects.toThrow(/Only 10 t/);
    const o = await placeOrder(buyer, { listingId: l.id, quantityTonnes: 4, delivery: 'self_collect', contactName: 'Bobby', contactPhone: '0712345678' });
    expect((await db.select().from(t.listings).where(eq(t.listings.id, l.id)))[0].quantityTonnes).toBe(6);
    const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, o.invoiceId!));
    expect(inv.payerOrgId).toBe(buyer.orgId); expect(inv.subtotal).toBe(120000);
    await setOrderStatus(seller, { id: o.id, status: 'cancelled' });
    expect((await db.select().from(t.listings).where(eq(t.listings.id, l.id)))[0].quantityTonnes).toBe(10);
    expect((await db.select().from(t.invoices).where(eq(t.invoices.id, o.invoiceId!)))[0].status).toBe('void');
  });
  it('keeps portal clients and residents out of the marketplace', () => {
    expect(can('client_user', 'marketplace:browse')).toBe(false);
    expect(can('community_user', 'marketplace:browse')).toBe(false);
    expect(can('waste_recycler', 'marketplace:sell')).toBe(true);
  });
});

describe('support access', () => {
  it('stops a portal client replying on another client’s ticket', async () => {
    const cm = await as('clients@ecotrack.test'), portal = await as('client@ecotrack.test');
    const [other] = await db.select().from(t.clients).where(and(eq(t.clients.orgId, cm.orgId!), sql`${t.clients.name} not ilike 'Mkomani%'`));
    const tk = await createTicket(cm, { subject: 'Someone else’s ticket', category: 'general', priority: 'normal', clientId: other.id, body: 'Internal ticket for another client.' });
    await expect(replyTicket(portal, { ticketId: tk.id, body: 'I should not be able to write here.' })).rejects.toThrow();
  });
});

describe('CSV import', () => {
  it('imports good rows and reports bad ones by row number', async () => {
    const admin = await as('administrator@ecotrack.test');
    const csv = 'name,segment,location\nImport Test Cafe,commercial,Westlands\nX,commercial,Nowhere\nImport Test Flats,not_a_segment,Kilimani\nImport Test Cafe,commercial,Duplicate';
    const r = await runImport(admin, { kind: 'clients', csv });
    expect(r.ok).toBe(1); expect(r.failed).toBe(3);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4, 5]);
    expect(r.errors[2].message).toMatch(/already exists/);
  });
  it('refuses a file with no name column and refuses non-admins', async () => {
    const admin = await as('administrator@ecotrack.test');
    await expect(runImport(admin, { kind: 'clients', csv: 'title,city\nA,B' })).rejects.toThrow(/"name" column/);
    await expect(runImport(await as('collector@ecotrack.test'), { kind: 'clients', csv: 'name\nSomeone' })).rejects.toThrow();
  });
});

describe('reports', () => {
  it('fingerprints figures so an edited report no longer matches', async () => {
    const admin = await as('administrator@ecotrack.test');
    const r = await generateReport(admin, { kind: 'chain', from: '2026-08-01', to: '2026-10-20' });
    expect(r.contentHash).toBe(reportHash(r));
    const tampered = { ...r, summary: { ...(r.summary as Record<string, number | string>), 'Collected (kg)': 999999 } };
    expect(reportHash(tampered)).not.toBe(r.contentHash);
  });
  it('only offers each role the reports it should see', async () => {
    await expect(generateReport(await as('producer@ecotrack.test'), { kind: 'finance', from: '2026-08-01', to: '2026-10-20' })).rejects.toThrow();
    await expect(generateReport(await as('administrator@ecotrack.test'), { kind: 'chain', from: '2026-10-20', to: '2026-08-01' })).rejects.toThrow(/before the first day/);
  });
});

describe('access requests', () => {
  const base = { firstName: 'Test', lastName: 'Person', company: 'Test Co', role: 'Recycler or processor' as const };
  it('stores a request once per day per email and notifies platform admins', async () => {
    await submitAccessRequest({ ...base, email: 'Dup@Example.com' });
    await submitAccessRequest({ ...base, email: 'dup@example.com' });
    const rows = await db.select().from(t.demoRequests).where(eq(t.demoRequests.email, 'dup@example.com'));
    expect(rows).toHaveLength(1);
    const [n] = await db.select({ c: sql<number>`count(*)::int` }).from(t.notifications).where(eq(t.notifications.kind, 'access_request'));
    expect(n.c).toBeGreaterThan(0);
  });
  it('quietly drops submissions that fill the hidden field', async () => {
    await submitAccessRequest({ ...base, email: 'bot@example.com', website: 'http://spam.example' });
    expect(await db.select().from(t.demoRequests).where(eq(t.demoRequests.email, 'bot@example.com'))).toHaveLength(0);
  });
  it('validates input', async () => {
    await expect(submitAccessRequest({ ...base, email: 'not-an-email' })).rejects.toThrow();
  });
});

describe('permissions', () => {
  it('keeps finance and HR away from field and portal roles', () => {
    for (const r of ['waste_collector', 'client_user', 'community_user', 'producer'] as const) { expect(can(r, 'finance:read')).toBe(false); expect(can(r, 'hr:write')).toBe(false); }
    expect(can('accountant', 'finance:write')).toBe(true);
    expect(can('accountant', 'finance:approve')).toBe(false);
  });
  it('limits platform and admin powers to the right roles', () => {
    expect(ROLES.filter((r) => can(r, 'platform:manage'))).toEqual(['platform_admin']);
    expect(ROLES.filter((r) => can(r, 'users:manage')).sort()).toEqual(['administrator', 'consultant', 'env_manager', 'platform_admin', 'verifier']);
    expect(ROLES.filter((r) => can(r, 'portal:client'))).toEqual(['client_user']);
  });
  it('only lets regulators verify processing batches', () => {
    expect(ROLES.filter((r) => can(r, 'processing:verify')).sort()).toEqual(['municipality', 'nema_officer', 'platform_admin']);
  });
});

describe('forecast', () => {
  it('extends a straight line exactly with no band', () => {
    const f = forecast([10, 20, 30, 40, 50, 60, 70, 80], 2);
    expect(f.values[0].value).toBeCloseTo(90); expect(f.values[1].value).toBeCloseTo(100);
    expect(f.r2).toBeCloseTo(1); expect(f.confidence).toBe('good');
    expect(f.values[0].high - f.values[0].low).toBeCloseTo(0);
  });
  it('is honest about short or noisy history', () => {
    expect(forecast([5, 9, 7], 2).confidence).toBe('low');
    expect(forecast([50, 10, 80, 5, 60, 20, 70, 15], 2).confidence).toBe('low');
  });
  it('widens the band further out, never goes below zero, and survives empty input', () => {
    const f = forecast([20, 40, 25, 45, 30, 50, 35, 55], 4);
    expect(f.values.every((v) => v.low >= 0 && v.value >= 0)).toBe(true);
    expect(f.values[3].high - f.values[3].low).toBeGreaterThan(f.values[0].high - f.values[0].low);
    expect(linearFit([])).toEqual({ slope: 0, intercept: 0, r2: 0, se: 0 });
    expect(forecast([], 2).values).toHaveLength(2);
  });
});
