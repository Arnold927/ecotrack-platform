import 'server-only';
import { z, ZodError } from 'zod';
import { UserError } from './errors';
import { unstable_rethrow } from 'next/navigation';
import { AuthError, assertCan, getUser, type SessionUser } from './auth/session';
import type { Permission } from './rbac';

export type ActionState = {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  data?: Record<string, unknown>;
} | null;

/** FormData to a plain object; repeated keys become arrays, blank strings become undefined. */
export function formToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith('$ACTION')) continue;
    const all = fd.getAll(key).filter((v) => typeof v === 'string') as string[];
    const val = all.length > 1 ? all : all[0];
    out[key] = val === '' ? undefined : val;
  }
  return out;
}

/**
 * Wraps a server action: checks permission, validates input with zod, turns thrown errors into messages the form can show.
 * Redirects thrown by `redirect()` pass through untouched.
 */
export function formAction<S extends z.ZodTypeAny>(opts: {
  perm?: Permission;
  /** allow signed-out callers (login, reset) */
  public?: boolean;
  schema: S;
  run: (input: z.infer<S>, user: SessionUser | null, fd: FormData) => Promise<Partial<NonNullable<ActionState>> | void>;
}) {
  return async (_prev: ActionState, fd: FormData): Promise<ActionState> => {
    try {
      const user = opts.perm ? await assertCan(opts.perm) : opts.public ? await getUser() : await getUser();
      if (!opts.public && !user) throw new AuthError('Your session has ended. Sign in again.', 401);
      const parsed = opts.schema.safeParse(formToObject(fd));
      if (!parsed.success) return { ok: false, error: 'Check the highlighted fields.', fieldErrors: fieldErrors(parsed.error) };
      const res = await opts.run(parsed.data, user, fd);
      return { ok: true, ...(res ?? {}) };
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof AuthError) return { ok: false, error: e.message };
      if (e instanceof ZodError) return { ok: false, error: 'Check the highlighted fields.', fieldErrors: fieldErrors(e) };
      // A message written for the person is an expected outcome (a wrong password, a mistyped code), not a fault, so it stays out of the error log.
      if (!(e instanceof UserError)) console.error('[action]', e);
      // Only messages written for people are shown. Database and library errors stay in the server log.
      return { ok: false, error: e instanceof UserError ? e.message : 'Something went wrong on our side. Try again, and tell your administrator if it keeps happening.' };
    }
  };
}

function fieldErrors(e: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const k = i.path.join('.') || '_';
    // Library wording such as "Expected number, received nan" means nothing to the person filling in the form.
    const msg = i.code === 'invalid_type' && i.expected === 'number' && i.received !== 'undefined' ? 'Enter a number.'
      : i.code === 'invalid_type' && i.received === 'undefined' ? 'Required'
      : i.code === 'invalid_string' && i.validation === 'uuid' ? 'Choose an option.'
      : i.message;
    out[k] ??= msg;
  }
  return out;
}

/** Errors whose message is safe to show to the person using the form. */
export { UserError } from './errors';
