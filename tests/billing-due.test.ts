import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { runBilling, unbilledClients } from '@/server/business/clients';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('the monthly billing reminder', () => {
  it('counts clients with no invoice for the month, and drops to zero once billing has run', async () => {
    const accountant = await as('accountant@ecotrack.test');
    const before = await unbilledClients(accountant.orgId!, '2099-01');
    expect(before.n).toBeGreaterThan(0);
    await runBilling(accountant, '2099-01');
    expect((await unbilledClients(accountant.orgId!, '2099-01')).n).toBe(0);
  });

  it('says nothing for an organisation with no clients', async () => {
    const recycler = await as('recycler@ecotrack.test');
    expect((await unbilledClients(recycler.orgId!, '2099-01')).n).toBe(0);
  });
});
