import { requireCan } from '@/server/auth/session';
import { listRequests } from '@/server/access';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { ActionButton } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { setRequestStatusAction } from '@/app/actions/public';
import { fmtDateTime } from '@/lib/utils';
import { Inbox } from 'lucide-react';

export const metadata = { title: 'Access requests' };

export default async function RequestsPage() {
  const u = await requireCan('platform:manage');
  const rows = await listRequests(u);
  return (
    <>
      <PageHeader title="Access requests" description="People who asked to join from the public site." />
      <Ledger items={[{ label: 'New', value: String(rows.filter((r) => r.status === 'new').length), tone: 'primary' }, { label: 'Contacted', value: String(rows.filter((r) => r.status === 'contacted').length) }, { label: 'Onboarded', value: String(rows.filter((r) => r.status === 'onboarded').length), tone: 'ok' }]} />
      <Section><FilteredList noun="request" className="grid gap-2" placeholder="Search company, name or email" facets={[{ key: 'status', label: 'Status', order: ['new', 'contacted', 'onboarded', 'declined'] }]}
        sorts={[{ key: 'newest', label: 'Newest first', dir: 'desc' }, { key: 'company', label: 'Company', dir: 'asc' }]}
        empty={<EmptyState icon={Inbox} title="No requests yet" description="Requests from the public site appear here." />}
        items={rows.map((r) => ({ key: r.id, text: `${r.company} ${r.firstName} ${r.lastName} ${r.email} ${r.role} ${r.comments ?? ''}`, facets: { status: r.status }, sort: { newest: new Date(r.createdAt).toISOString(), company: r.company }, node: (
        <Panel key={r.id}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">{r.company} <StatusBadge status={r.status} /></p><p className="text-sm text-muted">{r.firstName} {r.lastName} · <a className="underline" href={`mailto:${r.email}`}>{r.email}</a> · {r.role} · {fmtDateTime(r.createdAt)}</p>{r.comments && <p className="mt-1 text-sm">{r.comments}</p>}</div>
          <div className="flex flex-wrap gap-2">{(['contacted', 'onboarded', 'declined'] as const).filter((s) => s !== r.status).map((s) => <ActionButton key={s} action={setRequestStatusAction} values={{ id: r.id, status: s }}>{s === 'contacted' ? 'Mark contacted' : s === 'onboarded' ? 'Mark onboarded' : 'Decline'}</ActionButton>)}</div></div></Panel>) }))} /></Section>
    </>
  );
}
