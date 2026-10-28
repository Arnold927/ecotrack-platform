import Link from 'next/link';
import { LinkIcon } from 'lucide-react';
import { Wordmark } from '@/components/logo';
import { Button } from '@/components/ui/button';

/** Shown when an emailed or printed link no longer works, with what to do next. */
export function LinkProblem({ title, children, action }: { title: string; children: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-12">
      <Wordmark className="mb-10" />
      <LinkIcon className="mb-3 size-8 text-faint" aria-hidden />
      <h1 className="text-3xl">{title}</h1>
      <p className="mt-2 text-muted">{children}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        {action && <Button asChild variant="primary"><Link href={action.href}>{action.label}</Link></Button>}
        <Button asChild variant="secondary"><Link href="/login">Back to sign in</Link></Button>
      </div>
    </div>
  );
}
