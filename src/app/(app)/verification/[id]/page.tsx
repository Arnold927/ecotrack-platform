import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { reportDetail } from '@/server/reports';
import { signoffsFor } from '@/server/env/signoff';
import { isEnvReportKind } from '@/server/env/reports';
import { AssurancePanel } from '@/components/assurance';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Button } from '@/components/ui/button';
import { openClientAction, verifyReportAction } from '@/app/actions/environment';
import { fmtDateTime, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Verify a report' };

export default async function VerifyReportPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('signoff:verify');
  const { id } = await params;
  const d = await reportDetail(u, id);
  if (!d || !isEnvReportKind(d.r.kind)) notFound();
  const review = await signoffsFor(d.r.id);
  const estimateRows = Object.entries(d.r.summary).filter(([k]) => /estimate/i.test(k));
  return (
    <>
      <PageHeader back={{ href: '/verification', label: 'Reports to verify' }} title={d.r.title} description={`${d.org}. Generated ${fmtDateTime(d.r.createdAt)} by ${d.by ?? 'unknown'}.`}
        actions={<>
          <ActionButton action={openClientAction} values={{ orgId: d.r.orgId }} variant="secondary" pending="Opening">Open their records</ActionButton>
          <Button asChild variant="secondary" size="md"><a href={`/api/pdf/report/${d.r.id}`}>Download PDF</a></Button>
          <Button asChild variant="secondary" size="md"><Link href={`/verify/${d.r.verifyToken}`}>Public check page</Link></Button>
        </>} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel>
          {estimateRows.length > 0 && <p className="mb-4 rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-sm">Some of these figures rest on estimates. Open their records to see which entries, and what proof is attached.</p>}
          <KeyValue cols={2} items={Object.entries(d.r.summary).map(([k, v]) => ({ label: k, value: <span className="num font-semibold">{typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 2) : String(v)}</span> }))} />
          <div className="perforation my-5" /><p className="num break-all text-xs text-muted">Fingerprint {d.r.contentHash}</p>
          <p className="mt-1 text-sm">{d.intact ? 'The stored figures still match the fingerprint.' : <span className="font-semibold text-danger">The stored figures no longer match the fingerprint. Do not verify this report.</span>}</p>
        </Panel>
        <AssurancePanel state={review.state} events={review.events} preparedBy={d.by ?? 'unknown'} preparedAt={d.r.createdAt}>
          {review.state === 'approved' && d.intact && <>
            <FormDialog trigger="Sign as verified" buttonVariant="primary" icon={false} title="Sign this report as verified" description="You are saying that you checked these figures against the organisation’s records and found them fair. Your name, organisation and the time are shown on the public check page." action={verifyReportAction} hidden={{ reportId: d.r.id, decision: 'signed' }} submit="Sign" fields={[{ name: 'note', label: 'Note (optional)', type: 'textarea', span: 2, hint: 'Kept with the report for the organisation. It is not shown publicly.' }]} />
            <FormDialog trigger="Return with a reason" buttonVariant="secondary" icon={false} title="Return this report" description="The organisation is told why. The report stays as it is; they correct their records and generate a new one." action={verifyReportAction} hidden={{ reportId: d.r.id, decision: 'rejected' }} submit="Return" fields={[{ name: 'note', label: 'What is wrong', type: 'textarea', span: 2 }]} />
          </>}
          {review.state === 'prepared' && <p className="text-sm text-muted">The organisation has not approved this report yet.</p>}
        </AssurancePanel>
      </div>
    </>
  );
}
