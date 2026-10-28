import { notFound } from 'next/navigation';
import Link from 'next/link';
import { FileDown, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { getBatch } from '@/server/queries/chain';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge, StreamTag } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, fmtDateTime, fmtDec, kgText } from '@/lib/utils';
import { VerifyPanel } from './verify-panel';
import { CopyLink } from '../../manifests/[id]/actions';

export const metadata = { title: 'Processing batch' };

export default async function BatchDetail({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  if (!can(u.role, 'processing:read')) notFound();
  const { id } = await params;
  const d = await getBatch(u, id);
  if (!d) notFound();
  const { b, facility, manifest, credit } = d;
  const loss = Math.max(0, b.receivedKg - b.outputKg - b.residueKg);
  const parts = [
    { label: 'Recovered', kg: b.outputKg, cls: 'bg-ok' }, { label: 'Residue to disposal', kg: b.residueKg, cls: 'bg-stream-general' }, { label: 'Lost in process', kg: loss, cls: 'bg-line-strong' },
  ];
  const canVerify = can(u.role, 'processing:verify') && b.status === 'processed' && (u.role === 'platform_admin' || u.orgId !== b.orgId);
  return (
    <>
      <PageHeader back={{ href: '/processing', label: 'Processing' }} title={b.code}
        description={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><StatusBadge status={b.status} /><StreamTag stream={b.stream} /><span>{b.material}</span></span>}
        actions={<><CopyLink path={`/verify/${b.verifyToken}`} /><Button asChild variant="secondary"><a href={`/api/pdf/batch/${b.id}`}><FileDown /> Certificate</a></Button></>} />

      <Panel>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_auto_auto_auto] md:items-end">
          <div>
            <p className="text-sm text-muted">Mass balance, {kgText(b.receivedKg)} received</p>
            <div className="mt-2 flex h-4 overflow-hidden rounded-sm" role="img" aria-label={parts.map((p) => `${p.label} ${kgText(p.kg)}`).join(', ')}>
              {parts.map((p) => p.kg > 0 && <div key={p.label} className={p.cls} style={{ width: `${(p.kg / b.receivedKg) * 100}%` }} />)}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">{parts.map((p) => <li key={p.label} className="flex items-center gap-2"><span className={cn('size-2.5 rounded-[2px]', p.cls)} />{p.label} <span className="num text-muted">{kgText(p.kg)}</span></li>)}</ul>
          </div>
          <div><p className="text-sm text-muted">Diverted</p><p className="num display text-3xl font-bold">{fmtDec(b.diversionRate * 100, 0)}<span className="text-base text-muted"> %</span></p></div>
          <div><p className="text-sm text-muted">Emissions avoided</p><p className="num display text-3xl font-bold">{fmtDec(b.co2eAvoidedKg, 0)}<span className="text-base text-muted"> kg CO₂e</span></p></div>
          <div><p className="text-sm text-muted">Grade</p><p className="display text-3xl font-bold">{b.ecoGrade}</p></div>
        </div>
      </Panel>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel>
          <KeyValue cols={2} items={[
            { label: 'Facility', value: facility.name }, { label: 'Operated by', value: d.processor },
            { label: 'Load', value: manifest ? <Link href={`/manifests/${manifest.id}`} className="text-primary underline dark:text-ink">{manifest.code}</Link> : null }, { label: 'Method', value: b.method },
            { label: 'Output product', value: b.outputProduct }, { label: 'Residue reason', value: b.residueReason },
            { label: 'Energy used', value: b.energyKwh ? `${b.energyKwh} kWh` : null }, { label: 'Processed', value: `${fmtDateTime(b.processedAt)}${d.processedByName ? ` by ${d.processedByName}` : ''}` },
          ]} />
        </Panel>
        <div className="grid content-start gap-4">
          <Panel>
            <h2 className="mb-2 flex items-center gap-2 text-xl">{b.status === 'verified' && <ShieldCheck className="size-5 text-ok" />}Verification</h2>
            {b.status === 'verified' ? (
              <div className="text-sm"><p>Verified by <span className="font-semibold">{d.verifierName}</span></p><p className="text-muted">{fmtDateTime(b.verifiedAt)}</p>
                {credit && <p className="mt-3 rounded border border-line bg-sunken px-3 py-2">Credit <span className="font-semibold">{credit.serial}</span> for <span className="num">{credit.tonnes} t</span> · {credit.status}</p>}</div>
            ) : canVerify ? <VerifyPanel batchId={b.id} /> : <p className="text-sm text-muted">{b.status === 'rejected' ? 'This batch was rejected by the reviewer.' : 'An organisation other than the processor must verify this batch. Credits are issued only after it does.'}</p>}
          </Panel>
        </div>
      </div>
    </>
  );
}
