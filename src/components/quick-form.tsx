'use client';
import * as React from 'react';
import { Plus } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select, Textarea } from '@/components/ui/form';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { ActionState } from '@/server/action';

export type QField = {
  name: string; label: string; hint?: string; span?: 2;
  type?: 'text' | 'number' | 'date' | 'datetime' | 'email' | 'tel' | 'password' | 'select' | 'textarea' | 'hidden' | 'checkbox' | 'file';
  options?: { value: string; label: string }[]; value?: string | number; placeholder?: string; step?: string; required?: boolean; rows?: number; accept?: string;
};
type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

type Injected = { id?: string; name?: string; 'aria-invalid'?: boolean };
/** FormField clones id, name and aria-invalid onto this element, so they must reach the real control. */
function Control({ f, ...inj }: { f: QField } & Injected) {
  const common = { defaultValue: f.value as string | number | undefined, placeholder: f.placeholder, ...inj };
  switch (f.type) {
    case 'select': return <Select defaultValue={f.value as string | undefined} {...inj}>{!f.required && <option value="">None</option>}{f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
    case 'textarea': return <Textarea rows={f.rows ?? 3} {...common} />;
    case 'number': return <Input type="text" inputMode="decimal" className="num" {...common} />;
    case 'file': return <Input type="file" accept={f.accept} className="h-auto py-1.5" {...inj} />;
    case 'date': return <Input type="date" {...common} />;
    case 'datetime': return <Input type="datetime-local" {...common} />;
    case 'checkbox': return <input type="checkbox" value="true" defaultChecked={!!f.value} {...inj} className="size-4 accent-[hsl(var(--primary))]" />;
    default: return <Input type={f.type ?? 'text'} {...common} />;
  }
}

/** A form described as data, so server components can render it without a client file of their own. */
export function QuickForm({ action, fields, submit, pending, className, hidden, onDone, resetOnSuccess = true, variant = 'primary', cols = 2, trap }: {
  trap?: string; action: Action; fields: QField[]; submit: string; pending?: string; className?: string; hidden?: Record<string, string>; onDone?: (s: NonNullable<ActionState>) => void; resetOnSuccess?: boolean; variant?: ButtonProps['variant']; cols?: 1 | 2;
}) {
  return (
    <ActionForm inlineError action={action} className={cn(cols === 2 && 'sm:grid-cols-2', className)} resetOnSuccess={resetOnSuccess} onSuccess={(s) => onDone?.(s)}>
      {trap && <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Leave this empty<input type="text" name={trap} tabIndex={-1} autoComplete="off" /></label></div>}
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => f.type === 'hidden'
        ? <input key={f.name} type="hidden" name={f.name} defaultValue={f.value} />
        : f.type === 'checkbox'
        ? <label key={f.name} className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name={f.name} value="true" defaultChecked={!!f.value} className="size-4 accent-[hsl(var(--primary))]" />{f.label}</label>
        : <FormField key={f.name} name={f.name} label={f.label} hint={f.hint} className={f.span === 2 || f.type === 'textarea' || cols === 1 ? 'sm:col-span-2' : undefined}><Control f={f} /></FormField>)}
      <div className="sm:col-span-2"><SubmitButton variant={variant} pendingLabel={pending ?? 'Saving'}>{submit}</SubmitButton></div>
    </ActionForm>
  );
}

/** A button that opens a dialog containing a QuickForm and closes it when the action succeeds. */
export function FormDialog({ trigger, title, description, icon = true, buttonVariant = 'secondary', size, ...form }: React.ComponentProps<typeof QuickForm> & { trigger: string; title: string; description?: string; icon?: boolean; buttonVariant?: ButtonProps['variant']; size?: ButtonProps['size'] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={buttonVariant} size={size} className={cn('h-auto max-w-full whitespace-normal py-1 text-left', size === 'sm' ? 'min-h-8' : 'min-h-9')}>{icon && <Plus />}{trigger}</Button></DialogTrigger>
      <DialogContent title={title} description={description} className="max-w-xl">
        <QuickForm {...form} onDone={(s) => { setOpen(false); form.onDone?.(s); }} />
      </DialogContent>
    </Dialog>
  );
}

/** One-click action with hidden values, e.g. "Mark resolved". */
export function ActionButton({ action, values, children, variant = 'secondary', size = 'sm', pending }: { action: Action; values: Record<string, string>; children: React.ReactNode; variant?: ButtonProps['variant']; size?: ButtonProps['size']; pending?: string }) {
  return (
    <ActionForm action={action} className="inline-grid">
      {Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton variant={variant} size={size} pendingLabel={pending}>{children}</SubmitButton>
    </ActionForm>
  );
}
