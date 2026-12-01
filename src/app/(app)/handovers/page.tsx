import { Scale } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { receiverQueue, HANDOVER_STREAMS } from '@/server/env/handovers';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { confirmHandoverAction, disputeHandoverAction } from '@/app/actions/environment';
import { fmtDate, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Handovers to confirm' };

export default async function ReceiverHandoversPage() {
  const u = await requireCan('handovers:confirm');
  const { rows, manifests, batches } = await receiverQueue(u);
  const waiting = rows.filter((r) => r.status === 'declared');
  const done = rows.filter((r) => r.status !== 'declared');
  const manifestOpts = manifests.map((m) => ({ value: m.id, label: `${m.code} (${m.status.replace('_', ' ')})` }));
  const batchOpts = batches.map((b) => ({ value: b.id, label: `${b.code}, ${b.material} (${b.status})` }));
  const row = (h: (typeof rows)[number]) => (
    <li key={h.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <div className="min-w-0">
        <p className="font-medium">{h.business} <span className="font-normal text-muted">· {h.site}</span></p>
        <p className="text-muted">{HANDOVER_STREAMS[h.metric as keyof typeof HANDOVER_STREAMS] ?? h.metric} · {fmtDec(h.declaredKg, 1)} kg declared · {fmtDate(h.handedOn)}{h.reference ? ` · ref ${h.reference}` : ''}</p>
        {h.status === 'confirmed' && h.confirmedKg != null && <p className="text-muted">You confirmed {fmtDec(h.confirmedKg, 1)} kg.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={h.status} />
        {h.status === 'declared' && <>
          <FormDialog trigger="Confirm weight" buttonVariant="primary" size="sm" icon={false} title={`Confirm what you received from ${h.business}`} description="Enter the weight you recorded on your own scale. The business’s records will use your figure." action={confirmHandoverAction} hidden={{ id: h.id }} submit="Confirm" fields={[
            { name: 'confirmedKg', label: 'Weight you received (kg)', type: 'number', value: h.declaredKg, span: 2 },
            { name: 'manifestId', label: 'Manifest it travelled on', type: 'select', options: manifestOpts, hint: 'Optional. Links the load to your chain-of-custody record.' },
            { name: 'batchId', label: 'Processing batch it went into', type: 'select', options: batchOpts, hint: 'Optional. Once that batch is verified, the business can show where its waste ended up.' },
          ]} />
          <FormDialog trigger="Not received" buttonVariant="secondary" size="sm" icon={false} title="This handover did not happen" description="It will be taken out of the business’s records, and they are told why." action={disputeHandoverAction} hidden={{ id: h.id }} submit="Record as not received" fields={[{ name: 'reason', label: 'Why', type: 'textarea', span: 2 }]} />
        </>}
      </div>
    </li>
  );
  return (
    <>
      <PageHeader title="Handovers to confirm" description="Businesses that name you as the receiver of their waste. Confirming the weight makes their records, and any report built on them, rest on your scale and not on their estimate." />
      {!rows.length ? <EmptyState icon={Scale} title="Nothing to confirm" description="When a business records a handover to you, it appears here." /> : <>
        <Section title={`Waiting for you (${waiting.length})`}>{waiting.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{waiting.map(row)}</ul> : <Panel className="text-sm text-muted">Everything has been dealt with.</Panel>}</Section>
        {done.length > 0 && <Section title="Dealt with"><ul className="divide-y divide-line rounded-md border border-line bg-surface">{done.slice(0, 50).map(row)}</ul></Section>}
      </>}
    </>
  );
}
