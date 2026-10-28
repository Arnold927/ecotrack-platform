import 'server-only';
import { and, eq, or, type SQL, type AnyColumn } from 'drizzle-orm';
import type { SessionUser } from './auth/session';
import { GLOBAL_READ_ROLES, type Role } from './rbac';

// Defined here rather than imported from the session module so seeds and tests can use scoping without loading Next.
const isGlobalReader = (u: Pick<SessionUser, 'role'>) => GLOBAL_READ_ROLES.includes(u.role);

/** Roles that see the whole chain of custody (verified waste records) across operators. */
const CHAIN_WIDE: Role[] = ['nema_officer', 'platform_admin', 'municipality', 'funder'];

/** Strict tenancy: the user's own organisation only. Platform admins and NEMA read across tenants. */
export function ownOrg(u: SessionUser, col: AnyColumn): SQL | undefined {
  if (isGlobalReader(u)) return undefined;
  if (!u.orgId) return eq(col, '00000000-0000-0000-0000-000000000000');
  return eq(col, u.orgId);
}

/** Chain-of-custody visibility: regulators, municipalities and funders see all verified movements; everyone else sees what their own organisation touched. */
export function chainScope(u: SessionUser, ...cols: AnyColumn[]): SQL | undefined {
  if (CHAIN_WIDE.includes(u.role)) return undefined;
  if (!u.orgId) return eq(cols[0], '00000000-0000-0000-0000-000000000000');
  const parts = cols.map((c) => eq(c, u.orgId!));
  return parts.length === 1 ? parts[0] : or(...parts);
}

export const all = (...c: (SQL | undefined)[]) => and(...c.filter(Boolean) as SQL[]);

export function sameOrg(u: SessionUser, orgId: string | null | undefined): boolean {
  return isGlobalReader(u) || (!!u.orgId && u.orgId === orgId);
}
