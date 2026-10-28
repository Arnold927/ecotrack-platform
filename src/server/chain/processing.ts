import 'server-only';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, t } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { notify } from '../notify';
import { batchCode, verifyToken } from '@/domain/codes';
import { computeBatch, validateBatch } from '@/domain/carbon';
import { mintCreditForBatch } from '../epr/credits';
import { ensure } from '../auth/guard';

export const batchInput = z.object({
  manifestId: z.string().uuid('Choose a delivered load.'),
  material: z.string().min(2, 'Name the material.').max(120),
  method: z.string().min(2, 'Say how it was processed.').max(120),
  receivedKg: z.coerce.number().positive('Enter the weight taken into this batch.'),
  outputKg: z.coerce.number().min(0, 'Output cannot be negative.'),
  residueKg: z.coerce.number().min(0, 'Residue cannot be negative.'),
  outputProduct: z.string().max(120).optional(),
  residueReason: z.string().max(200).optional(),
  energyKwh: z.coerce.number().min(0).optional(),
  factorKey: z.string().max(60).optional(),
});

const DEFAULT_FACTOR: Record<string, string> = { organic: 'organic_compost', recyclable: 'mixed_recyclables', ewaste: 'ewaste' };

export async function recordBatch(user: SessionUser, raw: z.input<typeof batchInput>) {
  ensure(user, 'processing:write');
  const input = batchInput.parse(raw);
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, input.manifestId)).for('update');
    if (!m) throw new UserError('Manifest not found.');
    const [fac] = await tx.select().from(t.facilities).where(eq(t.facilities.id, m.destinationFacilityId));
    if (user.role !== 'platform_admin' && fac.orgId !== user.orgId) throw new UserError('This load was delivered to a different facility.');
    if (m.status !== 'delivered') throw new UserError(m.status === 'in_transit' ? 'Weigh the load in before recording processing.' : `This manifest is ${m.status.replace('_', ' ')}.`);
    if (fac.type === 'landfill') throw new UserError('Disposal sites do not record processing batches. Confirm disposal on the manifest instead.');

    const [{ taken }] = await tx.select({ taken: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}), 0)` }).from(t.processingBatches).where(eq(t.processingBatches.manifestId, m.id));
    const remaining = (m.receivedKg ?? 0) - Number(taken);
    if (input.receivedKg > remaining * 1.005) throw new UserError(`Only ${remaining.toFixed(1)} kg of this load is left to process.`);

    const issue = validateBatch(input);
    if (issue) throw new UserError(issue.message);

    const key = input.factorKey || DEFAULT_FACTOR[m.stream];
    const [factor] = key ? await tx.select().from(t.emissionFactors).where(eq(t.emissionFactors.key, key)) : [];
    const res = computeBatch({ receivedKg: input.receivedKg, outputKg: input.outputKg, residueKg: input.residueKg, factor });
    const now = new Date();
    const [b] = await tx.insert(t.processingBatches).values({
      code: batchCode(now), orgId: fac.orgId, facilityId: fac.id, manifestId: m.id, supplierName: null, stream: m.stream,
      material: input.material, receivedKg: input.receivedKg, method: input.method, outputProduct: input.outputProduct ?? null,
      outputKg: input.outputKg, residueKg: input.residueKg, residueReason: input.residueReason ?? null, energyKwh: input.energyKwh ?? 0,
      diversionRate: res.diversionRate, co2eAvoidedKg: res.co2eAvoidedKg, ecoGrade: res.ecoGrade, status: 'processed',
      processedBy: user.id, processedAt: now, verifyToken: verifyToken(),
    }).returning();
    await audit({ orgId: fac.orgId, userId: user.id, action: 'batch.recorded', entity: 'batch', entityId: b.id, detail: { code: b.code, receivedKg: b.receivedKg, outputKg: b.outputKg, residueKg: b.residueKg, diversion: res.diversionRate, co2eAvoidedKg: res.co2eAvoidedKg, factor: factor?.key ?? null } }, tx);
    await notify({ orgId: m.orgId, title: `${m.code} processed`, body: `${b.outputKg} kg recovered, ${(res.diversionRate * 100).toFixed(0)}% diverted from disposal. Awaiting verification.`, href: `/processing/${b.id}`, kind: 'processed' }, tx);
    return b;
  });
}

/**
 * Independent verification. The verifier cannot be the organisation that processed the batch.
 * Verifying closes the manifest, marks its pickups processed and mints the recovery credit.
 */
export async function verifyBatch(user: SessionUser, batchId: string) {
  ensure(user, 'processing:verify');
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.processingBatches).where(eq(t.processingBatches.id, batchId)).for('update');
    if (!b) throw new UserError('Batch not found.');
    if (b.status !== 'processed') throw new UserError(b.status === 'verified' ? 'This batch is already verified.' : 'Only processed batches can be verified.');
    if (user.role !== 'platform_admin' && user.orgId === b.orgId) throw new UserError('A batch must be verified by someone outside the organisation that processed it.');

    const now = new Date();
    const [v] = await tx.update(t.processingBatches).set({ status: 'verified', verifiedBy: user.id, verifiedAt: now }).where(eq(t.processingBatches.id, b.id)).returning();

    if (b.manifestId) {
      const [m] = await tx.select().from(t.manifests).where(eq(t.manifests.id, b.manifestId));
      const [{ done }] = await tx.select({ done: sql<string>`coalesce(sum(${t.processingBatches.receivedKg}), 0)` }).from(t.processingBatches)
        .where(and(eq(t.processingBatches.manifestId, b.manifestId), eq(t.processingBatches.status, 'verified')));
      if (m && Number(done) >= (m.receivedKg ?? 0) * 0.995) {
        await tx.update(t.manifests).set({ status: 'verified', verifiedAt: now }).where(eq(t.manifests.id, m.id));
        await tx.update(t.collections).set({ status: 'processed' }).where(eq(t.collections.manifestId, m.id));
      }
    }
    const credit = await mintCreditForBatch(tx, v, user.id);
    await audit({ orgId: user.orgId, userId: user.id, action: 'batch.verified', entity: 'batch', entityId: b.id, detail: { code: b.code, creditSerial: credit?.serial ?? null } }, tx);
    await notify({ orgId: b.orgId, title: `${b.code} verified`, body: credit ? `Credit ${credit.serial} issued for ${credit.tonnes} t.` : 'Verified.', href: `/processing/${b.id}`, kind: 'verified' }, tx);
    return v;
  });
}

export async function rejectBatch(user: SessionUser, batchId: string, reason: string) {
  ensure(user, 'processing:verify');
  if (reason.trim().length < 5) throw new UserError('Say why the batch is rejected.');
  return db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.processingBatches).where(eq(t.processingBatches.id, batchId)).for('update');
    if (!b || b.status !== 'processed') throw new UserError('Only processed batches can be rejected.');
    if (user.role !== 'platform_admin' && user.orgId === b.orgId) throw new UserError('A batch must be reviewed by someone outside the organisation that processed it.');
    await tx.update(t.processingBatches).set({ status: 'rejected', residueReason: `${b.residueReason ?? ''} | Rejected: ${reason.trim()}`.replace(/^ \| /, '') }).where(eq(t.processingBatches.id, b.id));
    await audit({ orgId: user.orgId, userId: user.id, action: 'batch.rejected', entity: 'batch', entityId: b.id, detail: { code: b.code, reason: reason.trim() } }, tx);
    await notify({ orgId: b.orgId, title: `${b.code} rejected`, body: reason.trim(), href: `/processing/${b.id}`, kind: 'rejected' }, tx);
  });
}
