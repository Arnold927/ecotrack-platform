import { requireCan } from '@/server/auth/session';
import { supportOverview, CATEGORIES, CATEGORY_LABEL, PRIORITIES } from '@/server/business/support';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { createTicketAction } from '@/app/actions/work';

export const metadata = { title: 'Support' };

export default async function SupportPage() {
  const u = await requireCan('support:manage');
  const d = await supportOverview(u);
  const hours = (h: number | null) => (h == null ? '–' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`);
  return (
    <>
      <PageHeader title="Support" description="Questions and problems from your clients. Answer them here and they see the reply in their portal."
        actions={<FormDialog trigger="New ticket" title="Open a ticket" action={createTicketAction} submit="Open ticket" fields={[{ name: 'clientId', label: 'Client', type: 'select', options: d.clients.map((c) => ({ value: c.id, label: c.name })) }, { name: 'category', label: 'Type', type: 'select', required: true, value: 'general', options: CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] })) }, { name: 'subject', label: 'Subject', span: 2 }, { name: 'priority', label: 'Priority', type: 'select', required: true, value: 'normal', options: PRIORITIES.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) })) }, { name: 'body', label: 'What happened', type: 'textarea', rows: 4 }]} />} />
      <Ledger items={[{ label: 'Open tickets', value: String(d.open), tone: d.open ? 'primary' : undefined }, { label: 'Urgent', value: String(d.urgent), tone: d.urgent ? 'danger' : undefined }, { label: 'Average first reply', value: hours(d.avgFirstHours) }, { label: 'Client rating', value: d.avgRating ? d.avgRating.toFixed(1) : '–', unit: d.avgRating ? 'of 5' : undefined }]} />
      <Section title="All tickets"><DataTable dateKey="createdAt" dateLabel="Opened" exportName="tickets" searchPlaceholder="Search tickets" rowHref="/support/{id}" defaultSort={{ key: 'createdAt', dir: 'desc' }}
        filters={[{ key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' }, { key: 'assignee', label: 'Owner' }]}
        columns={[{ key: 'code', header: 'Ticket', format: 'code' }, { key: 'subject', header: 'Subject', sub: 'client' }, { key: 'priority', header: 'Priority', format: 'status', hideBelow: 'sm' }, { key: 'assignee', header: 'Owner', hideBelow: 'lg' }, { key: 'createdAt', header: 'Opened', format: 'datetime', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }]} rows={d.rows} empty="No tickets yet." /></Section>
    </>
  );
}
