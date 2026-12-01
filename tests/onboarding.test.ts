import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { acceptInvite } from '@/server/auth/service';
import { listRequests, onboardRequest, submitAccessRequest, suggestedType } from '@/server/access';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const ask = async (email: string, company: string, role: string) => {
  await submitAccessRequest({ firstName: 'Wanjiru', lastName: 'Kamau', email, company, role: role as never });
  const admin = await as('admin@ecotrack.test');
  return (await listRequests(admin)).find((r) => r.email === email)!;
};

describe('onboarding from an access request', () => {
  it('creates the organisation, invites the person who asked, and marks the request onboarded', async () => {
    const admin = await as('admin@ecotrack.test');
    const req = await ask('wanjiru@greencycle.example', 'GreenCycle Nakuru', 'Recycler or processor');
    expect(suggestedType(req.role)).toBe('recycler');
    const r = await onboardRequest(admin, { id: req.id, orgName: 'GreenCycle Nakuru', type: 'recycler' });
    expect(r.to).toBe('wanjiru@greencycle.example');
    expect(r.url).toMatch(/\/invite\//);
    const [org] = await db.select().from(t.organizations).where(eq(t.organizations.id, r.orgId));
    expect(org).toMatchObject({ name: 'GreenCycle Nakuru', type: 'recycler' });
    expect((await listRequests(admin)).find((x) => x.id === req.id)?.status).toBe('onboarded');
    // The link works: they choose a password and are the organisation's administrator.
    const token = r.url.split('/invite/')[1];
    const accepted = await acceptInvite(token, 'Wanjiru Kamau', 'A-good-password-2026', null) as unknown as { userId?: string; id?: string };
    expect(accepted).toBeTruthy();
    const [u] = await db.select().from(t.users).where(eq(t.users.email, 'wanjiru@greencycle.example'));
    expect(u).toMatchObject({ orgId: r.orgId, role: 'administrator' });
    // A second go is refused, and the audit trail says who did it.
    await expect(onboardRequest(admin, { id: req.id, orgName: 'GreenCycle Nakuru', type: 'recycler' })).rejects.toThrow(/already been onboarded/);
    const log = await db.select().from(t.auditLog).where(eq(t.auditLog.orgId, r.orgId));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['org.onboarded', 'invite.emailed']));
  });

  it('gives each kind of organisation its own first role, and keeps a duplicate name apart', async () => {
    const admin = await as('admin@ecotrack.test');
    const a = await ask('first@dup.example', 'Dup Name Ltd', 'Producer or packaging company');
    const b = await ask('second@dup.example', 'Dup Name Ltd', 'Waste collection or hauling company');
    const ra = await onboardRequest(admin, { id: a.id, orgName: 'Dup Name Ltd', type: 'producer' });
    const rb = await onboardRequest(admin, { id: b.id, orgName: 'Dup Name Ltd', type: 'operator' });
    const [oa] = await db.select().from(t.organizations).where(eq(t.organizations.id, ra.orgId));
    const [ob] = await db.select().from(t.organizations).where(eq(t.organizations.id, rb.orgId));
    expect(oa.slug).not.toBe(ob.slug);
    const invites = await db.select().from(t.invites);
    expect(invites.find((i) => i.email === 'first@dup.example')?.role).toBe('producer');
    expect(invites.find((i) => i.email === 'second@dup.example')?.role).toBe('administrator');
  });

  it('refuses an email that already has an account, and anyone who is not the platform admin', async () => {
    const admin = await as('admin@ecotrack.test');
    const req = await ask('administrator@ecotrack.test', 'Existing Co', 'Other');
    await expect(onboardRequest(admin, { id: req.id, orgName: 'Existing Co', type: 'operator' })).rejects.toThrow(/already has an account/);
    expect((await listRequests(admin)).find((x) => x.id === req.id)?.status).toBe('new');
    const nobody = await as('administrator@ecotrack.test');
    await expect(onboardRequest(nobody, { id: req.id, orgName: 'Existing Co', type: 'operator' })).rejects.toThrow();
  });
});
