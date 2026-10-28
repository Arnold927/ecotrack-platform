import 'server-only';
import { z } from 'zod';
import { db, t, type Db, type Tx } from '@/db';
import { audit } from '../audit';
import { UserError } from '../errors';
import type { SessionUser } from '../auth/session';
import { ensure } from '../auth/guard';
import { DEFAULT_POLICY, policyProblem, type Policy } from '@/domain/epr';

export const policyInput = z.object({
  basis: z.enum(['shortfall', 'placed'], { errorMap: () => ({ message: 'Choose what the fee is charged on.' }) }),
  creditsOffset: z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean()),
  exemptBelowTonnes: z.coerce.number().min(0, 'Enter zero or more tonnes.').max(1_000_000),
  minimumFeeKes: z.coerce.number().min(0, 'Enter zero or more.').max(100_000_000),
});

/** The fee rules in force. Falls back to pay-or-prove defaults until a regulator saves their own. */
export async function getPolicy(ex: Db | Tx = db): Promise<Policy> {
  const [row] = await ex.select().from(t.eprPolicy).limit(1);
  if (!row) return DEFAULT_POLICY;
  return { basis: row.basis === 'placed' ? 'placed' : 'shortfall', creditsOffset: row.creditsOffset, exemptBelowTonnes: row.exemptBelowTonnes, minimumFeeKes: row.minimumFeeKes };
}

export async function savePolicy(user: SessionUser, raw: z.input<typeof policyInput>) {
  ensure(user, 'epr:regulate');
  const i = policyInput.parse(raw);
  const next: Policy = { basis: i.basis, creditsOffset: i.creditsOffset, exemptBelowTonnes: i.exemptBelowTonnes, minimumFeeKes: i.minimumFeeKes };
  const problem = policyProblem(next);
  if (problem) throw new UserError(problem);
  await db.transaction(async (tx) => {
    const from = await getPolicy(tx);
    await tx.insert(t.eprPolicy).values({ singleton: true, ...next, updatedAt: new Date(), updatedBy: user.id })
      .onConflictDoUpdate({ target: t.eprPolicy.singleton, set: { ...next, updatedAt: new Date(), updatedBy: user.id } });
    await audit({ orgId: user.orgId, userId: user.id, action: 'epr.policy_set', entity: 'epr_policy', entityId: 'policy', detail: { from, to: next } }, tx);
  });
  return next;
}
