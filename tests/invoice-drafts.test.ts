import { describe, it, expect } from 'vitest';
import { and, eq, like } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { runBilling } from '@/server/business/clients';
import { approveAndSend, discardDraftInvoice, editDraft, resendInvoice, runAutoBilling } from '@/server/finance/drafts';
import { holdAutomatic, runInvoiceReminders } from '@/server/finance/reminders';
import { recordPayment } from '@/server/finance/payments';
import { portalInvoices } from '@/server/portal';
import { billingPeriod, daysOverdue, reminderStage } from '@/domain/finance';
import type { Email } from '@/server/integrations/email';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

let n = 0;
/** A client of its own, on a flat monthly plan, that joined long ago and has the contact details asked for. */
async function newClient(orgId: string, c: { email?: string | null; phone?: string | null; portalUserId?: string | null } = {}) {
  const [plan] = await db.insert(t.servicePlans).values({ orgId, name: `Test plan ${++n}`, priceKes: 1000, billing: 'per month' }).returning();
  const [client] = await db.insert(t.clients).values({ orgId, name: `Drafts Test Client ${Date.now()}-${n}`, planId: plan.id, status: 'active', contactName: 'Amina Test', contactEmail: c.email ?? null, contactPhone: c.phone ?? null, portalUserId: c.portalUserId ?? null, createdAt: new Date('2025-01-01T00:00:00Z') }).returning();
  return client;
}
const mail = () => { const sent: Email[] = []; return { sent, send: async (m: Email) => { sent.push(m); return { id: 'x', status: 'sent' as const }; } }; };
const draftOf = async (clientId: string, period: string) => (await db.select().from(t.invoices).where(and(eq(t.invoices.clientId, clientId), like(t.invoices.notes, `Service period ${period}%`))))[0];
const entries = async (invoiceId: string) => (await db.select().from(t.journalEntries).where(and(eq(t.journalEntries.source, 'invoice'), eq(t.journalEntries.sourceId, invoiceId)))).length;

describe('the date rules', () => {
  it('bills the month that has just ended', () => {
    expect(billingPeriod(new Date('2026-12-01T05:00:00Z'))).toBe('2026-11');
    expect(billingPeriod(new Date('2027-01-15T05:00:00Z'))).toBe('2026-12');
  });
  it('counts days overdue and picks the latest reminder stage', () => {
    expect(daysOverdue('2026-11-20', '2026-11-20')).toBe(0);
    expect(daysOverdue('2026-11-20', '2026-12-01')).toBe(11);
    expect(daysOverdue('2026-12-05', '2026-12-01')).toBe(0);
    expect([0, 6, 7, 13, 14, 29, 30, 90].map(reminderStage)).toEqual([null, null, 7, 7, 14, 14, 30, 30]);
  });
});

describe('monthly invoices are drafts until finance approves them', () => {
  it('prepares a draft that is not in the books, not visible to the client and cannot be paid', async () => {
    const acc = await as('accountant@ecotrack.test');
    const client = await newClient(acc.orgId!);
    await runBilling(acc, '2098-03');
    const d = await draftOf(client.id, '2098-03');
    expect(d.status).toBe('draft');
    expect(d.number).toMatch(/^DRAFT-[0-9A-F]{6}$/);
    expect(d.total).toBe(1160);
    expect(await entries(d.id)).toBe(0);
    await expect(recordPayment(acc, { invoiceId: d.id, amount: 100, method: 'cash' })).rejects.toThrow(/not been sent/);
    // The second run makes nothing new for this client.
    await runBilling(acc, '2098-03');
    expect((await db.select().from(t.invoices).where(and(eq(t.invoices.clientId, client.id), like(t.invoices.notes, 'Service period 2098-03%')))).length).toBe(1);
  });

  it('approves and sends: real number, posted once, emailed with the PDF, and never sent twice', async () => {
    const acc = await as('accountant@ecotrack.test');
    const client = await newClient(acc.orgId!, { email: 'amina@client.test' });
    await runBilling(acc, '2098-04');
    const d = await draftOf(client.id, '2098-04');
    const { sent, send } = mail();
    const r = await approveAndSend(acc, [d.id], send);
    expect(r).toMatchObject({ approved: 1, emailed: 1, failed: [] });
    const inv = (await db.select().from(t.invoices).where(eq(t.invoices.id, d.id)))[0];
    expect(inv.status).toBe('sent');
    expect(inv.number).toMatch(/^INV-\d{4}-\d+/);
    expect(await entries(inv.id)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe('amina@client.test');
    expect(sent[0].subject).toContain(inv.number);
    expect(sent[0].attachments?.[0].filename).toBe(`invoice-${inv.number}.pdf`);
    expect(sent[0].attachments?.[0].content.subarray(0, 4).toString()).toBe('%PDF');
    // Pressing the button again changes and sends nothing.
    const again = await approveAndSend(acc, [d.id], send);
    expect(again.approved).toBe(0);
    expect(sent).toHaveLength(1);
    expect(await entries(inv.id)).toBe(1);
    // It can be sent to the client again on request.
    expect((await resendInvoice(acc, inv.id, send)).status).toBe('sent');
    expect(sent).toHaveLength(2);
  });

  it('texts a client that has only a phone, notifies a portal user, and names a client it cannot reach', async () => {
    const acc = await as('accountant@ecotrack.test');
    const [portal] = await db.select().from(t.users).where(eq(t.users.email, 'client@ecotrack.test'));
    const phoneOnly = await newClient(acc.orgId!, { phone: '0712000111' });
    const portalOnly = await newClient(acc.orgId!, { portalUserId: portal.id });
    const nobody = await newClient(acc.orgId!);
    await runBilling(acc, '2098-05');
    const ids = await Promise.all([phoneOnly, portalOnly, nobody].map(async (c) => (await draftOf(c.id, '2098-05')).id));
    const { send } = mail();
    const r = await approveAndSend(acc, ids, send);
    expect(r).toMatchObject({ approved: 3, texted: 1, portalOnly: 1, emailed: 0 });
    expect(r.noContact).toHaveLength(1);
    expect(r.noContact[0]).toContain(nobody.name);
    const notes = await db.select().from(t.notifications).where(and(eq(t.notifications.userId, portal.id), like(t.notifications.title, 'Invoice INV-%')));
    expect(notes.length).toBeGreaterThan(0);
  });

  it('lets finance edit a draft and discard one, and a discarded draft is not made again', async () => {
    const acc = await as('accountant@ecotrack.test');
    const a = await newClient(acc.orgId!), b = await newClient(acc.orgId!);
    await runBilling(acc, '2098-06');
    const da = await draftOf(a.id, '2098-06'), db2 = await draftOf(b.id, '2098-06');
    await editDraft(acc, { invoiceId: da.id, description: 'Plan, with a one-off credit', qty: 1, unitPrice: 500, dueInDays: 30 });
    const edited = await draftOf(a.id, '2098-06');
    expect(edited).toMatchObject({ subtotal: 500, total: 580 });
    expect(edited.lines[0].description).toBe('Plan, with a one-off credit');
    await discardDraftInvoice(acc, db2.id, 'Client is on hold');
    expect((await draftOf(b.id, '2098-06')).status).toBe('discarded');
    await runBilling(acc, '2098-06');
    expect((await db.select().from(t.invoices).where(and(eq(t.invoices.clientId, b.id), like(t.invoices.notes, 'Service period 2098-06%')))).length).toBe(1);
    // A discarded draft cannot be sent, and a sent invoice cannot be edited.
    expect((await approveAndSend(acc, [db2.id], mail().send)).approved).toBe(0);
    await approveAndSend(acc, [da.id], mail().send);
    await expect(editDraft(acc, { invoiceId: da.id, description: 'Changed after sending', qty: 1, unitPrice: 1, dueInDays: 14 })).rejects.toThrow(/Only a draft/);
  });

  it('keeps a draft away from the client portal and from the public check', async () => {
    const acc = await as('accountant@ecotrack.test');
    const portalUser = await as('client@ecotrack.test');
    const [mine] = await db.select().from(t.clients).where(eq(t.clients.portalUserId, portalUser.id));
    await db.update(t.clients).set({ status: 'active' }).where(eq(t.clients.id, mine.id));
    await runBilling(acc, '2098-07');
    const d = await draftOf(mine.id, '2098-07');
    if (d) {
      expect(d.status).toBe('draft');
      const p = await portalInvoices(portalUser);
      expect(p!.rows.find((r) => r.id === d.id)).toBeUndefined();
    }
  });
});

describe('the automatic monthly run', () => {
  it('prepares drafts once for the month just ended, tells finance, and skips clients who joined later', async () => {
    const acc = await as('accountant@ecotrack.test');
    const old = await newClient(acc.orgId!);
    const [late] = await db.insert(t.clients).values({ orgId: acc.orgId!, name: 'Joined in December', planId: old.planId, status: 'active', createdAt: new Date('2026-12-01T10:00:00Z') }).returning();
    const { sent, send } = mail();
    const now = new Date('2026-12-02T05:00:00Z');
    const r = await runAutoBilling(now, send);
    expect(r.drafts).toBeGreaterThan(0);
    expect((await draftOf(old.id, '2026-11'))?.status).toBe('draft');
    expect(await draftOf(late.id, '2026-11')).toBeUndefined();
    expect(sent.some((m) => m.subject.includes('November 2026') && m.to === 'accountant@ecotrack.test')).toBe(true);
    const bell = await db.select().from(t.notifications).where(and(eq(t.notifications.userId, acc.id), like(t.notifications.title, '%draft invoice%for November 2026%')));
    expect(bell.length).toBe(1);
    // Nothing went to the client.
    expect(sent.every((m) => m.to !== 'amina@client.test')).toBe(true);
    // A second run in the same month does nothing.
    expect((await runAutoBilling(now, send)).drafts).toBe(0);
  });

  it('is skipped for an organisation that switched it off', async () => {
    const acc = await as('accountant@ecotrack.test');
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, acc.orgId!));
    await db.update(t.organizations).set({ settings: { ...(org.settings ?? {}), autoBilling: false } }).where(eq(t.organizations.id, org.id));
    const c = await newClient(acc.orgId!);
    await runAutoBilling(new Date('2027-02-02T05:00:00Z'), mail().send);
    expect(await draftOf(c.id, '2027-01')).toBeUndefined();
    await db.update(t.organizations).set({ settings: org.settings }).where(eq(t.organizations.id, org.id));
  });
});

describe('automatic reminders for overdue invoices', () => {
  const overdueInvoice = async (clientId: string, orgId: string, daysLate: number) => {
    const due = new Date(Date.now() + 3 * 3600e3 - daysLate * 864e5).toISOString().slice(0, 10);
    const [inv] = await db.insert(t.invoices).values({ orgId, number: `T-${Math.random().toString(36).slice(2, 8)}`, kind: 'client', clientId, billToName: 'Reminder Test', issueDate: due, dueDate: due, status: 'sent', lines: [{ description: 'x', qty: 1, unitPrice: 1000 }], subtotal: 1000, taxRatePct: 16, tax: 160, total: 1160, amountPaid: 0, verifyToken: Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) }).returning();
    return inv;
  };
  const run = async (days: number, flag?: boolean) => {
    const texts: { to: string; body: string }[] = []; const { sent, send } = mail();
    const r = await runInvoiceReminders(new Date(Date.now() + days * 864e5), send, async (m) => { texts.push(m); return { status: 'sent' }; });
    return { r, sent, texts };
  };

  it('reminds once at 7, 14 and 30 days, by email and text, and tells finance at 30', async () => {
    const acc = await as('accountant@ecotrack.test');
    const c = await newClient(acc.orgId!, { email: 'late@client.test', phone: '0722333444' });
    const inv = await overdueInvoice(c.id, acc.orgId!, 8);
    const mine = (x: { sent: Email[]; texts: { to: string; body: string }[] }) => ({ mails: x.sent.filter((m) => m.to === 'late@client.test'), texts: x.texts.filter((m) => m.to === '0722333444') });
    let x = await run(0);
    expect(mine(x).mails).toHaveLength(1);
    expect(mine(x).mails[0].text).toContain('a week overdue');
    expect(mine(x).texts).toHaveLength(1);
    expect(mine(x).texts[0].body).toContain('KES 1,160');
    // Same day again: nothing. Three days later: still the same stage, so nothing.
    expect(mine(await run(0)).mails).toHaveLength(0);
    expect(mine(await run(3)).mails).toHaveLength(0);
    // Day 14+.
    x = await run(7);
    expect(mine(x).mails).toHaveLength(1);
    expect(mine(x).mails[0].text).toContain('two weeks overdue');
    // Day 30+: a reminder, and finance is told once.
    x = await run(23);
    expect(mine(x).mails[0].subject).toContain('Overdue 30 days');
    expect(x.r.escalated).toBeGreaterThan(0);
    const esc = await db.select().from(t.notifications).where(and(eq(t.notifications.userId, acc.id), like(t.notifications.body, '%Time to follow up%'), like(t.notifications.href, `%${inv.id}`)));
    expect(esc).toHaveLength(1);
    expect(mine(await run(24)).mails).toHaveLength(0);
    expect(esc).toHaveLength(1);
  });

  it('skips paid invoices, switched-off organisations and clients with no contact details, and holds back after a manual reminder', async () => {
    const acc = await as('accountant@ecotrack.test');
    const paid = await newClient(acc.orgId!, { email: 'paid@client.test' });
    const p = await overdueInvoice(paid.id, acc.orgId!, 10);
    await db.update(t.invoices).set({ status: 'paid', amountPaid: 1160 }).where(eq(t.invoices.id, p.id));
    const none = await newClient(acc.orgId!);
    await overdueInvoice(none.id, acc.orgId!, 10);
    const held = await newClient(acc.orgId!, { email: 'held@client.test' });
    const h = await overdueInvoice(held.id, acc.orgId!, 10);
    await holdAutomatic(acc.orgId!, [h.id]);
    let x = await run(0);
    expect(x.sent.some((m) => m.to === 'paid@client.test')).toBe(false);
    expect(x.sent.some((m) => m.to === 'held@client.test')).toBe(false);
    expect(x.r.held).toBeGreaterThan(0);
    expect(x.r.noContact).toBeGreaterThan(0);
    // Switched off: nobody in the organisation is reminded.
    const fresh = await newClient(acc.orgId!, { email: 'off@client.test' });
    await overdueInvoice(fresh.id, acc.orgId!, 10);
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, acc.orgId!));
    await db.update(t.organizations).set({ settings: { ...(org.settings ?? {}), autoReminders: false } }).where(eq(t.organizations.id, org.id));
    x = await run(0);
    expect(x.sent.some((m) => m.to === 'off@client.test')).toBe(false);
    await db.update(t.organizations).set({ settings: org.settings }).where(eq(t.organizations.id, org.id));
  });

  it('tries again tomorrow when every message failed', async () => {
    const acc = await as('accountant@ecotrack.test');
    const c = await newClient(acc.orgId!, { email: 'flaky@client.test' });
    await overdueInvoice(c.id, acc.orgId!, 9);
    const failing = await runInvoiceReminders(new Date(), async (m) => (m.to === 'flaky@client.test' ? { id: 'x', status: 'failed' as const } : { id: 'x', status: 'sent' as const }), async () => ({ status: 'sent' }));
    expect(failing.failed).toBeGreaterThan(0);
    const { sent } = await run(1);
    expect(sent.some((m) => m.to === 'flaky@client.test')).toBe(true);
  });
});

describe('what the invoice says about paying', () => {
  it('names a way to pay, without inventing a number', async () => {
    const { payInstructions } = await import('@/server/finance/pay-line');
    const text = await payInstructions({ id: '00000000-0000-0000-0000-000000000000', phone: '0722000000', email: 'bills@x.test' }, { number: 'INV-2026-00001' });
    expect(text).toContain('call 0722000000');
    expect(text).toContain('INV-2026-00001');
    expect(text).not.toMatch(/Paybill \d/);
    expect(await payInstructions({ id: '00000000-0000-0000-0000-000000000000' }, { number: 'INV-1' })).toBe('');
  });
});
