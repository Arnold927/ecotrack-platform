'use client';
import * as React from 'react';
import * as SwitchP from '@radix-ui/react-switch';
import * as CheckP from '@radix-ui/react-checkbox';
import * as ProgressP from '@radix-ui/react-progress';
import { Check } from 'lucide-react';
import { Toaster as Sonner } from 'sonner';
import { cn } from '@/lib/utils';

export function Switch({ className, ...p }: React.ComponentPropsWithoutRef<typeof SwitchP.Root>) {
  return (
    <SwitchP.Root className={cn('peer inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent bg-line-strong transition-colors data-[state=checked]:bg-primary', className)} {...p}>
      <SwitchP.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </SwitchP.Root>
  );
}

export function Checkbox({ className, ...p }: React.ComponentPropsWithoutRef<typeof CheckP.Root>) {
  return (
    <CheckP.Root className={cn('flex size-4 shrink-0 items-center justify-center rounded-sm border border-line-strong bg-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary', className)} {...p}>
      <CheckP.Indicator><Check className="size-3 text-primary-fg" strokeWidth={3} /></CheckP.Indicator>
    </CheckP.Root>
  );
}

export function Progress({ value, className, tone = 'primary', label }: { value: number; className?: string; tone?: 'primary' | 'ok' | 'warn' | 'danger'; label: string }) {
  const bar = { primary: 'bg-primary', ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger' }[tone];
  return (
    <ProgressP.Root value={Math.min(100, Math.max(0, value))} aria-label={label} className={cn('relative h-1.5 w-full overflow-hidden rounded-full bg-sunken', className)}>
      <ProgressP.Indicator className={cn('h-full rounded-full transition-all', bar)} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </ProgressP.Root>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn('animate-pulse rounded bg-sunken', className)} />;

export function Toaster() {
  return (
    <Sonner position="bottom-right" closeButton richColors={false}
      toastOptions={{ classNames: { toast: '!bg-surface !text-ink !border !border-line !shadow-pop !rounded-md !font-sans', description: '!text-muted', success: '[&_[data-icon]]:!text-ok', error: '[&_[data-icon]]:!text-danger' } }} />
  );
}
