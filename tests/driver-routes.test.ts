import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { canOpen } from '@/lib/nav';
import { routeDetail, routesOverview, startRoute } from '@/server/fleet/routes';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('a driver and their routes', () => {
  it('opens Routes, and nothing else of the fleet, in the menu and by address', () => {
    expect(canOpen('waste_collector', 'operator', '/routes')).toBe(true);
    expect(canOpen('waste_collector', 'operator', '/routes/abc')).toBe(true);
    for (const p of ['/fleet', '/fleet/live', '/bins', '/finance']) expect(canOpen('waste_collector', 'operator', p)).toBe(false);
    expect(canOpen('client_user', 'operator', '/routes')).toBe(false);
  });

  it('sees only the routes assigned to them, with no fleet lists', async () => {
    const mine = await as('collector@ecotrack.test');
    const other = await as('collector2@ecotrack.test');
    const d = await routesOverview(mine);
    expect(d.routes.length).toBeGreaterThan(0);
    expect(d.routes.every((x) => x.r.driverId === mine.id)).toBe(true);
    expect(d.vehicles).toEqual([]); expect(d.clients).toEqual([]); expect(d.bins).toEqual([]); expect(d.requests).toEqual([]);
    // Another driver's route is not found, and cannot be started.
    const theirs = (await routesOverview(other)).routes.find((x) => x.r.status === 'planned')!;
    expect(theirs).toBeTruthy();
    expect(await routeDetail(mine, theirs.r.id)).toBeNull();
    await expect(startRoute(mine, theirs.r.id)).rejects.toThrow(/another driver/);
    // Their own opens.
    const own = d.routes.find((x) => x.r.status === 'planned')!;
    expect((await routeDetail(mine, own.r.id))?.r.id).toBe(own.r.id);
  });

  it('keeps the whole picture for the fleet manager', async () => {
    const fm = await as('fleet@ecotrack.test');
    const d = await routesOverview(fm);
    expect(new Set(d.routes.map((x) => x.r.driverId)).size).toBeGreaterThan(1);
    expect(d.vehicles.length).toBeGreaterThan(0);
  });
});
