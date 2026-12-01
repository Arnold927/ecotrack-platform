import Link from 'next/link';
import { Wordmark } from '@/components/logo';
import { ForgotForm } from './forgot-form';

export const metadata = { title: 'Reset password' };

export default function ForgotPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-12">
      <Link href="/" aria-label="EcoImpact home" className="mb-10 inline-flex"><Wordmark /></Link>
      <h1 className="text-3xl">Reset your password</h1>
      <p className="mt-1 text-muted">Enter your email and we will send a link that works for one hour.</p>
      <ForgotForm />
      <Link href="/login" className="mt-6 text-sm text-muted hover:text-ink">Back to sign in</Link>
    </div>
  );
}
