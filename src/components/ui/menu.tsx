'use client';
import * as React from 'react';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as P from '@radix-ui/react-popover';
import * as T from '@radix-ui/react-tooltip';
import * as Tabs from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils';

export const DropdownMenu = DM.Root;
export const DropdownTrigger = DM.Trigger;
export const DropdownContent = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof DM.Content>>(({ className, sideOffset = 6, ...p }, ref) => (
  <DM.Portal><DM.Content ref={ref} sideOffset={sideOffset} className={cn('z-50 min-w-48 rounded-md border border-line bg-surface p-1 shadow-pop data-[state=open]:animate-pop-in', className)} {...p} /></DM.Portal>
));
DropdownContent.displayName = 'DropdownContent';
export const DropdownItem = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof DM.Item> & { danger?: boolean }>(({ className, danger, ...p }, ref) => (
  <DM.Item ref={ref} className={cn('flex cursor-pointer select-none items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-sunken [&_svg]:size-4 [&_svg]:text-muted', danger && 'text-danger [&_svg]:text-danger', className)} {...p} />
));
DropdownItem.displayName = 'DropdownItem';
export const DropdownLabel = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof DM.Label>) => <DM.Label className={cn('px-2.5 py-1.5 text-xs text-muted', className)} {...p} />;
export const DropdownSeparator = () => <DM.Separator className="my-1 h-px bg-line" />;

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverContent = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<typeof P.Content>>(({ className, sideOffset = 6, align = 'end', ...p }, ref) => (
  <P.Portal><P.Content ref={ref} sideOffset={sideOffset} align={align} className={cn('z-50 w-80 rounded-md border border-line bg-surface p-3 shadow-pop data-[state=open]:animate-pop-in', className)} {...p} /></P.Portal>
));
PopoverContent.displayName = 'PopoverContent';

export const TooltipProvider = T.Provider;
export function Tip({ label, children, side = 'right' }: { label: string; children: React.ReactNode; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <T.Root delayDuration={250}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal><T.Content side={side} sideOffset={8} className="z-[60] rounded bg-ink px-2 py-1 text-xs text-bg shadow-pop data-[state=delayed-open]:animate-fade-in">{label}</T.Content></T.Portal>
    </T.Root>
  );
}

export const Tabs_ = Tabs.Root;
export const TabsList = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof Tabs.List>) => (
  <Tabs.List className={cn('flex gap-5 border-b border-line', className)} {...p} />
);
export const TabsTrigger = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof Tabs.Trigger>) => (
  <Tabs.Trigger className={cn('-mb-px border-b-2 border-transparent pb-2.5 pt-1 text-sm font-medium text-muted transition-colors hover:text-ink data-[state=active]:border-primary data-[state=active]:text-ink', className)} {...p} />
);
export const TabsContent = ({ className, ...p }: React.ComponentPropsWithoutRef<typeof Tabs.Content>) => <Tabs.Content className={cn('pt-5', className)} {...p} />;
