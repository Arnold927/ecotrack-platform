import Link from 'next/link';
import { LinkProblem } from '@/components/link-problem';
import { Wordmark } from '@/components/logo';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { acceptInviteAction } from '@/app/actions/auth';
import { findInvite } from '@/server/auth/service';
import { ROLE_LABEL } from '@/server/rbac';

export const metadata = { title: 'Join your team' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await findInvite(token);
  if (!inv) return <LinkProblem title="This invitation can’t be used">It has expired or was already used to create an account. Ask the person who invited you to send a new one.</LinkProblem>;
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-12">
      <Link href="/" aria-label="EcoImpact home" className="mb-10 inline-flex"><Wordmark /></Link>
      <h1 className="text-3xl">Join {inv.orgName}</h1>
      <p className="mt-1 text-muted">You are invited as {ROLE_LABEL[inv.i.role].toLowerCase()} using {inv.i.email}.</p>
      <ActionForm inlineError action={acceptInviteAction} className="mt-8">
        <input type="hidden" name="token" value={token} />
        <FormField name="name" label="Your full name"><Input autoComplete="name" autoFocus /></FormField>
        <FormField name="password" label="Password" hint="At least 10 characters with letters and numbers."><Input type="password" autoComplete="new-password" /></FormField>
        <SubmitButton size="lg" pendingLabel="Creating account">Create account</SubmitButton>
      </ActionForm>
    </div>
  );
}
