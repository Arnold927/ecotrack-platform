import { notFound } from 'next/navigation';
import Link from 'next/link';
import { FileDown, ShieldCheck, ShieldAlert } from 'lucide-react';
import { requireUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { getManifest } from '@/server/queries/chain';
import { manifestRibbon } from '@/server/chain/view';
import { checkManifest } from '@/domain/manifest';
import { weightVariancePct, VARIANCE_TOLERANCE_PCT } from '@/domain/carbon';
import { PageHeader, Panel, KeyValue, Section } from '@/components/page';
import { ChainRibbon } from '@/components/chain-ribbon';
import { StatusBadge, StreamTag, Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table';
import { fmtDateTime, kgText } from '@/lib/utils';
import { ReceiveForm, DisputeForm, ResolveForm, ConfirmDisposalButton, CopyLink } from './actions';

export const metadata = { title: 'Manifest' };

export default async function ManifestDetail({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (!can(u.role, 'manifests:read')) notFound();
  const { id } = await params;
  const d = await getManifest(u, id);
  if (!d) notFound();
  const { m, facility, collections, tickets, batches, history } = d;
  const landfill = facility.type === 'landfill';
  const integrity = checkManifest({ ...m, carrierSignature: m.carrierSignature, disposerSignature: m.disposerSignature }, collections.map((c) => c.code));
  const intact = integrity.content && integrity.carrier !== false && integrity.disposer !== false;
  const variance = m.receivedKg != null ? weightVariancePct(m.declaredKg, m.receivedKg) : null;
  const pickupKg = collections.reduce((a, c) => a + c.weightKg, 0);

  const isReceiver = can(u.role, 'manifests:receive') && (u.role === 'platform_admin' || u.orgId === facility.orgId);
  const isCarrier = u.orgId === m.orgId;
  const involved = u.role === 'platform_admin' || u.role === 'nema_officer' || isCarrier || u.orgId === facility.orgId;
  const canProcess = can(u.role, 'processing:write') && m.status === 'delivered' && !landfill && (u.role === 'platform_admin' || u.orgId === facility.orgId);

  return (
    <>
      <PageHeader back={{ href: '/manifests', label: 'Manifests' }} title={m.code}
        description={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusBadge status={m.status} /><StreamTag stream={m.stream} /><span>{kgText(m.declaredKg)} declared</span></span>}
        actions={<>
          <CopyLink path={`/verify/${m.verifyToken}`} />
          <Button asChild variant="secondary"><a href={`/api/pdf/manifest/${m.id}`}><FileDown /> PDF</a></Button>
          {canProcess && <Button asChild variant="action"><Link href={`/processing/new?manifest=${m.id}`}>Record processing</Link></Button>}
        </>} />

      <Panel><ChainRibbon steps={manifestRibbon(m, { count: collections.length, kg: pickupKg }, batches, landfill)} /></Panel>

      {m.status === 'disputed' && (
        <div className="mt-4 rounded-md border border-danger/40 bg-danger-soft px-4 py-3 text-sm" role="alert">
          <p className="font-semibold text-danger">This manifest is disputed</p><p>{m.disputeReason}</p>
          {(u.role === 'nema_officer' || u.role === 'platform_admin' || (u.role === 'administrator' && isCarrier)) && <ResolveForm manifestId={m.id} />}
        </div>
      )}

      {isReceiver && m.status === 'in_transit' && (
        <Section title="Weigh this load in" description={`${m.vehicleReg ?? 'The vehicle'} is carrying ${kgText(m.declaredKg)} declared. Enter the weighbridge readings.`}>
          <ReceiveForm manifestId={m.id} declaredKg={m.declaredKg} />
        </Section>
      )}
      {isReceiver && landfill && m.status === 'delivered' && <div className="mt-4"><ConfirmDisposalButton manifestId={m.id} /></div>}

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-6">
          <Panel>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start">
              <div><p className="text-sm text-muted">From</p><p className="display text-xl font-bold">{d.carrier}</p><p className="text-sm text-muted">{m.originText}</p></div>
              <div className="hidden pt-6 text-faint sm:block" aria-hidden>→</div>
              <div><p className="text-sm text-muted">To</p><p className="display text-xl font-bold">{facility.name}</p><p className="text-sm text-muted">{d.facilityOrgName}</p></div>
            </div>
            <div className="perforation my-5" />
            <KeyValue cols={3} items={[
              { label: 'Declared', value: kgText(m.declaredKg) },
              { label: 'Weighed in', value: m.receivedKg != null ? kgText(m.receivedKg) : 'Not yet weighed' },
              { label: 'Difference', value: variance == null ? '–' : <span className={Math.abs(variance) > VARIANCE_TOLERANCE_PCT ? 'text-warn' : ''}>{variance > 0 ? '+' : ''}{variance}%{Math.abs(variance) > VARIANCE_TOLERANCE_PCT && ' · review'}</span> },
              { label: 'Vehicle', value: m.vehicleReg }, { label: 'Driver', value: m.driverName }, { label: 'Transporter licence', value: m.transporterLicense },
              { label: 'Waste', value: m.physicalNature }, { label: 'Containers', value: m.containers }, { label: 'Hazardous', value: m.hazardous ? 'Yes' : 'No' },
            ]} />
          </Panel>

          <Section title="Pickups on this load">
            <DataTable rowHref="/collections/{id}" pageSize={10}
              columns={[{ key: 'code', header: 'Code', format: 'code' }, { key: 'sourceName', header: 'Source' }, { key: 'collectedAt', header: 'Collected', format: 'datetime', hideBelow: 'md' }, { key: 'weightKg', header: 'Weight', format: 'kg', align: 'right', total: true }]}
              rows={collections.map((c) => ({ ...c, collectedAt: c.collectedAt.toISOString() }))} />
          </Section>

          {tickets.length > 0 && (
            <Section title="Weighbridge tickets">
              <DataTable pageSize={5}
                columns={[{ key: 'ticketNo', header: 'Ticket', format: 'code' }, { key: 'weighedAt', header: 'Weighed', format: 'datetime' }, { key: 'grossKg', header: 'Gross', format: 'kg', align: 'right' }, { key: 'tareKg', header: 'Tare', format: 'kg', align: 'right' }, { key: 'netKg', header: 'Net', format: 'kg', align: 'right' }]}
                rows={tickets.map((x) => ({ ...x, weighedAt: x.weighedAt.toISOString() }))} />
            </Section>
          )}

          {batches.length > 0 && (
            <Section title="Processing">
              <DataTable rowHref="/processing/{id}" pageSize={5}
                columns={[{ key: 'code', header: 'Batch', format: 'code' }, { key: 'material', header: 'Material' }, { key: 'outputKg', header: 'Recovered', format: 'kg', align: 'right' }, { key: 'diversionRate', header: 'Diverted', format: 'pct', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]}
                rows={batches} />
            </Section>
          )}
        </div>

        <div className="grid content-start gap-6">
          <Panel>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xl">Signatures</h2>
              {intact ? <Badge tone="ok"><ShieldCheck className="size-3.5" /> Intact</Badge> : <Badge tone="danger"><ShieldAlert className="size-3.5" /> Altered</Badge>}
            </div>
            <ul className="grid gap-4 text-sm">
              {([['Carrier', m.carrierSignature, integrity.carrier], ['Receiving facility', m.disposerSignature, integrity.disposer]] as const).map(([role, sig, ok]) => (
                <li key={role} className="border-l-2 pl-3" style={{ borderColor: sig ? (ok === false ? 'hsl(var(--danger))' : 'hsl(var(--primary))') : 'hsl(var(--line-strong))' }}>
                  <p className="text-muted">{role}</p>
                  {sig ? (<><p className="font-semibold">{sig.name}</p><p className="text-muted">{fmtDateTime(sig.at)}</p><p className="num mt-0.5 break-all text-xs text-faint" title="Fingerprint of the signed content">{sig.hash.slice(0, 24)}…</p></>) : <p className="text-faint">Waiting</p>}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted">Each signature is bound to a fingerprint of this manifest. If any declared detail were changed afterwards, the signature would show as altered.</p>
          </Panel>

          {involved && ['in_transit', 'delivered'].includes(m.status) && <Panel><h2 className="mb-2 text-xl">Something wrong?</h2><DisputeForm manifestId={m.id} /></Panel>}

          <Panel>
            <h2 className="mb-3 text-xl">History</h2>
            <ol className="grid gap-3 text-sm">
              {history.map((h) => (
                <li key={h.seq} className="flex gap-3"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden /><div><p className="font-medium">{h.action.replace(/^manifest\./, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}{h.user && <span className="font-normal text-muted"> by {h.user}</span>}</p><p className="text-xs text-muted">{fmtDateTime(h.ts)} · entry {h.seq}</p></div></li>
              ))}
              {history.length === 0 && <li className="text-muted">No audit entries yet for this record.</li>}
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}
