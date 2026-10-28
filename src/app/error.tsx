'use client';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-3xl">Something went wrong</h1>
      <p className="text-muted">The page could not load. Your data is safe. Try again, and if it keeps happening quote this reference: <span className="font-medium">{error.digest ?? 'none'}</span></p>
      <Button variant="primary" onClick={reset}>Try again</Button>
      <Link href="/help" className="text-sm text-muted underline underline-offset-4 hover:text-ink">Get help</Link>
    </div>
  );
}
