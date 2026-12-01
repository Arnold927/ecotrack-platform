import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { can } from '../rbac';
import { notify } from '../notify';
import { post } from './ledger';
import { r2 } from '@/domain/finance';

export const BILL_CATEGORIES = { fuel: ['Fuel', '5000'], maintenance: ['Maintenance and repairs', '5010'], insurance: ['Insurance and permits', '5020'], rent: ['Rent', '5200'], utilities: ['Utilities', '5200'], other: ['Other', '5300'] } as const;
export const DEFAULT_APPROVAL_THRESHOLD = 50_000;

export const billInput = z.object({
  vendorName: z.string().min(2, 'Enter the supplier name.').max(120),
  number: z.string().min(1, 'Enter the supplier’s bill number.').max(40),
  category: z.enum(Object.keys(BILL_CATEGORIES) as [keyof typeof BILL_CATEGORIES, ...(keyof typeof BILL_CATEGORIES)[]]),
  vehicleId: z.string().uuid().optional(),
  amount: z.coerce.number().positive('Enter the amount on the bill.'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the due date.'),
});

async function threshold(orgId: string) {
  const [o] = await db.select({ s: t.organizations.settings }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const v = Number((o?.s as Record<string, unknown> | undefined)?.billApprovalThreshold);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_APPROVAL_THRESHOLD;
}

export async function createBill(user: SessionUser, raw: z.input<typeof billInput>) {
  ensure(user, 'finance:write');
  const i = billInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can record bills.');
  return db.transaction(async (tx) => {
    if (i.vehicleId) { const [v] = await tx.select({ id: t.vehicles.id }).from(t.vehicles).where(and(eq(t.vehicles.id, i.vehicleId), eq(t.vehicles.orgId, user.orgId!))); if (!v) throw new UserError('Vehicle not found.'); }
    let [vendor] = await tx.select().from(t.vendors).where(and(eq(t.vendors.orgId, user.orgId!), eq(t.vendors.name, i.vendorName)));
    if (!vendor) [vendor] = await tx.insert(t.vendors).values({ orgId: user.orgId!, name: i.vendorName, category: i.category }).returning();
    const [dup] = await tx.select({ id: t.bills.id }).from(t.bills).where(and(eq(t.bills.orgId, user.orgId!), eq(t.bills.vendorId, vendor.id), eq(t.bills.number, i.number)));
    if (dup) throw new UserError(`${i.vendorName} bill ${i.number} is already recorded.`);
    const [b] = await tx.insert(t.bills).values({ orgId: user.orgId!, vendorId: vendor.id, vendorName: i.vendorName, number: i.number, category: i.category, vehicleId: i.vehicleId ?? null, amount: i.amount, dueDate: i.dueDate, status: 'pending', createdBy: user.id }).returning();
    await audit({ orgId: user.orgId, userId: user.id, action: 'bill.created', entity: 'bill', entityId: b.id, detail: { vendor: i.vendorName, number: i.number, amount: i.amount } }, tx);
    return b;
  });
}

/**
 * Two-person rule. The person who recorded a bill cannot approve it. Bills at or above the threshold need two different approvers,
 * one of them with approval authority; smaller bills need one approver. Approval posts the expense and the amount owed to the supplier.
 */
export async function approveBill(user: SessionUser, billId: string) {
  ensure(user, 'finance:review');
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.bills).where(eq(t.bills.id, billId)).for('update');
    if (!b || (user.role !== 'platform_admin' && b.orgId !== user.orgId)) throw new UserError('Bill not found.');
    if (!['pending', 'approved_l1'].includes(b.status)) throw new UserError('This bill is not waiting for approval.');
    if (b.createdBy === user.id) throw new UserError('You recorded this bill, so someone else has to approve it.');
    if (b.approvals.some((a) => a.by === user.id)) throw new UserError('You have already approved this bill.');
    const required = b.amount >= (await threshold(b.orgId)) ? 2 : 1;
    const level = can(user.role, 'finance:approve') ? 2 : 1;
    const approvals = [...b.approvals, { level, by: user.id, name: user.name, at: new Date().toISOString() }];
    const final = approvals.length >= required && approvals.some((a) => a.level === 2);
    await tx.update(t.bills).set({ approvals, status: final ? 'approved' : 'approved_l1' }).where(eq(t.bills.id, b.id));
    if (final) {
      const [, code] = BILL_CATEGORIES[b.category as keyof typeof BILL_CATEGORIES] ?? BILL_CATEGORIES.other;
      await post(tx, { orgId: b.orgId, memo: `Bill ${b.number} from ${b.vendorName}`, source: 'bill', sourceId: b.id, userId: user.id, lines: [{ code, debit: b.amount }, { code: '2000', credit: b.amount }] });
      if (b.vehicleId) await tx.insert(t.vehicleExpenses).values({ orgId: b.orgId, vehicleId: b.vehicleId, type: b.category, amountKes: b.amount, spentOn: new Date().toISOString().slice(0, 10), note: `Bill ${b.number}, ${b.vendorName}`, createdBy: user.id });
    }
    await audit({ orgId: b.orgId, userId: user.id, action: final ? 'bill.approved' : 'bill.reviewed', entity: 'bill', entityId: b.id, detail: { number: b.number, level, required } }, tx);
    if (final && b.createdBy) await notify({ userId: b.createdBy, title: `Bill ${b.number} approved`, body: 'Ready to pay.', href: '/finance/bills', kind: 'bill' }, tx);
    return { status: final ? 'approved' : 'approved_l1', needs: final ? 0 : Math.max(required - approvals.length, approvals.some((a) => a.level === 2) ? 0 : 1) };
  });
}

export async function rejectBill(user: SessionUser, billId: string) {
  ensure(user, 'finance:review');
  const [b] = await db.update(t.bills).set({ status: 'rejected' }).where(and(eq(t.bills.id, billId), eq(t.bills.orgId, user.orgId ?? ''), eq(t.bills.status, 'pending'))).returning();
  if (!b) throw new UserError('Only bills waiting for approval can be rejected.');
  await audit({ orgId: b.orgId, userId: user.id, action: 'bill.rejected', entity: 'bill', entityId: b.id });
}

export const payBillInput = z.object({ billId: z.string().uuid(), method: z.enum(['mpesa', 'bank', 'cash']), reference: z.string().max(60).optional() });
export async function payBill(user: SessionUser, raw: z.input<typeof payBillInput>) {
  ensure(user, 'finance:write');
  const i = payBillInput.parse(raw);
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.bills).where(eq(t.bills.id, i.billId)).for('update');
    if (!b || (user.role !== 'platform_admin' && b.orgId !== user.orgId)) throw new UserError('Bill not found.');
    if (b.status !== 'approved') throw new UserError(b.status === 'paid' ? 'This bill is already paid.' : 'Approve the bill before paying it.');
    await tx.update(t.bills).set({ status: 'paid', paidAt: new Date() }).where(eq(t.bills.id, b.id));
    await post(tx, { orgId: b.orgId, memo: `Paid bill ${b.number} (${i.method}${i.reference ? ' ' + i.reference : ''})`, source: 'bill_payment', sourceId: b.id, userId: user.id, lines: [{ code: '2000', debit: b.amount }, { code: i.method === 'cash' ? '1000' : '1010', credit: b.amount }] });
    await audit({ orgId: b.orgId, userId: user.id, action: 'bill.paid', entity: 'bill', entityId: b.id, detail: { number: b.number, amount: b.amount, method: i.method } }, tx);
  });
}

export async function billList(user: SessionUser) {
  ensure(user, 'finance:read');
  if (!user.orgId) return { bills: [], threshold: DEFAULT_APPROVAL_THRESHOLD, vehicles: [] };
  const [bills, vehicles, th] = await Promise.all([
    db.select().from(t.bills).where(eq(t.bills.orgId, user.orgId)).orderBy(desc(t.bills.createdAt)),
    db.select({ id: t.vehicles.id, reg: t.vehicles.reg }).from(t.vehicles).where(eq(t.vehicles.orgId, user.orgId)),
    threshold(user.orgId),
  ]);
  return { bills: bills.map((b) => ({ ...b, required: b.amount >= th ? 2 : 1 })), threshold: th, vehicles };
}

/** Voids an unpaid invoice by posting the exact reverse of its ledger entry. Paid invoices must be refunded, not voided. */
export async function voidInvoice(user: SessionUser, invoiceId: string, reason: string) {
  ensure(user, 'finance:approve');
  if (reason.trim().length < 5) throw new UserError('Say why the invoice is being voided.');
  return db.transaction(async (tx) => {
    const [inv] = await tx.select().from(t.invoices).where(eq(t.invoices.id, invoiceId)).for('update');
    if (!inv || (user.role !== 'platform_admin' && inv.orgId !== user.orgId)) throw new UserError('Invoice not found.');
    if (inv.status === 'void') throw new UserError('This invoice is already void.');
    if (inv.status === 'draft' || inv.status === 'discarded') throw new UserError('This invoice was never sent. Discard the draft instead.');
    if (inv.amountPaid > 0) throw new UserError('Money has been received against this invoice, so it cannot be voided.');
    const [entry] = await tx.select().from(t.journalEntries).where(and(eq(t.journalEntries.source, 'invoice'), eq(t.journalEntries.sourceId, inv.id)));
    if (entry) {
      const lines = await tx.select({ code: t.accounts.code, debit: t.journalLines.debit, credit: t.journalLines.credit }).from(t.journalLines).innerJoin(t.accounts, eq(t.accounts.id, t.journalLines.accountId)).where(eq(t.journalLines.entryId, entry.id));
      await post(tx, { orgId: inv.orgId, memo: `Void of ${inv.number}: ${reason.trim()}`, source: 'invoice_void', sourceId: inv.id, userId: user.id, lines: lines.map((l) => ({ code: l.code, debit: l.credit, credit: l.debit })) });
    }
    await tx.update(t.invoices).set({ status: 'void', notes: `${inv.notes ?? ''} | Voided: ${reason.trim()}`.replace(/^ \| /, '') }).where(eq(t.invoices.id, inv.id));
    await audit({ orgId: inv.orgId, userId: user.id, action: 'invoice.voided', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, reason: reason.trim() } }, tx);
    return r2(inv.total);
  });
}

/** Creates a one-off invoice, for things outside a client's monthly plan. */
export const manualInvoiceInput = z.object({
  clientId: z.string().uuid('Choose a client.'),
  description: z.string().min(3, 'Describe what is being billed.').max(200),
  qty: z.coerce.number().positive().default(1),
  unitPrice: z.coerce.number().positive('Enter the price.'),
  dueInDays: z.coerce.number().int().min(0).max(120).default(14),
});
