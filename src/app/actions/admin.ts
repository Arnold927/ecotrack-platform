'use server';
import { actingOrg } from '@/server/env/acting';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction, UserError } from '@/server/action';
import type { SessionUser } from '@/server/auth/session';
import { changePassword } from '@/server/auth/service';
import { changeRole, inviteUser, inviteInput, issueResetLink, revokeInvite, roleInput, setUserStatus, statusInput } from '@/server/admin/users';
import { saveSettings, settingsInput, savePayeBands, bandsInput } from '@/server/admin/settings';
import { verifyChain } from '@/server/admin/audit';
import { importInput, runImport } from '@/server/admin/import';
import { testIntegration, PROVIDER_IDS } from '@/server/integrations/config';
import { generateReport, reportInput } from '@/server/reports';
import { issueCertificate, issueInput, setRules } from '@/server/ratings';

const me = (u: SessionUser | null) => u!;

export const inviteUserAction = formAction({ perm: 'users:manage', schema: inviteInput, async run(i, u) { const r = await inviteUser(me(u), i); revalidatePath('/admin/users'); return { message: 'Invitation created.', data: { url: r.url, emailStatus: r.email.status, emailError: r.email.error, emailTo: i.email.trim().toLowerCase() } }; } });
export const revokeInviteAction = formAction({ perm: 'users:manage', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await revokeInvite(me(u), i.id); revalidatePath('/admin/users'); return { message: 'Invitation withdrawn.' }; } });
export const changeRoleAction = formAction({ perm: 'users:manage', schema: roleInput, async run(i, u) { await changeRole(me(u), i); revalidatePath('/admin/users'); return { message: 'Role changed.' }; } });
export const setUserStatusAction = formAction({ perm: 'users:manage', schema: statusInput, async run(i, u) { await setUserStatus(me(u), i); revalidatePath('/admin/users'); return { message: i.status === 'active' ? 'Account re-activated.' : 'Account suspended. They can no longer sign in.' }; } });
export const resetLinkAction = formAction({ perm: 'users:manage', schema: z.object({ id: z.string().uuid() }), async run(i, u) { const r = await issueResetLink(me(u), i.id); return { message: 'Reset link created.', data: { url: r.url, emailStatus: r.email.status, emailError: r.email.error } }; } });

export const saveSettingsAction = formAction({ perm: 'settings:manage', schema: settingsInput, async run(i, u) { await saveSettings(me(u), i); revalidatePath('/admin/settings'); revalidatePath('/hr/payroll'); return { message: 'Settings saved.' }; } });
const bandsPayload = z.object({ payload: z.string().min(2) });
export const savePayeBandsAction = formAction({ perm: 'settings:manage', schema: bandsPayload, async run(i, u) {
  let parsed: unknown; try { parsed = JSON.parse(i.payload); } catch { throw new UserError('The form data could not be read. Reload the page and try again.'); }
  const b = bandsInput.parse(parsed); await savePayeBands(me(u), b); revalidatePath('/admin/settings'); revalidatePath('/hr/payroll');
  return { message: b.reset ? 'Back to the built-in tax bands.' : 'Tax bands saved. They apply to payroll runs prepared from now on.' };
} });
export const verifyChainAction = formAction({ perm: 'audit:read', schema: z.object({}), async run(_i, u) {
  const r = await verifyChain(me(u));
  if (!r.ok) throw new UserError(`The audit trail does not verify. Entry ${r.brokenAtSeq}: ${r.reason}.`);
  return { message: `Audit trail intact. ${r.checked.toLocaleString('en-KE')} entries checked end to end.` };
} });
export const importAction = formAction({ perm: 'import:run', schema: importInput, async run(i, u) {
  const r = await runImport(me(u), i); revalidatePath('/admin/import'); revalidatePath('/clients'); revalidatePath('/inventory');
  return { message: r.failed ? `Imported ${r.ok} of ${r.total} rows. ${r.failed} need fixing, see the list.` : `Imported all ${r.ok} rows.`, data: { ...r } };
} });
export const testIntegrationAction = formAction({ perm: 'integrations:manage', schema: z.object({ provider: z.enum(PROVIDER_IDS) }), async run(i, u) {
  const r = await testIntegration(me(u), i.provider); revalidatePath('/admin/integrations');
  if (!r.ok) throw new UserError(r.message);
  return { message: r.message };
} });

export const changePasswordAction = formAction({ schema: z.object({ current: z.string().min(1, 'Enter your current password.'), next: z.string().min(1, 'Choose a new password.'), confirm: z.string().min(1, 'Repeat the new password.') }), async run(i, u) {
  if (i.next !== i.confirm) throw new UserError('The two new passwords do not match.');
  try { await changePassword(me(u).id, i.current, i.next); } catch (e) { throw new UserError(e instanceof Error ? e.message : 'Could not change the password.'); }
  return { message: 'Password changed.' };
} });

export const generateReportAction = formAction({ perm: 'reports:generate', schema: reportInput, async run(i, u) { const a = await actingOrg(me(u)); const r = await generateReport(me(u), i, a?.orgId); revalidatePath('/reports'); return { message: 'Report generated and fingerprinted.', data: { id: r.id } }; } });

export const issueRatingCertificateAction = formAction({ perm: 'ratings:issue', schema: z.object({ kind: z.enum(['eco', 'esg']), days: z.coerce.number() }), async run(i, u) { const r = await issueCertificate(me(u), issueInput.parse(i)); revalidatePath('/rating'); revalidatePath('/reports'); return { message: 'Certificate issued. It now has a public check link.', data: { id: r.id } }; } });

/** The weights form sends flat names such as eco.recovery and E.limits; they are gathered back into groups here. */
export const setRatingRulesAction = formAction({ perm: 'regulator:config', schema: z.record(z.string(), z.string().optional()), async run(f, u) {
  const group = (p: string) => Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith(`${p}.`)).map(([k, v]) => [k.slice(p.length + 1), v]));
  const r = await setRules(me(u), { eco: group('eco'), E: group('E'), S: group('S'), G: group('G'), pillars: group('pillars'), note: f.note ?? '' });
  revalidatePath('/rating');
  return { message: `Saved as method v${r.version}. New scores use it from now on; certificates already issued keep the version they were issued under.` };
} });
