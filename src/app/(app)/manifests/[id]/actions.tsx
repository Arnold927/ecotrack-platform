'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { Check, Link2 } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select, Textarea } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/page';
import { kgText } from '@/lib/utils';
import { confirmDisposalAction, disputeAction, receiveAction, resolveDisputeAction } from '@/app/actions/chain';

export function ReceiveForm({ manifestId, declaredKg }: { manifestId: string; declaredKg: number }) {
  const [gross, setGross] = React.useState(''); const [tare, setTare] = React.useState('');
  const net = Number(gross) - Number(tare);
  const ok = gross !== '' && tare !== '' && net > 0;
  const variance = ok ? ((net - declaredKg) / declaredKg) * 100 : null;
  return (
    <Panel>
      <ActionForm inlineError action={receiveAction} className="gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end sm:grid">
        <input type="hidden" name="manifestId" value={manifestId} />
        <FormField name="grossKg" label="Gross weight (kg)"><Input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} className="num" /></FormField>
        <FormField name="tareKg" label="Tare weight (kg)"><Input inputMode="decimal" value={tare} onChange={(e) => setTare(e.target.value)} className="num" /></FormField>
        <div><p className="mb-1.5 text-sm font-medium">Net</p><p className="num display flex h-9 items-center text-2xl font-bold">{ok ? kgText(net) : '–'}{variance != null && <span className={`ml-2 text-sm font-normal ${Math.abs(variance) > 5 ? 'text-warn' : 'text-muted'}`}>{variance > 0 ? '+' : ''}{variance.toFixed(1)}%</span>}</p></div>
        <SubmitButton variant="action" pendingLabel="Signing">Receive and sign</SubmitButton>
      </ActionForm>
    </Panel>
  );
}

export function DisputeForm({ manifestId }: { manifestId: string }) {
  return (
    <ActionForm inlineError action={disputeAction}>
      <input type="hidden" name="manifestId" value={manifestId} />
      <FormField name="reason" label="What is wrong?"><Textarea rows={2} placeholder="Weight does not match, wrong material, damaged load" /></FormField>
      <SubmitButton variant="secondary" pendingLabel="Sending">Dispute this manifest</SubmitButton>
    </ActionForm>
  );
}

export function ResolveForm({ manifestId }: { manifestId: string }) {
  return (
    <ActionForm inlineError action={resolveDisputeAction} className="mt-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:grid sm:items-end">
      <input type="hidden" name="manifestId" value={manifestId} />
      <FormField name="outcome" label="Outcome"><Select defaultValue="delivered"><option value="delivered">Carry on</option><option value="cancelled">Cancel the load</option></Select></FormField>
      <FormField name="note" label="Note"><Input /></FormField>
      <SubmitButton variant="primary" pendingLabel="Saving">Resolve</SubmitButton>
    </ActionForm>
  );
}

export function ConfirmDisposalButton({ manifestId }: { manifestId: string }) {
  return (
    <ActionForm action={confirmDisposalAction} className="rounded-md border border-line bg-surface p-4 sm:flex sm:items-center sm:justify-between">
      <input type="hidden" name="manifestId" value={manifestId} />
      <p className="text-sm">The load has been weighed in at the disposal site. Confirm it was tipped to close the record.</p>
      <SubmitButton variant="primary" pendingLabel="Confirming"><Check /> Confirm disposal</SubmitButton>
    </ActionForm>
  );
}

export function CopyLink({ path }: { path: string }) {
  return (
    <Button variant="secondary" onClick={async () => { try { await navigator.clipboard.writeText(window.location.origin + path); toast.success('Public verification link copied.'); } catch { toast.error('Could not copy. Select the link manually.'); } }}>
      <Link2 /> Copy verify link
    </Button>
  );
}
