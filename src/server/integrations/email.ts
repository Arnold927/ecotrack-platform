import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { resolveIntegration } from './config';

export type Email = { orgId?: string | null; to: string; subject: string; text: string; html?: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] };
export type EmailResult = { id: string; status: 'sent' | 'logged' | 'failed'; error?: string };

/** Links carry a one-time token. The outbox keeps the message but never the token. */
export const redactLinks = (s: string) => s.replace(/\/(invite|reset)\/[A-Za-z0-9_-]{16,}/g, '/$1/[hidden]');

type Smtp = Record<string, string>;
function transport(v: Smtp): Transporter {
  const security = v.security || (v.port === '465' ? 'ssl' : 'starttls');
  return nodemailer.createTransport({
    host: v.host, port: Number(v.port),
    secure: security === 'ssl', requireTLS: security === 'starttls', ignoreTLS: security === 'none',
    auth: v.username ? { user: v.username, pass: v.password ?? '' } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    tls: { rejectUnauthorized: process.env.SMTP_ALLOW_SELF_SIGNED !== '1' },
  });
}
const sender = (v: Smtp) => (v.fromName ? { name: v.fromName, address: v.fromAddress } : v.fromAddress);

/** Throws with a plain-language reason when the mail server cannot be reached or refuses the login. */
export async function verifySmtp(v: Smtp): Promise<void> {
  try { await transport(v).verify(); }
  catch (e) { throw new Error(explain(e)); }
}

function explain(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  if (err.code === 'EAUTH' || err.responseCode === 535) return 'the mail server rejected the username or password';
  if (err.code === 'ECONNREFUSED') return 'the mail server refused the connection (check the host and port)';
  if (err.code === 'ENOTFOUND' || err.code === 'EDNS') return 'the mail server address was not found';
  if (err.code === 'ETIMEDOUT' || err.code === 'ESOCKET' || err.code === 'ECONNECTION') return 'the mail server did not answer in time';
  if (err.code === 'EENVELOPE') return 'the recipient address was refused';
  return err.message ?? 'the mail could not be sent';
}

/**
 * Sends one email. The message is recorded in the outbox first, then the row is updated with the outcome.
 * Without a connected mail server nothing leaves the platform and the row says so ("logged").
 */
export async function sendEmail(m: Email): Promise<EmailResult> {
  const to = m.to.trim();
  const cfg = await resolveIntegration(m.orgId ?? null, 'smtp');
  const [row] = await db.insert(t.messageOutbox).values({ orgId: m.orgId ?? null, channel: 'email', toAddress: to, body: redactLinks(`${m.subject}\n\n${m.text}${m.attachments?.length ? `\n\n[Attached: ${m.attachments.map((a) => a.filename).join(', ')}]` : ''}`), status: 'queued', provider: cfg.mode === 'live' ? 'smtp' : 'log' }).returning({ id: t.messageOutbox.id });
  if (cfg.mode === 'log') {
    await db.update(t.messageOutbox).set({ status: 'logged' }).where(eq(t.messageOutbox.id, row.id));
    if (process.env.NODE_ENV !== 'production') console.log(`[email → ${to}] ${m.subject}\n${redactLinks(m.text)}`);
    return { id: row.id, status: 'logged' };
  }
  try {
    const info = await transport(cfg.values).sendMail({ from: sender(cfg.values), to, subject: m.subject, text: m.text, html: m.html, attachments: m.attachments });
    const refused = (info.rejected ?? []).length > 0;
    if (refused) throw Object.assign(new Error('refused'), { code: 'EENVELOPE' });
    await db.update(t.messageOutbox).set({ status: 'sent', providerId: String(info.messageId ?? ''), sentAt: new Date() }).where(eq(t.messageOutbox.id, row.id));
    return { id: row.id, status: 'sent' };
  } catch (e) {
    const error = explain(e);
    await db.update(t.messageOutbox).set({ status: 'failed', error }).where(eq(t.messageOutbox.id, row.id));
    console.error('[email] send failed:', error);
    return { id: row.id, status: 'failed', error };
  }
}
