import 'server-only';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { DEFAULT_RATES, bandsProblem, type Band } from '@/domain/payroll';

const optText = (n: number) => z.string().max(n).optional();
const num = (min: number, max: number, msg: string) => z.preprocess(blankToUndef, z.coerce.number().min(min, msg).max(max, msg).optional());
function blankToUndef(v: unknown) { return v === '' || v == null ? undefined : v; }

export const settingsInput = z.object({
  name: z.string().min(2, 'Enter the organisation name.').max(120),
  address: optText(160), county: optText(60), phone: optText(30), email: z.preprocess(blankToUndef, z.string().email('Enter a valid email address.').optional()),
  kraPin: optText(20), licenseNo: optText(60),
  vatPct: num(0, 30, 'VAT must be between 0 and 30%.'),
  billApprovalThreshold: num(0, 1e9, 'Enter an amount in KES.'),
  autoBilling: z.enum(['on', 'off']).optional(), autoReminders: z.enum(['on', 'off']).optional(),
  nssfRatePct: num(0, 20, 'Enter a rate between 0 and 20%.'), nssfUpperLimit: num(0, 1e7, 'Enter an amount in KES.'),
  shifRatePct: num(0, 20, 'Enter a rate between 0 and 20%.'), shifMinimum: num(0, 1e6, 'Enter an amount in KES.'), housingRatePct: num(0, 20, 'Enter a rate between 0 and 20%.'), personalRelief: num(0, 1e6, 'Enter an amount in KES.'),
});

export async function saveSettings(user: SessionUser, raw: z.input<typeof settingsInput>) {
  ensure(user, 'settings:manage');
  const i = settingsInput.parse(raw);
  if (!user.orgId) throw new UserError('Settings belong to an organisation account.');
  const [o] = await db.select().from(t.organizations).where(eq(t.organizations.id, user.orgId));
  const s: Record<string, unknown> = { ...(o.settings ?? {}) };
  const setOrDrop = (k: string, v: unknown) => { if (v === undefined) delete s[k]; else s[k] = v; };
  setOrDrop('vatPct', i.vatPct); setOrDrop('billApprovalThreshold', i.billApprovalThreshold);
  // Both are on unless switched off, so only "off" is stored.
  setOrDrop('autoBilling', i.autoBilling === 'off' ? false : undefined); setOrDrop('autoReminders', i.autoReminders === 'off' ? false : undefined);
  const rates: Record<string, unknown> = {};
  // The tax bands have their own form, so saving these fields must not wipe them.
  const kept = (s.payrollRates as { paye?: Band[] } | undefined)?.paye;
  if (kept) rates.paye = kept;
  if (i.nssfRatePct !== undefined) rates.nssfRate = i.nssfRatePct / 100;
  if (i.nssfUpperLimit !== undefined) rates.nssfUpperLimit = i.nssfUpperLimit;
  if (i.shifRatePct !== undefined) rates.shifRate = i.shifRatePct / 100;
  if (i.shifMinimum !== undefined) rates.shifMinimum = i.shifMinimum;
  if (i.housingRatePct !== undefined) rates.housingRate = i.housingRatePct / 100;
  if (i.personalRelief !== undefined) rates.personalRelief = i.personalRelief;
  setOrDrop('payrollRates', Object.keys(rates).length ? rates : undefined);
  await db.update(t.organizations).set({ name: i.name, address: i.address ?? null, county: i.county ?? null, phone: i.phone ?? null, email: i.email ?? null, kraPin: i.kraPin ?? null, licenseNo: i.licenseNo ?? null, settings: s }).where(eq(t.organizations.id, user.orgId));
  await audit({ orgId: user.orgId, userId: user.id, action: 'settings.saved', entity: 'organization', entityId: user.orgId, detail: { vatPct: i.vatPct ?? null, billApprovalThreshold: i.billApprovalThreshold ?? null, autoBilling: i.autoBilling !== 'off', autoReminders: i.autoReminders !== 'off', payrollOverrides: Object.keys(rates) } });
}

export async function loadSettings(user: SessionUser) {
  ensure(user, 'settings:manage');
  if (!user.orgId) return null;
  const [o] = await db.select().from(t.organizations).where(eq(t.organizations.id, user.orgId));
  const s = (o.settings ?? {}) as { vatPct?: number; billApprovalThreshold?: number; autoBilling?: boolean; autoReminders?: boolean; payrollRates?: Partial<typeof DEFAULT_RATES> };
  return { org: o, vatPct: s.vatPct, billApprovalThreshold: s.billApprovalThreshold, autoBilling: s.autoBilling !== false, autoReminders: s.autoReminders !== false, rates: s.payrollRates ?? {}, defaults: DEFAULT_RATES };
}


export const bandsInput = z.object({
  reset: z.coerce.boolean().optional(),
  bands: z.array(z.object({ upTo: z.number().positive('Enter a limit above zero.').nullable(), ratePct: z.number({ invalid_type_error: 'Enter a rate.' }).min(0, 'The rate must be between 0% and 100%.').max(100, 'The rate must be between 0% and 100%.') })).max(12, 'Twelve bands is the most.'),
});

/** Replace this organisation's PAYE bands, or go back to the built-in ones. Takes effect on the next payroll run; saved runs keep their figures. */
export async function savePayeBands(user: SessionUser, raw: z.input<typeof bandsInput>) {
  ensure(user, 'settings:manage');
  if (!user.orgId) throw new UserError('Settings belong to an organisation account.');
  const i = bandsInput.parse(raw);
  const bands: Band[] = i.bands.map((b) => ({ upTo: b.upTo, rate: Math.round(b.ratePct * 100) / 10000 }));
  if (!i.reset) { const bad = bandsProblem(bands); if (bad) throw new UserError(bad); }
  const [o] = await db.select().from(t.organizations).where(eq(t.organizations.id, user.orgId));
  const s: Record<string, unknown> = { ...(o.settings ?? {}) };
  const rates: Record<string, unknown> = { ...((s.payrollRates as Record<string, unknown> | undefined) ?? {}) };
  const before = (rates.paye as Band[] | undefined) ?? null;
  if (i.reset) delete rates.paye; else rates.paye = bands;
  if (Object.keys(rates).length) s.payrollRates = rates; else delete s.payrollRates;
  await db.update(t.organizations).set({ settings: s }).where(eq(t.organizations.id, user.orgId));
  await audit({ orgId: user.orgId, userId: user.id, action: i.reset ? 'settings.paye_reset' : 'settings.paye_saved', entity: 'organization', entityId: user.orgId, detail: { from: before, to: i.reset ? null : bands } });
}
