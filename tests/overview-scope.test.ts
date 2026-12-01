import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { verifiedRecovery } from '@/server/queries/overview';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('verified recovery on the overview', () => {
  it('counts a collector\'s loads that a recycler processed and verified, not only batches its own organisation owns', async () => {
    const collector = await as('administrator@ecotrack.test');
    const recycler = await as('recycler@ecotrack.test');
    const mine = await verifiedRecovery(collector);
    expect(mine.batches).toBeGreaterThan(0);
    expect(mine.outputKg).toBeGreaterThan(0);
    // The recycler that did the processing still sees its own batches, and nobody sees another collector's.
    expect((await verifiedRecovery(recycler)).batches).toBeGreaterThan(0);
    const other = await as('hotel@ecotrack.test');
    expect((await verifiedRecovery(other)).batches).toBe(0);
  });
});
