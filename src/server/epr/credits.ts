import 'server-only';
import { UserError } from '../errors';
import { eq } from 'drizzle-orm';
import { t, type Tx } from '@/db';
import { audit } from '../audit';

/** Recovery credits exist only for verified output: one credit per verified batch, sized in tonnes of material actually recovered. */
export async function mintCreditForBatch(tx: Tx, batch: typeof t.processingBatches.$inferSelect, actorId: string | null) {
  if (batch.status !== 'verified') throw new UserError('Credits can only be minted from verified batches.');
  if (!(batch.outputKg > 0) || batch.stream === 'general') return null;
  const [existing] = await tx.select().from(t.recoveryCredits).where(eq(t.recoveryCredits.batchId, batch.id));
  if (existing) return existing;
  const tonnes = Math.round(batch.outputKg) / 1000;
  const serial = `RC-${new Date().getUTCFullYear()}-${batch.code.replace('BAT-', '')}`;
  const [c] = await tx.insert(t.recoveryCredits).values({
    serial, recyclerOrgId: batch.orgId, batchId: batch.id, material: batch.material, tonnes, ownerOrgId: batch.orgId, status: 'issued',
  }).returning();
  await tx.insert(t.creditTransactions).values({ creditId: c.id, type: 'issued', toOrgId: batch.orgId });
  await audit({ orgId: batch.orgId, userId: actorId, action: 'credit.issued', entity: 'credit', entityId: c.id, detail: { serial, tonnes, batch: batch.code } }, tx);
  return c;
}
