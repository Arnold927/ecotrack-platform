import 'server-only';
import { and, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from './audit';
import { UserError } from './errors';
import type { SessionUser } from './auth/session';
import { ensure } from './auth/guard';
import { notify } from './notify';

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
