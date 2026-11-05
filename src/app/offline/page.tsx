import { WifiOff } from 'lucide-react';
import { SavedPages } from './saved-pages';
import { localDisplay, supportPhone, supportPhone2, telHref } from '@/lib/support';

export const metadata = { title: 'Offline' };

export const dynamic = 'force-dynamic';

export default function OfflinePage() {
  const phone = supportPhone(); const phone2 = supportPhone2();
  return (
    <main id="main" tabIndex={-1} className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center focus:outline-none">
      <WifiOff className="size-10 text-faint" />
      <h1 className="text-3xl">You are offline</h1>
      <p className="text-muted">This page was not saved on your phone. Pickups you record on the Collect screen are stored here and sent when you are back online.</p>
      <SavedPages />
      <a href="/" className="text-sm text-muted underline underline-offset-4">Try again</a>
      <p className="text-sm text-muted">Need help? <a href={telHref(phone)} className="font-medium text-ink underline underline-offset-4">Call {localDisplay(phone)}</a> or <a href={telHref(phone2)} className="font-medium text-ink underline underline-offset-4">{localDisplay(phone2)}</a></p>
    </main>
  );
}
