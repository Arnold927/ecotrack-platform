'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { formAction } from '@/server/action';
import { createManifest, createManifestInput, receiveManifest, receiveInput, disputeManifest, resolveDispute, confirmDisposal } from '@/server/chain/manifests';
import { recordBatch, batchInput, verifyBatch, rejectBatch } from '@/server/chain/processing';
import type { SessionUser } from '@/server/auth/session';

const me = (u: SessionUser | null) => u!;

export const createManifestAction = formAction({
  perm: 'manifests:write', schema: createManifestInput,
  async run(i, u) { const m = await createManifest(me(u), i); revalidatePath('/manifests'); redirect(`/manifests/${m.id}`); },
});

export const receiveAction = formAction({
  perm: 'manifests:receive', schema: receiveInput,
  async run(i, u) {
    const r = await receiveManifest(me(u), i);
    revalidatePath('/receiving'); revalidatePath(`/manifests/${i.manifestId}`);
    const v = r.variancePct;
    return { message: Math.abs(v) > 5 ? `Received. Weight differs from the declared load by ${v > 0 ? '+' : ''}${v}%.` : 'Load received and signed.', data: { variancePct: v } };
  },
});

export const disputeAction = formAction({
  schema: z.object({ manifestId: z.string().uuid(), reason: z.string().min(5, 'Say what is wrong in a few words.') }),
  async run(i, u) { await disputeManifest(me(u), i.manifestId, i.reason); revalidatePath(`/manifests/${i.manifestId}`); return { message: 'Manifest marked as disputed. The other parties have been told.' }; },
});

export const resolveDisputeAction = formAction({
  schema: z.object({ manifestId: z.string().uuid(), outcome: z.enum(['delivered', 'cancelled']), note: z.string().min(3, 'Add a short note.') }),
  async run(i, u) { await resolveDispute(me(u), i.manifestId, i.outcome, i.note); revalidatePath(`/manifests/${i.manifestId}`); return { message: 'Dispute resolved.' }; },
});

export const confirmDisposalAction = formAction({
  perm: 'manifests:receive', schema: z.object({ manifestId: z.string().uuid() }),
  async run(i, u) { await confirmDisposal(me(u), i.manifestId); revalidatePath(`/manifests/${i.manifestId}`); return { message: 'Disposal confirmed and the record is closed.' }; },
});

export const recordBatchAction = formAction({
  perm: 'processing:write', schema: batchInput,
  async run(i, u) { const b = await recordBatch(me(u), i); revalidatePath('/processing'); redirect(`/processing/${b.id}`); },
});

export const verifyBatchAction = formAction({
  perm: 'processing:verify', schema: z.object({ batchId: z.string().uuid() }),
  async run(i, u) { await verifyBatch(me(u), i.batchId); revalidatePath(`/processing/${i.batchId}`); revalidatePath('/processing'); return { message: 'Batch verified. The recovery credit has been issued.' }; },
});

export const rejectBatchAction = formAction({
  perm: 'processing:verify', schema: z.object({ batchId: z.string().uuid(), reason: z.string().min(5, 'Say why in a few words.') }),
  async run(i, u) { await rejectBatch(me(u), i.batchId, i.reason); revalidatePath(`/processing/${i.batchId}`); return { message: 'Batch rejected. The processor has been told.' }; },
});
