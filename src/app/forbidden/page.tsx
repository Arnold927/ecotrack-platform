import Link from 'next/link';
import { ShieldOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getUser } from '@/server/auth/session';
import { homeFor } from '@/lib/nav';

export const metadata = { title: 'No access' };

export default async function Forbidden() {
  const u = await getUser();
  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <ShieldOff className="size-10 text-faint" />
      <h1 className="text-3xl">You do not have access to this page</h1>
      <p className="text-muted">Your role does not include it. If you need it, ask your organisation&apos;s administrator.</p>
      <Button asChild variant="primary"><Link href={u ? homeFor(u.role) : '/login'}>{u ? 'Back to your home page' : 'Sign in'}</Link></Button>
    </div>
  );
}
