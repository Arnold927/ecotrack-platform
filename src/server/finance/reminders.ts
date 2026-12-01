import 'server-only';
import { and, eq, gt, inArray, like, sql } from 'drizzle-orm';
import { db, t } from '@/db';
import { audit } from '../audit';
import { notify } from '../notify';
import { can } from '../rbac';
import { appUrl } from '../app-url';
import { sendEmail, type Email, type EmailResult } from '../integrations/email';
import { sendSms } from '../integrations/sms';
import { todayStr } from '../env/base';
import { daysOverdue, reminderStage, REMINDER_STAGES } from '@/domain/finance';
import { fmtDate, fmtKes } from '@/lib/utils';
import { orgFlag } from './drafts';

type SendEmail = (m: Email) => Promise<EmailResult>;
type SendSms = (m: { orgId: string; to: string; body: string }) => Promise<{ status: string }>;

/** A reminder sent by hand (the "Text overdue clients" button) holds the automatic ones back for this long, so nobody is messaged twice in a row. */
export const MANUAL_HOLD_DAYS = 3;

export const reminderKey = (invoiceId: string, stage: number | 'manual', date?: string) => (stage === 'manual' ? `inv-rem:${invoiceId}:manual:${date}` : `inv-rem:${invoiceId}:${stage}`);

/** The words of a reminder, by how late the invoice is. Gentle at first, plain at the end. */
export function reminderText(p: { org: string; orgPhone?: string | null; name: string; number: string; owed: number; due: string; stage: number; portal: boolean; base: string }) {
  const how = p.portal ? `You can pay by M-Pesa from your client portal: ${p.base}/portal/invoices` : `To pay, or if you think this is a mistake, please contact us${p.orgPhone ? ` on ${p.orgPhone}` : ''}.`;
  const late = p.stage >= 30 ? 'is now more than 30 days overdue' : p.stage >= 14 ? 'is now two weeks overdue' : 'is a week overdue';
  const subject = p.stage >= 30 ? `Overdue 30 days: invoice ${p.number} from ${p.org}` : `Reminder: invoice ${p.number} from ${p.org} is overdue`;
  const text = `Hello ${p.name},\n\nThis is a reminder that invoice ${p.number} for ${fmtKes(p.owed)}, due ${fmtDate(p.due)}, ${late}.\n\n${how}\n\nIf you have already paid, thank you, and please ignore this message.\n\n${p.org}`;
  const sms = `${p.org}: invoice ${p.number}, ${fmtKes(p.owed)}, was due ${fmtDate(p.due)}.${p.portal ? ' Pay from your client portal.' : p.orgPhone ? ` Call ${p.orgPhone} to pay.` : ' Please contact us to pay.'} Ignore if already paid.`;
  return { subject, text, sms };
}

export type ReminderRun = { reminded: number; emailed: number; texted: number; failed: number; noContact: number; escalated: number; held: number };

/**
 * Daily: reminds clients about overdue invoices at 7, 14 and 30 days past the due date, once at each stage, by email and by text where the
 * client has an address or a mobile number. A reminder is recorded only once at least one message was accepted, so a failed send is tried
 * again the next day and a client with no contact details is reminded as soon as some are added. If the job has been off for a while, only
 * the latest stage is sent, never a pile of old ones. A reminder sent by hand holds the next automatic one back for a few days. At 30 days
 * the finance team is told once, in the app, to follow up in person. An organisation can switch all of this off in Settings.
 */
export async function runInvoiceReminders(now = new Date(), sendMail: SendEmail = sendEmail, sendText: SendSms = (m) => sendSms(m)): Promise<ReminderRun> {
  const today = todayStr(now.getTime());
  const out: ReminderRun = { reminded: 0, emailed: 0, texted: 0, failed: 0, noContact: 0, escalated: 0, held: 0 };
  const rows = await db.select({ inv: t.invoices, c: t.clients, org: t.organizations }).from(t.invoices)
    .innerJoin(t.clients, eq(t.clients.id, t.invoices.clientId)).innerJoin(t.organizations, eq(t.organizations.id, t.invoices.orgId))
    .where(and(eq(t.invoices.kind, 'client'), inArray(t.invoices.status, ['sent', 'partially_paid']), sql`${t.invoices.dueDate} < ${today}`, eq(t.organizations.status, 'active')));
  const enabled = new Map<string, boolean>();
  const base = appUrl();
  for (const { inv, c, org } of rows) {
    if (!enabled.has(org.id)) enabled.set(org.id, await orgFlag(org.id, 'autoReminders'));
    if (!enabled.get(org.id)) continue;
    const owed = Math.round((inv.total - inv.amountPaid) * 100) / 100;
    if (owed <= 0) continue;
    const days = daysOverdue(inv.dueDate, today);
    const stage = reminderStage(days);
    if (!stage) continue;
    if (stage === REMINDER_STAGES[REMINDER_STAGES.length - 1]) await escalate(inv, c.name, org.id, owed, out);
    const key = reminderKey(inv.id, stage);
    const [done] = await db.select({ id: t.envAlertLog.id }).from(t.envAlertLog).where(and(eq(t.envAlertLog.orgId, org.id), eq(t.envAlertLog.alertKey, key)));
    if (done) continue;
    const [recent] = await db.select({ id: t.envAlertLog.id }).from(t.envAlertLog).where(and(eq(t.envAlertLog.orgId, org.id), like(t.envAlertLog.alertKey, `inv-rem:${inv.id}:manual:%`), gt(t.envAlertLog.createdAt, new Date(now.getTime() - MANUAL_HOLD_DAYS * 864e5))));
    if (recent) { out.held++; continue; }
    if (!c.contactEmail && !c.contactPhone) { out.noContact++; continue; }
    const msg = reminderText({ org: org.name, orgPhone: org.phone, name: (c.contactName ?? c.name).split(' ')[0], number: inv.number, owed, due: inv.dueDate, stage, portal: !!c.portalUserId, base });
    let ok = 0, sentMail = false, sentText = false;
    if (c.contactEmail) {
      const r = await sendMail({ orgId: org.id, to: c.contactEmail, subject: msg.subject, text: msg.text }).catch(() => ({ status: 'failed' as const }));
      if (r.status !== 'failed') { ok++; sentMail = true; } else out.failed++;
    }
    if (c.contactPhone) {
      const r = await sendText({ orgId: org.id, to: c.contactPhone, body: msg.sms }).catch(() => ({ status: 'failed' }));
      if (r.status === 'sent' || r.status === 'logged') { ok++; sentText = true; } else out.failed++;
    }
    if (!ok) continue;
    await db.insert(t.envAlertLog).values({ orgId: org.id, alertKey: key }).onConflictDoNothing();
    out.reminded++; if (sentMail) out.emailed++; if (sentText) out.texted++;
    await audit({ orgId: org.id, userId: null, action: 'invoice.reminded', entity: 'invoice', entityId: inv.id, detail: { number: inv.number, stage, daysOverdue: days, email: sentMail, sms: sentText } });
  }
  return out;
}

/** Once, when an invoice reaches 30 days overdue: tell the finance team, whether or not the client could be reached. */
async function escalate(inv: typeof t.invoices.$inferSelect, client: string, orgId: string, owed: number, out: ReminderRun) {
  const key = `inv-esc:${inv.id}`;
  const claim = await db.insert(t.envAlertLog).values({ orgId, alertKey: key }).onConflictDoNothing().returning({ id: t.envAlertLog.id });
  if (!claim.length) return;
  const people = (await db.select({ id: t.users.id, role: t.users.role }).from(t.users).where(and(eq(t.users.orgId, orgId), eq(t.users.status, 'active')))).filter((u) => can(u.role, 'finance:write'));
  for (const u of people) await notify({ userId: u.id, title: `${client} is 30 days overdue on ${inv.number}`, body: `${fmtKes(owed)} outstanding. Reminders have gone out. Time to follow up in person.`, href: `/finance/invoices/${inv.id}`, kind: 'invoice' });
  out.escalated++;
}

/** Records that a reminder was sent by hand, so the automatic one waits. */
export async function holdAutomatic(orgId: string, invoiceIds: string[], today = todayStr()) {
  if (!invoiceIds.length) return;
  await db.insert(t.envAlertLog).values(invoiceIds.map((id) => ({ orgId, alertKey: reminderKey(id, 'manual', today) }))).onConflictDoNothing();
}
