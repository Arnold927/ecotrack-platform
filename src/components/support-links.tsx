import { Mail, MessageCircle, Phone } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { localDisplay, mailtoHref, telHref, whatsappHref } from '@/lib/support';
import { cn } from '@/lib/utils';

/** Call and WhatsApp buttons. WhatsApp opens with a message already started, so support know who is writing. */
export function SupportLinks({ phone, phone2, email, message, className, size = 'md' }: { phone: string; phone2?: string; email?: string; message: string; className?: string; size?: 'md' | 'lg' }) {
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      <a href={telHref(phone)} className={buttonVariants({ variant: 'primary', size })}><Phone /> Call {localDisplay(phone)}</a>
      {phone2 && <a href={telHref(phone2)} className={buttonVariants({ variant: 'secondary', size })}><Phone /> Call {localDisplay(phone2)}</a>}
      <a href={whatsappHref(phone, message)} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'secondary', size })}><MessageCircle /> WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>
      {email && <a href={mailtoHref(email, 'EcoImpact support', message)} className={buttonVariants({ variant: 'secondary', size })}><Mail /> Email</a>}
    </div>
  );
}
