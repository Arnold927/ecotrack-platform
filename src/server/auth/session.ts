import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SignJWT, jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import { roleRequiresTwoFactor } from './two-factor-policy';
import { can, GLOBAL_READ_ROLES, type Permission, type Role, type OrgType } from '../rbac';

export const SESSION_COOKIE = 'et_session';
const SESSION_HOURS = 12;
const PENDING_MINUTES = 10;

/** 'ok' is a full session. 'code' and 'enrol' mean the password was right but the second step is still to do: no page or API opens for them. */
export type Stage = 'ok' | 'code' | 'enrol';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set to at least 32 characters');
  return new TextEncoder().encode(s);
}

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  orgId: string | null;
  orgName: string | null;
  orgType: OrgType | null;
  points: number;
};

export async function createSession(userId: string, stage: Stage = 'ok') {
  const maxAge = stage === 'ok' ? SESSION_HOURS * 3600 : PENDING_MINUTES * 60;
  const token = await new SignJWT({ tf: stage }).setProtectedHeader({ alg: 'HS256' }).setSubject(userId)
    .setIssuedAt().setExpirationTime(`${maxAge}s`).sign(secret());
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge,
    secure: process.env.NODE_ENV === 'production' && !(process.env.APP_URL ?? '').startsWith('http://'),
  });
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
}

async function readCookie(): Promise<{ sub: string; stage: Stage } | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (!payload.sub) return null;
    // A cookie without a stage predates two-step sign-in, when nobody could have it switched on, so it is a full session.
    const stage = payload.tf === 'code' || payload.tf === 'enrol' ? payload.tf : 'ok';
    return { sub: payload.sub, stage };
  } catch { return null; }
}

/** Someone who has given the right password and still has to enter a code or set up two-step sign-in. */
export const getPending = cache(async (): Promise<{ id: string; email: string; role: Role; stage: 'code' | 'enrol' } | null> => {
  const c = await readCookie();
  if (!c || c.stage === 'ok') return null;
  const [u] = await db.select({ id: t.users.id, email: t.users.email, role: t.users.role, status: t.users.status }).from(t.users).where(eq(t.users.id, c.sub)).limit(1);
  if (!u || u.status !== 'active') return null;
  return { id: u.id, email: u.email, role: u.role as Role, stage: c.stage };
});

/** Resolve the signed-in user from the cookie, re-checking the database on every request so suspensions apply at once. */
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const c = await readCookie();
  if (!c) return null;
  const sub = c.sub;
  const [row] = await db
    .select({ u: t.users, orgName: t.organizations.name, orgType: t.organizations.type })
    .from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId))
    .where(eq(t.users.id, sub)).limit(1);
  if (!row || row.u.status !== 'active') return null;
  // Two-step sign-in: with it switched on, only a session that passed the code counts. If this role must have it and the person has not
  // set it up (or an administrator reset it), they sign in again and are taken through setup first, so nothing opens in between.
  const enabled = !!row.u.totpEnabledAt;
  if (c.stage !== 'ok') return null;
  if (!enabled && roleRequiresTwoFactor(row.u.role as Role)) return null;
  return {
    id: row.u.id, name: row.u.name, email: row.u.email, role: row.u.role as Role,
    orgId: row.u.orgId, orgName: row.orgName ?? null, orgType: (row.orgType as OrgType | null) ?? null, points: row.u.points,
  };
});

export async function requireUser(): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect('/login');
  return u;
}

/** Throws a redirect to /forbidden when the signed-in user lacks the permission. */
export async function requireCan(perm: Permission): Promise<SessionUser> {
  const u = await requireUser();
  if (!can(u.role, perm)) redirect('/forbidden');
  return u;
}

/** For server actions: returns the user or throws an Error the action wrapper turns into a toast. */
export async function assertCan(perm: Permission): Promise<SessionUser> {
  const u = await getUser();
  if (!u) throw new AuthError('Your session has ended. Sign in again.', 401);
  if (!can(u.role, perm)) throw new AuthError('You do not have permission to do this.', 403);
  return u;
}

export class AuthError extends Error {
  constructor(message: string, public status: 401 | 403 | 404 = 403) { super(message); }
}

export function isGlobalReader(u: Pick<SessionUser, 'role'>) {
  return GLOBAL_READ_ROLES.includes(u.role);
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip') ?? null;
}
