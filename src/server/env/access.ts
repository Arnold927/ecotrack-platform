import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '../auth/session';
import { UserError } from '../errors';

/** Roles that belong to an outside organisation and work on a client's records through a link. */
export const isPartner = (role: string) => role === 'consultant' || role === 'verifier';
/** What kind of link each partner role may use: a consultancy writes, a verifier only reads. */
export const accessFor = (role: string) => (role === 'verifier' ? 'read' : 'write');

/**
 * Whose environmental records this person may read and change. Everyone works on their own organisation.
 * A consultant works on the clients that have an active link to their consultancy, a verifier reads the clients that linked to it
 * for checking (a 'read' link, so the write functions still refuse because the role has no env:write), and a platform admin any organisation.
 * Every domain function calls this with the organisation it was asked to use, so a forged form field cannot reach another tenant.
 */
export async function assertOrgAccess(user: SessionUser, orgId: string): Promise<{ id: string; name: string; type: string }> {
  const [org] = await db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type, status: t.organizations.status }).from(t.organizations).where(eq(t.organizations.id, orgId));
  const notFound = new UserError('That organisation was not found.');
  if (!org || org.status !== 'active') throw notFound;
  if (user.role === 'platform_admin') return org;
  if (user.orgId === orgId) return org;
  if (isPartner(user.role) && user.orgId) {
    const [link] = await db.select({ id: t.consultantLinks.id }).from(t.consultantLinks)
      .where(and(eq(t.consultantLinks.consultantOrgId, user.orgId), eq(t.consultantLinks.clientOrgId, orgId), eq(t.consultantLinks.status, 'active'), eq(t.consultantLinks.access, accessFor(user.role))));
    if (link) return org;
  }
  throw notFound;
}

/** True when the person is working on an organisation other than their own. */
export const isActingForOther = (user: SessionUser, orgId: string) => user.orgId !== orgId;
