'use client';
import * as React from 'react';
import * as D from '@radix-ui/react-dialog';
import * as AD from '@radix-ui/react-alert-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

const overlay = 'fixed inset-0 z-50 bg-ink/40 backdrop-blur-[1px] data-[state=open]:animate-fade-in';

export function DialogContent({ className, children, title, description, hideTitle, ...p }: React.ComponentPropsWithoutRef<typeof D.Content> & { title: string; description?: string; hideTitle?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content className={cn('fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface p-6 shadow-pop data-[state=open]:animate-pop-in max-h-[90dvh] overflow-y-auto', className)} {...p}>
        <D.Title className={cn('text-xl font-bold display', hideTitle && 'sr-only')}>{title}</D.Title>
        {description ? <D.Description className="mt-1 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
        <div className="mt-4">{children}</div>
        <D.Close className="absolute right-3 top-3 rounded p-1.5 text-muted hover:bg-sunken hover:text-ink" aria-label="Close"><X className="size-4" /></D.Close>
      </D.Content>
    </D.Portal>
  );
}

/** Side panel for detail views and forms that should keep the list visible behind them. */
export function Sheet({ className, children, title, description, side = 'right', ...p }: React.ComponentPropsWithoutRef<typeof D.Content> & { title: string; description?: string; side?: 'right' | 'left' }) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content className={cn('fixed top-0 z-50 flex h-dvh w-full max-w-xl flex-col border-line bg-surface shadow-pop data-[state=open]:animate-slide-in-right', side === 'right' ? 'right-0 border-l' : 'left-0 border-r', className)} {...p}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <D.Title className="display text-xl font-bold">{title}</D.Title>
            {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close className="rounded p-1.5 text-muted hover:bg-sunken hover:text-ink" aria-label="Close"><X className="size-4" /></D.Close>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </D.Content>
    </D.Portal>
  );
}

export const AlertDialog = AD.Root;
export const AlertDialogTrigger = AD.Trigger;
export function ConfirmDialog({ trigger, title, description, confirmLabel, onConfirm, danger }: { trigger: React.ReactNode; title: string; description: string; confirmLabel: string; onConfirm: () => void | Promise<void>; danger?: boolean }) {
  return (
    <AD.Root>
      <AD.Trigger asChild>{trigger}</AD.Trigger>
      <AD.Portal>
        <AD.Overlay className={overlay} />
        <AD.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface p-6 shadow-pop data-[state=open]:animate-pop-in">
          <AD.Title className="display text-xl font-bold">{title}</AD.Title>
          <AD.Description className="mt-2 text-sm text-muted">{description}</AD.Description>
          <div className="mt-6 flex justify-end gap-2">
            <AD.Cancel asChild><Button variant="secondary">Cancel</Button></AD.Cancel>
            <AD.Action asChild><Button variant={danger ? 'danger' : 'primary'} onClick={() => void onConfirm()}>{confirmLabel}</Button></AD.Action>
          </div>
        </AD.Content>
      </AD.Portal>
    </AD.Root>
  );
}
