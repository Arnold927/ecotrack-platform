import { requireCan } from '@/server/auth/session';
import { myTickets, CATEGORIES, CATEGORY_LABEL } from '@/server/business/support';
import { PageHeader, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { createPortalTicketAction } from '@/app/actions/work';

export const metadata = { title: 'Support' };

export default async function PortalSupport() {
  const u = await requireCan('portal:client');
  const rows = await myTickets(u);
  return (
    <>
      <PageHeader title="Support" description="Missed a pickup, a question about an invoice, or need another bin? Tell us here and we will reply in this page."
        actions={<FormDialog trigger="New request" title="How can we help?" action={createPortalTicketAction} submit="Send" fields={[{ name: 'category', label: 'What is it about', type: 'select', required: true, value: 'general', options: CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] })) }, { name: 'subject', label: 'Subject', span: 2 }, { name: 'body', label: 'Tell us what happened', type: 'textarea', rows: 4 }]} />} />
      <Section title="Your requests"><DataTable dateKey="createdAt" dateLabel="Sent" rowHref="/portal/support/{id}" defaultSort={{ key: 'createdAt', dir: 'desc' }} columns={[{ key: 'code', header: 'Ticket', format: 'code', hideBelow: 'sm' }, { key: 'subject', header: 'Subject' }, { key: 'createdAt', header: 'Sent', format: 'datetime', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }]} rows={rows} empty="You have not sent us anything yet." /></Section>
    </>
  );
}
