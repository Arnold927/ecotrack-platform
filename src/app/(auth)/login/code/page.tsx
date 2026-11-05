import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getPending, getUser } from '@/server/auth/session';
import { homeFor } from '@/lib/nav';
import { Wordmark } from '@/components/logo';
import { CodeForm } from './code-form';

export const metadata = { title: 'Enter your code' };

export default async function CodePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const u = await getUser();
  if (u) redirect(homeFor(u.role));
  const p = await getPending();
  if (!p) redirect('/login');
  if (p.stage === 'enrol') redirect('/login/setup' + (sp.next ? `?next=${encodeURIComponent(sp.next)}` : ''));
  return (
    <div className="flex min-h-dvh flex-col justify-center px-6 py-12 sm:px-12">
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-10"><Link href="/" aria-label="EcoImpact home" className="inline-flex"><Wordmark /></Link></div>
        <h1 className="text-3xl">Enter your code</h1>
        <p className="mt-1 text-muted">Open your authenticator app and type the 6-digit code for EcoImpact.</p>
        <CodeForm next={sp.next} />
        <p className="mt-8 text-sm text-muted">Lost your phone? Type one of your recovery codes instead. If you have none, ask your administrator to reset your two-step sign-in. <Link href="/help" className="underline underline-offset-2">Get help</Link></p>
        <p className="mt-4 text-sm"><Link href="/login" className="text-muted hover:text-ink">Back to sign in</Link></p>
      </div>
    </div>
  );
}
