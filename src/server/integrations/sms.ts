import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { db, t, type Db, type Tx } from '@/db';
import { normalizePhone } from '@/domain/finance';
import { hmac } from '../crypto';
import { appUrl } from '../app-url';
import { resolveIntegration } from './config';

/** MPESA_BASE_URL-style override so tests, or a proxy you run, can stand in for Africa's Talking. */
export const atBase = (username: string) => process.env.AT_BASE_URL ?? (username === 'sandbox' ? 'https://api.sandbox.africastalking.com' : 'https://api.africastalking.com');

/** Delivery reports are posted here by Africa's Talking. Set this URL in their dashboard under SMS > Delivery Reports. */
export const smsDeliverySecret = () => hmac(process.env.SESSION_SECRET ?? '', 'sms-delivery').slice(0, 40);
export const smsDeliveryUrl = () => `${appUrl()}/api/sms/delivery/${smsDeliverySecret()}`;

export type SmsResult = { id: string; to: string; status: 'sent' | 'logged' | 'failed' | 'invalid'; error?: string };
export type SmsMessage = { to: string; body: string };

/** What Africa's Talking means by each per-recipient status code (statusCode 100, 101 and 102 are success). */
const CODE_TEXT: Record<number, string> = {
  401: 'Held for risk checks by Africa’s Talking', 402: 'The sender ID is not approved for this account', 403: 'Africa’s Talking says the phone number is invalid',
  404: 'This kind of number cannot receive SMS', 405: 'Not enough Africa’s Talking balance. Top up the account', 406: 'The recipient has blocked SMS from this sender',
  407: 'Africa’s Talking could not route the message to this network', 409: 'Blocked by a do-not-disturb rule', 500: 'Africa’s Talking had an internal error', 501: 'Gateway error', 502: 'The network rejected the message',
};
const OK_CODES = new Set([100, 101, 102]);
const CHUNK = 100;

type AtRecipient = { statusCode?: number; number?: string; cost?: string; status?: string; messageId?: string };

function httpError(status: number, text: string): string {
  if (status === 401) return 'Africa’s Talking rejected the username or API key';
  if (status === 400) return `Africa’s Talking refused the request${text ? `: ${text.slice(0, 120)}` : ''}`;
  if (status === 429) return 'Africa’s Talking is rate-limiting this account. Try again shortly';
  return `Africa’s Talking answered HTTP ${status}`;
}

/** One request to Africa's Talking for recipients that share a message. Returns a result per number, in the order given. */
async function postChunk(v: Record<string, string>, numbers: string[], body: string): Promise<{ ok: true; recipients: AtRecipient[] } | { ok: false; error: string }> {
  const form = new URLSearchParams({ username: v.username, to: numbers.map((n) => '+' + n).join(','), message: body, bulkSMSMode: '1' });
  if (v.senderId) form.set('from', v.senderId);
  let res: Response;
  try {
    res = await fetch(`${atBase(v.username)}/version1/messaging`, { method: 'POST', headers: { apiKey: v.apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: form, signal: AbortSignal.timeout(20_000) });
  } catch {
    return { ok: false, error: 'Could not reach Africa’s Talking. Check the server’s internet connection' };
  }
  const text = await res.text();
  if (!res.ok) return { ok: false, error: httpError(res.status, text) };
  try {
    const json = JSON.parse(text) as { SMSMessageData?: { Message?: string; Recipients?: AtRecipient[] } };
    const recipients = json.SMSMessageData?.Recipients;
    if (!recipients?.length) return { ok: false, error: json.SMSMessageData?.Message ? `Africa’s Talking: ${json.SMSMessageData.Message}` : 'Africa’s Talking accepted the request but listed no recipients' };
    return { ok: true, recipients };
  } catch {
    return { ok: false, error: 'Africa’s Talking sent an answer this system could not read' };
  }
}

/** True when messages will really be sent (as opposed to only recorded). */
export async function smsIsLive(orgId: string | null) {
  return (await resolveIntegration(orgId, 'africastalking')).mode === 'live';
}

/**
 * Sends many SMS. Each one is written to the outbox first, then updated with what Africa's Talking said:
 * "sent" with its message id and cost, or "failed" with a reason a person can act on. Delivery reports arrive later and move "sent" to "delivered".
 * Without a connected account nothing is sent and rows are marked "logged"; callers that promise delivery should check smsIsLive first.
 */
export async function sendSmsBatch(p: { orgId: string | null; messages: SmsMessage[]; broadcastId?: string | null }, tx: Tx | Db = db): Promise<SmsResult[]> {
  const cfg = await resolveIntegration(p.orgId, 'africastalking');
  const prepared = p.messages.map((m) => ({ ...m, norm: normalizePhone(m.to) }));
  const rows = prepared.length ? await tx.insert(t.messageOutbox).values(prepared.map((m) => ({
    orgId: p.orgId, channel: 'sms', toAddress: m.norm ?? m.to, body: m.body, status: m.norm ? 'queued' : 'failed',
    error: m.norm ? null : 'Not a valid Kenyan mobile number', provider: cfg.mode === 'live' ? 'africastalking' : 'log', broadcastId: p.broadcastId ?? null,
  }))).returning({ id: t.messageOutbox.id }) : [];
  const results: SmsResult[] = prepared.map((m, i) => ({ id: rows[i].id, to: m.norm ?? m.to, status: m.norm ? 'logged' : 'invalid', error: m.norm ? undefined : 'Not a valid Kenyan mobile number' }));

  if (cfg.mode === 'log') {
    const ids = results.filter((r) => r.status === 'logged').map((r) => r.id);
    if (ids.length) await tx.update(t.messageOutbox).set({ status: 'logged' }).where(inArray(t.messageOutbox.id, ids));
    if (process.env.NODE_ENV !== 'production') for (const m of prepared) if (m.norm) console.log(`[sms → ${m.norm}] ${m.body}`);
    return results;
  }

  const fail = async (idxs: number[], error: string) => {
    for (const i of idxs) { results[i] = { ...results[i], status: 'failed', error }; }
    if (idxs.length) await tx.update(t.messageOutbox).set({ status: 'failed', error }).where(inArray(t.messageOutbox.id, idxs.map((i) => results[i].id)));
  };

  // Group by message text so one request can carry many recipients, then keep each request to CHUNK numbers.
  const byBody = new Map<string, number[]>();
  prepared.forEach((m, i) => { if (m.norm) byBody.set(m.body, [...(byBody.get(m.body) ?? []), i]); });
  for (const [body, idxs] of byBody) {
    for (let s = 0; s < idxs.length; s += CHUNK) {
      const chunk = idxs.slice(s, s + CHUNK);
      const sent = await postChunk(cfg.values, chunk.map((i) => prepared[i].norm!), body);
      if (!sent.ok) { await fail(chunk, sent.error); continue; }
      const pool = new Map<string, AtRecipient[]>();
      for (const r of sent.recipients) { const k = (r.number ?? '').replace(/\D/g, ''); pool.set(k, [...(pool.get(k) ?? []), r]); }
      for (const i of chunk) {
        const rec = pool.get(prepared[i].norm!)?.shift();
        if (!rec) { await fail([i], 'Africa’s Talking did not report on this number'); continue; }
        if (OK_CODES.has(Number(rec.statusCode))) {
          results[i] = { ...results[i], status: 'sent' };
          await tx.update(t.messageOutbox).set({ status: 'sent', providerId: rec.messageId ?? null, cost: rec.cost ?? null, providerStatus: rec.status ?? null, sentAt: new Date() }).where(eq(t.messageOutbox.id, results[i].id));
        } else {
          const error = CODE_TEXT[Number(rec.statusCode)] ?? (rec.status ? `Africa’s Talking: ${rec.status}` : 'Africa’s Talking refused this message');
          results[i] = { ...results[i], status: 'failed', error };
          await tx.update(t.messageOutbox).set({ status: 'failed', error, providerStatus: rec.status ?? null }).where(eq(t.messageOutbox.id, results[i].id));
        }
      }
    }
  }
  return results;
}

/** One SMS. Same behaviour as sendSmsBatch. */
export async function sendSms(p: { orgId: string | null; to: string; body: string; broadcastId?: string | null }, tx: Tx | Db = db): Promise<SmsResult> {
  const [r] = await sendSmsBatch({ orgId: p.orgId, messages: [{ to: p.to, body: p.body }], broadcastId: p.broadcastId }, tx);
  return r;
}

export type DeliveryReport = { id?: string; status?: string; phoneNumber?: string; failureReason?: string; networkCode?: string };

/**
 * Applies a delivery report from Africa's Talking. Reports can arrive twice or out of order,
 * so a message that is already delivered never goes backwards. Returns false when the id is unknown.
 */
export async function applyDeliveryReport(r: DeliveryReport): Promise<boolean> {
  if (!r.id) return false;
  const [row] = await db.select().from(t.messageOutbox).where(and(eq(t.messageOutbox.providerId, r.id), eq(t.messageOutbox.channel, 'sms'))).limit(1);
  if (!row) return false;
  const status = (r.status ?? '').trim();
  if (row.status === 'delivered') return true;
  if (status === 'Success') await db.update(t.messageOutbox).set({ status: 'delivered', providerStatus: status, deliveredAt: new Date(), error: null }).where(eq(t.messageOutbox.id, row.id));
  else if (['Failed', 'Rejected', 'AbsentSubscriber', 'InvalidPhoneNumber', 'InsufficientBalance', 'UserInBlackList', 'DeliveryFailure', 'DoNotDisturbRejection'].includes(status)) {
    await db.update(t.messageOutbox).set({ status: 'failed', providerStatus: status, error: r.failureReason ? `Not delivered: ${r.failureReason}` : `Not delivered (${status})` }).where(eq(t.messageOutbox.id, row.id));
  } else await db.update(t.messageOutbox).set({ providerStatus: status || row.providerStatus }).where(eq(t.messageOutbox.id, row.id));
  return true;
}
