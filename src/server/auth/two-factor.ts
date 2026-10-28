import 'server-only';
import { and, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import { hmac, seal, unseal, verifyPassword } from '../crypto';
import { ROLE_LABEL, type Role } from '../rbac';
import { ownOrg } from '../scope';
import { ensure } from './guard';
import type { SessionUser } from './session';
import { roleRequiresTwoFactor } from './two-factor-policy';
import { checkCode, newRecoveryCodes, newSecret, normaliseRecovery, otpauthUri } from './totp';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
const recoveryKey = (code: string) => hmac(process.env.SESSION_SECRET ?? '', 'recovery:' + code);

async function load(userId: string) {
  const [u] = await db.select().from(t.users).where(eq(t.users.id, userId)).limit(1);
  if (!u) throw new UserError('Account not found.');
  return u;
}

/** Starts (or restarts) setup: a fresh secret that only counts once the person types a code from their phone. */
export async function beginSetup(userId: string) {
  const u = await load(userId);
  if (u.totpEnabledAt) throw new UserError('Two-step sign-in is already on for this account.');
  await db.update(t.users).set({ totpSecret: seal(newSecret()) }).where(eq(t.users.id, userId));
}

export async function setupDetails(userId: string) {
  const u = await load(userId);
  if (u.totpEnabledAt || !u.totpSecret) return null;
  const secret = unseal(u.totpSecret);
  const svg = await QRCode.toString(otpauthUri(secret, u.email), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
  return { secret: secret.match(/.{1,4}/g)!.join(' '), qrSvg: svg };
}

export async function confirmSetup(userId: string, typed: string, ip: string | null): Promise<string[]> {
  const u = await load(userId);
  if (u.totpEnabledAt) throw new UserError('Two-step sign-in is already on for this account.');
  if (!u.totpSecret) throw new UserError('Start setup again to get a new code.');
  const step = checkCode(unseal(u.totpSecret), typed, null);
  if (step == null) {
    await audit({ orgId: u.orgId, userId, action: 'auth.2fa_setup_failed', entity: 'user', entityId: userId, ip });
    throw new UserError('That code is not right. Open the app, wait for a fresh code and type it in.');
  }
  const codes = newRecoveryCodes();
  await db.update(t.users).set({ totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: codes.map(recoveryKey) }).where(eq(t.users.id, userId));
  await audit({ orgId: u.orgId, userId, action: 'auth.2fa_enabled', entity: 'user', entityId: userId, ip });
  return codes;
}

export type SecondStep = { ok: true; usedRecovery: boolean; recoveryLeft: number } | { ok: false; error: string };

/** The code typed at sign-in: either the six digits from the phone or one of the saved recovery codes. */
export async function verifySecondStep(userId: string, typed: string, ip: string | null): Promise<SecondStep> {
  const u = await load(userId);
  if (u.status !== 'active' || !u.totpEnabledAt || !u.totpSecret) return { ok: false, error: 'Sign in again with your password.' };
  if (u.lockedUntil && u.lockedUntil > new Date()) return { ok: false, error: 'Too many attempts. Try again in a few minutes.' };

  const recovery = normaliseRecovery(typed);
  let ok = false, usedRecovery = false, left = u.recoveryCodes.length;
  if (recovery) {
    const key = recoveryKey(recovery);
    if (u.recoveryCodes.includes(key)) {
      // Removing the code first, by comparing what is stored, so two people typing the same code at once cannot both succeed.
      const remaining = u.recoveryCodes.filter((k) => k !== key);
      const done = await db.update(t.users).set({ recoveryCodes: remaining }).where(and(eq(t.users.id, userId), eq(t.users.recoveryCodes, u.recoveryCodes))).returning({ id: t.users.id });
      if (done.length) { ok = true; usedRecovery = true; left = remaining.length; }
    }
  } else {
    const step = checkCode(unseal(u.totpSecret), typed, u.totpLastStep);
    if (step != null) {
      const done = await db.update(t.users).set({ totpLastStep: step }).where(and(eq(t.users.id, userId), u.totpLastStep == null ? undefined : eq(t.users.totpLastStep, u.totpLastStep))).returning({ id: t.users.id });
      ok = done.length > 0;
    }
  }
  if (!ok) {
    const fails = u.failedLogins + 1;
    const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
    await db.update(t.users).set({ failedLogins: lock ? 0 : fails, lockedUntil: lock }).where(eq(t.users.id, userId));
    await audit({ orgId: u.orgId, userId, action: lock ? 'auth.locked' : 'auth.2fa_failed', entity: 'user', entityId: userId, ip });
    return { ok: false, error: lock ? 'Too many attempts. Try again in a few minutes.' : 'That code is not right. Check the app for a fresh one, or use a recovery code.' };
  }
  await db.update(t.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(t.users.id, userId));
  await audit({ orgId: u.orgId, userId, action: usedRecovery ? 'auth.2fa_recovery_used' : 'auth.2fa_passed', entity: 'user', entityId: userId, ip, detail: usedRecovery ? { left } : undefined });
  return { ok: true, usedRecovery, recoveryLeft: left };
}

async function checkPasswordAndCode(userId: string, password: string, code: string, ip: string | null) {
  const u = await load(userId);
  if (!(await verifyPassword(password, u.passwordHash))) throw new UserError('Your password is not right.');
  const r = await verifySecondStep(userId, code, ip);
  if (!r.ok) throw new UserError(r.error);
  return u;
}

export async function disableTwoFactor(userId: string, password: string, code: string, ip: string | null) {
  const u0 = await load(userId);
  if (!u0.totpEnabledAt) throw new UserError('Two-step sign-in is not on.');
  if (roleRequiresTwoFactor(u0.role as Role)) throw new UserError(`${ROLE_LABEL[u0.role as Role]} accounts must use two-step sign-in, so it cannot be turned off.`);
  const u = await checkPasswordAndCode(userId, password, code, ip);
  await db.update(t.users).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] }).where(eq(t.users.id, userId));
  await audit({ orgId: u.orgId, userId, action: 'auth.2fa_disabled', entity: 'user', entityId: userId, ip });
}

export async function regenerateRecoveryCodes(userId: string, password: string, code: string, ip: string | null): Promise<string[]> {
  const u0 = await load(userId);
  if (!u0.totpEnabledAt) throw new UserError('Turn on two-step sign-in first.');
  const u = await checkPasswordAndCode(userId, password, code, ip);
  const codes = newRecoveryCodes();
  await db.update(t.users).set({ recoveryCodes: codes.map(recoveryKey) }).where(eq(t.users.id, userId));
  await audit({ orgId: u.orgId, userId, action: 'auth.2fa_recovery_regenerated', entity: 'user', entityId: userId, ip });
  return codes;
}

/** For a person who has lost both their phone and their recovery codes. They set it up again the next time they sign in. */
export async function resetTwoFactor(actor: SessionUser, targetId: string) {
  ensure(actor, 'users:manage');
  const [u] = await db.select().from(t.users).where(and(eq(t.users.id, targetId), ownOrg(actor, t.users.orgId)));
  if (!u) throw new UserError('User not found.');
  if (u.id === actor.id) throw new UserError('Use your own account page to change your two-step sign-in.');
  if (!u.totpEnabledAt && !u.totpSecret) throw new UserError('Two-step sign-in is not on for this person.');
  await db.update(t.users).set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [], failedLogins: 0, lockedUntil: null }).where(eq(t.users.id, targetId));
  await audit({ orgId: actor.orgId, userId: actor.id, action: 'auth.2fa_reset', entity: 'user', entityId: targetId, detail: { by: actor.email } });
}

export async function twoFactorStatus(userId: string) {
  const u = await load(userId);
  return { enabled: !!u.totpEnabledAt, since: u.totpEnabledAt, recoveryLeft: u.recoveryCodes.length, required: roleRequiresTwoFactor(u.role as Role), role: u.role as Role };
}
