import 'server-only';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { collectionCode, tagToken } from '@/domain/codes';
import { ensure } from '../auth/guard';

export const STREAMS = ['recyclable', 'organic', 'general', 'hazardous', 'ewaste'] as const;

export const collectionInput = z.object({
  clientRef: z.string().min(8).max(80),
  /** Generated on the phone so the paper tag can be printed before the pickup syncs. */
  tagToken: z.string().regex(/^T[A-HJKMNP-TV-Z2-9]{9}$/).optional().nullable(),
  stream: z.enum(STREAMS),
  weightKg: z.coerce.number().positive('Weight must be more than zero.').max(20000, 'That is more than a truck can carry. Check the weight.'),
  clientId: z.string().uuid().optional().nullable(),
  sourceName: z.string().max(120).optional().nullable(),
  material: z.string().max(120).optional().nullable(),
  vehicleId: z.string().uuid().optional().nullable(),
  lat: z.coerce.number().min(-90).max(90).optional().nullable(),
  lon: z.coerce.number().min(-180).max(180).optional().nullable(),
  accuracyM: z.coerce.number().min(0).max(100000).optional().nullable(),
  collectedAt: z.string().datetime().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});
export type CollectionInput = z.infer<typeof collectionInput>;

const MAX_BACKLOG_DAYS = 30;

/**
 * Record one pickup. Idempotent on (organisation, clientRef): a phone that retries after a dropped connection
 * gets the original record back instead of creating a duplicate.
 */
export async function recordCollection(user: SessionUser, raw: z.input<typeof collectionInput>) {
  ensure(user, 'collections:write');
  const input = collectionInput.parse(raw);
  if (!user.orgId) throw new UserError('Your account is not linked to an organisation.');
  const orgId = user.orgId;

  const [dup] = await db.select().from(t.collections).where(and(eq(t.collections.orgId, orgId), eq(t.collections.clientRef, input.clientRef))).limit(1);
  if (dup) return { row: dup, duplicate: true as const };

  const at = input.collectedAt ? new Date(input.collectedAt) : new Date();
  const now = Date.now();
  if (at.getTime() > now + 5 * 60_000) throw new UserError('The pickup time is in the future. Check the phone clock.');
  if (at.getTime() < now - MAX_BACKLOG_DAYS * 864e5) throw new UserError(`Pickups older than ${MAX_BACKLOG_DAYS} days cannot be added. Contact your administrator.`);

  let sourceName = input.sourceName ?? null;
  if (input.clientId) {
    const [c] = await db.select({ id: t.clients.id, name: t.clients.name }).from(t.clients).where(and(eq(t.clients.id, input.clientId), eq(t.clients.orgId, orgId))).limit(1);
    if (!c) throw new UserError('That client is not in your organisation.');
    sourceName ??= c.name;
  }
  if (input.vehicleId) {
    const [v] = await db.select({ id: t.vehicles.id }).from(t.vehicles).where(and(eq(t.vehicles.id, input.vehicleId), eq(t.vehicles.orgId, orgId))).limit(1);
    if (!v) throw new UserError('That vehicle is not in your organisation.');
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const row = await db.transaction(async (tx) => {
        const [r] = await tx.insert(t.collections).values({
          code: collectionCode(at), orgId, clientId: input.clientId ?? null, sourceName, collectorId: user.id, vehicleId: input.vehicleId ?? null,
          stream: input.stream, material: input.material ?? null, weightKg: Math.round(input.weightKg * 1000) / 1000,
          lat: input.lat ?? null, lon: input.lon ?? null, accuracyM: input.accuracyM ?? null, collectedAt: at,
          clientRef: input.clientRef, tagToken: attempt === 0 && input.tagToken ? input.tagToken : tagToken(), notes: input.notes ?? null,
        }).returning();
        await audit({ orgId, userId: user.id, action: 'collection.recorded', entity: 'collection', entityId: r.id, detail: { code: r.code, stream: r.stream, weightKg: r.weightKg } }, tx);
        return r;
      });
      return { row, duplicate: false as const };
    } catch (e) {
      const msg = String((e as { cause?: { constraint?: string } }).cause?.constraint ?? '');
      if (msg === 'collection_clientref_uq') { // lost a race with a concurrent retry of the same record
        const [again] = await db.select().from(t.collections).where(and(eq(t.collections.orgId, orgId), eq(t.collections.clientRef, input.clientRef))).limit(1);
        if (again) return { row: again, duplicate: true as const };
      }
      if (msg === 'collection_code_uq' || msg === 'collection_tag_uq') continue; // random code collided, try another
      throw e;
    }
  }
  throw new UserError('Could not generate a unique code. Try again.');
}
