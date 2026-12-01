import { describe, it, expect } from 'vitest';
import { and, eq, like } from 'drizzle-orm';
import { db, t } from '@/db';
import { runFleetAlerts } from '@/server/env/alerts';

const day = (n: number) => new Date(Date.now() + 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10);

describe('vehicle paper reminders', () => {
  it('announces an expired or expiring paper once, again for a new date, and ignores one far away', async () => {
    const [v] = await db.select().from(t.vehicles).where(eq(t.vehicles.status, 'active')).limit(1);
    const reg = v.reg;
    await db.update(t.vehicles).set({ nemaPermitExpiry: day(-1), inspectionExpiry: day(400), insuranceExpiry: day(400) }).where(eq(t.vehicles.id, v.id));
    // Other vehicles of the seed may also be due; count only this vehicle's.
    const mine = async () => (await db.select().from(t.notifications).where(and(eq(t.notifications.orgId, v.orgId), like(t.notifications.title, `${reg}:%`)))).length;
    const before = await mine();
    await runFleetAlerts();
    expect(await mine()).toBe(before + 1);
    const [n] = (await db.select().from(t.notifications).where(and(eq(t.notifications.orgId, v.orgId), like(t.notifications.title, `${reg}: NEMA permit%`))));
    expect(n.title).toBe(`${reg}: NEMA permit has expired`);
    expect(n.href).toBe('/fleet');
    expect(await runFleetAlerts()).toBe(0);
    // Renewed to a date a fortnight away: it is "about to expire" now, a new announcement.
    await db.update(t.vehicles).set({ nemaPermitExpiry: day(14) }).where(eq(t.vehicles.id, v.id));
    await runFleetAlerts();
    expect(await mine()).toBe(before + 2);
    // Renewed for a year: nothing more.
    await db.update(t.vehicles).set({ nemaPermitExpiry: day(365) }).where(eq(t.vehicles.id, v.id));
    expect(await runFleetAlerts()).toBe(0);
  });
});
