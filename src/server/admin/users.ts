import 'server-only';
import { and, desc, eq, isNull, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { ASSIGNABLE_ROLES, ROLES, ROLE_LABEL, type Role } from '../rbac';
import { createInvite } from '../auth/service';
import { randomToken, sha256 } from '../crypto';
import { publicOrigin } from '../app-url';
import { sendEmail, type EmailResult } from '../integrations/email';
import { inviteEmail, resetEmail } from '../integrations/email-templates';

export const inviteInput = z.object({ email: z.string().email('Enter a valid email address.'), role: z.enum(ROLES) });
export const roleInput = z.object({ id: z.string().uuid(), role: z.enum(ROLES) });
export const statusInput = z.object({ id: z.string().uuid(), status: z.enum(['active', 'suspended']) });

async function target(user: SessionUser, id: string) {
  const [u] = await db.select().from(t.users).where(and(eq(t.users.id, id), ownOrg(user, t.users.orgId)));
  if (!u) throw new UserError('User not found.');
  return u;
}
async function adminCount(orgId: string, except?: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t.users).where(and(eq(t.users.orgId, orgId), eq(t.users.role, 'administrator'), eq(t.users.status, 'active'), except ? sql`${t.users.id} <> ${except}` : undefined));
  return r.n;
}

/**
 * Creates the invitation, emails the link to the invitee and returns the same link so the administrator can share it
 * another way if the email does not arrive. `email.status` says whether the mail server accepted the message.
 */
export async function inviteUser(user: SessionUser, raw: z.input<typeof inviteInput>): Promise<{ token: string; url: string; email: EmailResult }> {
  ensure(user, 'users:manage');
  const i = inviteInput.parse(raw);
  if (!user.orgId || !user.orgType) throw new UserError('Invite people from an organisation account.');
  let token: string;
  try { token = await createInvite({ orgId: user.orgId, orgType: user.orgType, email: i.email, role: i.role, invitedBy: user.id }); }
  catch (e) { throw new UserError(e instanceof Error ? e.message : 'Could not create the invitation.'); }
  const [org] = await db.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, user.orgId));
  const url = `${await publicOrigin()}/invite/${token}`;
  const mail = inviteEmail({ orgName: org?.name ?? 'your organisation', role: i.role, invitedBy: user.name, url });
  const email = await sendEmail({ orgId: user.orgId, to: i.email.trim().toLowerCase(), ...mail });
  await audit({ orgId: user.orgId, userId: user.id, action: 'invite.emailed', entity: 'invite', detail: { email: i.email, status: email.status } });
  return { token, url, email };
}

export async function revokeInvite(user: SessionUser, id: string) {
  ensure(user, 'users:manage');
  const r = await db.delete(t.invites).where(and(eq(t.invites.id, id), ownOrg(user, t.invites.orgId), isNull(t.invites.acceptedAt))).returning({ id: t.invites.id });
  if (!r.length) throw new UserError('Invitation not found.');
  await audit({ orgId: user.orgId, userId: user.id, action: 'invite.revoked', entity: 'invite', entityId: id });
}

export async function changeRole(user: SessionUser, raw: z.input<typeof roleInput>) {
  ensure(user, 'users:manage');
  const i = roleInput.parse(raw);
  const u = await target(user, i.id);
  if (u.id === user.id) throw new UserError('You cannot change your own role.');
  if (!user.orgType || !ASSIGNABLE_ROLES[user.orgType].includes(i.role)) throw new UserError('That role cannot be given in this organisation.');
  if (u.role === 'client_user') throw new UserError('Client portal accounts keep their role.');
  if (u.role === 'administrator' && i.role !== 'administrator' && u.orgId && (await adminCount(u.orgId, u.id)) === 0) throw new UserError('Every organisation needs at least one administrator.');
  await db.update(t.users).set({ role: i.role }).where(eq(t.users.id, u.id));
  await audit({ orgId: u.orgId, userId: user.id, action: 'user.role_changed', entity: 'user', entityId: u.id, detail: { from: u.role, to: i.role } });
}

export async function setUserStatus(user: SessionUser, raw: z.input<typeof statusInput>) {
  ensure(user, 'users:manage');
  const i = statusInput.parse(raw);
  const u = await target(user, i.id);
  if (u.id === user.id) throw new UserError('You cannot suspend your own account.');
  if (i.status === 'suspended' && u.role === 'administrator' && u.orgId && (await adminCount(u.orgId, u.id)) === 0) throw new UserError('Every organisation needs at least one active administrator.');
  await db.update(t.users).set({ status: i.status }).where(eq(t.users.id, u.id));
  await audit({ orgId: u.orgId, userId: user.id, action: `user.${i.status}`, entity: 'user', entityId: u.id });
}

/** One-hour reset link for someone who is locked out. Emailed to them and shown once to the administrator. */
export async function issueResetLink(user: SessionUser, id: string): Promise<{ token: string; url: string; email: EmailResult }> {
  ensure(user, 'users:manage');
  const u = await target(user, id);
  const token = randomToken();
  await db.insert(t.passwordResets).values({ userId: u.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 60 * 60_000) });
  await audit({ orgId: u.orgId, userId: user.id, action: 'auth.reset_issued', entity: 'user', entityId: u.id });
  const url = `${await publicOrigin()}/reset/${token}`;
  const email = await sendEmail({ orgId: u.orgId, to: u.email, ...resetEmail({ url, byAdmin: true }) });
  return { token, url, email };
}

export async function usersOverview(user: SessionUser) {
  ensure(user, 'users:manage');
  const rows = await db.select({ u: t.users, org: t.organizations.name }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(ownOrg(user, t.users.orgId)).orderBy(t.users.name);
  const invites = await db.select().from(t.invites).where(and(ownOrg(user, t.invites.orgId), isNull(t.invites.acceptedAt), gt(t.invites.expiresAt, new Date()))).orderBy(desc(t.invites.createdAt));
  return {
    users: rows.map(({ u, org }) => ({ id: u.id, name: u.name, email: u.email, role: u.role as Role, roleLabel: ROLE_LABEL[u.role as Role], status: u.status, org: org ?? 'Platform', lastLoginAt: u.lastLoginAt, self: u.id === user.id, twoStep: !!u.totpEnabledAt, locked: !!u.lockedUntil && u.lockedUntil > new Date() })),
    invites: invites.map((i) => ({ id: i.id, email: i.email, role: ROLE_LABEL[i.role as Role], expiresAt: i.expiresAt })),
    assignable: user.orgType ? ASSIGNABLE_ROLES[user.orgType].filter((r) => r !== 'client_user') : [],
  };
}
