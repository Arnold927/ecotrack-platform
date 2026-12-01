import { PackageCheck, Paperclip, Trash2 } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { listSites } from '@/server/env/data';
import { HANDOVER_STREAMS, listHandovers, receiverOptions, traceSummary } from '@/server/env/handovers';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Section, Panel, EmptyState, Ledger } from '@/components/page';
import { FilteredList, type ListItem } from '@/components/filtered-list';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { attachEvidenceAction, createHandoverAction, deleteHandoverAction } from '@/app/actions/environment';
import { fmtDate, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Waste handovers' };
const todayIso = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default async function HandoversPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const [sites, rows, receivers] = await Promise.all([listSites(u, a.orgId), listHandovers(u, a.orgId), receiverOptions(u, a.orgId)]);
  const tr = traceSummary(rows);
  const items: ListItem[] = rows.map((h) => ({
    key: h.id, text: `${h.receiverName} ${h.site} ${h.reference ?? ''} ${HANDOVER_STREAMS[h.metric as keyof typeof HANDOVER_STREAMS] ?? h.metric}`,
    facets: { status: h.status, stream: h.metric, site: h.site }, sort: { date: h.handedOn, kg: h.kg },
    node: (
      <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
        <div className="min-w-0">
          <p className="font-medium">{HANDOVER_STREAMS[h.metric as keyof typeof HANDOVER_STREAMS] ?? h.metric} <span className="num font-normal">{fmtDec(h.kg, 1)} kg</span>{h.status === 'confirmed' && h.confirmedKg != null && Math.abs(h.confirmedKg - h.declaredKg) >= 0.5 && <span className="font-normal text-muted"> (you said {fmtDec(h.declaredKg, 1)})</span>}</p>
          <p className="text-muted">{fmtDate(h.handedOn)} · {h.site} · to {h.receiverName}{h.reference ? ` · ref ${h.reference}` : ''}</p>
          {(h.manifest || h.batch) && <p className="text-muted">{h.manifest ? `Manifest ${h.manifest}` : ''}{h.manifest && h.batch ? ' · ' : ''}{h.batch ? `Batch ${h.batch}${h.batchVerified ? ` (verified${h.recoveredKg != null ? `, about ${fmtDec(h.recoveredKg, 0)} kg recovered` : ''})` : ' (not yet verified)'}` : ''}</p>}
          {h.note && <p className="text-muted">{h.note}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={h.status} />
          {!h.receiverOrgId && h.status === 'declared' && <Badge tone="neutral">Receiver is not on the platform</Badge>}
          {h.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {h.files}</Badge>}
          {write && <>
            <FormDialog trigger="Attach ticket" buttonVariant="secondary" size="sm" icon={false} title="Attach the weighbridge ticket or receipt" description="PDF, image or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity: 'handover', entityId: h.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
            {h.status !== 'confirmed' && <ActionButton action={deleteHandoverAction} values={{ id: h.id }} variant="ghost" pending="Deleting"><Trash2 /> <span className="sr-only">Delete this handover</span></ActionButton>}
          </>}
        </div>
      </li>),
  }));
  return (
    <>
      <PageHeader title="Waste handovers" description={`${a.name}. Waste you give to a collector or recycler. Name a receiver on the platform and it confirms the weight, so your figures are the weighed ones and can be followed to a verified batch.`}
        actions={write && sites.length > 0 && <FormDialog trigger="Record a handover" buttonVariant="primary" title="Record a handover" description="The amount goes into your waste figures as an estimate until the receiver confirms it." action={createHandoverAction} submit="Save handover" fields={[
          { name: 'siteId', label: 'Site', type: 'select', required: true, options: sites.map((s) => ({ value: s.id, label: s.name })) }, { name: 'handedOn', label: 'Day handed over', type: 'date', value: todayIso() },
          { name: 'metric', label: 'Kind of waste', type: 'select', required: true, value: 'waste_general', options: Object.entries(HANDOVER_STREAMS).map(([value, label]) => ({ value, label })) }, { name: 'declaredKg', label: 'Weight (kg)', type: 'number' },
          { name: 'receiverOrgId', label: 'Received by (on the platform)', type: 'select', span: 2, options: receivers.map((r) => ({ value: r.id, label: `${r.name} (${r.type === 'recycler' ? 'recycler' : 'collector'})` })), hint: 'Choose one to ask them to confirm. Leave empty if they are not listed.' },
          { name: 'receiverName', label: 'Or type who received it', span: 2, hint: 'Needed when the receiver is not on the platform.' },
          { name: 'reference', label: 'Ticket or reference' }, { name: 'note', label: 'Note' },
        ]} />} />
      {!sites.length ? <EmptyState icon={PackageCheck} title="Add a site first" description="A handover belongs to a site. Add one under Meters and readings." /> : <>
        {rows.length > 0 && <Ledger items={[
          { label: 'Handovers', value: String(tr.count) }, { label: 'Waste handed over', value: fmtDec(tr.totalKg, 0), unit: 'kg' },
          { label: 'Weighed by the receiver', value: tr.confirmedPct == null ? '–' : fmtDec(tr.confirmedPct, 0), unit: tr.confirmedPct == null ? undefined : '%', tone: tr.confirmedPct != null && tr.confirmedPct >= 80 ? 'ok' : undefined },
          { label: 'Traced to a verified batch', value: tr.tracedPct == null ? '–' : fmtDec(tr.tracedPct, 0), unit: tr.tracedPct == null ? undefined : '%', tone: tr.tracedPct != null && tr.tracedPct >= 50 ? 'ok' : undefined },
        ]} />}
        <Section title="Handovers" description="Newest first. A confirmed handover cannot be deleted: ask the receiver to dispute it if it was a mistake.">
          <FilteredList list noun="handover" className="divide-y divide-line rounded-md border border-line bg-surface" placeholder="Search handovers" pageSize={15}
            facets={[{ key: 'status', label: 'Status' }, { key: 'stream', label: 'Kind', labels: HANDOVER_STREAMS }, { key: 'site', label: 'Site' }]}
            sorts={[{ key: 'date', label: 'Newest first', dir: 'desc' }, { key: 'kg', label: 'Heaviest', dir: 'desc' }]}
            items={items} empty={<Panel className="text-sm text-muted">No handovers yet. Record one each time waste leaves your site.</Panel>} />
        </Section>
        <Section><Panel className="text-sm text-muted"><p>A handover is also one waste entry in your records, so your carbon footprint and diversion figures use the same weights. Entries from handovers cannot be deleted on their own page; delete the handover instead.</p></Panel></Section>
      </>}
    </>
  );
}
