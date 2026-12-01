import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import { ensure } from '../auth/guard';
import { isSealed, seal, unseal } from '../crypto';
import type { SessionUser } from '../auth/session';
import { darajaToken } from './daraja';

export type ProviderId = 'mpesa' | 'africastalking' | 'smtp' | 'anthropic';
export const PROVIDER_IDS = ['mpesa', 'africastalking', 'smtp', 'anthropic'] as const;
export type FieldDef = { key: string; label: string; secret?: boolean; hint?: string; options?: string[] };
export type ProviderDef = { id: ProviderId; name: string; purpose: string; offLabel: string; fields: FieldDef[]; envMap: Record<string, string>; required: string[] };

export const CLAUDE_MODELS = ['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'] as const;

export const PROVIDERS: ProviderDef[] = [
  {
    id: 'mpesa', name: 'M-Pesa (Safaricom Daraja)', purpose: 'Lets clients and producers pay invoices with an M-Pesa prompt on their phone. Payments match to invoices automatically.',
    offLabel: 'Not connected: payments are simulated',
    fields: [
      { key: 'env', label: 'Environment', options: ['sandbox', 'production'] },
      { key: 'type', label: 'Collect with', options: ['paybill', 'till'], hint: 'Paybill uses Pay Bill; a till uses Buy Goods.' },
      { key: 'consumerKey', label: 'Consumer key', secret: true }, { key: 'consumerSecret', label: 'Consumer secret', secret: true },
      { key: 'shortcode', label: 'Paybill number', hint: 'For a till, enter the store number Safaricom gave you.' },
      { key: 'tillNumber', label: 'Till number', hint: 'Only for a till.' },
      { key: 'passkey', label: 'Lipa na M-Pesa passkey', secret: true },
    ],
    envMap: { env: 'MPESA_ENV', type: 'MPESA_TYPE', consumerKey: 'MPESA_CONSUMER_KEY', consumerSecret: 'MPESA_CONSUMER_SECRET', shortcode: 'MPESA_SHORTCODE', tillNumber: 'MPESA_TILL', passkey: 'MPESA_PASSKEY' },
    required: ['consumerKey', 'consumerSecret', 'shortcode', 'passkey'],
  },
  {
    id: 'africastalking', name: "Africa's Talking SMS", purpose: 'Sends pickup reminders, invoice notices and broadcasts by SMS, and records delivery reports.',
    offLabel: 'Not connected: SMS are not sent',
    fields: [{ key: 'username', label: 'Username', hint: 'Use "sandbox" with a sandbox key to test without sending real messages.' }, { key: 'apiKey', label: 'API key', secret: true }, { key: 'senderId', label: 'Sender ID', hint: 'Optional. Must be approved by Africa’s Talking, otherwise messages are rejected.' }],
    envMap: { username: 'AT_USERNAME', apiKey: 'AT_API_KEY', senderId: 'AT_SENDER_ID' },
    required: ['username', 'apiKey'],
  },
  {
    id: 'smtp', name: 'Email (SMTP)', purpose: 'Sends invitations and password-reset links by email. Works with any provider that offers SMTP, such as Google Workspace, Zoho, SendGrid or Mailgun.',
    offLabel: 'Not connected: emails are not sent',
    fields: [
      { key: 'host', label: 'SMTP host', hint: 'For example smtp.gmail.com' }, { key: 'port', label: 'Port', hint: 'Usually 587 (STARTTLS) or 465 (SSL).' },
      { key: 'security', label: 'Security', options: ['starttls', 'ssl', 'none'], hint: 'Use none only for a mail relay on a private network.' },
      { key: 'username', label: 'Username' }, { key: 'password', label: 'Password or app password', secret: true },
      { key: 'fromAddress', label: 'Send from', hint: 'An address your provider lets you send as.' }, { key: 'fromName', label: 'Sender name', hint: 'Optional. Shown as the sender, for example your company name.' },
    ],
    envMap: { host: 'SMTP_HOST', port: 'SMTP_PORT', security: 'SMTP_SECURITY', username: 'SMTP_USER', password: 'SMTP_PASSWORD', fromAddress: 'SMTP_FROM', fromName: 'SMTP_FROM_NAME' },
    required: ['host', 'port', 'fromAddress'],
  },
  {
    id: 'anthropic', name: 'AI engine (Anthropic)', purpose: 'Powers the advice tools: response plans for reports and cases, the carbon estimate and the seasonal outlook. The AI engine only advises. Figures on verified records never come from it.',
    offLabel: 'Not connected: AI engine tools are off',
    fields: [{ key: 'apiKey', label: 'API key', secret: true, hint: 'From the Anthropic Console.' }, { key: 'model', label: 'Model', options: [...CLAUDE_MODELS], hint: 'Sonnet suits most uses. Haiku is faster and cheaper; Opus is the most thorough.' }],
    envMap: { apiKey: 'ANTHROPIC_API_KEY', model: 'ANTHROPIC_MODEL' },
    required: ['apiKey'],
  },
];
export const provider = (id: string) => PROVIDERS.find((p) => p.id === id);

/** Which required settings are still empty. A till also needs its till number. */
export function missingFields(def: ProviderDef, v: Record<string, string>): string[] {
  const need = [...def.required];
  if (def.id === 'mpesa' && v.type === 'till') need.push('tillNumber');
  if (def.id === 'smtp' && v.port && !/^\d{1,5}$/.test(v.port)) need.push('port');
  return need.filter((k) => !v[k]);
}

export type Resolved = { mode: 'live' | 'log'; source: 'organisation' | 'environment' | 'none'; values: Record<string, string> };

/** Settings saved by the organisation win; otherwise server environment variables; otherwise nothing leaves the platform. */
export async function resolveIntegration(orgId: string | null, id: ProviderId): Promise<Resolved> {
  const def = provider(id)!;
  const complete = (v: Record<string, string>) => missingFields(def, v).length === 0;
  if (orgId) {
    const [row] = await db.select().from(t.integrations).where(and(eq(t.integrations.orgId, orgId), eq(t.integrations.provider, id)));
    if (row?.enabled) {
      const values: Record<string, string> = {};
      for (const [k, v] of Object.entries(row.config)) if (typeof v === 'string' && v) values[k] = isSealed(v) ? unseal(v) : v;
      if (complete(values)) return { mode: 'live', source: 'organisation', values };
    }
  }
  const env: Record<string, string> = {};
  for (const [k, name] of Object.entries(def.envMap)) if (process.env[name]) env[k] = process.env[name]!;
  if (complete(env)) return { mode: 'live', source: 'environment', values: env };
  return { mode: 'log', source: 'none', values: {} };
}

export async function listIntegrations(user: SessionUser) {
  ensure(user, 'integrations:manage');
  if (!user.orgId) return [];
  const rows = await db.select().from(t.integrations).where(eq(t.integrations.orgId, user.orgId));
  return Promise.all(PROVIDERS.map(async (p) => {
    const row = rows.find((r) => r.provider === p.id);
    const res = await resolveIntegration(user.orgId, p.id);
    const shown: Record<string, string> = {};
    for (const f of p.fields) { const v = row?.config?.[f.key]; shown[f.key] = f.secret ? (v ? '••••••••' : '') : typeof v === 'string' ? v : ''; }
    return { def: p, enabled: !!row?.enabled, mode: res.mode, source: res.source, values: shown, lastCheckedAt: row?.lastCheckedAt ?? null };
  }));
}

export const integrationInput = z.object({ provider: z.enum(PROVIDER_IDS), enabled: z.enum(['true', 'false']).optional(), values: z.record(z.string(), z.string().max(300)) });

export async function saveIntegration(user: SessionUser, raw: z.input<typeof integrationInput>) {
  ensure(user, 'integrations:manage');
  if (!user.orgId) throw new UserError('Platform admins save integration settings from an organisation account.');
  const i = integrationInput.parse(raw);
  const def = provider(i.provider)!;
  const [existing] = await db.select().from(t.integrations).where(and(eq(t.integrations.orgId, user.orgId), eq(t.integrations.provider, i.provider)));
  const config: Record<string, unknown> = { ...(existing?.config ?? {}) };
  for (const f of def.fields) {
    const v = (i.values[f.key] ?? '').trim();
    if (f.secret) { if (v && v !== '••••••••') config[f.key] = seal(v); }   // blank keeps the saved secret
    else config[f.key] = v;
  }
  if (def.id === 'smtp' && typeof config.fromAddress === 'string' && config.fromAddress && !z.string().email().safeParse(config.fromAddress).success) throw new UserError('Enter a valid email address to send from.');
  const enabled = i.enabled === 'true';
  if (enabled) {
    const merged = Object.fromEntries(def.fields.map((f) => [f.key, typeof config[f.key] === 'string' ? (isSealed(config[f.key]) ? 'x' : (config[f.key] as string)) : '']));
    const missing = missingFields(def, merged);
    if (missing.length) throw new UserError(`Fill in ${missing.map((k) => def.fields.find((f) => f.key === k)!.label.toLowerCase()).join(', ')} before turning this on.`);
  }
  await db.insert(t.integrations).values({ orgId: user.orgId, provider: i.provider, enabled, config }).onConflictDoUpdate({ target: [t.integrations.orgId, t.integrations.provider], set: { enabled, config, updatedAt: new Date() } });
  await audit({ orgId: user.orgId, userId: user.id, action: 'integration.saved', entity: 'integration', entityId: i.provider, detail: { enabled } });
}

/** Checks the saved credentials against the provider. Needs outbound internet from the server. */
export async function testIntegration(user: SessionUser, id: ProviderId): Promise<{ ok: boolean; message: string }> {
  ensure(user, 'integrations:manage');
  const r = await resolveIntegration(user.orgId, id);
  if (r.mode === 'log') return { ok: false, message: `${provider(id)!.offLabel.replace('Not connected: ', 'Not connected yet. ')}.` };
  let out: { ok: boolean; message: string };
  try {
    if (id === 'mpesa') {
      await darajaToken(r.values.env, r.values.consumerKey, r.values.consumerSecret);
      out = { ok: true, message: `Safaricom accepted the credentials (${r.values.env === 'production' ? 'production' : 'sandbox'}).` };
    } else if (id === 'africastalking') {
      const { atBase } = await import('./sms');
      const res = await fetch(`${atBase(r.values.username)}/version1/user?username=${encodeURIComponent(r.values.username)}`, { headers: { apiKey: r.values.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (res.ok) {
        const j = (await res.json().catch(() => ({}))) as { UserData?: { balance?: string } };
        out = { ok: true, message: `Africa's Talking accepted the credentials.${j.UserData?.balance ? ` Balance: ${j.UserData.balance}.` : ''}` };
      } else out = { ok: false, message: res.status === 401 ? "Africa's Talking rejected the username or API key." : `Africa's Talking answered HTTP ${res.status}.` };
    } else if (id === 'smtp') {
      const { verifySmtp, sendEmail } = await import('./email');
      await verifySmtp(r.values);
      const sent = await sendEmail({ orgId: user.orgId, to: user.email, subject: 'EcoImpact email test', text: 'This is a test message from EcoImpact. If you can read it, invitations and password-reset links will reach people.' });
      out = sent.status === 'sent' ? { ok: true, message: `The mail server accepted the connection and a test message was sent to ${user.email}.` } : { ok: false, message: `The mail server connected, but the test message failed: ${sent.error ?? 'unknown error'}.` };
    } else {
      const { pingClaude } = await import('../ai/claude');
      out = { ok: true, message: await pingClaude(r.values) };
    }
  } catch (e) {
    out = { ok: false, message: `Could not verify: ${e instanceof Error ? e.message : 'network error'}.` };
  }
  if (user.orgId) await db.update(t.integrations).set({ lastCheckedAt: new Date() }).where(and(eq(t.integrations.orgId, user.orgId), eq(t.integrations.provider, id)));
  return out;
}
