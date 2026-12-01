import 'server-only';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { reportHash } from '../verify';
import { accessFor, assertOrgAccess } from './access';
import { isEnvReportKind } from './reports';
import { assuranceOf, ASSURANCE_LABEL, type Assurance } from '@/domain/assurance';

/**
 * The review of a saved report in three steps, so a figure that goes to a certifier or a funder has been looked at by more than its author.
 *   prepared:  the report was generated (by the organisation or by its consultant).
 *   approved:  someone with authority in the organisation signs that it is right.
 *   verified:  an independent verifier, linked to the organisation for reading only, checks it and signs, or sends it back with a reason.
 * A report's figures never change after it is generated (its fingerprint covers them), so each signature is tied to the same fingerprint
 * the public check page shows. A report that is sent back stays as it is; the organisation corrects the records and generates a new one.
 */
export { assuranceOf, ASSURANCE_LABEL, type Assurance };

export async function signoffsFor(reportId: string) {
  const rows = await db.select().from(t.reportSignoffs).where(eq(t.reportSignoffs.reportId, reportId)).orderBy(asc(t.reportSignoffs.createdAt));
  return { events: rows, state: assuranceOf(rows) };
}

async function loadReport(id: string) {
  const [r] = await db.select().from(t.savedReports).where(eq(t.savedReports.id, id));
  if (!r || !isEnvReportKind(r.kind)) throw new UserError('Report not found.');
  return r;
}

export const approveInput = z.object({ reportId: z.string().uuid(), note: z.string().trim().max(300).optional() });

/** The organisation signs that the report is right. Its own people, or the platform admin, never the consultancy that prepared it. */
export async function approveReport(user: SessionUser, raw: z.input<typeof approveInput>) {
  ensure(user, 'signoff:approve');
  const i = approveInput.parse(raw);
  const r = await loadReport(i.reportId);
  if (user.role !== 'platform_admin' && user.orgId !== r.orgId) throw new UserError('Report not found.');
  if (reportHash(r) !== r.contentHash) throw new UserError('This report no longer matches its fingerprint, so it cannot be approved. Generate it again.');
  await db.transaction(async (tx) => {
    await tx.select({ id: t.savedReports.id }).from(t.savedReports).where(eq(t.savedReports.id, r.id)).for('update');
    const { state } = await signoffsFor(r.id);
    if (state !== 'prepared') throw new UserError(state === 'approved' ? 'This report is already approved.' : `This report is already ${state}.`);
    await tx.insert(t.reportSignoffs).values({ orgId: r.orgId, reportId: r.id, stage: 'approved', decision: 'signed', userId: user.id, signerName: user.name, signerOrg: user.orgName ?? null, note: i.note ?? null, hashAtSign: r.contentHash });
    await audit({ orgId: r.orgId, userId: user.id, action: 'report.approved', entity: 'report', entityId: r.id, detail: { title: r.title, hash: r.contentHash } }, tx);
  });
  // Tell the verifiers that have been given access that something is ready for them.
  const verifiers = await db.select({ id: t.consultantLinks.consultantOrgId }).from(t.consultantLinks).where(and(eq(t.consultantLinks.clientOrgId, r.orgId), eq(t.consultantLinks.status, 'active'), eq(t.consultantLinks.access, 'read')));
  for (const v of verifiers) await notify({ orgId: v.id, title: `${r.title} is ready to verify`, href: `/verification/${r.id}`, kind: 'report' });
}

export const verifyInput = z.object({ reportId: z.string().uuid(), decision: z.enum(['signed', 'rejected']), note: z.string().trim().max(500).optional() });

/** The verifier signs the report as checked, or returns it with the reason. A reason is required to return one. */
export async function verifyReport(user: SessionUser, raw: z.input<typeof verifyInput>) {
  ensure(user, 'signoff:verify');
  const i = verifyInput.parse(raw);
  if (i.decision === 'rejected' && (i.note?.length ?? 0) < 5) throw new UserError('Say what is wrong, so the organisation can correct it.');
  const r = await loadReport(i.reportId);
  await assertOrgAccess(user, r.orgId);
  if (user.role !== 'platform_admin' && accessFor(user.role) !== 'read') throw new UserError('Report not found.');
  if (reportHash(r) !== r.contentHash) throw new UserError('This report no longer matches its fingerprint. Do not verify it.');
  await db.transaction(async (tx) => {
    await tx.select({ id: t.savedReports.id }).from(t.savedReports).where(eq(t.savedReports.id, r.id)).for('update');
    const { state } = await signoffsFor(r.id);
    if (state === 'prepared') throw new UserError('The organisation has not approved this report yet.');
    if (state !== 'approved') throw new UserError(`This report is already ${state}.`);
    await tx.insert(t.reportSignoffs).values({ orgId: r.orgId, reportId: r.id, stage: 'verified', decision: i.decision, userId: user.id, signerName: user.name, signerOrg: user.orgName ?? null, note: i.note ?? null, hashAtSign: r.contentHash });
    await audit({ orgId: r.orgId, userId: user.id, action: i.decision === 'signed' ? 'report.verified' : 'report.returned', entity: 'report', entityId: r.id, detail: { title: r.title, hash: r.contentHash, verifier: user.orgName, note: i.note ?? null } }, tx);
    await notify({ orgId: r.orgId, title: i.decision === 'signed' ? `${r.title} was verified by ${user.orgName}` : `${user.orgName} returned ${r.title}`, body: i.note ?? undefined, href: `/reports/${r.id}`, kind: 'report' }, tx);
  });
}

/** What a verifier has to do: approved reports of every client that gave it read access and are not yet verified or returned. */
export async function verificationQueue(user: SessionUser) {
  ensure(user, 'signoff:verify');
  const clients = user.role === 'platform_admin' ? null : await db.select({ id: t.consultantLinks.clientOrgId }).from(t.consultantLinks).where(and(eq(t.consultantLinks.consultantOrgId, user.orgId ?? ''), eq(t.consultantLinks.status, 'active'), eq(t.consultantLinks.access, 'read')));
  if (clients && !clients.length) return [];
  const rows = await db.select({ r: t.savedReports, org: t.organizations.name }).from(t.savedReports).innerJoin(t.organizations, eq(t.organizations.id, t.savedReports.orgId))
    .where(and(inArray(t.savedReports.kind, ['environment', 'footprint', 'biodiversity', 'ems_review']), clients ? inArray(t.savedReports.orgId, clients.map((c) => c.id)) : undefined)).orderBy(desc(t.savedReports.createdAt)).limit(200);
  if (!rows.length) return [];
  const events = await db.select().from(t.reportSignoffs).where(inArray(t.reportSignoffs.reportId, rows.map((r) => r.r.id))).orderBy(asc(t.reportSignoffs.createdAt));
  return rows.map(({ r, org }) => {
    const ev = events.filter((e) => e.reportId === r.id);
    return { id: r.id, title: r.title, kind: r.kind, org, orgId: r.orgId, createdAt: r.createdAt, state: assuranceOf(ev), approvedBy: ev.find((e) => e.stage === 'approved')?.signerName ?? null, last: ev.at(-1) ?? null };
  });
}

/** A line per stage for the public check page: who signed, for which organisation, and when. Notes stay private. */
export async function publicAssurance(reportId: string) {
  const { events, state } = await signoffsFor(reportId);
  const sel = (stage: string) => events.find((e) => e.stage === stage && e.decision === 'signed');
  const a = sel('approved'), v = sel('verified');
  const ret = events.find((e) => e.stage === 'verified' && e.decision === 'rejected');
  return { state, approved: a ? { by: a.signerName, org: a.signerOrg, at: a.createdAt } : null, verified: v && state === 'verified' ? { by: v.signerName, org: v.signerOrg, at: v.createdAt } : null, returned: ret && state === 'returned' ? { org: ret.signerOrg, at: ret.createdAt } : null };
}

