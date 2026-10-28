import 'server-only';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { issueInvoice } from '../finance/invoices';
import { can } from '../rbac';

export async function listCreditForSale(user: SessionUser, creditId: string, pricePerTonneKes: number) {
  ensure(user, 'credits:trade');
  if (!(pricePerTonneKes > 0)) throw new UserError('Set a price per tonne above zero.');
  if (pricePerTonneKes > 1_000_000) throw new UserError('That price looks wrong. Check the amount.');
  const [c] = await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, creditId));
  if (!c || c.ownerOrgId !== user.orgId) throw new UserError('Credit not found.');
  if (c.status !== 'issued') throw new UserError(c.status === 'listed' ? 'This credit is already for sale.' : 'This credit has been used.');
  await db.update(t.recoveryCredits).set({ status: 'listed', priceKes: pricePerTonneKes }).where(eq(t.recoveryCredits.id, c.id));
  await db.insert(t.creditTransactions).values({ creditId: c.id, type: 'listed', fromOrgId: user.orgId, priceKes: pricePerTonneKes });
  await audit({ orgId: user.orgId, userId: user.id, action: 'credit.listed', entity: 'credit', entityId: c.id, detail: { serial: c.serial, pricePerTonneKes } });
}

export async function unlistCredit(user: SessionUser, creditId: string) {
  ensure(user, 'credits:trade');
  const [c] = await db.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, creditId));
  if (!c || c.ownerOrgId !== user.orgId || c.status !== 'listed') throw new UserError('Credit not found.');
  await db.update(t.recoveryCredits).set({ status: 'issued', priceKes: null }).where(eq(t.recoveryCredits.id, c.id));
  await audit({ orgId: user.orgId, userId: user.id, action: 'credit.unlisted', entity: 'credit', entityId: c.id, detail: { serial: c.serial } });
}

/** A purchase moves ownership, invoices the buyer on behalf of the seller and notes the sale price on the credit's history. */
export async function buyCredit(user: SessionUser, creditId: string) {
  ensure(user, 'credits:trade');
  if (!user.orgId) throw new UserError('Buying is done on behalf of an organisation.');
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.id, creditId)).for('update');
    if (!c || c.status !== 'listed' || c.priceKes == null) throw new UserError('This credit is no longer for sale.');
    if (c.ownerOrgId === user.orgId) throw new UserError('You already own this credit.');
    const [buyer] = await tx.select().from(t.organizations).where(eq(t.organizations.id, user.orgId!));
    const [seller] = await tx.select().from(t.organizations).where(eq(t.organizations.id, c.ownerOrgId));
    const total = Math.round(c.tonnes * c.priceKes * 100) / 100;
    const inv = await issueInvoice(tx, { orgId: seller.id, kind: 'credit_sale', billToName: buyer.name, payerOrgId: buyer.id, revenueAccount: '4100', taxRatePct: 0, userId: user.id, dueInDays: 14,
      lines: [{ description: `Recovery credit ${c.serial}: ${c.tonnes} t ${c.material}`, qty: c.tonnes, unitPrice: c.priceKes }] });
    await tx.update(t.recoveryCredits).set({ ownerOrgId: buyer.id, status: 'issued' }).where(eq(t.recoveryCredits.id, c.id));
    await tx.insert(t.creditTransactions).values({ creditId: c.id, type: 'sold', fromOrgId: seller.id, toOrgId: buyer.id, priceKes: c.priceKes });
    await audit({ orgId: buyer.id, userId: user.id, action: 'credit.bought', entity: 'credit', entityId: c.id, detail: { serial: c.serial, seller: seller.name, totalKes: total, invoice: inv.number } }, tx);
    await notify({ orgId: seller.id, title: `${c.serial} sold to ${buyer.name}`, body: `KES ${total.toLocaleString('en-KE')} invoiced (${inv.number}).`, href: '/epr/credits', kind: 'credit' }, tx);
    return { total, invoiceNumber: inv.number };
  });
}

export async function creditMarket(user: SessionUser) {
  ensure(user, 'credits:trade');
  const org = user.orgId ?? '00000000-0000-0000-0000-000000000000';
  const base = db.select({ c: t.recoveryCredits, owner: t.organizations.name, batchCode: t.processingBatches.code, stream: t.processingBatches.stream, verifyToken: t.processingBatches.verifyToken, grade: t.processingBatches.ecoGrade, co2: t.processingBatches.co2eAvoidedKg })
    .from(t.recoveryCredits).innerJoin(t.organizations, eq(t.organizations.id, t.recoveryCredits.ownerOrgId)).innerJoin(t.processingBatches, eq(t.processingBatches.id, t.recoveryCredits.batchId));
  const [mine, market] = await Promise.all([
    base.where(user.role === 'platform_admin' ? sql`true` : eq(t.recoveryCredits.ownerOrgId, org)).orderBy(desc(t.recoveryCredits.createdAt)),
    base.where(and(eq(t.recoveryCredits.status, 'listed'), ne(t.recoveryCredits.ownerOrgId, org))).orderBy(t.recoveryCredits.priceKes),
  ]);
  return { mine, market, canSell: can(user.role, 'credits:trade') && user.orgType === 'recycler' || user.orgType === 'producer' || user.orgType === 'pro' };
}

export const priceInput = z.object({ creditId: z.string().uuid(), pricePerTonneKes: z.coerce.number().positive('Enter a price per tonne.') });
