import Link from 'next/link';
import { appUrl } from '@/server/app-url';
import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { reportDetail } from '@/server/reports';
import { signoffsFor } from '@/server/env/signoff';
import { isEnvReportKind } from '@/server/env/reports';
import { can } from '@/server/rbac';
import { AssurancePanel } from '@/components/assurance';
import { FormDialog } from '@/components/quick-form';
import { approveReportAction } from '@/app/actions/environment';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Qr } from '@/components/qr';
import { fmtDateTime, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Report' };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('reports:generate');
  const { id } = await params;
  const d = await reportDetail(u, id);
  if (!d) notFound();
  const url = `/verify/${d.r.verifyToken}`;
  const env = isEnvReportKind(d.r.kind);
  const review = env ? await signoffsFor(d.r.id) : null;
  const mine = u.role === 'platform_admin' || u.orgId === d.r.orgId;
  return (
    <>
      <PageHeader back={{ href: '/reports', label: 'All reports' }} title={d.r.title} description={`${d.org}. Generated ${fmtDateTime(d.r.createdAt)} by ${d.by ?? 'unknown'}.`}
        actions={<><Button asChild variant="secondary" size="md"><a href={`/api/pdf/report/${d.r.id}`}>Download PDF</a></Button><Button asChild variant="secondary" size="md"><Link href={url}>Public check page</Link></Button></>} />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Panel><KeyValue cols={2} items={Object.entries(d.r.summary).map(([k, v]) => ({ label: k, value: <span className="num font-semibold">{typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 2) : String(v)}</span> }))} />
          <div className="perforation my-5" /><p className="num break-all text-xs text-muted">Fingerprint {d.r.contentHash}</p>
          <p className="mt-1 text-sm">{d.intact ? 'The stored figures still match the fingerprint.' : <span className="font-semibold text-danger">The stored figures no longer match the fingerprint.</span>}</p></Panel>
        <div className="grid gap-6">
          <Panel className="text-center"><Qr value={`${appUrl()}${url}`} size={160} /><p className="mt-2 text-sm text-muted">Scan to check this report</p></Panel>
        </div>
      </div>
      {review && (
        <div className="mt-6 max-w-2xl">
          <AssurancePanel state={review.state} events={review.events} preparedBy={d.by ?? 'unknown'} preparedAt={d.r.createdAt}>
            {review.state === 'prepared' && can(u.role, 'signoff:approve') && mine && <FormDialog trigger="Approve this report" buttonVariant="primary" icon={false} title="Approve this report" description="You are saying that the organisation accepts these figures as correct. Check the figures and the estimates first. An independent verifier linked to you can then check and sign it." action={approveReportAction} hidden={{ reportId: d.r.id }} submit="Approve" fields={[{ name: 'note', label: 'Note (optional)', span: 2 }]} />}
            {review.state === 'prepared' && !(can(u.role, 'signoff:approve') && mine) && <p className="text-sm text-muted">The organisation approves its own reports. A consultancy cannot approve on its behalf.</p>}
            {review.state === 'returned' && <p className="text-sm text-muted">The verifier sent this back. Correct the records it points to and generate the report again.</p>}
          </AssurancePanel>
        </div>)}
    </>
  );
}
