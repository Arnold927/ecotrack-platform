'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Smartphone } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import type { ActionState } from '@/server/action';

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Pay an invoice by M-Pesa prompt. Without Safaricom credentials the payment is simulated and can be approved or cancelled here. */
export function MpesaPay({ invoiceId, owed, defaultPhone, start, simulate, check, canSimulate, unavailable }: { invoiceId: string; owed: string; defaultPhone?: string; start: Action; simulate: Action; check: Action; canSimulate: boolean; unavailable?: string }) {
  const [pending, setPending] = React.useState<{ paymentId: string; mode: string } | null>(null);
  const router = useRouter();
  const [note, setNote] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(false);

  const ask = React.useCallback(async (quiet: boolean) => {
    if (!pending) return;
    setChecking(true);
    const fd = new FormData(); fd.set('paymentId', pending.paymentId);
    const r = await check(null, fd).catch(() => null);
    setChecking(false);
    if (!r) { if (!quiet) setNote('Could not reach the server. Try again.'); return; }
    const st = (r.data as { status?: string } | undefined)?.status;
    if (r.ok && st && st !== 'pending') { setNote(r.message ?? null); router.refresh(); if (st === 'applied') setPending(null); return; }
    if (!r.ok) { if (!quiet) setNote(r.error ?? null); return; }
    if (!quiet) setNote(r.message ?? null);
  }, [pending, check, router]);

  // While a live prompt is open, ask Safaricom every few seconds for a minute and a half, in case the callback is slow.
  React.useEffect(() => {
    if (!pending || pending.mode !== 'live') return;
    let n = 0;
    const id = setInterval(() => { if (++n > 12) clearInterval(id); else void ask(true); }, 7000);
    return () => clearInterval(id);
  }, [pending, ask]);
  if (unavailable) return <p className="rounded-md border border-line bg-sunken/60 p-3 text-sm text-muted">{unavailable}</p>;
  return (
    <div className="grid gap-3">
      <ActionForm inlineError action={start} className="sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" onSuccess={(s) => { const d = s.data as { paymentId?: string; mode?: string } | undefined; if (d?.paymentId) setPending({ paymentId: d.paymentId, mode: d.mode ?? 'live' }); }}>
        <input type="hidden" name="invoiceId" value={invoiceId} />
        <FormField name="phone" label="M-Pesa phone number" hint={`Sends a prompt for ${owed}.`}><Input type="tel" inputMode="tel" defaultValue={defaultPhone} placeholder="0712 345 678" /></FormField>
        <SubmitButton pendingLabel="Sending prompt"><Smartphone /> Pay with M-Pesa</SubmitButton>
      </ActionForm>
      {pending && (
        <div className="rounded-md border border-line bg-sunken/60 p-3 text-sm">
          {pending.mode === 'live' ? <>
              <p>Waiting for the customer to enter their M-Pesa PIN. We check with Safaricom every few seconds and this page updates when the payment lands.</p>
              {note && <p className="mt-1 text-muted" role="status">{note}</p>}
              <Button variant="secondary" size="sm" className="mt-2 mr-2" disabled={checking} onClick={() => void ask(false)}>{checking ? 'Checking' : 'Check payment status'}</Button>
            </> : (
            <>
              <p className="mb-2">No Safaricom credentials are saved, so this is a simulated prompt. Play the customer:</p>
              {canSimulate && (
                <div className="flex gap-2">
                  {(['true', 'false'] as const).map((a) => (
                    <ActionForm key={a} action={simulate} className="inline-grid" onSuccess={() => { setPending(null); router.refresh(); }}>
                      <input type="hidden" name="paymentId" value={pending.paymentId} /><input type="hidden" name="approve" value={a} />
                      <SubmitButton variant={a === 'true' ? 'primary' : 'secondary'} size="sm">{a === 'true' ? 'Simulate approval' : 'Simulate cancel'}</SubmitButton>
                    </ActionForm>
                  ))}
                </div>)}
            </>)}
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setPending(null); setNote(null); router.refresh(); }}>Dismiss</Button>
        </div>)}
    </div>
  );
}
