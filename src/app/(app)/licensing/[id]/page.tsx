import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { getApplication } from '@/server/regulator/licensing';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { QuickForm } from '@/components/quick-form';
import { CopyLink } from '../../manifests/[id]/actions';
import { decideApplicationAction } from '@/app/actions/regulator';
import { LICENSE_TYPES } from '@/domain/regulation';
import { fmtDate, fmtDateTime, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Licence application' };

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('licensing:read');
  const { id } = await params;
  const d = await getApplication(u, id);
  if (!d) notFound();
  const { a, org, license, decider, fee } = d;
  const det = a.details as Record<string, string | number | null>;
  const decidable = can(u.role, 'licensing:decide') && ['submitted', 'more_info'].includes(a.status);
  return (
    <>
      <PageHeader back={{ href: '/licensing', label: 'Licensing' }} title={a.code} description={<span className="flex items-center gap-3"><StatusBadge status={a.status} />{LICENSE_TYPES[a.licenseType as keyof typeof LICENSE_TYPES]?.label} · {a.kind}</span>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-6">
          <Panel>
            <KeyValue items={[
              { label: 'Applicant', value: org.name }, { label: 'Submitted', value: fmtDateTime(a.createdAt) },
              { label: 'Activity', value: String(det.activity ?? '') }, { label: 'Premises', value: String(det.premises ?? '') },
              { label: 'Vehicles', value: det.fleetSize != null ? String(det.fleetSize) : null }, { label: 'Fee on approval', value: fee ? fmtKes(fee.amountKes) : null },
              { label: 'Notes', value: det.notes ? String(det.notes) : null }, { label: 'KRA PIN', value: org.kraPin },
            ]} />
          </Panel>
          {a.decidedAt && (
            <Panel><h2 className="mb-2 text-xl">Decision</h2>
              <p className="text-sm"><StatusBadge status={a.status} /> by {decider ?? 'NEMA'} on {fmtDate(a.decidedAt)}</p>
              {a.decisionNote && <p className="mt-2 text-sm text-muted">{a.decisionNote}</p>}
            </Panel>
          )}
        </div>
        <div className="grid content-start gap-4">
          {license && (
            <Panel className="ticket">
              <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-ok" />Licence issued</p>
              <p className="display mt-1 text-2xl font-bold">{license.number}</p>
              <p className="mt-1 text-sm">Valid {fmtDate(license.issuedAt)} to {fmtDate(license.expiresAt)}</p>
              <div className="mt-3 flex flex-wrap gap-2"><CopyLink path={`/verify/${license.verifyToken}`} /><Link href={`/verify/${license.verifyToken}`} className="text-sm text-primary underline dark:text-ink">Public page</Link></div>
            </Panel>
          )}
          {decidable && (
            <Panel>
              <h2 className="mb-3 text-xl">Decide</h2>
              <QuickForm action={decideApplicationAction} cols={1} submit="Save decision" resetOnSuccess={false} hidden={{ applicationId: a.id }} fields={[
                { name: 'decision', label: 'Decision', type: 'select', required: true, value: 'approve', options: [{ value: 'approve', label: 'Approve and issue licence' }, { value: 'more_info', label: 'Ask for more information' }, { value: 'reject', label: 'Reject' }] },
                { name: 'note', label: 'Note to applicant', type: 'textarea', rows: 3, hint: 'Required unless you approve.' },
              ]} />
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
