import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { getUser } from '@/server/auth/session';
import { homeFor } from '@/lib/nav';

export const metadata = { title: 'Page not found' };

export default async function NotFound() {
  const u = await getUser().catch(() => null);
  // Signed in, the app shell already provides the main landmark; signed out there is no shell, so this page is the main content.
  const Wrap = u ? 'div' : 'main';
  return (
    <Wrap {...(u ? {} : { id: 'main', tabIndex: -1 })} className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center focus:outline-none">
      <p className="display text-6xl font-bold text-faint">404</p>
      <h1 className="text-3xl">That page does not exist</h1>
      <p className="text-muted">The link may be old, or the record may have been removed.</p>
      <Button asChild variant="primary"><Link href={u ? homeFor(u.role) : '/'}>{u ? 'Back to your home page' : 'Go to the home page'}</Link></Button>
      <Link href="/help" className="text-sm text-muted underline underline-offset-4 hover:text-ink">Get help</Link>
    </Wrap>
  );
}
