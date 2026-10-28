import 'server-only';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { db, t } from '@/db';
import { audit } from '../audit';
import { hashPassword, verifyPassword, sha256, randomToken } from '../crypto';
import { ASSIGNABLE_ROLES, type OrgType, type Role } from '../rbac';

const MAX_FAILS = 5;
const LOCK_MINUTES = 15;
// A real hash so unknown emails cost the same time as wrong passwords.
let dummyHash: Promise<string> | undefined;

export type LoginResult = { ok: true; userId: string } | { ok: false; error: string };

export async function authenticate(emailRaw: string, password: string, ip: string | null): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase();
  const [u] = await db.select().from(t.users).where(eq(t.users.email, email)).limit(1);
  if (!u) {
    dummyHash ??= hashPassword('not-a-real-password');
    await verifyPassword(password, await dummyHash);
    return { ok: false, error: 'Email or password is incorrect.' };
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    return { ok: false, error: 'Too many attempts. Try again in a few minutes or reset your password.' };
  }
  if (u.status !== 'active') return { ok: false, error: 'This account is suspended. Contact your administrator.' };
  const good = await verifyPassword(password, u.passwordHash);
  if (!good) {
    const fails = u.failedLogins + 1;
    const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
    await db.update(t.users).set({ failedLogins: lock ? 0 : fails, lockedUntil: lock }).where(eq(t.users.id, u.id));
    await audit({ orgId: u.orgId, userId: u.id, action: lock ? 'auth.locked' : 'auth.failed', entity: 'user', entityId: u.id, ip });
    return { ok: false, error: 'Email or password is incorrect.' };
  }
  await db.update(t.users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(t.users.id, u.id));
  await audit({ orgId: u.orgId, userId: u.id, action: 'auth.login', entity: 'user', entityId: u.id, ip });
  return { ok: true, userId: u.id };
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Include both letters and numbers.';
  return null;
}

export async function createInvite(opts: { orgId: string; orgType: OrgType; email: string; role: Role; invitedBy: string }) {
  if (!ASSIGNABLE_ROLES[opts.orgType].includes(opts.role)) throw new Error('That role cannot be assigned in this organisation.');
  const email = opts.email.trim().toLowerCase();
  const [exists] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, email)).limit(1);
  if (exists) throw new Error('A user with this email already exists.');
  const token = randomToken();
  await db.insert(t.invites).values({
    orgId: opts.orgId, email, role: opts.role, tokenHash: sha256(token), invitedBy: opts.invitedBy,
    expiresAt: new Date(Date.now() + 7 * 864e5),
  });
  await audit({ orgId: opts.orgId, userId: opts.invitedBy, action: 'user.invited', entity: 'invite', detail: { email, role: opts.role } });
  return token;
}

export async function findInvite(token: string) {
  const [inv] = await db.select({ i: t.invites, orgName: t.organizations.name }).from(t.invites)
    .innerJoin(t.organizations, eq(t.organizations.id, t.invites.orgId))
    .where(and(eq(t.invites.tokenHash, sha256(token)), isNull(t.invites.acceptedAt), gt(t.invites.expiresAt, new Date()))).limit(1);
  return inv ?? null;
}

export async function acceptInvite(token: string, name: string, password: string, ip: string | null) {
  const inv = await findInvite(token);
  if (!inv) throw new Error('This invitation has expired or was already used.');
  const bad = validatePassword(password); if (bad) throw new Error(bad);
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [u] = await tx.insert(t.users).values({ orgId: inv.i.orgId, name, email: inv.i.email, passwordHash, role: inv.i.role }).returning();
    await tx.update(t.invites).set({ acceptedAt: new Date() }).where(eq(t.invites.id, inv.i.id));
    await audit({ orgId: u.orgId, userId: u.id, action: 'user.joined', entity: 'user', entityId: u.id, ip }, tx);
    return u.id;
  });
}

export async function startPasswordReset(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const [u] = await db.select().from(t.users).where(eq(t.users.email, email)).limit(1);
  if (!u || u.status !== 'active') return null; // never reveal whether the email exists
  const token = randomToken();
  await db.insert(t.passwordResets).values({ userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60 * 60_000) });
  await audit({ orgId: u.orgId, userId: u.id, action: 'auth.reset_requested', entity: 'user', entityId: u.id });
  return { token, user: u };
}

/** True while a reset link can still be used, so the page can say so before someone types a new password. */
export async function resetLinkIsValid(token: string) {
  const [r] = await db.select({ id: t.passwordResets.id }).from(t.passwordResets)
    .where(and(eq(t.passwordResets.tokenHash, sha256(token)), isNull(t.passwordResets.usedAt), gt(t.passwordResets.expiresAt, new Date()))).limit(1);
  return !!r;
}

export async function completePasswordReset(token: string, password: string) {
  const bad = validatePassword(password); if (bad) throw new Error(bad);
  const [r] = await db.select().from(t.passwordResets)
    .where(and(eq(t.passwordResets.tokenHash, sha256(token)), isNull(t.passwordResets.usedAt), gt(t.passwordResets.expiresAt, new Date()))).limit(1);
  if (!r) throw new Error('This reset link has expired or was already used.');
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(t.users).set({ passwordHash, failedLogins: 0, lockedUntil: null }).where(eq(t.users.id, r.userId));
    await tx.update(t.passwordResets).set({ usedAt: new Date() }).where(eq(t.passwordResets.id, r.id));
    await audit({ userId: r.userId, action: 'auth.password_reset', entity: 'user', entityId: r.userId }, tx);
  });
}

export async function changePassword(userId: string, current: string, next: string) {
  const [u] = await db.select().from(t.users).where(eq(t.users.id, userId));
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new Error('Your current password is not right.');
  const bad = validatePassword(next); if (bad) throw new Error(bad);
  if (current === next) throw new Error('Choose a password you have not used just now.');
  await db.update(t.users).set({ passwordHash: await hashPassword(next) }).where(eq(t.users.id, userId));
  await audit({ orgId: u.orgId, userId, action: 'auth.password_changed', entity: 'user', entityId: userId });
}
