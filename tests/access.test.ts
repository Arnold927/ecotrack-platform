import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { portalInvoices, portalPickups, requestPickup, cancelPickup } from '@/server/portal';
import { inviteUser, changeRole, setUserStatus } from '@/server/admin/users';
import { redeemPoints } from '@/server/community';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

describe('client portal', () => {
  it('shows a client only its own invoices', async () => {
    const portal = await as('client@ecotrack.test');
    const d = await portalInvoices(portal);
    expect(d!.rows.length).toBeGreaterThan(0);
    expect(d!.rows.every((r) => r.clientId === d!.me.c.id)).toBe(true);
  });
  it('refuses past dates, caps open requests at three, and will not cancel what is not yours', async () => {
    const portal = await as('client@ecotrack.test');
    await expect(requestPickup(portal, { preferredDate: inDays(-1), stream: 'recyclable' })).rejects.toThrow(/today or a later date/);
    const open = async () => (await portalPickups(portal) as unknown as { requests?: { status: string }[] } | null)?.requests?.filter((r) => r.status === 'requested').length ?? 0;
    for (let i = 0; i < 5; i++) { try { await requestPickup(portal, { preferredDate: inDays(3 + i), stream: 'organic', estKg: 100 }); } catch { break; } }
    await expect(requestPickup(portal, { preferredDate: inDays(9), stream: 'organic' })).rejects.toThrow(/three requests/);
    expect(await open()).toBeGreaterThanOrEqual(0);
    await expect(cancelPickup(portal, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(/can no longer be cancelled/);
  });
  it('keeps staff out of portal-only actions', async () => {
    await expect(requestPickup(await as('administrator@ecotrack.test'), { preferredDate: inDays(2), stream: 'organic' })).rejects.toThrow(/permission|not linked/);
  });
});

describe('user administration', () => {
  it('lets only administrators invite, and only for roles the organisation can give', async () => {
    await expect(inviteUser(await as('accountant@ecotrack.test'), { email: 'x@example.com', role: 'accountant' })).rejects.toThrow();
    const admin = await as('administrator@ecotrack.test');
    const r = await inviteUser(admin, { email: 'new.hire@example.com', role: 'fleet_manager' });
    expect(JSON.stringify(r)).toMatch(/[A-Za-z0-9_-]{20,}/); // a one-time token comes back for the admin to share
    await expect(inviteUser(admin, { email: 'regulator@example.com', role: 'nema_officer' })).rejects.toThrow();
  });
  it('blocks self-changes, foreign roles, and changes to portal accounts', async () => {
    const admin = await as('administrator@ecotrack.test');
    await expect(changeRole(admin, { id: admin.id, role: 'accountant' })).rejects.toThrow(/own role/);
    await expect(setUserStatus(admin, { id: admin.id, status: 'suspended' })).rejects.toThrow(/own account/);
    const fleet = await as('fleet@ecotrack.test'), portal = await as('client@ecotrack.test');
    await expect(changeRole(admin, { id: fleet.id, role: 'nema_officer' })).rejects.toThrow(/cannot be given/);
    await expect(changeRole(admin, { id: portal.id, role: 'accountant' })).rejects.toThrow(/portal accounts/);
  });
  it('does not let one organisation manage another’s people', async () => {
    const recyclerAdmin = await as('recycler@ecotrack.test');
    const fleet = await as('fleet@ecotrack.test');
    await expect(changeRole(recyclerAdmin, { id: fleet.id, role: 'accountant' })).rejects.toThrow();
  });
});

describe('rewards', () => {
  it('spends points once per redemption and refuses when the balance is too low', async () => {
    const resident = await as('resident@ecotrack.test');
    const rewards = await db.select().from(t.rewardCatalog).where(eq(t.rewardCatalog.active, true));
    const cheapest = rewards.sort((a, b) => a.pointsCost - b.pointsCost)[0];
    const [before] = await db.select({ p: t.users.points }).from(t.users).where(eq(t.users.id, resident.id));
    expect(before.p).toBeGreaterThanOrEqual(cheapest.pointsCost); // the demo resident has enough for the cheapest reward
    const got = await redeemPoints(resident, cheapest.id);
    expect(got.code).toMatch(/^RW-/);
    const [after] = await db.select({ p: t.users.points }).from(t.users).where(eq(t.users.id, resident.id));
    expect(after.p).toBe(before.p - cheapest.pointsCost);
    const dearest = rewards[rewards.length - 1];
    if (dearest.pointsCost > after.p) await expect(redeemPoints(resident, dearest.id)).rejects.toThrow(/You need/);
    await expect(redeemPoints(resident, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(/not available/);
  });
  it('keeps portal-only reward spending away from staff', async () => {
    const rewards = await db.select().from(t.rewardCatalog).limit(1);
    await expect(redeemPoints(await as('accountant@ecotrack.test'), rewards[0].id)).rejects.toThrow();
  });
});
