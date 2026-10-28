import Link from 'next/link';
import { appUrl } from '@/server/app-url';
import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { reportDetail } from '@/server/reports';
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
  return (
    <>
      <PageHeader back={{ href: '/reports', label: 'All reports' }} title={d.r.title} description={`${d.org}. Generated ${fmtDateTime(d.r.createdAt)} by ${d.by ?? 'unknown'}.`}
        actions={<><Button asChild variant="secondary" size="md"><a href={`/api/pdf/report/${d.r.id}`}>Download PDF</a></Button><Button asChild variant="secondary" size="md"><Link href={url}>Public check page</Link></Button></>} />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <Panel><KeyValue cols={2} items={Object.entries(d.r.summary).map(([k, v]) => ({ label: k, value: <span className="num font-semibold">{typeof v === 'number' ? fmtDec(v, Number.isInteger(v) ? 0 : 2) : String(v)}</span> }))} />
          <div className="perforation my-5" /><p className="num break-all text-xs text-muted">Fingerprint {d.r.contentHash}</p>
          <p className="mt-1 text-sm">{d.intact ? 'The stored figures still match the fingerprint.' : <span className="font-semibold text-danger">The stored figures no longer match the fingerprint.</span>}</p></Panel>
        <Panel className="text-center"><Qr value={`${appUrl()}${url}`} size={160} /><p className="mt-2 text-sm text-muted">Scan to check this report</p></Panel>
      </div>
    </>
  );
}
