import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { ticketDetail, CATEGORY_LABEL, STATUSES } from '@/server/business/support';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, QuickForm, FormDialog } from '@/components/quick-form';
import { assignTicketAction, replyTicketAction, setTicketStatusAction } from '@/app/actions/work';
import { fmtDateTime } from '@/lib/utils';
import { cn } from '@/lib/utils';

export const metadata = { title: 'Ticket' };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('support:manage');
  const { id } = await params;
  const d = await ticketDetail(u, id);
  if (!d || !d.staff) notFound();
  const { tk } = d;
  const closed = tk.status === 'closed';
  return (
    <>
      <PageHeader back={{ href: '/support', label: 'All tickets' }} title={tk.subject} description={<span className="inline-flex flex-wrap items-center gap-2"><span className="font-mono text-sm">{tk.code}</span><StatusBadge status={tk.status} /><StatusBadge status={tk.priority} />{CATEGORY_LABEL[tk.category as keyof typeof CATEGORY_LABEL] ?? tk.category}</span>}
        actions={<>{STATUSES.filter((s) => s !== tk.status).map((s) => <ActionButton key={s} action={setTicketStatusAction} values={{ id: tk.id, status: s }} size="md" variant={s === 'resolved' ? 'primary' : 'secondary'}>{s === 'resolved' ? 'Mark resolved' : s === 'closed' ? 'Close' : s === 'open' ? 'Reopen' : 'Waiting on client'}</ActionButton>)}</>} />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-3">
          {d.msgs.map(({ m, name }) => (
            <div key={m.id} className={cn('rounded-md border p-4', m.internal ? 'border-warn/50 bg-warn/10' : m.authorType === 'client' ? 'border-line bg-surface' : 'border-primary/25 bg-primary/5')}>
              <p className="text-sm text-muted">{name ?? 'Unknown'} · {m.authorType === 'client' ? 'Client' : m.internal ? 'Internal note' : 'Your team'} · {fmtDateTime(m.createdAt)}</p>
              <p className="mt-1.5 whitespace-pre-wrap">{m.body}</p>
            </div>))}
          {!closed && <Panel><QuickForm action={replyTicketAction} hidden={{ ticketId: tk.id }} cols={1} submit="Send reply" fields={[{ name: 'body', label: 'Reply', type: 'textarea', rows: 4 }, { name: 'internal', label: 'Internal note only, the client will not see it', type: 'checkbox' }]} /></Panel>}
        </div>
        <div className="grid gap-4">
          <Panel><KeyValue cols={1} items={[{ label: 'Client', value: d.client?.name ?? 'Not linked' }, { label: 'Contact', value: d.client ? [d.client.contactName, d.client.contactPhone].filter(Boolean).join(' · ') || '–' : '–' }, { label: 'Opened', value: fmtDateTime(tk.createdAt) }, { label: 'First reply', value: tk.firstResponseAt ? fmtDateTime(tk.firstResponseAt) : 'Not yet' }, { label: 'Client rating', value: tk.rating ? `${tk.rating} of 5` : '–' }]} /></Panel>
          <Panel><p className="mb-2 text-sm text-muted">Owner: <span className="text-ink">{d.team.find((x) => x.id === tk.assigneeId)?.name ?? 'Unassigned'}</span></p>
            <FormDialog trigger="Change owner" icon={false} title="Change owner" action={assignTicketAction} hidden={{ id: tk.id }} resetOnSuccess={false} submit="Save" fields={[{ name: 'assigneeId', label: 'Owner', type: 'select', value: tk.assigneeId ?? '', options: d.team.map((x) => ({ value: x.id, label: x.name })) }]} /></Panel>
        </div>
      </div>
    </>
  );
}
