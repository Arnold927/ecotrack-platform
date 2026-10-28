import 'server-only';
import { and, desc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { ownOrg } from '../scope';
import { notify } from '../notify';
import { randomToken, sha256, safeEqual } from '../crypto';
import { binStatus, hoursToFull } from '@/domain/routing';

export const binInput = z.object({
  code: z.string().min(2, 'Give the bin a code.').max(20).transform((s) => s.toUpperCase().trim()),
  location: z.string().min(3, 'Say where the bin is.').max(120),
  lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180),
  stream: z.enum(['general', 'recyclable', 'organic', 'hazardous', 'ewaste']),
  capacityKg: z.coerce.number().min(10).max(5000).default(240),
});

const newKey = () => 'ebk_' + randomToken(24);

/** The sensor key is shown once. Only its hash is stored. */
export async function createBin(user: SessionUser, raw: z.input<typeof binInput>) {
  ensure(user, 'fleet:write');
  const i = binInput.parse(raw);
  if (!user.orgId) throw new UserError('Only organisation accounts can add bins.');
  const [dup] = await db.select({ id: t.bins.id }).from(t.bins).where(and(eq(t.bins.orgId, user.orgId), eq(t.bins.code, i.code)));
  if (dup) throw new UserError(`Bin ${i.code} already exists.`);
  const key = newKey();
  const [b] = await db.insert(t.bins).values({ ...i, orgId: user.orgId, status: 'offline', apiKeyHash: sha256(key) }).returning();
  await audit({ orgId: user.orgId, userId: user.id, action: 'bin.created', entity: 'bin', entityId: b.id, detail: { code: b.code } });
  return { bin: b, key };
}

export async function rotateBinKey(user: SessionUser, id: string) {
  ensure(user, 'fleet:write');
  const key = newKey();
  const [b] = await db.update(t.bins).set({ apiKeyHash: sha256(key) }).where(and(eq(t.bins.id, id), ownOrg(user, t.bins.orgId))).returning();
  if (!b) throw new UserError('Bin not found.');
  await audit({ orgId: b.orgId, userId: user.id, action: 'bin.key_rotated', entity: 'bin', entityId: b.id });
  return { bin: b, key };
}

export const readingInput = z.object({ code: z.string().min(1).max(20), fillPct: z.number().int().min(0).max(100), batteryPct: z.number().int().min(0).max(100).optional(), at: z.string().datetime().optional() });

/**
 * A sensor reading. The sensor identifies itself with the bin's key; the code must match that key, so one bin's key cannot report for another.
 * Crossing 85% tells the operator once, not on every reading while the bin stays full.
 */
export async function ingestReading(apiKey: string, raw: unknown) {
  const i = readingInput.parse(raw);
  const hash = sha256(apiKey);
  const [bin] = await db.select().from(t.bins).where(and(eq(t.bins.code, i.code.toUpperCase()), eq(t.bins.apiKeyHash, hash)));
  if (!bin || !bin.apiKeyHash || !safeEqual(bin.apiKeyHash, hash)) throw new UserError('Unknown bin or key.');
  const at = i.at ? new Date(i.at) : new Date();
  if (at.getTime() > Date.now() + 5 * 60e3) throw new UserError('Reading is dated in the future.');
  return db.transaction(async (tx) => {
    await tx.insert(t.binReadings).values({ binId: bin.id, fillPct: i.fillPct, batteryPct: i.batteryPct ?? null, at });
    const latest = !bin.lastReadingAt || at >= bin.lastReadingAt;
    const status = binStatus(i.fillPct, at);
    if (latest) await tx.update(t.bins).set({ fillPct: i.fillPct, lastReadingAt: at, status }).where(eq(t.bins.id, bin.id));
    if (latest && i.fillPct >= 85 && bin.fillPct < 85) await notify({ orgId: bin.orgId, title: `Bin ${bin.code} is full`, body: `${bin.location}, ${i.fillPct}% full.`, href: '/bins', kind: 'bin' }, tx);
    if (latest && i.batteryPct != null && i.batteryPct <= 15) await notify({ orgId: bin.orgId, title: `Bin ${bin.code} sensor battery low`, body: `${i.batteryPct}% left.`, href: '/bins', kind: 'bin' }, tx);
    return { code: bin.code, status };
  });
}

/** Marks a bin emptied after a pickup. */
export async function markEmptied(user: SessionUser, id: string) {
  ensure(user, 'fleet:write');
  const [b] = await db.update(t.bins).set({ fillPct: 0, status: 'ok', lastReadingAt: new Date() }).where(and(eq(t.bins.id, id), ownOrg(user, t.bins.orgId))).returning();
  if (!b) throw new UserError('Bin not found.');
  await db.insert(t.binReadings).values({ binId: b.id, fillPct: 0 });
  await audit({ orgId: b.orgId, userId: user.id, action: 'bin.emptied', entity: 'bin', entityId: b.id });
}

export async function binsOverview(user: SessionUser) {
  ensure(user, 'fleet:read');
  const bins = await db.select().from(t.bins).where(ownOrg(user, t.bins.orgId)).orderBy(desc(t.bins.fillPct), t.bins.code);
  const since = new Date(Date.now() - 36 * 3600e3);
  const readings = await db.select({ binId: t.binReadings.binId, at: t.binReadings.at, fillPct: t.binReadings.fillPct }).from(t.binReadings).where(gte(t.binReadings.at, since));
  const now = new Date();
  return bins.map((b) => ({ ...b, status: binStatus(b.fillPct, b.lastReadingAt, now), hoursToFull: hoursToFull(readings.filter((r) => r.binId === b.id)), apiKeyHash: undefined }));
}
