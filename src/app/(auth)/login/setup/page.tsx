import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPending, getUser } from '@/server/auth/session';
import { setupDetails } from '@/server/auth/two-factor';
import { ROLE_LABEL } from '@/server/rbac';
import { homeFor } from '@/lib/nav';
import { Wordmark } from '@/components/logo';
import { LoginSetup } from '@/components/two-factor-panel';

export const metadata = { title: 'Set up two-step sign-in' };

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const u = await getUser();
  if (u) redirect(homeFor(u.role));
  const p = await getPending();
  if (!p) redirect('/login');
  if (p.stage === 'code') redirect('/login/code' + (sp.next ? `?next=${encodeURIComponent(sp.next)}` : ''));
  const d = await setupDetails(p.id);
  if (!d) {
    // Already set up, for example the page was reloaded after the code was accepted: the recovery codes are not shown a second time.
    return (
      <div className="flex min-h-dvh flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-10"><Link href="/" aria-label="EcoImpact home" className="inline-flex"><Wordmark /></Link></div>
          <h1 className="text-3xl">Two-step sign-in is on</h1>
          <p className="mt-2 text-muted">Sign in again and enter the code from your app. If you did not save your recovery codes, you can make new ones from your account page once you are in.</p>
          <p className="mt-6"><Link href="/login" className="font-medium underline underline-offset-2">Sign in</Link></p>
        </div>
      </div>
    );
  }
  const next = sp.next && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : homeFor(p.role);
  return (
    <div className="flex min-h-dvh flex-col justify-center px-6 py-12 sm:px-12">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-10"><Link href="/" aria-label="EcoImpact home" className="inline-flex"><Wordmark /></Link></div>
        <h1 className="text-3xl">Set up two-step sign-in</h1>
        <p className="mt-1 mb-8 text-muted">{ROLE_LABEL[p.role]} accounts must use a second step when signing in. It takes about two minutes, and you only do it once.</p>
        <LoginSetup qrSvg={d.qrSvg} secret={d.secret} next={next} />
        <p className="mt-8 text-sm"><Link href="/login" className="text-muted hover:text-ink">Cancel and go back to sign in</Link></p>
      </div>
    </div>
  );
}
