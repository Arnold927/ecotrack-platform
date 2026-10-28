'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import { UserError } from '@/server/errors';
import type { SessionUser } from '@/server/auth/session';
import { addProduct, productInput, registerInput, registerProducer, removeProduct, reviewProducer } from '@/server/epr/producers';
import { declareInput, reviewDeclaration, submitDeclaration } from '@/server/epr/declarations';
import { buyCredit, listCreditForSale, priceInput, unlistCredit } from '@/server/epr/market';
import { policyInput, savePolicy } from '@/server/epr/policy';
import { allocationInput, rateInput, saveAllocations, saveRate } from '@/server/epr/fund';
import { collectorInput, fulfilReward, markPaid, recordSubmission, redeemReward, registerCollector, submissionInput, verifySubmission } from '@/server/epr/informal';
import { applyInput, applyToOpportunity, closeOpportunity, decideApplication, oppInput, postOpportunity } from '@/server/epr/partners';
import { paymentInput, recordPayment } from '@/server/finance/payments';

const me = (u: SessionUser | null) => u!;
const payload = z.object({ payload: z.string().min(2) });
const toArray = (v: string | string[]) => (Array.isArray(v) ? v : [v]);
const paidSchema = z.object({ submissionIds: z.union([z.string().uuid(), z.array(z.string().uuid())]).transform(toArray), reference: z.string().max(40).optional() });
const json = <T,>(s: string): T => { try { return JSON.parse(s) as T; } catch { throw new UserError('The form data could not be read. Reload the page and try again.'); } };

export const registerProducerAction = formAction({ perm: 'epr:producer', schema: registerInput, async run(i, u) { await registerProducer(me(u), i); revalidatePath('/epr'); return { message: 'Registration sent to NEMA for approval.' }; } });
export const reviewProducerAction = formAction({ perm: 'epr:regulate', schema: z.object({ producerId: z.string().uuid(), decision: z.enum(['active', 'suspended', 'rejected']), note: z.string().max(300).optional() }), async run(i, u) { await reviewProducer(me(u), i.producerId, i.decision, i.note); revalidatePath('/epr/oversight'); return { message: 'Producer updated.' }; } });
export const addProductAction = formAction({ perm: 'epr:producer', schema: productInput, async run(i, u) { await addProduct(me(u), i); revalidatePath('/epr'); return { message: 'Product added.' }; } });
export const removeProductAction = formAction({ perm: 'epr:producer', schema: z.object({ productId: z.string().uuid() }), async run(i, u) { await removeProduct(me(u), i.productId); revalidatePath('/epr'); return { message: 'Product removed.' }; } });

export const submitDeclarationAction = formAction({
  perm: 'epr:producer', schema: payload,
  async run(i, u) { const d = await submitDeclaration(me(u), declareInput.parse(json(i.payload))); revalidatePath('/epr'); revalidatePath('/epr/credits'); redirect(`/epr?declared=${d.period}`); },
});
export const reviewDeclarationAction = formAction({ perm: 'epr:regulate', schema: z.object({ declarationId: z.string().uuid(), decision: z.enum(['approve', 'reject']), note: z.string().max(500).optional() }),
  async run(i, u) { const r = await reviewDeclaration(me(u), i.declarationId, i.decision, i.note); revalidatePath('/epr/oversight'); return { message: r.status === 'approved' ? (r.invoiceId ? 'Approved. The fee has been invoiced.' : 'Approved. No fee is due.') : 'Sent back to the producer.' }; } });

export const listCreditAction = formAction({ perm: 'credits:trade', schema: priceInput, async run(i, u) { await listCreditForSale(me(u), i.creditId, i.pricePerTonneKes); revalidatePath('/epr/credits'); return { message: 'Credit listed for sale.' }; } });
export const unlistCreditAction = formAction({ perm: 'credits:trade', schema: z.object({ creditId: z.string().uuid() }), async run(i, u) { await unlistCredit(me(u), i.creditId); revalidatePath('/epr/credits'); return { message: 'Credit taken off the market.' }; } });
export const buyCreditAction = formAction({ perm: 'credits:trade', schema: z.object({ creditId: z.string().uuid() }), async run(i, u) { const r = await buyCredit(me(u), i.creditId); revalidatePath('/epr/credits'); return { message: `Purchased. Invoice ${r.invoiceNumber} for KES ${r.total.toLocaleString('en-KE')} has been issued.` }; } });

export const saveRateAction = formAction({ perm: 'epr:regulate', schema: rateInput, async run(i, u) { await saveRate(me(u), i); revalidatePath('/epr/oversight'); revalidatePath('/epr'); return { message: 'Rate saved. It applies to declarations from now on.' }; } });
export const savePolicyAction = formAction({ perm: 'epr:regulate', schema: policyInput, async run(i, u) { await savePolicy(me(u), i); revalidatePath('/epr/oversight'); revalidatePath('/epr'); revalidatePath('/epr/declare'); return { message: 'Fee rules saved. They apply to declarations from now on; declarations already sent keep their figures.' }; } });
export const saveAllocationsAction = formAction({ perm: 'epr:regulate', schema: payload, async run(i, u) { await saveAllocations(me(u), allocationInput.parse(json(i.payload))); revalidatePath('/epr/fund'); return { message: 'Allocation saved.' }; } });

export const registerCollectorAction = formAction({ perm: 'informal:manage', schema: collectorInput, async run(i, u) { await registerCollector(me(u), i); revalidatePath('/informal'); return { message: 'Collector registered.' }; } });
export const recordSubmissionAction = formAction({ perm: 'informal:manage', schema: submissionInput, async run(i, u) { await recordSubmission(me(u), i); revalidatePath('/informal'); return { message: 'Delivery recorded. The receiving facility will confirm the weight.' }; } });
export const verifySubmissionAction = formAction({ perm: 'informal:manage', schema: z.object({ submissionId: z.string().uuid(), decision: z.enum(['verify', 'reject']) }), async run(i, u) { const r = await verifySubmission(me(u), i.submissionId, i.decision); revalidatePath('/informal'); return { message: i.decision === 'verify' ? `Confirmed. KES ${r.payoutKes.toLocaleString('en-KE')} and ${r.points} points earned.` : 'Delivery rejected.' }; } });
export const markPaidAction = formAction({ perm: 'informal:manage', schema: paidSchema, async run(i, u) { const r = await markPaid(me(u), i.submissionIds, i.reference); revalidatePath('/informal'); return { message: `Marked as paid: KES ${r.total.toLocaleString('en-KE')}.` }; } });
export const redeemRewardAction = formAction({ perm: 'informal:manage', schema: z.object({ collectorId: z.string().uuid(), rewardId: z.string().uuid() }), async run(i, u) { await redeemReward(me(u), i.collectorId, i.rewardId); revalidatePath('/informal'); return { message: 'Reward requested.' }; } });
export const fulfilRewardAction = formAction({ perm: 'informal:manage', schema: z.object({ redemptionId: z.string().uuid(), reference: z.string().max(40).optional() }), async run(i, u) { await fulfilReward(me(u), i.redemptionId, i.reference); revalidatePath('/informal'); return { message: 'Reward fulfilled.' }; } });

export const postOpportunityAction = formAction({ perm: 'partners:manage', schema: oppInput, async run(i, u) { await postOpportunity(me(u), i); revalidatePath('/partners'); return { message: 'Opportunity posted.' }; } });
export const closeOpportunityAction = formAction({ perm: 'partners:manage', schema: z.object({ id: z.string().uuid() }), async run(i, u) { await closeOpportunity(me(u), i.id); revalidatePath('/partners'); return { message: 'Closed.' }; } });
export const applyOpportunityAction = formAction({ perm: 'partners:manage', schema: applyInput, async run(i, u) { await applyToOpportunity(me(u), i); revalidatePath('/partners'); return { message: 'Application sent.' }; } });
export const decidePartnerAction = formAction({ perm: 'partners:manage', schema: z.object({ applicationId: z.string().uuid(), decision: z.enum(['accepted', 'declined']) }), async run(i, u) { await decideApplication(me(u), i.applicationId, i.decision); revalidatePath('/partners'); return { message: `Application ${i.decision}.` }; } });

export const recordPaymentAction = formAction({ schema: paymentInput, async run(i, u) { await recordPayment(me(u), i); revalidatePath('/finance'); revalidatePath('/finance/invoices'); revalidatePath('/enforcement'); revalidatePath('/epr/oversight'); return { message: 'Payment recorded.' }; } });
