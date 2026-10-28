import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { getReport } from '@/server/regulator/citizen';
import { REPORT_TYPES } from '@/domain/regulation';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton } from '@/components/quick-form';
import { feedbackAction } from '@/app/actions/regulator';
import { fmtDateTime } from '@/lib/utils';

export const metadata = { title: 'Your report' };

export default async function MyReport({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('citizen:report');
  const { id } = await params;
  const d = await getReport(u, id);
  if (!d || d.r.reporterId !== u.id) notFound();
  const { r } = d;
  return (
    <>
      <PageHeader back={{ href: '/community', label: 'Home' }} title={REPORT_TYPES[r.type as keyof typeof REPORT_TYPES]?.label ?? r.type} description={<span className="inline-flex items-center gap-2"><span className="font-mono text-sm">{r.code}</span><StatusBadge status={r.status} /></span>} />
      <div className="mt-8 grid max-w-3xl gap-6">
        <Panel><KeyValue cols={2} items={[{ label: 'Where', value: r.locationText }, { label: 'Reported', value: fmtDateTime(r.createdAt) }, { label: 'Details', value: r.details ?? '–' }, { label: 'Being handled by', value: d.assignee ?? 'Waiting to be assigned' }]} /></Panel>
        <Panel><h2 className="mb-3 text-xl">What has happened</h2><ol className="grid gap-3 border-l-2 border-line pl-4">{d.events.map(({ e, by }) => <li key={e.id}><p className="font-medium">{e.event}</p><p className="text-sm text-muted">{fmtDateTime(e.createdAt)}{by ? ` · ${by}` : ''}</p></li>)}</ol></Panel>
        {r.status === 'resolved' && !r.feedbackRating && <Panel><p className="mb-2 font-medium">Was it fixed properly?</p><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5].map((n) => <ActionButton key={n} action={feedbackAction} values={{ reportId: r.id, rating: String(n) }}>{n} {n === 1 ? 'star' : 'stars'}</ActionButton>)}</div></Panel>}
        {r.feedbackRating ? <p className="text-sm text-muted">You rated this {r.feedbackRating} of 5. Thank you.</p> : null}
      </div>
    </>
  );
}
