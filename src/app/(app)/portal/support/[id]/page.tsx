import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { ticketDetail } from '@/server/business/support';
import { PageHeader, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, QuickForm } from '@/components/quick-form';
import { rateTicketAction, replyTicketAction } from '@/app/actions/work';
import { fmtDateTime, cn } from '@/lib/utils';

export const metadata = { title: 'Support request' };

export default async function PortalTicket({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('portal:client');
  const { id } = await params;
  const d = await ticketDetail(u, id);
  if (!d || d.staff) notFound();
  const { tk } = d;
  return (
    <>
      <PageHeader back={{ href: '/portal/support', label: 'All requests' }} title={tk.subject} description={<span className="inline-flex items-center gap-2"><span className="font-mono text-sm">{tk.code}</span><StatusBadge status={tk.status} /></span>} />
      <div className="mt-8 grid max-w-3xl gap-3">
        {d.msgs.map(({ m, name }) => (
          <div key={m.id} className={cn('rounded-md border p-4', m.authorType === 'client' ? 'border-line bg-surface' : 'border-primary/25 bg-primary/5')}>
            <p className="text-sm text-muted">{m.authorType === 'client' ? 'You' : `${name ?? 'Support team'}`} · {fmtDateTime(m.createdAt)}</p><p className="mt-1.5 whitespace-pre-wrap">{m.body}</p></div>))}
        {tk.status !== 'closed' && <Panel><QuickForm action={replyTicketAction} hidden={{ ticketId: tk.id }} cols={1} submit="Send reply" fields={[{ name: 'body', label: tk.status === 'resolved' ? 'Still not right? Reply to reopen' : 'Reply', type: 'textarea', rows: 3 }]} /></Panel>}
        {(tk.status === 'resolved' || tk.status === 'closed') && !tk.rating && <Panel><p className="mb-2 font-medium">How did we do?</p><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5].map((n) => <ActionButton key={n} action={rateTicketAction} values={{ id: tk.id, rating: String(n) }}>{n} {n === 1 ? 'star' : 'stars'}</ActionButton>)}</div></Panel>}
        {tk.rating ? <p className="text-sm text-muted">You rated this {tk.rating} of 5. Thank you.</p> : null}
      </div>
    </>
  );
}
