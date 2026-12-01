import 'server-only';
import { and, eq, gt } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import { can } from '../rbac';
import { hmac, randomToken } from '../crypto';
import type { SessionUser } from '../auth/session';
import { normalizePhone, r2 } from '@/domain/finance';
import { applyPayment } from '../finance/payments';
import { resolveIntegration } from './config';
import { appUrl } from '../app-url';
import { accountReference, darajaBase, darajaPassword, darajaTimestamp, darajaToken, forgetDarajaTokens } from './daraja';

/** The callback URL carries a secret path segment because Daraja does not sign its callbacks. */
export const callbackSecret = () => hmac(process.env.SESSION_SECRET ?? '', 'mpesa-callback').slice(0, 40);
export const callbackUrl = () => `${appUrl()}/api/mpesa/callback/${callbackSecret()}`;

/** Safaricom only calls back to a public https address. Anything else would take the customer's money and never tell us. */
export function assertPublicCallback(url = callbackUrl()) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.|0\.0\.0\.0)/.test(u.hostname)) throw new UserError('Live M-Pesa needs the platform to be reachable on a public https address. Set APP_URL to it (for example https://app.yourcompany.co.ke) and restart.');
}

export const MPESA_OFF = 'M-Pesa prompts are not switched on yet. Use the payment details on the invoice, or contact the business that sent it. Once it has received the money, the payment is recorded here.';
/** Whether a prompt can really be sent for this organisation. False in production until Safaricom credentials are saved, so the page can say so up front. */
export async function mpesaReady(orgId: string | null): Promise<boolean> {
  return process.env.NODE_ENV !== 'production' || (await resolveIntegration(orgId, 'mpesa')).mode === 'live';
}

/** Turns Safaricom's technical errors into something the person at the till can act on. */
export function darajaError(raw: string | undefined, status?: number): string {
  const m = (raw ?? '').toLowerCase();
  if (m.includes('wrong credentials') || m.includes('invalid access token') || status === 401) return 'Safaricom rejected the saved credentials. Check them under Integrations';
  if (m.includes('merchant does not exist') || m.includes('invalid businessshortcode')) return 'Safaricom does not recognise the paybill or till number';
  if (m.includes('invalid callbackurl') || m.includes('callback')) return 'Safaricom did not accept the callback address. It must be a public https address';
  if (m.includes('invalid phonenumber') || m.includes('invalid party')) return 'Safaricom does not accept this phone number';
  if (m.includes('invalid amount')) return 'Safaricom does not accept this amount';
  if (m.includes('being processed') || m.includes('system busy') || status === 429 || (status ?? 0) >= 500) return 'Safaricom is busy. Try again in a minute';
  return raw ? `Safaricom said: ${raw}` : `Safaricom answered HTTP ${status ?? 'error'}`;
}

export const stkInput = z.object({ invoiceId: z.string().uuid(), phone: z.string().min(9, 'Enter the M-Pesa phone number.') });

/** Who may start a payment on an invoice: the issuing organisation's finance staff, the organisation billed, or the client's own portal user. */
async function mayPay(user: SessionUser, inv: typeof t.invoices.$inferSelect): Promise<boolean> {
  if (user.role === 'platform_admin') return true;
  if (user.orgId === inv.orgId && can(user.role, 'finance:write')) return true;
  if (inv.payerOrgId && user.orgId === inv.payerOrgId && ['administrator', 'producer', 'accountant', 'waste_recycler', 'ngo_partner'].includes(user.role)) return true;
  if (user.role === 'client_user' && inv.clientId) {
    const [c] = await db.select({ portal: t.clients.portalUserId }).from(t.clients).where(eq(t.clients.id, inv.clientId));
    return c?.portal === user.id;
  }
  return false;
}

export async function startMpesaPayment(user: SessionUser, raw: z.input<typeof stkInput>) {
  const i = stkInput.parse(raw);
  const phone = normalizePhone(i.phone);
  if (!phone) throw new UserError('That does not look like a Kenyan mobile number. Use a number like 0712 345 678.');
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, i.invoiceId));
  if (!inv || !(await mayPay(user, inv))) throw new UserError('You cannot pay this invoice.');
  if (inv.status === 'void') throw new UserError('This invoice has been voided.');
  if (inv.status === 'draft' || inv.status === 'discarded') throw new UserError('This invoice has not been sent yet, so it cannot be paid.');
  const owed = r2(inv.total - inv.amountPaid);
  if (owed < 1) throw new UserError('This invoice is already paid.');
  // Daraja takes whole shillings. Rounding up never leaves the invoice a few cents short; the invoice is only credited what it still owes.
  const amount = Math.max(1, Math.ceil(owed));
  const cfg = await resolveIntegration(inv.orgId, 'mpesa');

  // A simulated prompt can only be finished by the simulate buttons, which are off in production. Refuse it there, rather than leave a payment stuck on Pending.
  if (cfg.mode !== 'live' && process.env.NODE_ENV === 'production') throw new UserError(MPESA_OFF);
  let checkoutId: string, mode: 'live' | 'simulated' = 'simulated', message = 'No Safaricom credentials are saved, so this payment is simulated. Use "Simulate approval" to finish it.';
  if (cfg.mode === 'live') {
    assertPublicCallback();
    const recent = await db.select({ id: t.payments.id }).from(t.payments).where(and(eq(t.payments.invoiceId, inv.id), eq(t.payments.status, 'pending'), gt(t.payments.createdAt, new Date(Date.now() - 90_000))));
    if (recent.length) throw new UserError('A payment prompt was sent a moment ago. Wait for it to finish on the phone, or check its status, before sending another.');
    const v = cfg.values;
    const till = v.type === 'till';
    const post = async (retry: boolean): Promise<{ CheckoutRequestID?: string; ResponseCode?: string; errorMessage?: string; ResponseDescription?: string; CustomerMessage?: string }> => {
      const token = await darajaToken(v.env, v.consumerKey, v.consumerSecret);
      const ts = darajaTimestamp();
      const res = await fetch(`${darajaBase(v.env)}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ BusinessShortCode: v.shortcode, Password: darajaPassword(v.shortcode, v.passkey, ts), Timestamp: ts, TransactionType: till ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline', Amount: amount, PartyA: phone, PartyB: till ? v.tillNumber : v.shortcode, PhoneNumber: phone, CallBackURL: callbackUrl(), AccountReference: accountReference(inv.number), TransactionDesc: 'Invoice' }),
      });
      const j = (await res.json().catch(() => ({}))) as { CheckoutRequestID?: string; ResponseCode?: string; errorMessage?: string; ResponseDescription?: string; CustomerMessage?: string };
      if (res.status === 401 && retry) { forgetDarajaTokens(); return post(false); }   // the cached token was revoked
      if (!res.ok) throw new Error(darajaError(j.errorMessage ?? j.ResponseDescription, res.status));
      return j;
    };
    try {
      const j = await post(true);
      if (j.ResponseCode !== '0' || !j.CheckoutRequestID) throw new Error(darajaError(j.errorMessage ?? j.ResponseDescription));
      checkoutId = j.CheckoutRequestID; mode = 'live'; message = `A payment prompt was sent to ${phone}. Enter the M-Pesa PIN to finish.`;
    } catch (e) {
      throw new UserError(`M-Pesa could not start the payment: ${e instanceof Error ? e.message : 'network error'}.`);
    }
  } else checkoutId = 'SIM-' + randomToken(9);

  const [pay] = await db.insert(t.payments).values({ orgId: inv.orgId, invoiceId: inv.id, method: 'mpesa', amount, status: 'pending', phone, mpesaCheckoutId: checkoutId, createdBy: user.id }).returning();
  await audit({ orgId: inv.orgId, userId: user.id, action: 'payment.requested', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, amount, mode } });
  return { paymentId: pay.id, checkoutId, mode, message };
}

export type StkCallback = { Body?: { stkCallback?: { MerchantRequestID?: string; CheckoutRequestID?: string; ResultCode?: number; ResultDesc?: string; CallbackMetadata?: { Item?: { Name: string; Value?: string | number }[] } } } };

/** Handles Daraja's result for a payment prompt. Safe to receive twice: a payment that is no longer pending is ignored. */
export async function processMpesaCallback(body: StkCallback): Promise<{ status: 'applied' | 'failed' | 'duplicate' | 'unknown' }> {
  const cb = body?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) throw new UserError('Not an M-Pesa callback.');
  return db.transaction(async (tx) => {
    const [pay] = await tx.select().from(t.payments).where(eq(t.payments.mpesaCheckoutId, cb.CheckoutRequestID!)).for('update');
    if (!pay) return { status: 'unknown' as const };
    const meta = Object.fromEntries((cb.CallbackMetadata?.Item ?? []).map((x) => [x.Name, x.Value]));
    if (pay.status !== 'pending') {
      // A payment confirmed earlier by a status check has no receipt number yet; the callback carries it.
      if (pay.status === 'succeeded' && !pay.mpesaReceipt && cb.ResultCode === 0 && meta.MpesaReceiptNumber) await tx.update(t.payments).set({ mpesaReceipt: String(meta.MpesaReceiptNumber), reference: String(meta.MpesaReceiptNumber), rawCallback: body as Record<string, unknown> }).where(eq(t.payments.id, pay.id));
      return { status: 'duplicate' as const };
    }
    if (cb.ResultCode !== 0) {
      await tx.update(t.payments).set({ status: 'failed', failureReason: mpesaFailureText(Number(cb.ResultCode), cb.ResultDesc), rawCallback: body as Record<string, unknown>, completedAt: new Date() }).where(eq(t.payments.id, pay.id));
      await audit({ orgId: pay.orgId, action: 'payment.failed', entity: 'payment', entityId: pay.id, detail: { reason: cb.ResultDesc ?? null, code: cb.ResultCode ?? null } }, tx);
      return { status: 'failed' as const };
    }
    const [inv] = await tx.select().from(t.invoices).where(eq(t.invoices.id, pay.invoiceId!));
    const owed = inv ? r2(inv.total - inv.amountPaid) : 0;
    const paid = Number(meta.Amount ?? pay.amount);
    try {
      await applyPayment(tx, { invoiceId: pay.invoiceId!, amount: Math.min(paid, owed), method: 'mpesa', reference: String(meta.MpesaReceiptNumber ?? ''), mpesaReceipt: String(meta.MpesaReceiptNumber ?? ''), phone: String(meta.PhoneNumber ?? pay.phone ?? ''), checkoutId: cb.CheckoutRequestID, raw: body, paymentId: pay.id });
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      await tx.update(t.payments).set({ status: 'failed', failureReason: `${e.message} Money was received (${meta.MpesaReceiptNumber ?? 'no receipt'}) and may need a refund.`, rawCallback: body as Record<string, unknown>, completedAt: new Date() }).where(eq(t.payments.id, pay.id));
      return { status: 'failed' as const };
    }
    return { status: 'applied' as const };
  });
}

/** Demo and sandbox aid: plays the part of the customer approving or cancelling the prompt. Disabled in production. */
export async function simulateMpesaResult(user: SessionUser, paymentId: string, approve: boolean) {
  if (process.env.NODE_ENV === 'production') throw new UserError('Simulation is switched off in production.');
  const [pay] = await db.select().from(t.payments).where(eq(t.payments.id, paymentId));
  if (!pay || !pay.mpesaCheckoutId?.startsWith('SIM-')) throw new UserError('Only simulated payments can be approved here.');
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, pay.invoiceId!));
  if (!inv || !(await mayPay(user, inv))) throw new UserError('You cannot act on this payment.');
  const receipt = 'SIM' + randomToken(6).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 7);
  return processMpesaCallback({ Body: { stkCallback: approve
    ? { MerchantRequestID: 'sim', CheckoutRequestID: pay.mpesaCheckoutId, ResultCode: 0, ResultDesc: 'The service request is processed successfully.', CallbackMetadata: { Item: [{ Name: 'Amount', Value: pay.amount }, { Name: 'MpesaReceiptNumber', Value: receipt }, { Name: 'PhoneNumber', Value: Number(pay.phone) }] } }
    : { MerchantRequestID: 'sim', CheckoutRequestID: pay.mpesaCheckoutId, ResultCode: 1032, ResultDesc: 'Request cancelled by user' } } });
}

/**
 * Asks Safaricom what happened to a payment prompt whose callback has not arrived (phone off, network delay, callback address unreachable).
 * Success here confirms the money but carries no receipt number; the callback fills that in if it arrives later.
 */
export async function checkMpesaPayment(user: SessionUser, paymentId: string): Promise<{ status: 'applied' | 'failed' | 'pending' | 'duplicate' | 'unknown'; message: string }> {
  const [pay] = await db.select().from(t.payments).where(eq(t.payments.id, paymentId));
  if (!pay || !pay.invoiceId) throw new UserError('Payment not found.');
  const [inv] = await db.select().from(t.invoices).where(eq(t.invoices.id, pay.invoiceId));
  if (!inv || !(await mayPay(user, inv))) throw new UserError('You cannot check this payment.');
  if (pay.status === 'succeeded') return { status: 'duplicate', message: 'This payment was received and matched to the invoice.' };
  if (pay.status === 'failed') return { status: 'duplicate', message: pay.failureReason ?? 'This payment did not go through.' };
  if (pay.mpesaCheckoutId?.startsWith('SIM-')) return { status: 'pending', message: 'This is a simulated payment. Use the simulate buttons to finish it.' };
  const cfg = await resolveIntegration(inv.orgId, 'mpesa');
  if (cfg.mode !== 'live') throw new UserError('M-Pesa is not connected, so this payment cannot be checked.');
  const v = cfg.values;
  let j: { ResponseCode?: string; ResultCode?: string | number; ResultDesc?: string; errorMessage?: string; errorCode?: string };
  try {
    const token = await darajaToken(v.env, v.consumerKey, v.consumerSecret);
    const ts = darajaTimestamp();
    const res = await fetch(`${darajaBase(v.env)}/mpesa/stkpushquery/v1/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000), body: JSON.stringify({ BusinessShortCode: v.shortcode, Password: darajaPassword(v.shortcode, v.passkey, ts), Timestamp: ts, CheckoutRequestID: pay.mpesaCheckoutId }) });
    j = (await res.json().catch(() => ({}))) as typeof j;
    // While the customer is still deciding, Safaricom answers with an error saying the request is being processed.
    if (!res.ok && /being processed/i.test(j.errorMessage ?? '')) return { status: 'pending', message: 'Still waiting for the customer to enter their PIN.' };
    if (!res.ok) throw new Error(darajaError(j.errorMessage, res.status));
  } catch (e) {
    throw new UserError(`Could not check with Safaricom: ${e instanceof Error ? e.message : 'network error'}.`);
  }
  if (j.ResultCode === undefined || j.ResultCode === '') return { status: 'pending', message: 'Safaricom has no result yet. Try again in a few seconds.' };
  const code = Number(j.ResultCode);
  const body: StkCallback = { Body: { stkCallback: code === 0
    ? { CheckoutRequestID: pay.mpesaCheckoutId!, ResultCode: 0, ResultDesc: j.ResultDesc, CallbackMetadata: { Item: [{ Name: 'Amount', Value: pay.amount }, { Name: 'PhoneNumber', Value: Number(pay.phone) }] } }
    : { CheckoutRequestID: pay.mpesaCheckoutId!, ResultCode: code, ResultDesc: j.ResultDesc } } };
  const r = await processMpesaCallback(body);
  return { status: r.status, message: r.status === 'applied' ? 'Payment confirmed by Safaricom and matched to the invoice.' : r.status === 'failed' ? mpesaFailureText(code, j.ResultDesc) : 'Already processed.' };
}

/** What each M-Pesa result code means in everyday words. */
export function mpesaFailureText(code: number, desc?: string): string {
  const known: Record<number, string> = { 1: 'The M-Pesa balance was not enough.', 1001: 'The customer already has another M-Pesa transaction in progress. Try again shortly.', 1019: 'The prompt expired before the customer answered.', 1025: 'The prompt could not be sent to the phone.', 1032: 'The customer cancelled the prompt, so nothing was charged.', 1037: 'The prompt timed out: the customer did not enter their PIN.', 2001: 'The customer entered the wrong PIN.', 9999: 'The prompt could not be delivered to the phone.' };
  return known[code] ?? desc ?? 'The payment did not go through.';
}
