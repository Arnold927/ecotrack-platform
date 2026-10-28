'use server';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { z } from 'zod';
import { formAction, UserError } from '@/server/action';
import { revalidatePath } from 'next/cache';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { authenticate, acceptInvite, startPasswordReset, completePasswordReset } from '@/server/auth/service';
import { createSession, destroySession, clientIp, getUser, getPending } from '@/server/auth/session';
import { beginSetup, confirmSetup, verifySecondStep, disableTwoFactor, regenerateRecoveryCodes, resetTwoFactor, setupDetails } from '@/server/auth/two-factor';
import { roleRequiresTwoFactor } from '@/server/auth/two-factor-policy';
import type { Role } from '@/server/rbac';
import { audit } from '@/server/audit';
import { homeFor } from '@/lib/nav';
import { sendEmail } from '@/server/integrations/email';
import { resetEmail } from '@/server/integrations/email-templates';
import { publicOrigin } from '@/server/app-url';

const safeNext = (n?: string) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);

/**
 * After the password is accepted (at sign-in, or when an invitation is taken up): a full session, unless this person has two-step sign-in
 * on (they enter a code next) or their role must have it and they have not set it up yet (they set it up next). Until then no page opens.
 */
async function continueSignIn(userId: string, next?: string): Promise<never> {
  const [u] = await db.select({ role: t.users.role, on: t.users.totpEnabledAt }).from(t.users).where(eq(t.users.id, userId));
  const q = safeNext(next) ? `?next=${encodeURIComponent(safeNext(next)!)}` : '';
  if (u.on) { await createSession(userId, 'code'); redirect(`/login/code${q}`); }
  if (roleRequiresTwoFactor(u.role as Role)) {
    if (!(await setupDetails(userId))) await beginSetup(userId);
    await createSession(userId, 'enrol'); redirect(`/login/setup${q}`);
  }
  await createSession(userId);
  redirect(safeNext(next) ?? homeFor(u.role as Role));
}

export const loginAction = formAction({
  public: true,
  schema: z.object({ email: z.string().email('Enter a valid email address.'), password: z.string().min(1, 'Enter your password.'), next: z.string().optional() }),
  async run(input) {
    const r = await authenticate(input.email, input.password, await clientIp());
    if (!r.ok) throw new UserError(r.error);
    await continueSignIn(r.userId, input.next);
  },
});

export const verifyCodeAction = formAction({
  public: true,
  schema: z.object({ code: z.string().min(1, 'Enter the code from your authenticator app.'), next: z.string().optional() }),
  async run(i) {
    const p = await getPending();
    if (!p || p.stage !== 'code') throw new UserError('Your sign-in timed out. Go back and sign in again.');
    const r = await verifySecondStep(p.id, i.code, await clientIp());
    if (!r.ok) throw new UserError(r.error);
    await createSession(p.id);
    if (r.usedRecovery) redirect('/account?recovery=used');
    redirect(safeNext(i.next) ?? homeFor(p.role));
  },
});

/** Begins setup from the account page. (Required roles are started at sign-in.) */
export const startSetupAction = formAction({
  schema: z.object({}),
  async run(_i, u) { await beginSetup(u!.id); revalidatePath('/account'); },
});

/**
 * Confirms the first code from the phone. Works for a signed-in person and for one who is signing in and must set it up first.
 * It does not touch the session: changing the cookie would make Next redraw the page before the person has seen their recovery codes.
 */
export const confirmSetupAction = formAction({
  public: true,
  schema: z.object({ code: z.string().min(1, 'Enter the 6-digit code from the app.') }),
  async run(i) {
    const me = await getUser(); const pending = me ? null : await getPending();
    const id = me?.id ?? (pending?.stage === 'enrol' ? pending.id : null);
    if (!id) throw new UserError('Your sign-in timed out. Go back and sign in again.');
    const codes = await confirmSetup(id, i.code, await clientIp());
    return { message: 'Two-step sign-in is on.', data: { codes } };
  },
});

/** The last step of required setup: once a real code has been accepted, this sign-in becomes a full session. */
export const finishSetupAction = formAction({
  public: true,
  schema: z.object({ next: z.string().optional() }),
  async run(i) {
    const p = await getPending();
    if (!p || p.stage !== 'enrol') throw new UserError('Your sign-in timed out. Go back and sign in again.');
    const [u] = await db.select({ on: t.users.totpEnabledAt }).from(t.users).where(eq(t.users.id, p.id));
    if (!u?.on) throw new UserError('Enter a code from your app first, to finish setting up.');
    await createSession(p.id);
    redirect(safeNext(i.next) ?? homeFor(p.role));
  },
});

export const disableTwoFactorAction = formAction({
  schema: z.object({ password: z.string().min(1, 'Enter your password.'), code: z.string().min(1, 'Enter a code from your app.') }),
  async run(i, u) { await disableTwoFactor(u!.id, i.password, i.code, await clientIp()); revalidatePath('/account'); return { message: 'Two-step sign-in is off.' }; },
});

export const regenerateCodesAction = formAction({
  schema: z.object({ password: z.string().min(1, 'Enter your password.'), code: z.string().min(1, 'Enter a code from your app.') }),
  async run(i, u) { const codes = await regenerateRecoveryCodes(u!.id, i.password, i.code, await clientIp()); return { message: 'New recovery codes created. The old ones no longer work.', data: { codes } }; },
});

export const resetTwoFactorAction = formAction({
  perm: 'users:manage',
  schema: z.object({ id: z.string().uuid() }),
  async run(i, u) { await resetTwoFactor(u!, i.id); revalidatePath('/admin/users'); return { message: 'Two-step sign-in reset. They set it up again the next time they sign in.' }; },
});

export async function logoutAction() {
  const u = await getUser();
  if (u) await audit({ orgId: u.orgId, userId: u.id, action: 'auth.logout', entity: 'user', entityId: u.id });
  await destroySession();
  redirect('/login');
}

export const acceptInviteAction = formAction({
  public: true,
  schema: z.object({ token: z.string().min(10), name: z.string().min(2, 'Enter your full name.'), password: z.string() }),
  async run(i) {
    let userId: string;
    try {
      userId = await acceptInvite(i.token, i.name, i.password, await clientIp());
    } catch (e) { throw new UserError(e instanceof Error ? e.message : 'Could not accept the invitation.'); }
    await continueSignIn(userId, '/');
  },
});

export const requestResetAction = formAction({
  public: true,
  schema: z.object({ email: z.string().email('Enter a valid email address.') }),
  async run(i) {
    const r = await startPasswordReset(i.email);
    if (r) {
      // Sent after the response, so how long this takes never reveals whether the address has an account.
      const url = `${await publicOrigin()}/reset/${r.token}`;
      const mail = resetEmail({ url });
      after(async () => { await sendEmail({ orgId: r.user.orgId, to: r.user.email, ...mail }).catch((e) => console.error('[reset email]', e)); });
    }
    return { message: 'If that email has an account, a reset link is on its way.' };
  },
});

export const completeResetAction = formAction({
  public: true,
  schema: z.object({ token: z.string().min(10), password: z.string() }),
  async run(i) {
    try { await completePasswordReset(i.token, i.password); } catch (e) { throw new UserError(e instanceof Error ? e.message : 'Could not reset the password.'); }
    redirect('/login?reset=1');
  },
});
