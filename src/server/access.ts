import 'server-only';
import { and, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import { notify } from './notify';
import { ASSIGNABLE_ROLES } from './rbac';
import { createInvite } from './auth/service';
import { publicOrigin } from './app-url';
import { randomToken } from './crypto';
import { sendEmail, type EmailResult } from './integrations/email';
import { inviteEmail } from './integrations/email-templates';

export const ROLES_ASKED = ['Waste collection or hauling company', 'Recycler or processor', 'County or city government', 'NEMA or national regulator', 'Producer or packaging company', 'NGO, community group or funder', 'Other'] as const;

export const accessInput = z.object({
  firstName: z.string().min(2, 'Enter your first name.').max(60),
  lastName: z.string().min(2, 'Enter your last name.').max(60),
  email: z.string().email('Enter a valid email address.').max(120),
  company: z.string().min(2, 'Enter your organisation.').max(120),
  role: z.enum(ROLES_ASKED, { message: 'Choose what best describes you.' }),
  comments: z.string().max(600).optional(),
  website: z.string().max(200).optional(), // honeypot: real people never see or fill this; a filled value is dropped without an error
});

export async function submitAccessRequest(raw: z.input<typeof accessInput>) {
  const i = accessInput.parse(raw);
  if (i.website) return; // silently drop bots
  const email = i.email.trim().toLowerCase();
  const [recent] = await db.select({ id: t.demoRequests.id }).from(t.demoRequests).where(and(eq(t.demoRequests.email, email), gte(t.demoRequests.createdAt, new Date(Date.now() - 864e5))));
  if (recent) return; // same answer to the person, no duplicate row
  const [r] = await db.insert(t.demoRequests).values({ firstName: i.firstName.trim(), lastName: i.lastName.trim(), email, company: i.company.trim(), role: i.role, comments: i.comments ?? null }).returning();
  const admins = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.role, 'platform_admin'));
  for (const a of admins) await notify({ userId: a.id, title: `Access request from ${r.company}`, body: `${r.firstName} ${r.lastName}, ${r.role}`, href: '/admin/requests', kind: 'access_request' });
}

export const requestStatusInput = z.object({ id: z.string().uuid(), status: z.enum(['new', 'contacted', 'onboarded', 'declined']) });
export async function setRequestStatus(user: SessionUser, raw: z.input<typeof requestStatusInput>) {
  ensure(user, 'platform:manage');
  const i = requestStatusInput.parse(raw);
  const r = await db.update(t.demoRequests).set({ status: i.status }).where(eq(t.demoRequests.id, i.id)).returning({ id: t.demoRequests.id });
  if (!r.length) throw new UserError('Request not found.');
  await audit({ userId: user.id, action: 'access_request.status', entity: 'demo_request', entityId: i.id, detail: { status: i.status } });
}

export async function listRequests(user: SessionUser) {
  ensure(user, 'platform:manage');
  return db.select().from(t.demoRequests).orderBy(desc(t.demoRequests.createdAt)).limit(200);
}


/** What kind of organisation each answer on the form usually means. The platform admin can change it before onboarding. */
export const ONBOARD_TYPES = ['operator', 'recycler', 'municipality', 'regulator', 'producer', 'pro', 'ngo', 'cbo', 'funder', 'business', 'consultant', 'verifier'] as const;
export const TYPE_LABEL: Record<(typeof ONBOARD_TYPES)[number], string> = {
  operator: 'Waste collection company', recycler: 'Recycler or processor', municipality: 'County or city government', regulator: 'Regulator', producer: 'Producer', pro: 'Producer responsibility organisation',
  ngo: 'NGO', cbo: 'Community group', funder: 'Funder', business: 'Business with environmental records', consultant: 'Environmental consultancy', verifier: 'Verifier',
};
export function suggestedType(asked: string): (typeof ONBOARD_TYPES)[number] {
  if (asked.startsWith('Waste collection')) return 'operator';
  if (asked.startsWith('Recycler')) return 'recycler';
  if (asked.startsWith('County')) return 'municipality';
  if (asked.startsWith('NEMA')) return 'regulator';
  if (asked.startsWith('Producer')) return 'producer';
  if (asked.startsWith('NGO')) return 'ngo';
  return 'operator';
}

export const onboardInput = z.object({
  id: z.string().uuid(),
  orgName: z.string().trim().min(2, 'Enter the organisation name.').max(120),
  type: z.enum(ONBOARD_TYPES, { message: 'Choose the kind of organisation.' }),
});

const slugify = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'org';

/**
 * Turns an access request into a working organisation: creates it, invites the person who asked as its first user (an administrator where the
 * organisation type has that role, otherwise its one staff role), emails the link, and marks the request onboarded. The organisation and the
 * invitation are made together, so a failure leaves nothing half done. The email can fail without undoing that: the link is returned too.
 */
export async function onboardRequest(user: SessionUser, raw: z.input<typeof onboardInput>): Promise<{ orgId: string; url: string; email: EmailResult; to: string }> {
  ensure(user, 'platform:manage');
  const i = onboardInput.parse(raw);
  const [req] = await db.select().from(t.demoRequests).where(eq(t.demoRequests.id, i.id));
  if (!req) throw new UserError('Request not found.');
  if (req.status === 'onboarded') throw new UserError('This request has already been onboarded.');
  const to = req.email.trim().toLowerCase();
  const [already] = await db.select({ id: t.users.id }).from(t.users).where(eq(t.users.email, to));
  if (already) throw new UserError(`${to} already has an account. Use Users to reset their link, or ask them to sign in.`);
  const role = ASSIGNABLE_ROLES[i.type][0];
  const base = slugify(i.orgName);
  const [taken] = await db.select({ id: t.organizations.id }).from(t.organizations).where(eq(t.organizations.slug, base));
  const slug = taken ? `${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, 'x')}` : base;
  const orgId = await db.transaction(async (tx) => {
    const [org] = await tx.insert(t.organizations).values({ type: i.type, name: i.orgName, slug, email: to }).returning({ id: t.organizations.id });
    await tx.update(t.demoRequests).set({ status: 'onboarded' }).where(eq(t.demoRequests.id, req.id));
    await audit({ orgId: org.id, userId: user.id, action: 'org.onboarded', entity: 'organization', entityId: org.id, detail: { from: 'access_request', requestId: req.id, type: i.type, firstUser: to } }, tx);
    return org.id;
  });
  const inviteToken = await createInvite({ orgId, orgType: i.type, email: to, role, invitedBy: user.id });
  const url = `${await publicOrigin()}/invite/${inviteToken}`;
  const mail = inviteEmail({ orgName: i.orgName, role, invitedBy: user.name, url });
  const email = await sendEmail({ orgId, to, ...mail });
  await audit({ orgId, userId: user.id, action: 'invite.emailed', entity: 'invite', detail: { email: to, status: email.status } });
  return { orgId, url, email, to };
}
