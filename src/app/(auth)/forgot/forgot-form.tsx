'use client';
import * as React from 'react';
import { CircleCheck } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { requestResetAction } from '@/app/actions/auth';

/** After sending, the form is replaced by a confirmation that stays on screen. A passing toast is easy to miss on a phone. */
export function ForgotForm() {
  const [sent, setSent] = React.useState(false);
  if (sent) {
    return (
      <div role="status" className="mt-8 grid gap-3">
        <p className="flex items-start gap-2 font-medium"><CircleCheck className="mt-0.5 size-5 shrink-0 text-ok" /> Check your email</p>
        <p className="text-sm text-muted">If that address has an account, a link to choose a new password is on its way. It works for one hour. If nothing arrives in a few minutes, look in your spam folder.</p>
        <button type="button" onClick={() => setSent(false)} className="w-fit text-sm underline">Use a different email</button>
      </div>
    );
  }
  return (
    <ActionForm inlineError action={requestResetAction} className="mt-8" onSuccess={() => setSent(true)}>
      <FormField name="email" label="Email"><Input type="email" autoComplete="username" autoFocus /></FormField>
      <SubmitButton size="lg" pendingLabel="Sending">Send reset link</SubmitButton>
    </ActionForm>
  );
}
