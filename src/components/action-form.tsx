'use client';
import * as React from 'react';
import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { toast } from 'sonner';
import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ActionState } from '@/server/action';

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function SubmitButton({ children, pendingLabel, ...p }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" loading={pending} variant="primary" {...p}>{pending && pendingLabel ? pendingLabel : children}</Button>;
}

const OFFLINE_MSG = 'No connection. Nothing was saved. Check your signal and press the button again.';
const isNetworkFailure = (e: unknown) => (typeof navigator !== 'undefined' && !navigator.onLine) || (e instanceof TypeError && /fetch|network|load failed|connection/i.test(e.message));

/** A dropped connection is not a crash: keep the form as it is and say what happened, instead of showing the error page. */
function withNetworkGuard(action: Action): Action {
  return async (prev, fd) => {
    try { return await action(prev, fd); }
    catch (e) { if (isNetworkFailure(e)) return { ok: false, error: OFFLINE_MSG }; throw e; }
  };
}

const Ctx = React.createContext<{ errors: Record<string, string> }>({ errors: {} });
export const useFieldError = (name: string) => React.useContext(Ctx).errors[name];

/** A plain form bound to a server action (sign out, mark all read) that says "No connection" instead of crashing when there is none. */
export function SafeForm({ action, children, className, onSubmit }: { action: () => Promise<void>; children: React.ReactNode; className?: string; onSubmit?: React.FormEventHandler<HTMLFormElement> }) {
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => setReady(true), []);
  const guarded = React.useCallback(async () => {
    try { await action(); } catch (e) { if (isNetworkFailure(e)) toast.error(OFFLINE_MSG); else throw e; }
  }, [action]);
  return <form action={ready ? guarded : action} className={className} onSubmit={onSubmit}>{children}</form>;
}

/** Form bound to a server action: shows field errors, a toast on success or failure, and resets after success when asked. */
export function ActionForm({ action, children, className, successMessage, resetOnSuccess, onSuccess, inlineError }: {
  action: Action; children: React.ReactNode; className?: string; successMessage?: string; resetOnSuccess?: boolean; onSuccess?: (s: NonNullable<ActionState>) => void;
  /** Show a failure message inside the form (stays until the next try) instead of only in a toast. Use it for forms people fill in. */
  inlineError?: boolean;
}) {
  const ref = React.useRef<HTMLFormElement>(null);
  // Until the page's scripts have loaded, the form posts straight to the server action, so signing in and other simple forms work on a slow
  // connection before the scripts arrive. Once it is interactive, the guard turns a dropped connection into a message.
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => setReady(true), []);
  // The message is shown from here, as soon as the server answers, not from an effect: when the action removes the very form that sent it
  // (a row that disappears after "Reset", say), the form is gone before an effect could run and the person would never be told it worked.
  const guarded = React.useMemo<Action>(() => {
    const safe = withNetworkGuard(action);
    return async (prev, fd) => {
      const s = await safe(prev, fd);
      if (s?.ok) { const m = s.message ?? successMessage; if (m) toast.success(m); }
      else if (s?.error && !inlineError) toast.error(s.error);
      return s;
    };
  }, [action, successMessage, inlineError]);
  const [state, formAction] = useActionState<ActionState, FormData>(ready ? guarded : action, null);
  const seen = React.useRef<ActionState>(null);

  React.useEffect(() => {
    if (!state || seen.current === state) return;
    seen.current = state;
    if (state.ok) {
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(state);
    } else {
      // Put the cursor on the first field that needs fixing, so keyboard and screen reader users land where the problem is.
      requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
    }
  }, [state, resetOnSuccess, onSuccess]);

  return (
    <Ctx.Provider value={{ errors: state?.fieldErrors ?? {} }}>
      <form ref={ref} action={formAction} className={cn('grid gap-4', className)} noValidate>
        {inlineError && state && !state.ok && state.error && <p role="alert" className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-ink sm:col-span-full">{state.error}</p>}
        {children}
      </form>
    </Ctx.Provider>
  );
}

/** Field wired to the form's validation errors by name. */
export function FormField({ name, label, hint, children, className }: { name: string; label: string; hint?: string; children: React.ReactElement<{ id?: string; name?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }>; className?: string }) {
  const error = useFieldError(name);
  const id = React.useId();
  return (
    <div className={cn('grid gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {React.cloneElement(children, { id, name, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-err` : hint ? `${id}-hint` : undefined })}
      {error ? <p id={`${id}-err`} role="alert" className="text-sm text-danger">{error}</p> : hint ? <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p> : null}
    </div>
  );
}
