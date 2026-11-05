import { cn } from '@/lib/utils';

/** A load tag: perforated at the corners, with the chain line running through it. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-7', className)} aria-hidden>
      <path style={{ fill: 'var(--logo-tile, hsl(var(--primary)))' }} d="M6 3h20a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z" />
      <circle cx="3" cy="16" r="2.4" style={{ fill: 'var(--logo-notch, hsl(var(--bg)))' }} /><circle cx="29" cy="16" r="2.4" style={{ fill: 'var(--logo-notch, hsl(var(--bg)))' }} />
      <path d="M8 21.5 13 16l3.5 3.5L24 11" fill="none" stroke="hsl(var(--action))" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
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
