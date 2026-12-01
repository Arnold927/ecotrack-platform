import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { UserError } from '../errors';
import { r2 } from '@/domain/finance';

export const KIND_LABEL: Record<string, string> = { licence_fee: 'Licence fee', epr_fee: 'EPR fee', penalty: 'Penalty', marketplace: 'Marketplace order', credit_sale: 'Recovery credits' };

/** Invoices addressed to the signed-in organisation by someone else: licence fees, EPR fees, penalties, marketplace orders and credit purchases. */
export async function payableInvoices(user: SessionUser) {
  ensure(user, 'fees:read');
  if (!user.orgId) throw new UserError('Open this page from an organisation account.');
  const today = new Date().toISOString().slice(0, 10);
  const rows = await db.select({ i: t.invoices, issuer: t.organizations.name }).from(t.invoices).innerJoin(t.organizations, eq(t.organizations.id, t.invoices.orgId))
    .where(and(eq(t.invoices.payerOrgId, user.orgId), inArray(t.invoices.status, ['sent', 'partially_paid', 'paid']))).orderBy(desc(t.invoices.issueDate), desc(t.invoices.number));
  return rows.map(({ i, issuer }) => {
    const owed = r2(i.total - i.amountPaid);
    return { ...i, issuer, owed, kindLabel: KIND_LABEL[i.kind] ?? i.kind.replace('_', ' '), display: ['sent', 'partially_paid'].includes(i.status) && i.dueDate < today ? 'overdue' : i.status };
  });
}
