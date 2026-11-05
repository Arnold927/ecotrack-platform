import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getUser } from '@/server/auth/session';
import { homeFor } from '@/lib/nav';
import { Wordmark } from '@/components/logo';
import { ChainRibbon } from '@/components/chain-ribbon';
import { LoginForm } from './login-form';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; as?: string }> }) {
  const sp = await searchParams;
  const u = await getUser();
  if (u) redirect(homeFor(u.role));
  const demo = process.env.DEMO_LOGINS === '1';
  return (
    <div className="grid grid-cols-1 min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <section className="hidden bg-primary p-12 text-primary-fg lg:flex lg:flex-col lg:justify-between" aria-hidden>
        <div className="flex items-center gap-2 [--logo-notch:hsl(var(--primary))] [--logo-tile:#fff]"><Wordmark className="[&_span]:text-primary-fg" /></div>
        <div>
          <p className="display max-w-[16ch] text-5xl font-bold leading-[1.02]">Every kilogram, traced to where it ended up.</p>
          <div className="ticket mt-10 max-w-md text-ink [--notch-y:5.25rem]">
            <div className="flex items-baseline justify-between px-5 pb-3 pt-4">
              <div><p className="text-sm text-muted">Manifest</p><p className="display text-xl font-bold">Nyali circuit, week 3</p></div>
              <p className="num text-right"><span className="display text-3xl font-bold">386</span> <span className="text-muted">kg</span></p>
            </div>
            <div className="perforation mx-3" />
            <div className="px-5 py-5">
              <ChainRibbon steps={[
                { label: 'Collected', state: 'done' }, { label: 'Manifest', state: 'done' }, { label: 'Weighed', state: 'done' },
                { label: 'Processed', state: 'done' }, { label: 'Verified', state: 'current' },
              ]} className="!grid-flow-col [&_li]:flex-col [&_p]:text-xs" />
            </div>
          </div>
        </div>
        <p className="max-w-[48ch] text-sm text-primary-fg">Built for operators, recyclers, city and national regulators, producers under the Extended Producer Responsibility regulations, and the funders who back them.</p>
      </section>

      <section className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-6 lg:hidden"><Link href="/" aria-label="EcoImpact home" className="inline-flex"><Wordmark /></Link></div>
          <p className="mb-10 text-sm"><Link href="/" className="text-muted underline-offset-2 hover:text-ink hover:underline">&larr; Back to home</Link></p>
          <h1 className="text-3xl">Sign in</h1>
          <p className="mt-1 text-muted">Use the email your organisation registered with.</p>
          {sp.reset && <p role="status" className="mt-4 rounded border border-ok/30 bg-ok-soft px-3 py-2 text-sm text-ok">Password changed. Sign in with the new one.</p>}
          <LoginForm next={sp.next} demo={demo} as={sp.as} />
          <p className="mt-8 text-sm text-muted">Collecting or recycling waste and not on EcoImpact yet? <Link href="/request-access" className="font-medium text-primary underline-offset-2 hover:underline dark:text-ink">Request access</Link></p>
          <p className="mt-2 text-sm text-muted">Trouble signing in? <Link href="/help" className="font-medium text-primary underline-offset-2 hover:underline dark:text-ink">Get help</Link></p>
          <p className="mt-6 flex gap-4 text-xs text-muted"><Link href="/privacy" className="underline-offset-2 hover:underline">Privacy notice</Link><Link href="/terms" className="underline-offset-2 hover:underline">Terms of use</Link></p>
        </div>
      </section>
    </div>
  );
}
