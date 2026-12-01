import 'server-only';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { can } from '../rbac';
import { notify } from '../notify';
import { post } from './ledger';

export const paymentInput = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive('Enter the amount received.'),
  method: z.enum(['mpesa', 'bank', 'cash', 'cheque']),
  reference: z.string().max(60).optional(),
});

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Applies money received to an invoice and posts it to the books. Used for manual entry and by the M-Pesa callback. */
export async function applyPayment(tx: Tx, p: { invoiceId: string; amount: number; method: string; reference?: string | null; userId?: string | null; mpesaReceipt?: string | null; phone?: string | null; checkoutId?: string | null; raw?: unknown; paymentId?: string }) {
  const [inv] = await tx.select().from(t.invoices).where(eq(t.invoices.id, p.invoiceId)).for('update');
  if (!inv) throw new UserError('Invoice not found.');
  if (inv.status === 'void') throw new UserError('This invoice has been voided.');
  if (inv.status === 'draft' || inv.status === 'discarded') throw new UserError('This invoice has not been sent yet, so it cannot be paid.');
  const owed = r2(inv.total - inv.amountPaid);
  if (owed <= 0) throw new UserError('This invoice is already paid.');
  if (p.amount > owed + 0.005) throw new UserError(`The invoice only has KES ${owed.toLocaleString('en-KE')} left to pay.`);
  const values = { orgId: inv.orgId, invoiceId: inv.id, method: p.method, amount: p.amount, status: 'succeeded', phone: p.phone ?? null, reference: p.reference ?? null, mpesaReceipt: p.mpesaReceipt ?? null, mpesaCheckoutId: p.checkoutId ?? null, rawCallback: (p.raw as Record<string, unknown>) ?? null, createdBy: p.userId ?? null, completedAt: new Date() };
  const [pay] = p.paymentId ? await tx.update(t.payments).set(values).where(eq(t.payments.id, p.paymentId)).returning() : await tx.insert(t.payments).values(values).returning();
  const paid = r2(inv.amountPaid + p.amount);
  const status = paid >= inv.total - 0.005 ? 'paid' : 'partially_paid';
  await tx.update(t.invoices).set({ amountPaid: paid, status }).where(eq(t.invoices.id, inv.id));
  await post(tx, { orgId: inv.orgId, memo: `Payment for ${inv.number} (${p.method}${p.reference ? ' ' + p.reference : ''})`, source: 'payment', sourceId: pay.id, userId: p.userId, lines: [
    { code: p.method === 'cash' ? '1000' : '1010', debit: p.amount }, { code: '1100', credit: p.amount },
  ] });
  await audit({ orgId: inv.orgId, userId: p.userId ?? null, action: 'payment.received', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, amount: p.amount, method: p.method, status } }, tx);
  if (inv.payerOrgId) await notify({ orgId: inv.payerOrgId, title: `Payment received for ${inv.number}`, body: `KES ${p.amount.toLocaleString('en-KE')}`, href: '/finance/invoices', kind: 'payment' }, tx);
  return { invoice: { ...inv, amountPaid: paid, status }, payment: pay };
}

export async function recordPayment(user: SessionUser, raw: z.input<typeof paymentInput>) {
  const i = paymentInput.parse(raw);
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, i.invoiceId));
  if (!inv) throw new UserError('Invoice not found.');
  const mayRecord = user.role === 'platform_admin' || (inv.orgId === user.orgId && (can(user.role, 'finance:write') || can(user.role, 'regulator:config')));
  if (!mayRecord) throw new UserError('You cannot record payments on this invoice.');
  return db.transaction((tx) => applyPayment(tx, { ...i, userId: user.id }));
}
