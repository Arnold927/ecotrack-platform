import { describe, it, expect } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, t } from '@/db';
import type { SessionUser } from '@/server/auth/session';
import { payableInvoices } from '@/server/finance/payable';
import { issueInvoice } from '@/server/finance/invoices';

async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}

describe('invoices addressed to your organisation', () => {
  it('lists what the producer was invoiced, tells it when a new one arrives, and shows nobody else’s', async () => {
    const producer = await as('producer@ecotrack.test');
    const nema = await as('nema@ecotrack.test');
    const before = await payableInvoices(producer);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((r) => r.kindLabel && r.issuer)).toBe(true);
    const inv = await db.transaction((tx) => issueInvoice(tx, { orgId: nema.orgId!, kind: 'penalty', billToName: producer.orgName!, payerOrgId: producer.orgId!, lines: [{ description: 'Late declaration', qty: 1, unitPrice: 7000 }], dueInDays: 30, userId: nema.id }));
    const after = await payableInvoices(producer);
    expect(after.length).toBe(before.length + 1);
    expect(after[0].id === inv.id || after.some((r) => r.id === inv.id)).toBe(true);
    const note = await db.select().from(t.notifications).where(and(eq(t.notifications.orgId, producer.orgId!), eq(t.notifications.href, '/fees')));
    expect(note.some((n) => n.title.includes(inv.number))).toBe(true);
    // Someone else's organisation does not see it.
    const recycler = await as('recycler@ecotrack.test');
    expect((await payableInvoices(recycler)).some((r) => r.id === inv.id)).toBe(false);
  });

  it('is closed to people who are not on the billed side', async () => {
    await expect(payableInvoices(await as('fleet@ecotrack.test'))).rejects.toThrow();
    await expect(payableInvoices(await as('collector@ecotrack.test'))).rejects.toThrow();
  });
});
