import { cn } from '@/lib/utils';

/** The same mark as the website: a rounded tile, a line rising through the chain steps, and a hi-vis dot at the end. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 30" className={cn('size-7', className)} aria-hidden>
      <rect width="30" height="30" rx="7" style={{ fill: 'var(--logo-tile, hsl(var(--primary)))' }} />
      <path d="M7 20.5 13 14l4 3.5 6-8" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="23" cy="9.5" r="2.6" style={{ fill: 'hsl(var(--action))' }} />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className="display text-xl font-bold leading-none">EcoImpact</span>
    </span>
  );
}
