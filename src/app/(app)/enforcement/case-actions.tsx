'use client';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { advanceCaseAction } from '@/app/actions/regulator';

const LABEL: Record<string, string> = { issue_notice: 'Issue notice', invoice_penalty: 'Invoice penalty', escalate: 'Escalate', waive: 'Waive penalty', resolve: 'Mark resolved' };

export function CaseActions({ caseId, allowed, hasPenalty }: { caseId: string; allowed: string[]; hasPenalty: boolean }) {
  return (
    <ActionForm inlineError action={advanceCaseAction} resetOnSuccess className="gap-2">
      <input type="hidden" name="caseId" value={caseId} />
      <FormField name="note" label="Note"><Input placeholder="Required to waive or resolve" /></FormField>
      <div className="flex flex-wrap gap-2">
        {allowed.filter((a) => a !== 'invoice_penalty' || hasPenalty).map((a) => (
          <SubmitButton key={a} name="action" value={a} size="sm" variant={a === 'resolve' ? 'primary' : a === 'escalate' ? 'danger' : 'secondary'}>{LABEL[a]}</SubmitButton>
        ))}
      </div>
    </ActionForm>
  );
}
