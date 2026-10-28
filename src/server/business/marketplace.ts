import 'server-only';
import { and, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { issueInvoice } from '../finance/invoices';
import { applyPayment } from '../finance/payments';
import { post } from '../finance/ledger';
import { orgVat } from './clients';
import { datedCode } from '@/domain/codes';
import { r2 } from '@/domain/finance';

export const MATERIALS = ['PET plastic', 'HDPE plastic', 'Mixed plastics', 'Paper and cardboard', 'Glass', 'Metal scrap', 'Compost', 'E-waste', 'Other'] as const;
const optText = (n: number) => z.string().max(n).optional();

export const listingInput = z.object({
  title: z.string().min(4, 'Give the listing a title.').max(100),
  category: z.enum(MATERIALS),
  grade: optText(60),
  pricePerTonneKes: z.coerce.number().positive('Enter a price per tonne.').max(10_000_000),
  quantityTonnes: z.coerce.number().positive('Enter how many tonnes are available.').max(100000),
  location: optText(100),
  description: optText(500),
});

export async function createListing(user: SessionUser, raw: z.input<typeof listingInput>) {
  ensure(user, 'marketplace:sell');
  const i = listingInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can sell.');
  const [l] = await db.insert(t.listings).values({ ...i, grade: i.grade ?? null, location: i.location ?? null, description: i.description ?? null, sellerOrgId: user.orgId }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'listing.created', entity: 'listing', entityId: l.id, detail: { title: l.title, tonnes: l.quantityTonnes } });
  return l;
}

export async function setListingStatus(user: SessionUser, id: string, status: 'active' | 'withdrawn') {
  ensure(user, 'marketplace:sell');
  const [l] = await db.select().from(t.listings).where(eq(t.listings.id, id));
  if (!l || (user.role !== 'platform_admin' && l.sellerOrgId !== user.orgId)) throw new UserError('Listing not found.');
  if (l.status === 'sold') throw new UserError('This listing has sold out.');
  await db.update(t.listings).set({ status }).where(eq(t.listings.id, id));
}

export const orderInput = z.object({
  listingId: z.string().uuid(),
  quantityTonnes: z.coerce.number().positive('Enter how many tonnes you want.'),
  delivery: z.enum(['self_collect', 'delivery']),
  address: optText(200),
  contactName: z.string().min(2, 'Enter a contact name.').max(100),
  contactPhone: z.string().min(9, 'Enter a phone number.').max(30),
  contactEmail: z.string().email('Enter a valid email address.').optional(),
});

/** Placing an order reserves the stock and raises an invoice from the seller to the buyer's organisation. */
export async function placeOrder(user: SessionUser, raw: z.input<typeof orderInput>) {
  ensure(user, 'marketplace:browse');
  const i = orderInput.parse(raw);
  if (!user.orgId) throw new UserError('Orders are placed by an organisation account.');
  if (i.delivery === 'delivery' && !i.address) throw new UserError('Enter the delivery address.');
  const [buyer] = await db.select().from(t.organizations).where(eq(t.organizations.id, user.orgId));
  return db.transaction(async (tx) => {
    const [l] = await tx.select().from(t.listings).where(eq(t.listings.id, i.listingId)).for('update');
    if (!l || l.status !== 'active') throw new UserError('This listing is no longer available.');
    if (l.sellerOrgId === user.orgId) throw new UserError('You cannot buy your own listing.');
    if (i.quantityTonnes > l.quantityTonnes + 1e-9) throw new UserError(`Only ${l.quantityTonnes} t is available.`);
    const left = r2(l.quantityTonnes - i.quantityTonnes);
    await tx.update(t.listings).set({ quantityTonnes: left, status: left <= 0 ? 'sold' : 'active' }).where(eq(t.listings.id, l.id));
    const inv = await issueInvoice(tx, { orgId: l.sellerOrgId, kind: 'marketplace', billToName: buyer.name, payerOrgId: user.orgId, lines: [{ description: `${l.title}${l.grade ? ` (${l.grade})` : ''}, ${i.quantityTonnes} t`, qty: i.quantityTonnes, unitPrice: l.pricePerTonneKes }], taxRatePct: await orgVat(l.sellerOrgId), dueInDays: 7, userId: user.id, revenueAccount: '4100' });
    const [o] = await tx.insert(t.orders).values({ code: datedCode('ORD', new Date()), listingId: l.id, buyerOrgId: user.orgId, buyerUserId: user.id, quantityTonnes: i.quantityTonnes, delivery: i.delivery, address: i.address ?? null, contactName: i.contactName, contactPhone: i.contactPhone, contactEmail: i.contactEmail ?? null, total: inv.total, invoiceId: inv.id }).returning();
    await notify({ orgId: l.sellerOrgId, title: `New order ${o.code}`, body: `${buyer.name} wants ${i.quantityTonnes} t of ${l.title}`, href: '/marketplace', kind: 'order' }, tx);
    await audit({ orgId: l.sellerOrgId, userId: user.id, action: 'order.placed', entity: 'order', entityId: o.id, detail: { code: o.code, tonnes: i.quantityTonnes, total: o.total } }, tx);
    return o;
  });
}

async function sellerOrder(user: SessionUser, orderId: string) {
  ensure(user, 'marketplace:sell');
  const [row] = await db.select({ o: t.orders, l: t.listings }).from(t.orders).innerJoin(t.listings, eq(t.listings.id, t.orders.listingId)).where(eq(t.orders.id, orderId));
  if (!row || (user.role !== 'platform_admin' && row.l.sellerOrgId !== user.orgId)) throw new UserError('Order not found.');
  return row;
}

export const orderStatusInput = z.object({ id: z.string().uuid(), status: z.enum(['confirmed', 'fulfilled', 'cancelled']) });
export async function setOrderStatus(user: SessionUser, raw: z.input<typeof orderStatusInput>) {
  const i = orderStatusInput.parse(raw);
  const { o, l } = await sellerOrder(user, i.id);
  if (o.status === 'cancelled' || o.status === 'fulfilled') throw new UserError(`This order is already ${o.status}.`);
  await db.transaction(async (tx) => {
    if (i.status === 'cancelled') {
      const [inv] = o.invoiceId ? await tx.select().from(t.invoices).where(eq(t.invoices.id, o.invoiceId)).for('update') : [];
      if (inv && inv.amountPaid > 0) throw new UserError('The buyer has already paid. Refund them outside the platform, then contact support to reverse the order.');
      if (inv && inv.status !== 'void') {
        const [entry] = await tx.select().from(t.journalEntries).where(and(eq(t.journalEntries.source, 'invoice'), eq(t.journalEntries.sourceId, inv.id)));
        if (entry) {
          const lines = await tx.select({ code: t.accounts.code, debit: t.journalLines.debit, credit: t.journalLines.credit }).from(t.journalLines).innerJoin(t.accounts, eq(t.accounts.id, t.journalLines.accountId)).where(eq(t.journalLines.entryId, entry.id));
          await post(tx, { orgId: inv.orgId, memo: `Order ${o.code} cancelled`, source: 'invoice_void', sourceId: inv.id, userId: user.id, lines: lines.map((x) => ({ code: x.code, debit: x.credit, credit: x.debit })) });
        }
        await tx.update(t.invoices).set({ status: 'void' }).where(eq(t.invoices.id, inv.id));
      }
      await tx.update(t.listings).set({ quantityTonnes: r2(l.quantityTonnes + o.quantityTonnes), status: l.status === 'sold' ? 'active' : l.status }).where(eq(t.listings.id, l.id));
    }
    await tx.update(t.orders).set({ status: i.status }).where(eq(t.orders.id, o.id));
    if (o.buyerOrgId) await notify({ orgId: o.buyerOrgId, title: `Order ${o.code} ${i.status}`, href: '/marketplace', kind: 'order' }, tx);
    await audit({ orgId: l.sellerOrgId, userId: user.id, action: `order.${i.status}`, entity: 'order', entityId: o.id }, tx);
  });
}

export const orderPayInput = z.object({ id: z.string().uuid(), method: z.enum(['mpesa', 'bank', 'cash']), reference: optText(60) });
/** The seller records that they were paid. The money goes to the seller's books like any other invoice payment. */
export async function recordOrderPayment(user: SessionUser, raw: z.input<typeof orderPayInput>) {
  const i = orderPayInput.parse(raw);
  const { o } = await sellerOrder(user, i.id);
  if (!o.invoiceId) throw new UserError('This order has no invoice.');
  if (o.status === 'cancelled') throw new UserError('This order was cancelled.');
  await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(t.invoices).where(eq(t.invoices.id, o.invoiceId!));
    const owed = r2(inv.total - inv.amountPaid);
    if (owed <= 0) throw new UserError('This order is already paid.');
    await applyPayment(tx, { invoiceId: inv.id, amount: owed, method: i.method, reference: i.reference ?? null, userId: user.id });
    await tx.update(t.orders).set({ status: o.status === 'pending_payment' ? 'confirmed' : o.status }).where(eq(t.orders.id, o.id));
  });
}

export async function marketplaceOverview(user: SessionUser) {
  ensure(user, 'marketplace:browse');
  const listings = await db.select({ l: t.listings, seller: t.organizations.name }).from(t.listings).innerJoin(t.organizations, eq(t.organizations.id, t.listings.sellerOrgId)).where(user.role === 'platform_admin' ? undefined : and(eq(t.listings.status, 'active'), ne(t.listings.sellerOrgId, user.orgId ?? '00000000-0000-0000-0000-000000000000'))).orderBy(desc(t.listings.createdAt));
  const mine = user.orgId ? await db.select().from(t.listings).where(eq(t.listings.sellerOrgId, user.orgId)).orderBy(desc(t.listings.createdAt)) : [];
  const orders = async (side: 'sell' | 'buy') => !user.orgId ? [] : db.select({ o: t.orders, title: t.listings.title, seller: t.organizations.name, inv: t.invoices.status, invNo: t.invoices.number, invId: t.invoices.id, buyer: t.users.name })
    .from(t.orders).innerJoin(t.listings, eq(t.listings.id, t.orders.listingId)).innerJoin(t.organizations, eq(t.organizations.id, t.listings.sellerOrgId)).leftJoin(t.invoices, eq(t.invoices.id, t.orders.invoiceId)).leftJoin(t.users, eq(t.users.id, t.orders.buyerUserId))
    .where(side === 'sell' ? eq(t.listings.sellerOrgId, user.orgId) : eq(t.orders.buyerOrgId, user.orgId)).orderBy(desc(t.orders.createdAt));
  return { listings: listings.map((r) => ({ ...r.l, seller: r.seller })), mine, sales: await orders('sell'), purchases: await orders('buy') };
}
