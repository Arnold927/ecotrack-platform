import Link from 'next/link';
import { Wordmark } from '@/components/logo';
import { ThemeToggle } from '@/components/shell/theme';

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="no-print mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="EcoImpact home"><Wordmark /></Link>
        <ThemeToggle />
      </header>
      <main id="main" tabIndex={-1} className="focus:outline-none mx-auto max-w-5xl px-4 pb-10 sm:px-6">{children}</main>
      <footer className="no-print mx-auto flex max-w-5xl flex-wrap gap-x-5 gap-y-1 px-4 pb-10 text-sm text-muted sm:px-6">
        <Link href="/privacy" className="underline-offset-2 hover:underline">Privacy notice</Link>
        <Link href="/terms" className="underline-offset-2 hover:underline">Terms of use</Link>
        <Link href="/help" className="underline-offset-2 hover:underline">Get help</Link>
      </footer>
    </div>
  );
}
