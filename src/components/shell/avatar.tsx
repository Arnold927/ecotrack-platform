import { cn, initials } from '@/lib/utils';
export function Avatar({ name, className }: { name: string; className?: string }) {
  return <span className={cn('flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-fg', className)} aria-hidden>{initials(name)}</span>;
}
