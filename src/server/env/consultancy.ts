import 'server-only';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { randomToken, sha256 } from '../crypto';
import { createInvite } from '../auth/service';
import { publicOrigin } from '../app-url';
import { sendEmail, type EmailResult } from '../integrations/email';
import { inviteEmail } from '../integrations/email-templates';
import { notify } from '../notify';
import { accessFor, assertOrgAccess, isPartner } from './access';
import { todayStr } from './base';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/** A consultancy's own organisation id, or an error if the person is not in one. */
function consultancyOf(user: SessionUser): string {
  if (user.role !== 'consultant' || !user.orgId || user.orgType !== 'consultant') throw new UserError('This is for consultancy accounts.');
  return user.orgId;
}

/** The organisation of a consultant or a verifier, the side of a link that is not the client. */
function partnerOrgOf(user: SessionUser): string {
  if (!isPartner(user.role) || !user.orgId || user.orgType !== user.role) throw new UserError('This is for consultancy and verifier accounts.');
  return user.orgId;
}

// ------------------------------------------------------------------ creating and linking clients

export const clientInput = z.object({
  name: z.string().trim().min(2, 'Enter the client’s name.').max(120),
  county: z.string().trim().max(60).optional(),
  address: z.string().trim().max(160).optional(),
  managerEmail: z.string().trim().email('Enter a valid email address.').optional(),
});

/**
 * The consultancy sets up a client's workspace. The link is active from the start because the client asked for the work,
 * and it can be ended by the client at any time. If a manager's email is given they get an invitation to take over the workspace.
 */
export async function createClient(user: SessionUser, raw: z.input<typeof clientInput>): Promise<{ orgId: string; invite: { url: string; email: EmailResult } | null }> {
  ensure(user, 'consultancy:manage');
  const consultantOrgId = consultancyOf(user);
  const i = clientInput.parse(raw);
  const base = slug(i.name) || 'client';
  let [taken] = await db.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.slug, base));
  const unique = taken ? `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}` : base;
  const orgId = await db.transaction(async (tx) => {
    const [org] = await tx.insert(t.organizations).values({ type: 'business', name: i.name, slug: unique, county: i.county ?? null, address: i.address ?? null, email: i.managerEmail ?? null }).returning({ id: t.organizations.id });
    await tx.insert(t.consultantLinks).values({ consultantOrgId, clientOrgId: org.id, status: 'active', via: 'created', createdBy: user.id });
    await audit({ orgId: org.id, userId: user.id, action: 'consultancy.client_created', entity: 'organization', entityId: org.id, detail: { consultancy: user.orgName, name: i.name } }, tx);
    return org.id;
  });
  let invite: { url: string; email: EmailResult } | null = null;
  if (i.managerEmail) {
    try {
      const token = await createInvite({ orgId, orgType: 'business', email: i.managerEmail, role: 'env_manager', invitedBy: user.id });
      const url = `${await publicOrigin()}/invite/${token}`;
      const mail = inviteEmail({ orgName: i.name, role: 'env_manager', invitedBy: user.name, url });
      invite = { url, email: await sendEmail({ orgId, to: i.managerEmail.toLowerCase(), ...mail }) };
    } catch (e) { throw new UserError(`The workspace for ${i.name} was created, but the invitation failed: ${e instanceof Error ? e.message : 'unknown error'}. Invite them from Users once you open the workspace.`); }
  }
  return { orgId, invite };
}

const newCode = () => { const a = randomToken(9).replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/[O0I1L]/g, 'X'); return `ECO-${a.slice(0, 4)}-${a.slice(4, 8)}`; };

/** The client creates a code and gives it to the consultancy. It works once, within 7 days, and only its hash is stored. */
export async function createShareCode(user: SessionUser, orgId: string, access: 'write' | 'read' = 'write'): Promise<{ code: string; expiresAt: Date }> {
  ensure(user, 'consultancy:share');
  await assertOrgAccess(user, orgId);
  if (user.role === 'consultant' || user.role === 'verifier') throw new UserError('Ask the client to create the code.');
  if (access !== 'write' && access !== 'read') throw new UserError('Choose who the code is for.');
  const code = newCode();
  const expiresAt = new Date(Date.now() + 7 * 864e5);
  await db.insert(t.shareCodes).values({ orgId, codeHash: sha256(code), access, expiresAt, createdBy: user.id });
  await audit({ orgId, userId: user.id, action: 'consultancy.code_created', entity: 'share_code', detail: { expiresAt: expiresAt.toISOString(), access } });
  return { code, expiresAt };
}

export async function redeemShareCode(user: SessionUser, raw: string) {
  ensure(user, 'clients:open');
  const consultantOrgId = partnerOrgOf(user);
  const myAccess = accessFor(user.role);
  const code = raw.trim().toUpperCase();
  if (!/^ECO-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) throw new UserError('That is not a sharing code. It looks like ECO-ABCD-1234.');
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(t.shareCodes).where(and(eq(t.shareCodes.codeHash, sha256(code)), isNull(t.shareCodes.usedAt), gt(t.shareCodes.expiresAt, new Date()))).for('update');
    if (!row) throw new UserError('That code is not valid. It may have been used already or have expired. Ask the client for a new one.');
    if (row.access !== myAccess) throw new UserError(row.access === 'read' ? 'That code is for a verifier. A consultancy needs a code made for consultants.' : 'That code is for a consultancy. A verifier needs a code made for verifiers.');
    const [org] = await tx.select({ id: t.organizations.id, name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, row.orgId));
    const [existing] = await tx.select({ id: t.consultantLinks.id }).from(t.consultantLinks).where(and(eq(t.consultantLinks.consultantOrgId, consultantOrgId), eq(t.consultantLinks.clientOrgId, row.orgId), eq(t.consultantLinks.status, 'active'), eq(t.consultantLinks.access, myAccess)));
    await tx.update(t.shareCodes).set({ usedAt: new Date() }).where(eq(t.shareCodes.id, row.id));
    if (existing) return { orgId: row.orgId, name: org.name, already: true };
    await tx.insert(t.consultantLinks).values({ consultantOrgId, clientOrgId: row.orgId, status: 'active', via: 'code', access: myAccess, createdBy: user.id });
    await audit({ orgId: row.orgId, userId: user.id, action: 'consultancy.linked', entity: 'organization', entityId: row.orgId, detail: { consultancy: user.orgName, access: myAccess } }, tx);
    await notify({ orgId: row.orgId, title: myAccess === 'read' ? `${user.orgName} can now read your environmental records to verify them` : `${user.orgName} can now see your environmental records`, body: 'You can end this at any time under Consultant access.', href: '/environment/access', kind: 'consultancy' }, tx);
    return { orgId: row.orgId, name: org.name, already: false };
  });
}

/** Either side may end the link. It stops access at once; what the consultant entered stays in the client's records. */
export async function endLink(user: SessionUser, linkId: string) {
  const [link] = await db.select().from(t.consultantLinks).where(and(eq(t.consultantLinks.id, linkId), eq(t.consultantLinks.status, 'active')));
  if (!link) throw new UserError('That link was not found or has already ended.');
  const byConsultant = isPartner(user.role) && user.orgId === link.consultantOrgId;
  const byClient = (user.role === 'administrator' || user.role === 'env_manager') && user.orgId === link.clientOrgId;
  if (!byConsultant && !byClient && user.role !== 'platform_admin') throw new UserError('That link was not found or has already ended.');
  await db.update(t.consultantLinks).set({ status: 'ended', endedAt: new Date(), endedBy: user.id }).where(eq(t.consultantLinks.id, link.id));
  const [c] = await db.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, link.consultantOrgId));
  const [cl] = await db.select({ name: t.organizations.name }).from(t.organizations).where(eq(t.organizations.id, link.clientOrgId));
  await audit({ orgId: link.clientOrgId, userId: user.id, action: 'consultancy.unlinked', entity: 'organization', entityId: link.clientOrgId, detail: { consultancy: c?.name, by: byConsultant ? 'consultancy' : 'client' } });
  await notify({ orgId: byConsultant ? link.clientOrgId : link.consultantOrgId, title: byConsultant ? `${c?.name} ended its access to your records` : `${cl?.name} ended your access to its records`, href: byConsultant ? '/environment/access' : '/consultancy', kind: 'consultancy' });
}

// ------------------------------------------------------------------ views

/** The consultancy's clients with a line of status for each, so the ones that need attention are seen first. */
export async function portfolio(user: SessionUser) {
  ensure(user, 'clients:open');
  const today = todayStr();
  let clients: { linkId: string | null; orgId: string; name: string; type: string; county: string | null; since: Date | null; via: string }[];
  if (user.role === 'platform_admin') {
    const rows = await db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type, county: t.organizations.county, createdAt: t.organizations.createdAt }).from(t.organizations).where(and(inArray(t.organizations.type, ['business', 'operator', 'recycler', 'consultant']), eq(t.organizations.status, 'active'))).orderBy(t.organizations.name);
    clients = rows.map((r) => ({ linkId: null, orgId: r.id, name: r.name, type: r.type, county: r.county, since: r.createdAt, via: 'platform' }));
  } else {
    const consultantOrgId = partnerOrgOf(user);
    const rows = await db.select({ l: t.consultantLinks, o: t.organizations }).from(t.consultantLinks).innerJoin(t.organizations, eq(t.organizations.id, t.consultantLinks.clientOrgId)).where(and(eq(t.consultantLinks.consultantOrgId, consultantOrgId), eq(t.consultantLinks.status, 'active'), eq(t.consultantLinks.access, accessFor(user.role)))).orderBy(t.organizations.name);
    clients = rows.map((r) => ({ linkId: r.l.id, orgId: r.o.id, name: r.o.name, type: r.o.type, county: r.o.county, since: r.l.createdAt, via: r.l.via }));
  }
  if (!clients.length) return [];
  const ids = clients.map((c) => c.orgId);
  const [sites, last, targets, findings, fp] = await Promise.all([
    db.select({ orgId: t.envSites.orgId, n: sql<number>`count(*)::int` }).from(t.envSites).where(and(inArray(t.envSites.orgId, ids), eq(t.envSites.active, true))).groupBy(t.envSites.orgId),
    db.select({ orgId: t.envEntries.orgId, d: sql<string>`max(${t.envEntries.periodEnd})` }).from(t.envEntries).where(inArray(t.envEntries.orgId, ids)).groupBy(t.envEntries.orgId),
    db.select({ orgId: t.envTargets.orgId, n: sql<number>`count(*)::int` }).from(t.envTargets).where(and(inArray(t.envTargets.orgId, ids), eq(t.envTargets.status, 'active'))).groupBy(t.envTargets.orgId),
    db.select({ orgId: t.emsFindings.orgId, n: sql<number>`count(*)::int`, overdue: sql<number>`count(*) filter (where ${t.emsFindings.dueOn} < ${today})::int` }).from(t.emsFindings).where(and(inArray(t.emsFindings.orgId, ids), eq(t.emsFindings.status, 'open'))).groupBy(t.emsFindings.orgId),
    db.select({ orgId: t.savedReports.orgId, d: sql<Date>`max(${t.savedReports.createdAt})` }).from(t.savedReports).where(and(inArray(t.savedReports.orgId, ids), inArray(t.savedReports.kind, ['environment', 'footprint', 'biodiversity', 'ems_review']))).groupBy(t.savedReports.orgId),
  ]);
  const by = <T extends { orgId: string }>(rows: T[]) => new Map(rows.map((r) => [r.orgId, r]));
  const S = by(sites), L = by(last), T = by(targets), F = by(findings), R = by(fp);
  return clients.map((c) => {
    const lastEntry = L.get(c.orgId)?.d ?? null;
    return { ...c, sites: S.get(c.orgId)?.n ?? 0, lastEntry, stale: !lastEntry || (new Date(today).getTime() - new Date(lastEntry).getTime()) / 864e5 > 45, targets: T.get(c.orgId)?.n ?? 0, openFindings: F.get(c.orgId)?.n ?? 0, overdueFindings: F.get(c.orgId)?.overdue ?? 0, lastReport: R.get(c.orgId)?.d ?? null };
  });
}

/** For a client: who can see its records, and codes waiting to be used. */
export async function accessOverview(user: SessionUser, orgId: string) {
  ensure(user, 'consultancy:share');
  await assertOrgAccess(user, orgId);
  const links = await db.select({ l: t.consultantLinks, name: t.organizations.name }).from(t.consultantLinks).innerJoin(t.organizations, eq(t.organizations.id, t.consultantLinks.consultantOrgId)).where(and(eq(t.consultantLinks.clientOrgId, orgId), eq(t.consultantLinks.status, 'active'))).orderBy(desc(t.consultantLinks.createdAt));
  const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(t.shareCodes).where(and(eq(t.shareCodes.orgId, orgId), isNull(t.shareCodes.usedAt), gt(t.shareCodes.expiresAt, new Date())));
  return { links: links.map((r) => ({ id: r.l.id, consultancy: r.name, since: r.l.createdAt, via: r.l.via, access: r.l.access })), openCodes: open.n };
}
