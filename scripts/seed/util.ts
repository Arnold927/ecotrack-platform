/** Deterministic RNG so every seed run produces the same demo data. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Monday 00:00 UTC of the week containing d. */
export function mondayOf(d: Date): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - dow);
  return x;
}

export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
/** Nairobi is UTC+3 with no daylight saving. */
export const eat = (d: Date, hour: number, min = 0) => new Date(d.getTime() + (hour - 3) * 3600e3 + min * 60e3);

export const DEMO_PASSWORD = 'EcoTrack#2026';

import { eq } from 'drizzle-orm';
import { db, t } from '../../src/db';
import type { SessionUser } from '../../src/server/auth/session';
/** Loads a seeded user as the session object domain functions expect. */
export async function as(email: string): Promise<SessionUser> {
  const [r] = await db.select({ u: t.users, o: t.organizations }).from(t.users).leftJoin(t.organizations, eq(t.organizations.id, t.users.orgId)).where(eq(t.users.email, email));
  return { id: r.u.id, name: r.u.name, email: r.u.email, role: r.u.role, orgId: r.u.orgId, orgName: r.o?.name ?? null, orgType: r.o?.type ?? null, points: 0 };
}
