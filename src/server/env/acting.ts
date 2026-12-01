import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SessionUser } from '../auth/session';
import { assertOrgAccess, isPartner } from './access';

export const ACTING_COOKIE = 'et_acting';

export type Acting = { orgId: string; name: string; forOther: boolean };

/**
 * The organisation whose environmental records a page shows. For most people it is their own organisation. A consultant or
 * platform admin chooses one from the Clients page, which stores the choice in a cookie; it is checked against the links on every request.
 */
export const actingOrg = cache(async (user: SessionUser): Promise<Acting | null> => {
  if (!isPartner(user.role) && user.role !== 'platform_admin') {
    return user.orgId ? { orgId: user.orgId, name: user.orgName ?? '', forOther: false } : null;
  }
  const chosen = (await cookies()).get(ACTING_COOKIE)?.value;
  if (!chosen || !/^[0-9a-f-]{36}$/.test(chosen)) return null;
  try {
    const org = await assertOrgAccess(user, chosen);
    return { orgId: org.id, name: org.name, forOther: user.orgId !== org.id };
  } catch { return null; }
});

/** For pages that need an organisation to show. A consultant or verifier who has not opened a client yet is sent to their client list. */
export async function requireActing(user: SessionUser): Promise<Acting> {
  const a = await actingOrg(user);
  if (!a) redirect(user.role === 'verifier' ? '/verification' : '/consultancy');
  return a;
}
