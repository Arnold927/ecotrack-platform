import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { t, type Tx } from '@/db';
import { invoiceCode, verifyToken } from '@/domain/codes';
import { post } from './ledger';
import { audit } from '../audit';
import { notify } from '../notify';
import { fmtDate } from '@/lib/utils';
import { UserError } from '../errors';

export type InvoiceLine = { description: string; qty: number; unitPrice: number };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function totals(lines: InvoiceLine[], taxRatePct: number) {
  const subtotal = r2(lines.reduce((a, l) => a + l.qty * l.unitPrice, 0));
  const tax = r2(subtotal * taxRatePct / 100);
  return { subtotal, tax, total: r2(subtotal + tax) };
}

const DAY = 864e5;

/** The next gap-free invoice number for the organisation and year. Call it holding the organisation's invoice lock. */
async function nextNumber(tx: Tx, orgId: string, now: Date) {
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), sql`${t.invoices.number} like ${'INV-' + now.getUTCFullYear() + '-%'}`));
  return invoiceCode(now, n + 1);
}

const lockOrg = (tx: Tx, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'invoice:' + orgId}))`);

/**
 * Issues an invoice, numbers it per organisation and posts it to the ledger (receivable against revenue and VAT).
 * With `draft` it is only prepared: it gets a temporary DRAFT number, is not posted and is not visible to the client,
 * until someone approves it with `releaseDraft`.
 */
export async function issueInvoice(tx: Tx, p: {
  orgId: string; kind: string; lines: InvoiceLine[]; billToName: string; clientId?: string | null; payerOrgId?: string | null;
  taxRatePct?: number; dueInDays?: number; notes?: string; userId?: string | null; revenueAccount?: string; issueDate?: Date; draft?: boolean;
}) {
  await lockOrg(tx, p.orgId);
  const now = p.issueDate ?? new Date();
  const rate = p.taxRatePct ?? 0;
  const { subtotal, tax, total } = totals(p.lines, rate);
  const number = p.draft ? `DRAFT-${randomBytes(3).toString('hex').toUpperCase()}` : await nextNumber(tx, p.orgId, now);
  const [inv] = await tx.insert(t.invoices).values({
    orgId: p.orgId, number, kind: p.kind, clientId: p.clientId ?? null, payerOrgId: p.payerOrgId ?? null, billToName: p.billToName,
    issueDate: now.toISOString().slice(0, 10), dueDate: new Date(now.getTime() + (p.dueInDays ?? 14) * DAY).toISOString().slice(0, 10), status: p.draft ? 'draft' : 'sent',
    lines: p.lines, subtotal, taxRatePct: rate, tax, total, amountPaid: 0, notes: p.notes ?? null, verifyToken: verifyToken(), createdBy: p.userId ?? null,
  }).returning();
  if (!p.draft) {
    await postInvoice(tx, inv, p.revenueAccount, p.userId);
    // The organisation being billed is told, and finds the invoice under Invoices to pay.
    if (inv.payerOrgId) {
      const [issuer] = await tx.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, inv.orgId));
      await notify({ orgId: inv.payerOrgId, title: `Invoice ${inv.number} from ${issuer?.name ?? 'an organisation'}: KES ${inv.total.toLocaleString('en-KE')}`, body: `Due ${fmtDate(inv.dueDate)}. Open Invoices to pay to see it and pay.`, href: '/fees', kind: 'invoice' }, tx);
    }
  }
  return inv;
}

async function postInvoice(tx: Tx, inv: typeof t.invoices.$inferSelect, revenueAccount?: string, userId?: string | null) {
  await post(tx, { orgId: inv.orgId, date: new Date(inv.issueDate + 'T12:00:00Z'), memo: `Invoice ${inv.number} to ${inv.billToName}`, source: 'invoice', sourceId: inv.id, userId, lines: [
    { code: '1100', debit: inv.total }, { code: revenueAccount ?? '4000', credit: inv.subtotal }, { code: '2100', credit: inv.tax },
  ] });
}

/**
 * Approves a draft: it gets its real number and today's dates (the payment terms stay as the draft had them), is posted to the books and
 * becomes visible to the client. Returns null if it was not a draft, so approving twice can never issue it twice.
 */
export async function releaseDraft(tx: Tx, invoiceId: string, orgId: string, userId: string | null, now = new Date()) {
  await lockOrg(tx, orgId);
  const [d] = await tx.select().from(t.invoices).where(and(eq(t.invoices.id, invoiceId), eq(t.invoices.orgId, orgId))).for('update');
  if (!d || d.status !== 'draft') return null;
  const terms = Math.max(0, Math.round((Date.parse(d.dueDate) - Date.parse(d.issueDate)) / DAY));
  const number = await nextNumber(tx, orgId, now);
  const issueDate = now.toISOString().slice(0, 10);
  const [inv] = await tx.update(t.invoices).set({ number, status: 'sent', issueDate, dueDate: new Date(now.getTime() + terms * DAY).toISOString().slice(0, 10) }).where(eq(t.invoices.id, d.id)).returning();
  await postInvoice(tx, inv, undefined, userId);
  await audit({ orgId, userId, action: 'invoice.approved', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, draft: d.number, total: inv.total } }, tx);
  return inv;
}

/** Changes what a draft says. Only a draft can change: an issued invoice is a record, and is voided and reissued instead. */
export async function reviseDraft(tx: Tx, invoiceId: string, orgId: string, userId: string | null, edit: { description: string; qty: number; unitPrice: number; dueInDays: number }) {
  const [d] = await tx.select().from(t.invoices).where(and(eq(t.invoices.id, invoiceId), eq(t.invoices.orgId, orgId))).for('update');
  if (!d) throw new UserError('Invoice not found.');
  if (d.status !== 'draft') throw new UserError('Only a draft can be edited. This invoice has already been sent or discarded.');
  if (d.lines.length !== 1) throw new UserError('This draft has more than one line, so it cannot be edited here.');
  const lines = [{ description: edit.description, qty: edit.qty, unitPrice: edit.unitPrice }];
  const { subtotal, tax, total } = totals(lines, d.taxRatePct);
  const dueDate = new Date(Date.parse(d.issueDate) + edit.dueInDays * DAY).toISOString().slice(0, 10);
  const [inv] = await tx.update(t.invoices).set({ lines, subtotal, tax, total, dueDate }).where(eq(t.invoices.id, d.id)).returning();
  await audit({ orgId, userId, action: 'invoice.draft_edited', entity: 'invoice', entityId: inv.id, detail: { number: d.number, from: d.total, to: inv.total } }, tx);
  return inv;
}

/** Throws a draft away. It stays on record as discarded, so the next automatic run does not make it again. */
export async function discardDraft(tx: Tx, invoiceId: string, orgId: string, userId: string | null, reason: string) {
  const [d] = await tx.select().from(t.invoices).where(and(eq(t.invoices.id, invoiceId), eq(t.invoices.orgId, orgId))).for('update');
  if (!d) throw new UserError('Invoice not found.');
  if (d.status !== 'draft') throw new UserError('Only a draft can be discarded. This invoice has already been sent or discarded.');
  await tx.update(t.invoices).set({ status: 'discarded', notes: `${d.notes ?? ''} | Discarded: ${reason.trim()}`.replace(/^ \| /, '') }).where(eq(t.invoices.id, d.id));
  await audit({ orgId, userId, action: 'invoice.draft_discarded', entity: 'invoice', entityId: d.id, detail: { number: d.number, reason: reason.trim() } }, tx);
}
