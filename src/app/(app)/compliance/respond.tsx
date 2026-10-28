'use client';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { respondCaseAction } from '@/app/actions/regulator';

export function RespondForm({ caseId }: { caseId: string }) {
  return (
    <ActionForm inlineError action={respondCaseAction} resetOnSuccess className="gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <input type="hidden" name="caseId" value={caseId} />
      <FormField name="note" label="Reply to NEMA"><Input placeholder="What you have done to fix this" /></FormField>
      <SubmitButton size="md" variant="secondary" pendingLabel="Sending">Send reply</SubmitButton>
    </ActionForm>
  );
}
