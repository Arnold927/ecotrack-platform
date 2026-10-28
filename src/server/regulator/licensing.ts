import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';
import { datedCode, verifyToken } from '@/domain/codes';
import { LICENSE_TYPES, type LicenseType } from '@/domain/regulation';
import { issueInvoice } from '../finance/invoices';

export const applyInput = z.object({
  licenseType: z.enum(['transporter', 'facility', 'disposal'], { message: 'Choose a licence type.' }),
  kind: z.enum(['new', 'renewal']).default('new'),
  activity: z.string().min(5, 'Describe the activity in a sentence.').max(500),
  premises: z.string().min(3, 'Where will you operate from?').max(200),
  fleetSize: z.coerce.number().int().min(0).max(5000).optional(),
  notes: z.string().max(1000).optional(),
});

export async function applyForLicense(user: SessionUser, raw: z.input<typeof applyInput>) {
  ensure(user, 'licensing:apply');
  if (!user.orgId) throw new UserError('Applications are made on behalf of an organisation.');
  const i = applyInput.parse(raw);
  const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, user.orgId));
  if (!(LICENSE_TYPES[i.licenseType].orgs as readonly string[]).includes(org.type)) throw new UserError(`${LICENSE_TYPES[i.licenseType].label} applies to a different type of organisation.`);
  const [open] = await db.select({ id: t.licenseApplications.id }).from(t.licenseApplications)
    .where(sql`${t.licenseApplications.applicantOrgId} = ${org.id} and ${t.licenseApplications.licenseType} = ${i.licenseType} and ${t.licenseApplications.status} in ('submitted','more_info')`).limit(1);
  if (open) throw new UserError('You already have an open application for this licence. Wait for the decision first.');
  return db.transaction(async (tx) => {
    const [a] = await tx.insert(t.licenseApplications).values({
      code: datedCode('LA', new Date()), applicantOrgId: org.id, licenseType: i.licenseType, kind: i.kind, status: 'submitted',
      details: { activity: i.activity, premises: i.premises, fleetSize: i.fleetSize ?? null, notes: i.notes ?? null }, submittedBy: user.id,
    }).returning();
    await audit({ orgId: org.id, userId: user.id, action: 'license.applied', entity: 'license_application', entityId: a.id, detail: { code: a.code, type: i.licenseType, kind: i.kind } }, tx);
    const regs = await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator'));
    for (const r of regs) await notify({ orgId: r.id, title: `New licence application from ${org.name}`, body: `${LICENSE_TYPES[i.licenseType].label}, ${i.kind}.`, href: `/licensing/${a.id}`, kind: 'licensing' }, tx);
    return a;
  });
}

export const decideInput = z.object({
  applicationId: z.string().uuid(),
  decision: z.enum(['approve', 'reject', 'more_info']),
  note: z.string().max(1000).optional(),
});

export async function decideApplication(user: SessionUser, raw: z.input<typeof decideInput>) {
  ensure(user, 'licensing:decide');
  const i = decideInput.parse(raw);
  if (i.decision !== 'approve' && !i.note?.trim()) throw new UserError(i.decision === 'reject' ? 'Give the applicant a reason for the rejection.' : 'Say what the applicant needs to add.');
  return db.transaction(async (tx) => {
    const [a] = await tx.select().from(t.licenseApplications).where(eq(t.licenseApplications.id, i.applicationId)).for('update');
    if (!a) throw new UserError('Application not found.');
    if (!['submitted', 'more_info'].includes(a.status)) throw new UserError('This application has already been decided.');
    const [org] = await tx.select().from(t.organizations).where(eq(t.organizations.id, a.applicantOrgId));
    const type = LICENSE_TYPES[a.licenseType as LicenseType];
    let licenseId: string | null = null;
    if (i.decision === 'approve') {
      const year = new Date().getUTCFullYear();
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(t.licenses).where(sql`${t.licenses.number} like ${`NEMA/${type.prefix}/${year}/%`}`);
      const number = `NEMA/${type.prefix}/${year}/${String(n + 1).padStart(4, '0')}`;
      const issued = new Date(); const expires = new Date(Date.UTC(year + 1, issued.getUTCMonth(), issued.getUTCDate()));
      await tx.update(t.licenses).set({ status: 'renewed' }).where(sql`${t.licenses.orgId} = ${a.applicantOrgId} and ${t.licenses.licenseType} = ${a.licenseType} and ${t.licenses.status} = 'active'`);
      const [lic] = await tx.insert(t.licenses).values({
        number, orgId: a.applicantOrgId, licenseType: a.licenseType, status: 'active', issuedAt: issued.toISOString().slice(0, 10), expiresAt: expires.toISOString().slice(0, 10), applicationId: a.id, verifyToken: verifyToken(),
      }).returning();
      licenseId = lic.id;
      if (a.licenseType !== 'disposal') await tx.update(t.organizations).set({ licenseNo: number }).where(eq(t.organizations.id, a.applicantOrgId));
      const [fee] = await tx.select().from(t.feeSchedule).where(eq(t.feeSchedule.key, type.fee));
      const issuerOrg = user.orgId ?? (await tx.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.type, 'regulator')).limit(1))[0]?.id;
      if (fee && fee.amountKes > 0 && issuerOrg) {
        await issueInvoice(tx, { orgId: issuerOrg, kind: 'licence_fee', billToName: org.name, payerOrgId: org.id, revenueAccount: '4200', userId: user.id, dueInDays: 30,
          lines: [{ description: `${type.label} ${number}`, qty: 1, unitPrice: fee.amountKes }], notes: 'Licence fee as per the published fee schedule.' });
      }
    }
    const status = i.decision === 'approve' ? 'approved' : i.decision === 'reject' ? 'rejected' : 'more_info';
    await tx.update(t.licenseApplications).set({ status, decisionNote: i.note ?? null, decidedBy: user.id, decidedAt: new Date() }).where(eq(t.licenseApplications.id, a.id));
    await audit({ orgId: user.orgId, userId: user.id, action: `license.${status}`, entity: 'license_application', entityId: a.id, detail: { code: a.code, applicant: org.name, licenseId, note: i.note ?? null } }, tx);
    await notify({ orgId: a.applicantOrgId, title: i.decision === 'approve' ? `${type.label} approved` : i.decision === 'reject' ? `${type.label} application rejected` : 'More information needed for your application', body: i.note ?? undefined, href: `/licensing/${a.id}`, kind: 'licensing' }, tx);
    return { status, licenseId };
  });
}

/** Reads from the register: anyone can check a licence through its public token. */
export async function listLicences(user: SessionUser) {
  const scope = user.role === 'nema_officer' || user.role === 'platform_admin' || user.role === 'municipality' ? sql`true` : sql`${t.licenses.orgId} = ${user.orgId}`;
  return db.select({ l: t.licenses, org: t.organizations.name, orgType: t.organizations.type }).from(t.licenses).innerJoin(t.organizations, eq(t.organizations.id, t.licenses.orgId)).where(scope).orderBy(t.licenses.expiresAt);
}
export async function listApplications(user: SessionUser) {
  const scope = user.role === 'nema_officer' || user.role === 'platform_admin' ? sql`true` : sql`${t.licenseApplications.applicantOrgId} = ${user.orgId}`;
  return db.select({ a: t.licenseApplications, org: t.organizations.name }).from(t.licenseApplications).innerJoin(t.organizations, eq(t.organizations.id, t.licenseApplications.applicantOrgId)).where(scope).orderBy(sql`${t.licenseApplications.createdAt} desc`);
}
export async function getApplication(user: SessionUser, id: string) {
  const [r] = await db.select({ a: t.licenseApplications, org: t.organizations }).from(t.licenseApplications).innerJoin(t.organizations, eq(t.organizations.id, t.licenseApplications.applicantOrgId)).where(eq(t.licenseApplications.id, id));
  if (!r) return null;
  if (!['nema_officer', 'platform_admin'].includes(user.role) && r.a.applicantOrgId !== user.orgId) return null;
  const [license] = await db.select().from(t.licenses).where(eq(t.licenses.applicationId, id));
  const [decider] = r.a.decidedBy ? await db.select({ name: t.users.name }).from(t.users).where(eq(t.users.id, r.a.decidedBy)) : [];
  const [fee] = await db.select().from(t.feeSchedule).where(eq(t.feeSchedule.key, LICENSE_TYPES[r.a.licenseType as LicenseType]?.fee ?? ''));
  return { ...r, license, decider: decider?.name, fee };
}
