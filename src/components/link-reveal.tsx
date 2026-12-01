'use client';
import * as React from 'react';
import { Copy, CircleCheck, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button, type ButtonProps } from '@/components/ui/button';
import { QuickForm, type QField } from '@/components/quick-form';
import { ActionForm, SubmitButton } from '@/components/action-form';
import type { ActionState } from '@/server/action';

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;

type Reveal = { link: string; emailStatus?: string; emailTo?: string; emailError?: string };

function revealFrom(s: ActionState, path: string): Reveal | null {
  const d = s?.data as { url?: string; token?: string; emailStatus?: string; emailTo?: string; emailError?: string } | undefined;
  const link = d?.url ?? (d?.token ? `${window.location.origin}${path}${d.token}` : null);
  return link ? { link, emailStatus: d?.emailStatus, emailTo: d?.emailTo, emailError: d?.emailError } : null;
}

function EmailLine({ r }: { r: Reveal }) {
  const to = r.emailTo ? ` to ${r.emailTo}` : '';
  if (r.emailStatus === 'sent') return <p className="flex items-start gap-2 text-sm text-ok"><CircleCheck className="mt-0.5 size-4 shrink-0" /> Email sent{to}. You can also copy the link below.</p>;
  if (r.emailStatus === 'failed') return <p className="flex items-start gap-2 text-sm text-danger"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> The email was not sent: {r.emailError ?? 'the mail server refused it'}. Send the link below yourself.</p>;
  return <p className="flex items-start gap-2 text-sm text-warn"><TriangleAlert className="mt-0.5 size-4 shrink-0" /> No email was sent because email is not connected. Send the link below yourself, or connect email under Integrations.</p>;
}

function Show({ reveal, title, onClose }: { reveal: Reveal | null; title: string; onClose: () => void }) {
  return (
    <Dialog open={!!reveal} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description="The link is shown only this once and works for a limited time.">
        {reveal && <div className="grid gap-3">
          <EmailLine r={reveal} />
          <code className="num whitespace-normal break-all rounded-md border border-line bg-sunken px-3 py-2 text-sm">{reveal.link}</code>
          <div className="flex gap-2"><Button variant="primary" onClick={() => { navigator.clipboard?.writeText(reveal.link); toast.success('Copied.'); }}><Copy /> Copy link</Button><Button onClick={onClose}>Done</Button></div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}

/** A dialog form whose action returns a token; the result is shown as a one-time link. */
export function LinkFormDialog({ action, fields, trigger, title, description, submit, path, linkTitle, showTrigger = true }: { action: Action; fields: QField[]; trigger: string; title: string; description?: string; submit: string; path: string; linkTitle: string; /** Keep mounted without the button, so a link just created still shows after the row it came from changes. */ showTrigger?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [reveal, setReveal] = React.useState<Reveal | null>(null);
  return (
    <>
      {showTrigger && <Button variant="secondary" onClick={() => setOpen(true)}>{trigger}</Button>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title} description={description}>
          <QuickForm action={action} fields={fields} submit={submit} onDone={(s) => { setOpen(false); setReveal(revealFrom(s, path)); }} />
        </DialogContent>
      </Dialog>
      <Show reveal={reveal} title={linkTitle} onClose={() => setReveal(null)} />
    </>
  );
}

/** One-click action that returns a token and shows it as a one-time link. */
export function LinkButton({ action, id, children, path, linkTitle, size = 'sm' }: { action: Action; id: string; children: React.ReactNode; path: string; linkTitle: string; size?: ButtonProps['size'] }) {
  const [reveal, setReveal] = React.useState<Reveal | null>(null);
  return (
    <>
      <ActionForm action={action} className="inline-grid" onSuccess={(s) => { setReveal(revealFrom(s, path)); }}>
        <input type="hidden" name="id" value={id} />
        <SubmitButton variant="secondary" size={size}>{children}</SubmitButton>
      </ActionForm>
      <Show reveal={reveal} title={linkTitle} onClose={() => setReveal(null)} />
    </>
  );
}
