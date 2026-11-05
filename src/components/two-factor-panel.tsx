'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Copy, Download, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent } from '@/components/ui/dialog';
import { confirmSetupAction, disableTwoFactorAction, finishSetupAction, regenerateCodesAction, startSetupAction } from '@/app/actions/auth';

/** Shown once, right after setup or when new ones are made. They are the way back in if the phone is lost. */
export function RecoveryCodes({ codes, onDone, finishNext }: { codes: string[]; onDone?: () => void; /** Set when this is the setup step of signing in: the button then completes the sign-in and goes here. */ finishNext?: string }) {
  const [saved, setSaved] = React.useState(false);
  const text = codes.join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast.success('Codes copied.'); } catch { toast.error('Could not copy. Select the codes and copy them by hand.'); } };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`EcoImpact recovery codes\nEach works once. Keep them somewhere safe.\n\n${text}\n`], { type: 'text/plain' }));
    a.download = 'ecoimpact-recovery-codes.txt'; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <div className="grid gap-4">
      <div role="status" className="flex items-start gap-2 rounded border border-ok/30 bg-ok-soft px-3 py-2 text-sm text-ok"><ShieldCheck className="mt-0.5 size-4 shrink-0" /> Two-step sign-in is on.</div>
      <div>
        <h2 className="text-lg">Save your recovery codes</h2>
        <p className="mt-1 text-sm text-muted">If you lose your phone, each of these lets you sign in once. They will not be shown again. Keep them somewhere safe, away from the phone.</p>
      </div>
      <ul className="num grid grid-cols-2 gap-x-6 gap-y-1 rounded border border-line bg-sunken px-4 py-3 font-mono text-base" aria-label="Recovery codes">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={copy}><Copy /> Copy</Button>
        <Button type="button" size="sm" onClick={download}><Download /> Download</Button>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4 accent-[hsl(var(--primary))]" /> I have saved these codes</label>
      {finishNext !== undefined
        ? <ActionForm inlineError action={finishSetupAction}><input type="hidden" name="next" value={finishNext} /><SubmitButton size="lg" variant="primary" disabled={!saved} pendingLabel="Signing in">Continue to EcoImpact</SubmitButton></ActionForm>
        : <Button type="button" variant="primary" disabled={!saved} onClick={onDone}>Done</Button>}
    </div>
  );
}

function SetupSteps({ qrSvg, secret, onCodes }: { qrSvg: string; secret: string; onCodes: (c: string[]) => void }) {
  return (
    <div className="grid gap-5">
      <ol className="grid list-decimal gap-3 pl-5 text-sm">
        <li>Install an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or Authy.</li>
        <li>In the app, add an account and scan this picture.
          <div className="mt-3 block w-fit rounded border border-line bg-white p-2" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: qrSvg.replace('<svg', '<svg width="176" height="176"') }} />
          <p className="mt-2 text-muted">Cannot scan? Choose &ldquo;enter a setup key&rdquo; in the app and type this, with the type set to time-based:</p>
          <p className="num mt-1 select-all rounded bg-sunken px-3 py-2 font-mono text-base tracking-wide">{secret}</p>
        </li>
        <li>Type the 6-digit code the app shows now.</li>
      </ol>
      <ActionForm inlineError action={confirmSetupAction} onSuccess={(s) => onCodes(((s.data as { codes?: string[] } | undefined)?.codes) ?? [])} className="max-w-xs">
        <FormField name="code" label="6-digit code"><Input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} className="num text-lg tracking-widest" /></FormField>
        <SubmitButton variant="primary" pendingLabel="Checking">Turn on</SubmitButton>
      </ActionForm>
    </div>
  );
}

/** The setup step of signing in, for a role that must have two-step sign-in. */
export function LoginSetup({ qrSvg, secret, next }: { qrSvg: string; secret: string; next: string }) {
  const [codes, setCodes] = React.useState<string[] | null>(null);
  return codes ? <RecoveryCodes codes={codes} finishNext={next} /> : <SetupSteps qrSvg={qrSvg} secret={secret} onCodes={setCodes} />;
}

type Setup = { qrSvg: string; secret: string } | null;

function PasswordCodeForm({ action, submit, pending, onCodes, onDone }: { action: typeof disableTwoFactorAction; submit: string; pending: string; onCodes?: (c: string[]) => void; onDone?: () => void }) {
  return (
    <ActionForm inlineError action={action} onSuccess={(s) => { const c = (s.data as { codes?: string[] } | undefined)?.codes; if (c) onCodes?.(c); else onDone?.(); }}>
      <FormField name="password" label="Your password"><Input type="password" autoComplete="current-password" /></FormField>
      <FormField name="code" label="Code from your app" hint="Or one of your recovery codes."><Input inputMode="text" autoComplete="one-time-code" className="num" /></FormField>
      <SubmitButton variant="primary" pendingLabel={pending}>{submit}</SubmitButton>
    </ActionForm>
  );
}

/** Two-step sign-in on the account page: turn on, see status, make new recovery codes, turn off (where the role allows it). */
export function TwoFactorPanel({ enabled, since, recoveryLeft, required, recommended, setup, roleLabel, justUsedRecovery }: { enabled: boolean; since: string | null; recoveryLeft: number; required: boolean; recommended?: boolean; setup: Setup; roleLabel: string; justUsedRecovery?: boolean }) {
  const router = useRouter();
  const [codes, setCodes] = React.useState<string[] | null>(null);
  const [open, setOpen] = React.useState<'regen' | 'off' | null>(null);
  const finish = () => { setCodes(null); setOpen(null); router.refresh(); };

  if (codes) return <RecoveryCodes codes={codes} onDone={finish} />;
  if (!enabled && setup) return <SetupSteps qrSvg={setup.qrSvg} secret={setup.secret} onCodes={setCodes} />;
  if (!enabled) {
    return (
      <div className="grid gap-3 text-sm">
        <p>Add a second step when you sign in: a 6-digit code from an app on your phone. Someone who learns your password still cannot get in.</p>
        {recommended && !required && <p className="text-muted">It is optional, and we suggest it for {roleLabel} accounts because they can change settings and money records.</p>}
        {required && <p role="status" className="rounded border border-warn/40 bg-warn-soft px-3 py-2">{roleLabel} accounts must use two-step sign-in.</p>}
        <ActionForm action={startSetupAction} className="max-w-xs"><SubmitButton variant="primary" pendingLabel="Starting">Set up two-step sign-in</SubmitButton></ActionForm>
      </div>
    );
  }
  return (
    <div className="grid gap-3 text-sm">
      <p className="flex items-start gap-2 text-ok"><ShieldCheck className="mt-0.5 size-4 shrink-0" /> On{since ? ` since ${new Date(since).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}. You enter a code from your app each time you sign in.</p>
      {justUsedRecovery && <p role="status" className="rounded border border-warn/40 bg-warn-soft px-3 py-2">You signed in with a recovery code. If you have a new phone, turn two-step sign-in off and on again to set it up.</p>}
      <p className={recoveryLeft <= 3 ? 'text-warn' : 'text-muted'}>{recoveryLeft === 0 ? 'You have no recovery codes left.' : `${recoveryLeft} recovery code${recoveryLeft === 1 ? '' : 's'} left.`}{recoveryLeft <= 3 ? ' Make new ones before you run out.' : ''}</p>
      <div className="flex flex-wrap gap-2">
        <Dialog open={open === 'regen'} onOpenChange={(o) => setOpen(o ? 'regen' : null)}>
          <DialogTrigger asChild><Button size="sm">New recovery codes</Button></DialogTrigger>
          <DialogContent title="New recovery codes" description="The old codes stop working. Confirm it is you."><PasswordCodeForm action={regenerateCodesAction} submit="Make new codes" pending="Making" onCodes={(c) => { setOpen(null); setCodes(c); }} /></DialogContent>
        </Dialog>
        {!required && (
          <Dialog open={open === 'off'} onOpenChange={(o) => setOpen(o ? 'off' : null)}>
            <DialogTrigger asChild><Button size="sm">Turn off</Button></DialogTrigger>
            <DialogContent title="Turn off two-step sign-in" description="Your account will be protected by your password alone. Confirm it is you."><PasswordCodeForm action={disableTwoFactorAction} submit="Turn off" pending="Turning off" onDone={finish} /></DialogContent>
          </Dialog>
        )}
      </div>
      {required && <p className="text-muted">{roleLabel} accounts must use two-step sign-in, so it cannot be turned off.</p>}
    </div>
  );
}
