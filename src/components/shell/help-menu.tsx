'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleHelp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { SupportLinks } from '@/components/support-links';
import { helpMessage, localDisplay } from '@/lib/support';

/** Help from any page. The message to support starts with who is writing and which page they were on, so they do not have to explain it. */
export function HelpMenu({ phone, phone2, email, who }: { phone: string; phone2?: string; email?: string; who: { name: string; role: string; org: string | null } }) {
  const path = usePathname();
  return (
    <Popover>
      <PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label="Get help"><CircleHelp /></Button></PopoverTrigger>
      <PopoverContent className="w-80 p-4">
        <p className="font-semibold">Need help?</p>
        <p className="mt-1 text-sm text-muted">Call or message <span className="num font-medium text-ink">{localDisplay(phone)}</span>{phone2 && <> or <span className="num font-medium text-ink">{localDisplay(phone2)}</span></>}. Say what you were doing and what the screen showed.{email && <> You can also write to <span className="font-medium text-ink">{email}</span>.</>}</p>
        <SupportLinks phone={phone} phone2={phone2} email={email} message={helpMessage(who, path)} className="mt-3" />
        <ul className="mt-4 grid gap-1 border-t border-line pt-3 text-sm">
          <li><Link href="/help" className="text-primary underline-offset-2 hover:underline dark:text-ink">Common problems</Link></li>
          <li><Link href="/help/field" className="text-primary underline-offset-2 hover:underline dark:text-ink">Working with no signal</Link></li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}
