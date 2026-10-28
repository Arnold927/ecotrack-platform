import 'server-only';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { notify } from '../notify';

export const oppInput = z.object({ title: z.string().min(5, 'Give it a clear title.').max(120), description: z.string().min(20, 'Describe what you are looking for in a few sentences.').max(1500) });

export async function postOpportunity(user: SessionUser, raw: z.input<typeof oppInput>) {
  ensure(user, 'partners:manage');
  if (!user.orgId || !['producer', 'pro'].includes(user.orgType ?? '')) throw new UserError('Producers and producer organisations post opportunities.');
  const i = oppInput.parse(raw);
  const [o] = await db.insert(t.partnerOpportunities).values({ producerOrgId: user.orgId, title: i.title, description: i.description, status: 'open' }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'partners.posted', entity: 'partner_opportunity', entityId: o.id, detail: { title: i.title } });
  return o;
}

export async function closeOpportunity(user: SessionUser, id: string) {
  ensure(user, 'partners:manage');
  const [o] = await db.select().from(t.partnerOpportunities).where(eq(t.partnerOpportunities.id, id));
  if (!o || o.producerOrgId !== user.orgId) throw new UserError('Opportunity not found.');
  await db.update(t.partnerOpportunities).set({ status: 'closed' }).where(eq(t.partnerOpportunities.id, id));
  await audit({ orgId: user.orgId, userId: user.id, action: 'partners.closed', entity: 'partner_opportunity', entityId: id, detail: {} });
}

export const applyInput = z.object({
  opportunityId: z.string().uuid(),
  kind: z.enum(['collection', 'sorting', 'awareness', 'funding', 'logistics', 'other']),
  supportType: z.string().max(120).optional(),
  message: z.string().min(20, 'Tell them what you can offer in a few sentences.').max(1500),
});

export async function applyToOpportunity(user: SessionUser, raw: z.input<typeof applyInput>) {
  ensure(user, 'partners:manage');
  if (!user.orgId) throw new UserError('Applications are made by an organisation.');
  const i = applyInput.parse(raw);
  const [o] = await db.select().from(t.partnerOpportunities).where(eq(t.partnerOpportunities.id, i.opportunityId));
  if (!o || o.status !== 'open') throw new UserError('This opportunity is closed.');
  if (o.producerOrgId === user.orgId) throw new UserError('You cannot apply to your own opportunity.');
  const [dup] = await db.select({ id: t.partnerApplications.id }).from(t.partnerApplications).where(sql`${t.partnerApplications.opportunityId} = ${o.id} and ${t.partnerApplications.orgId} = ${user.orgId}`);
  if (dup) throw new UserError('You have already applied.');
  const [a] = await db.insert(t.partnerApplications).values({ opportunityId: o.id, orgId: user.orgId, kind: i.kind, supportType: i.supportType ?? null, message: i.message, status: 'pending' }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'partners.applied', entity: 'partner_application', entityId: a.id, detail: { opportunity: o.title } });
  await notify({ orgId: o.producerOrgId, title: `${user.orgName} applied: ${o.title}`, href: '/partners', kind: 'partners' });
  return a;
}

export async function decideApplication(user: SessionUser, applicationId: string, decision: 'accepted' | 'declined') {
  ensure(user, 'partners:manage');
  const [a] = await db.select({ a: t.partnerApplications, o: t.partnerOpportunities }).from(t.partnerApplications).innerJoin(t.partnerOpportunities, eq(t.partnerOpportunities.id, t.partnerApplications.opportunityId)).where(eq(t.partnerApplications.id, applicationId));
  if (!a || a.o.producerOrgId !== user.orgId) throw new UserError('Application not found.');
  if (a.a.status !== 'pending') throw new UserError('This request was already approved or declined.');
  await db.update(t.partnerApplications).set({ status: decision }).where(eq(t.partnerApplications.id, applicationId));
  await audit({ orgId: user.orgId, userId: user.id, action: `partners.${decision}`, entity: 'partner_application', entityId: applicationId, detail: { opportunity: a.o.title } });
  await notify({ orgId: a.a.orgId, title: `Your application for “${a.o.title}” was ${decision}`, href: '/partners', kind: 'partners' });
}

export async function partnersOverview(user: SessionUser) {
  ensure(user, 'partners:manage');
  const org = user.orgId ?? '00000000-0000-0000-0000-000000000000';
  const [opportunities, applications] = await Promise.all([
    db.select({ o: t.partnerOpportunities, org: t.organizations.name }).from(t.partnerOpportunities).innerJoin(t.organizations, eq(t.organizations.id, t.partnerOpportunities.producerOrgId)).orderBy(desc(t.partnerOpportunities.createdAt)),
    db.select({ a: t.partnerApplications, org: t.organizations.name, title: t.partnerOpportunities.title, ownerOrg: t.partnerOpportunities.producerOrgId }).from(t.partnerApplications).innerJoin(t.organizations, eq(t.organizations.id, t.partnerApplications.orgId)).leftJoin(t.partnerOpportunities, eq(t.partnerOpportunities.id, t.partnerApplications.opportunityId)).orderBy(desc(t.partnerApplications.createdAt)),
  ]);
  const all = ['nema_officer', 'platform_admin'].includes(user.role);
  return { opportunities, applications: applications.filter((a) => all || a.a.orgId === org || a.ownerOrg === org), mine: org };
}
