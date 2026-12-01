'use client';
import * as React from 'react';
import { CircleCheck } from 'lucide-react';
import { QuickForm, type QField } from '@/components/quick-form';
import type { ActionState } from '@/server/action';

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** After sending, the form is replaced by a confirmation that stays on the page. A toast alone is gone in seconds, and a person who looked away would not know it worked. */
export function RequestAccessForm({ action, fields }: { action: Action; fields: QField[] }) {
  const [sent, setSent] = React.useState(false);
  if (sent) {
    return (
      <div role="status" className="flex items-start gap-3">
        <CircleCheck className="mt-0.5 size-6 shrink-0 text-ok" aria-hidden />
        <div>
          <h2 className="text-xl">Request received</h2>
          <p className="mt-1 text-sm text-muted">Thank you. We will email you within two working days. Check your spam folder if you do not hear from us.</p>
        </div>
      </div>
    );
  }
  return <QuickForm trap="website" action={action} submit="Send request" pending="Sending" cols={2} fields={fields} onDone={() => setSent(true)} />;
}
