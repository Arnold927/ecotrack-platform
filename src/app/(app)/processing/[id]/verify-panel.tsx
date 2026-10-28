'use client';
import { ShieldCheck } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Textarea } from '@/components/ui/form';
import { verifyBatchAction, rejectBatchAction } from '@/app/actions/chain';

export function VerifyPanel({ batchId }: { batchId: string }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">You are checking this batch independently. Verifying issues the recovery credit and closes the manifest.</p>
      <ActionForm action={verifyBatchAction}><input type="hidden" name="batchId" value={batchId} /><SubmitButton variant="primary" pendingLabel="Verifying"><ShieldCheck /> Verify batch</SubmitButton></ActionForm>
      <details className="text-sm"><summary className="cursor-pointer text-muted hover:text-ink">Reject instead</summary>
        <ActionForm inlineError action={rejectBatchAction} className="mt-3"><input type="hidden" name="batchId" value={batchId} />
          <FormField name="reason" label="Why is it rejected?"><Textarea rows={2} /></FormField><SubmitButton variant="danger" pendingLabel="Rejecting">Reject batch</SubmitButton></ActionForm></details>
    </div>
  );
}
