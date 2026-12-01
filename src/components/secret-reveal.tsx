'use client';
import * as React from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button, type ButtonProps } from '@/components/ui/button';
import { QuickForm, type QField } from '@/components/quick-form';
import type { ActionState } from '@/server/action';

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;

export type KeyUsage = 'bin' | 'tracker' | 'meter' | 'code';

function Reveal({ secret, onClose, usage = 'bin' }: { secret: { key: string; code: string } | null; onClose: () => void; usage?: KeyUsage }) {
  return (
    <Dialog open={!!secret} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={usage === 'code' ? 'Sharing code' : `${usage === 'tracker' ? 'Tracker' : usage === 'meter' ? 'Meter' : 'Sensor'} key for ${secret?.code ?? ''}`} description="Copy this now. It is not stored and cannot be shown again. If it is lost, create a new one.">
        <div className="grid gap-3">
          <code className="num whitespace-normal break-all rounded-md border border-line bg-sunken px-3 py-2 text-sm">{secret?.key}</code>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => { navigator.clipboard?.writeText(secret?.key ?? ''); toast.success('Copied.'); }}><Copy /> Copy key</Button>
            <Button onClick={onClose}>Done</Button>
          </div>
          {usage === 'code' ? <p className="text-sm text-muted">Give this code to the consultancy or verifier it was made for. They enter it under Clients or Verification. It works once and stops working after 7 days. You can end their access at any time.</p>
          : usage === 'meter' ? <p className="text-sm text-muted">The meter or its data logger sends <code>POST /api/iot/meters</code> with the header <code>x-api-key</code> and a body like <code>{`{"code":"${secret?.code}","reading":12840.5}`}</code> (a meter that shows a running total) or <code>{`{"code":"${secret?.code}","quantity":420,"from":"2026-10-01","to":"2026-10-31"}`}</code> (an amount for a period).</p>
          : usage === 'tracker'
            ? <p className="text-sm text-muted">The tracker (or its provider's platform) sends <code>POST /api/fleet/device</code> with the header <code>x-api-key</code> and a body like <code>{`{"device":"${secret?.code}","lat":-1.2864,"lon":36.8219,"speedKmh":40,"ignition":true}`}</code>. Several positions can go in one request. See docs/TRACKERS.md.</p>
            : <p className="text-sm text-muted">The sensor sends <code>POST /api/iot/bins</code> with the header <code>x-api-key</code> and a body like <code>{`{"code":"${secret?.code}","fillPct":72}`}</code>.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One-click action whose result includes a secret that must be shown once. */
export function RotateKeyButton({ action, id, children = 'New key', size = 'sm', usage = 'bin', extra }: { action: Action; id: string; children?: React.ReactNode; size?: ButtonProps['size']; usage?: KeyUsage; extra?: Record<string, string> }) {
  const [secret, setSecret] = React.useState<{ key: string; code: string } | null>(null);
  return (
    <>
      <ActionForm action={action} className="inline-grid" onSuccess={(s) => { const d = s.data as { key?: string; code?: string } | undefined; if (d?.key) setSecret({ key: d.key, code: d.code ?? '' }); }}>
        <input type="hidden" name="id" value={id} />
        {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <SubmitButton variant="secondary" size={size}><KeyRound /> {children}</SubmitButton>
      </ActionForm>
      <Reveal secret={secret} onClose={() => setSecret(null)} usage={usage} />
    </>
  );
}

/** A dialog form that, when it succeeds, shows the secret the action returned. */
export function SecretFormDialog({ action, fields, trigger, title, description, submit, usage = 'bin', hidden }: { action: Action; fields: QField[]; trigger: string; title: string; description?: string; submit: string; usage?: KeyUsage; hidden?: Record<string, string> }) {
  const [open, setOpen] = React.useState(false);
  const [secret, setSecret] = React.useState<{ key: string; code: string } | null>(null);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>{trigger}</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title} description={description}>
          <QuickForm action={action} fields={fields} submit={submit} hidden={hidden} onDone={(s) => { setOpen(false); const d = s.data as { key?: string; code?: string } | undefined; if (d?.key) setSecret({ key: d.key, code: d.code ?? '' }); }} />
        </DialogContent>
      </Dialog>
      <Reveal secret={secret} onClose={() => setSecret(null)} usage={usage} />
    </>
  );
}
