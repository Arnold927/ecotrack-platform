import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { t, type Tx } from '@/db';
import { invoiceCode, verifyToken } from '@/domain/codes';
import { post } from './ledger';

export type InvoiceLine = { description: string; qty: number; unitPrice: number };
const r2 = (n: number) => Math.round(n * 100) / 100;

export function totals(lines: InvoiceLine[], taxRatePct: number) {
  const subtotal = r2(lines.reduce((a, l) => a + l.qty * l.unitPrice, 0));
  const tax = r2(subtotal * taxRatePct / 100);
  return { subtotal, tax, total: r2(subtotal + tax) };
}

/** Issues an invoice, numbers it per organisation and posts it to the ledger (receivable against revenue and VAT). */
export async function issueInvoice(tx: Tx, p: {
  orgId: string; kind: string; lines: InvoiceLine[]; billToName: string; clientId?: string | null; payerOrgId?: string | null;
  taxRatePct?: number; dueInDays?: number; notes?: string; userId?: string | null; revenueAccount?: string; issueDate?: Date;
}) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'invoice:' + p.orgId}))`);
  const now = p.issueDate ?? new Date();
  const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.invoices).where(and(eq(t.invoices.orgId, p.orgId), sql`${t.invoices.number} like ${'INV-' + now.getUTCFullYear() + '-%'}`));
  const rate = p.taxRatePct ?? 0;
  const { subtotal, tax, total } = totals(p.lines, rate);
  const [inv] = await tx.insert(t.invoices).values({
    orgId: p.orgId, number: invoiceCode(now, n + 1), kind: p.kind, clientId: p.clientId ?? null, payerOrgId: p.payerOrgId ?? null, billToName: p.billToName,
    issueDate: now.toISOString().slice(0, 10), dueDate: new Date(now.getTime() + (p.dueInDays ?? 14) * 864e5).toISOString().slice(0, 10), status: 'sent',
    lines: p.lines, subtotal, taxRatePct: rate, tax, total, amountPaid: 0, notes: p.notes ?? null, verifyToken: verifyToken(), createdBy: p.userId ?? null,
  }).returning();
  await post(tx, { orgId: p.orgId, date: now, memo: `Invoice ${inv.number} to ${p.billToName}`, source: 'invoice', sourceId: inv.id, userId: p.userId, lines: [
    { code: '1100', debit: total }, { code: p.revenueAccount ?? '4000', credit: subtotal }, { code: '2100', credit: tax },
  ] });
  return inv;
}
