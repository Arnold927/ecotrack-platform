import 'server-only';
import { and, eq, gte, inArray, like, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { can } from '../rbac';
import { notify } from '../notify';
import { appUrl } from '../app-url';
import { sendEmail, type Email, type EmailResult } from '../integrations/email';
import { sendSms } from '../integrations/sms';
import { invoicePdf } from '../pdf/invoice';
import { payInstructions } from './pay-line';
import { todayStr } from '../env/base';
import { billingPeriod, periodBounds } from '@/domain/finance';
import { fmtDate, fmtKes } from '@/lib/utils';
import { discardDraft, issueInvoice, releaseDraft, reviseDraft } from './invoices';

type Send = (m: Email) => Promise<EmailResult>;

/** VAT rate for an organisation. Defaults to 16% and can be changed in settings; confirm with your tax adviser. */
export async function orgVat(orgId: string): Promise<number> {
  const [o] = await db.select({ s: t.organizations.settings }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const v = Number((o?.s as Record<string, unknown> | undefined)?.vatPct);
  return Number.isFinite(v) && v >= 0 && v <= 30 ? v : 16;
}

/** An organisation setting that is on unless it was switched off. */
export async function orgFlag(orgId: string, key: 'autoBilling' | 'autoReminders'): Promise<boolean> {
  const [o] = await db.select({ s: t.organizations.settings }).from(t.organizations).where(eq(t.organizations.id, orgId));
  return (o?.s as Record<string, unknown> | undefined)?.[key] !== false;
}

export const monthLabel = (period: string) => new Date(period + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const note = (period: string) => `Service period ${period}`;

/** Clients that were already on the books by the end of the month being billed. Someone who joined later is not billed for it. */
const joinedBy = (period: string) => lte(t.clients.createdAt, new Date(periodBounds(period).to + 'T23:59:59Z'));

/** How many active clients on a monthly plan have no invoice or draft yet for the period. Shown to finance so the monthly run is not forgotten. */
export async function unbilledClients(orgId: string, period = billingPeriod()): Promise<{ period: string; n: number }> {
  const rows = await db.select({ id: t.clients.id }).from(t.clients).innerJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId))
    .where(and(eq(t.clients.orgId, orgId), eq(t.clients.status, 'active'), eq(t.servicePlans.billing, 'per month'), joinedBy(period)));
  if (!rows.length) return { period, n: 0 };
  const billed = await db.select({ clientId: t.invoices.clientId }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), eq(t.invoices.kind, 'client'), like(t.invoices.notes, `${note(period)}%`), sql`${t.invoices.status} <> 'void'`));
  const done = new Set(billed.map((b) => b.clientId));
  return { period, n: rows.filter((r) => !done.has(r.id)).length };
}

export type DraftRun = { period: string; created: { id: string; number: string; client: string; total: number }[]; skipped: number };

/**
 * Prepares one draft invoice for every active client on a plan, once per period: a client who already has an invoice or a draft for the
 * period (including a discarded one) is skipped, so running it again never doubles up. Per-pickup plans are billed by the pickups recorded
 * in the period, and a client with none is skipped. Nothing is posted to the books or shown to the client until finance approves the draft.
 */
async function draftInTx(tx: Tx, p: { orgId: string; period: string; userId: string | null; vatPct: number; joinedBefore?: boolean }): Promise<DraftRun> {
  const { from, to } = periodBounds(p.period);
  const rows = await tx.select({ c: t.clients, p: t.servicePlans }).from(t.clients).innerJoin(t.servicePlans, eq(t.servicePlans.id, t.clients.planId))
    .where(and(eq(t.clients.orgId, p.orgId), eq(t.clients.status, 'active'), p.joinedBefore ? joinedBy(p.period) : undefined));
  const billed = await tx.select({ clientId: t.invoices.clientId }).from(t.invoices).where(and(eq(t.invoices.orgId, p.orgId), eq(t.invoices.kind, 'client'), like(t.invoices.notes, `${note(p.period)}%`), sql`${t.invoices.status} <> 'void'`));
  const done = new Set(billed.map((b) => b.clientId));
  const created: DraftRun['created'] = [];
  let skipped = 0;
  for (const { c, p: plan } of rows) {
    if (done.has(c.id)) { skipped++; continue; }
    let qty = 1, label = `${plan.name}, ${p.period}`;
    if (plan.billing === 'per pickup') {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.collections).where(and(eq(t.collections.clientId, c.id), gte(t.collections.collectedAt, new Date(from + 'T00:00:00Z')), lte(t.collections.collectedAt, new Date(to + 'T23:59:59Z'))));
      if (!n) { skipped++; continue; }
      qty = n; label = `${plan.name}: ${n} pickups, ${p.period}`;
    }
    const inv = await issueInvoice(tx, { orgId: p.orgId, kind: 'client', clientId: c.id, billToName: c.name, lines: [{ description: label, qty, unitPrice: plan.priceKes }], taxRatePct: p.vatPct, dueInDays: 14, notes: note(p.period), userId: p.userId, draft: true });
    created.push({ id: inv.id, number: inv.number, client: c.name, total: inv.total });
  }
  await audit({ orgId: p.orgId, userId: p.userId, action: 'billing.drafts', entity: 'billing', detail: { period: p.period, drafts: created.length, skipped, total: Math.round(created.reduce((a, x) => a + x.total, 0) * 100) / 100, auto: p.userId === null } }, tx);
  return { period: p.period, created, skipped };
}

/** The finance people of an organisation: whoever can write to the books. */
async function financeTeam(orgId: string) {
  const people = await db.select({ id: t.users.id, name: t.users.name, email: t.users.email, role: t.users.role }).from(t.users).where(and(eq(t.users.orgId, orgId), eq(t.users.status, 'active')));
  return people.filter((u) => can(u.role, 'finance:write'));
}

/** Tells finance, in the app and by email, that drafts are waiting for them. */
export async function tellFinance(orgId: string, run: DraftRun, send: Send = sendEmail) {
  if (!run.created.length) return { people: 0 };
  const total = run.created.reduce((a, x) => a + x.total, 0);
  const n = run.created.length;
  const title = `${n} draft invoice${n === 1 ? '' : 's'} for ${monthLabel(run.period)} ready to review`;
  const body = `${fmtKes(total)} in total. Check them, then approve and send.`;
  const link = `${appUrl()}/finance/invoices?f_status=draft`;
  const [org] = await db.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const people = await financeTeam(orgId);
  for (const u of people) {
    await notify({ userId: u.id, title, body, href: '/finance/invoices?f_status=draft', kind: 'invoice' });
    await send({ orgId, to: u.email, subject: `${title}: ${org?.name ?? 'EcoImpact'}`, text: `Hello ${u.name.split(' ')[0]},\n\n${title}. ${body}\n\nNothing has gone to your clients yet. Open the drafts, change or discard any that are wrong, then approve and send them:\n${link}\n\nEcoImpact` });
  }
  return { people: people.length };
}

/** Monthly billing run by hand. It prepares drafts, exactly as the automatic run does. */
export async function runBilling(user: SessionUser, period = billingPeriod()): Promise<DraftRun> {
  ensure(user, 'finance:write');
  ensure(user, 'clients:read');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new UserError('Choose a month.');
  if (!user.orgId) throw new UserError('Only organisation accounts can run billing.');
  const orgId = user.orgId;
  const vatPct = await orgVat(orgId);
  const run = await db.transaction((tx) => draftInTx(tx, { orgId, period, userId: user.id, vatPct }));
  await tellFinance(orgId, run);
  return run;
}

/**
 * The automatic monthly run. From the 1st it prepares drafts for the month that has just ended, once per organisation and month (the claim
 * is made in the same transaction as the drafts, so a failed run is simply tried again the next day). It only ever prepares drafts: nothing
 * reaches a client until finance approves it. Organisations can switch it off in Settings.
 */
export async function runAutoBilling(now = new Date(), send: Send = sendEmail): Promise<{ orgs: number; drafts: number }> {
  const period = billingPeriod(new Date(Date.parse(todayStr(now.getTime()) + 'T12:00:00Z')));
  const orgs = await db.selectDistinct({ id: t.clients.orgId }).from(t.clients).innerJoin(t.organizations, eq(t.organizations.id, t.clients.orgId)).where(eq(t.organizations.status, 'active'));
  const out = { orgs: 0, drafts: 0 };
  for (const o of orgs) {
    if (!(await orgFlag(o.id, 'autoBilling'))) continue;
    const vatPct = await orgVat(o.id);
    const run = await db.transaction(async (tx) => {
      const claim = await tx.insert(t.envAlertLog).values({ orgId: o.id, alertKey: `billing:auto:${period}` }).onConflictDoNothing().returning({ id: t.envAlertLog.id });
      if (!claim.length) return null;
      return draftInTx(tx, { orgId: o.id, period, userId: null, vatPct, joinedBefore: true });
    });
    if (!run?.created.length) continue;
    await tellFinance(o.id, run, send);
    out.orgs++; out.drafts += run.created.length;
  }
  return out;
}

// ------------------------------------------------------------------ review

export const draftEditInput = z.object({
  invoiceId: z.string().uuid(),
  description: z.string().trim().min(3, 'Describe what is being billed.').max(200),
  qty: z.coerce.number().positive('Enter a quantity above zero.').max(1e6),
  unitPrice: z.coerce.number().min(0, 'The price cannot be negative.').max(1e9),
  dueInDays: z.coerce.number().int('Use a whole number of days.').min(0).max(180, 'Give at most 180 days.'),
});

export async function editDraft(user: SessionUser, raw: z.input<typeof draftEditInput>) {
  ensure(user, 'finance:write');
  const i = draftEditInput.parse(raw);
  if (!user.orgId) throw new UserError('Open this from an organisation account.');
  return db.transaction((tx) => reviseDraft(tx, i.invoiceId, user.orgId!, user.id, i));
}

export async function discardDraftInvoice(user: SessionUser, invoiceId: string, reason: string) {
  ensure(user, 'finance:write');
  if (reason.trim().length < 3) throw new UserError('Say why the draft is being discarded.');
  if (!user.orgId) throw new UserError('Open this from an organisation account.');
  await db.transaction((tx) => discardDraft(tx, invoiceId, user.orgId!, user.id, reason));
}

export async function draftSummary(user: SessionUser) {
  ensure(user, 'finance:read');
  if (!user.orgId) return { n: 0, total: 0, period: null as string | null };
  const rows = await db.select({ total: t.invoices.total, notes: t.invoices.notes }).from(t.invoices).where(and(eq(t.invoices.orgId, user.orgId), eq(t.invoices.status, 'draft')));
  const period = rows.map((r) => /Service period (\d{4}-\d{2})/.exec(r.notes ?? '')?.[1]).find(Boolean) ?? null;
  return { n: rows.length, total: Math.round(rows.reduce((a, r) => a + r.total, 0) * 100) / 100, period };
}

// ------------------------------------------------------------------ sending

export type Delivery = { channel: 'email' | 'sms' | 'portal' | 'none'; status: 'sent' | 'logged' | 'failed' | 'none'; error?: string };

/**
 * Sends an issued invoice to its client: an email with the PDF attached when the client has an email address, a short text when it only has
 * a phone number, and a notice in the client portal whenever the client has portal access. Never throws, so one bad address cannot stop a batch.
 */
export async function deliverInvoice(inv: typeof t.invoices.$inferSelect, send: Send = sendEmail): Promise<Delivery> {
  if (!inv.clientId) return { channel: 'none', status: 'none' };
  const [row] = await db.select({ c: t.clients, org: t.organizations }).from(t.clients).innerJoin(t.organizations, eq(t.organizations.id, t.clients.orgId)).where(eq(t.clients.id, inv.clientId));
  if (!row) return { channel: 'none', status: 'none' };
  const { c, org } = row;
  const owed = Math.round((inv.total - inv.amountPaid) * 100) / 100;
  const base = appUrl();
  if (c.portalUserId) await notify({ userId: c.portalUserId, title: `Invoice ${inv.number}`, body: `${fmtKes(owed)} due ${fmtDate(inv.dueDate)}`, href: '/portal/invoices', kind: 'invoice' });
  const how = c.portalUserId ? `You can pay by M-Pesa from your client portal: ${base}/portal/invoices` : `To pay, or if anything looks wrong, contact us${org.phone ? ` on ${org.phone}` : org.email ? ` at ${org.email}` : ''}.`;
  try {
    if (c.contactEmail) {
      const pdf = await invoicePdf(inv, { name: org.name, kraPin: org.kraPin, address: org.address, howToPay: await payInstructions(org, inv) }, base);
      const r = await send({ orgId: org.id, to: c.contactEmail, subject: `Invoice ${inv.number} from ${org.name}`, text: `Hello ${(c.contactName ?? c.name).split(' ')[0]},\n\nPlease find attached invoice ${inv.number} for ${fmtKes(owed)}, due ${fmtDate(inv.dueDate)}.\n\n${how}\n\nThank you,\n${org.name}`, attachments: [{ filename: `invoice-${inv.number}.pdf`, content: pdf, contentType: 'application/pdf' }] });
      return { channel: 'email', status: r.status, error: r.error };
    }
    if (c.contactPhone) {
      const r = await sendSms({ orgId: org.id, to: c.contactPhone, body: `${org.name}: invoice ${inv.number} for ${fmtKes(owed)} is due ${fmtDate(inv.dueDate)}.${c.portalUserId ? ' Pay from your client portal.' : org.phone ? ` Call ${org.phone} to pay.` : ''}` });
      return { channel: 'sms', status: r.status === 'sent' || r.status === 'logged' ? r.status : 'failed', error: r.status === 'failed' ? r.error : undefined };
    }
  } catch (e) {
    return { channel: c.contactEmail ? 'email' : 'sms', status: 'failed', error: e instanceof Error ? e.message : 'The message could not be sent.' };
  }
  return { channel: c.portalUserId ? 'portal' : 'none', status: c.portalUserId ? 'sent' : 'none' };
}

export type SendSummary = { approved: number; emailed: number; texted: number; portalOnly: number; noContact: string[]; failed: { number: string; client: string; error: string }[]; skipped: number };

/**
 * Finance approves drafts and sends them. Each draft is issued in its own transaction (number, books, visible to the client), and only an
 * invoice that was actually issued here is sent, so pressing the button twice cannot send anything twice. `ids` omitted means every draft.
 */
export async function approveAndSend(user: SessionUser, ids?: string[], send: Send = sendEmail): Promise<SendSummary> {
  ensure(user, 'finance:write');
  if (!user.orgId) throw new UserError('Open this from an organisation account.');
  const orgId = user.orgId;
  const drafts = await db.select({ id: t.invoices.id }).from(t.invoices).where(and(eq(t.invoices.orgId, orgId), eq(t.invoices.status, 'draft'), ids ? inArray(t.invoices.id, ids) : undefined)).orderBy(t.invoices.createdAt);
  const out: SendSummary = { approved: 0, emailed: 0, texted: 0, portalOnly: 0, noContact: [], failed: [], skipped: ids ? ids.length - drafts.length : 0 };
  for (const d of drafts) {
    const inv = await db.transaction((tx) => releaseDraft(tx, d.id, orgId, user.id));
    if (!inv) { out.skipped++; continue; }
    out.approved++;
    const r = await deliverInvoice(inv, send);
    await audit({ orgId, userId: user.id, action: 'invoice.sent', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, channel: r.channel, status: r.status } });
    if (r.status === 'failed') out.failed.push({ number: inv.number, client: inv.billToName, error: r.error ?? 'could not be sent' });
    else if (r.channel === 'email') out.emailed++;
    else if (r.channel === 'sms') out.texted++;
    else if (r.channel === 'portal') out.portalOnly++;
    else out.noContact.push(`${inv.number} (${inv.billToName})`);
  }
  return out;
}

/** Sends an issued invoice to the client again, for when the first email bounced or the client lost it. */
export async function resendInvoice(user: SessionUser, invoiceId: string, send: Send = sendEmail): Promise<Delivery> {
  ensure(user, 'finance:write');
  const [inv] = await db.select().from(t.invoices).where(and(eq(t.invoices.id, invoiceId), user.orgId ? eq(t.invoices.orgId, user.orgId) : undefined));
  if (!inv || inv.kind !== 'client') throw new UserError('Invoice not found.');
  if (!['sent', 'partially_paid'].includes(inv.status)) throw new UserError('Only an invoice that is still open can be sent again.');
  const r = await deliverInvoice(inv, send);
  await audit({ orgId: inv.orgId, userId: user.id, action: 'invoice.resent', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, channel: r.channel, status: r.status } });
  return r;
}
