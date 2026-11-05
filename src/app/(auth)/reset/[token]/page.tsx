import Link from 'next/link';
import { Wordmark } from '@/components/logo';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { completeResetAction } from '@/app/actions/auth';
import { resetLinkIsValid } from '@/server/auth/service';
import { LinkProblem } from '@/components/link-problem';

export const metadata = { title: 'Choose a new password' };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await resetLinkIsValid(token))) return <LinkProblem title="This reset link can’t be used" action={{ href: '/forgot', label: 'Send a new link' }}>Reset links work once and expire after an hour. Ask for a new one and use the latest email.</LinkProblem>;
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-12">
      <Link href="/" aria-label="EcoImpact home" className="mb-10 inline-flex"><Wordmark /></Link>
      <h1 className="text-3xl">Choose a new password</h1>
      <p className="mt-1 text-muted">Use at least 10 characters with letters and numbers.</p>
      <ActionForm inlineError action={completeResetAction} className="mt-8">
        <input type="hidden" name="token" value={token} />
        <FormField name="password" label="New password"><Input type="password" autoComplete="new-password" autoFocus /></FormField>
        <SubmitButton size="lg" pendingLabel="Saving">Save password</SubmitButton>
      </ActionForm>
    </div>
  );
}
