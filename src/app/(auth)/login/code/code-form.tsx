'use client';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { verifyCodeAction } from '@/app/actions/auth';

export function CodeForm({ next }: { next?: string }) {
  return (
    <ActionForm inlineError action={verifyCodeAction} className="mt-8">
      {next && <input type="hidden" name="next" value={next} />}
      <FormField name="code" label="Code" hint="Six digits from the app, or a recovery code."><Input autoFocus inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" className="num text-lg tracking-widest" /></FormField>
      <SubmitButton size="lg" variant="primary" pendingLabel="Checking">Continue</SubmitButton>
    </ActionForm>
  );
}
