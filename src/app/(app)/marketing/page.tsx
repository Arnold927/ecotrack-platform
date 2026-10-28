import { requireCan } from '@/server/auth/session';
import { marketingOverview, TYPES, AUDIENCES, audienceLabel } from '@/server/business/marketing';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { QuickForm } from '@/components/quick-form';
import { smsIsLive } from '@/server/integrations/sms';
import { sendBroadcastAction } from '@/app/actions/work';

export const metadata = { title: 'Marketing' };

export default async function MarketingPage() {
  const u = await requireCan('marketing:manage');
  const d = await marketingOverview(u);
  const sent = d.rows.length;
  const live = await smsIsLive(u.orgId);
  const o = d.outbox;
  return (
    <>
      <PageHeader title="Marketing" description="Send announcements, reminders and offers to your clients, in their portal or by SMS." />
      <Ledger items={[{ label: 'Broadcasts sent', value: String(sent) }, { label: 'Active clients', value: String(d.counts.all ?? 0) }, { label: 'Using the portal', value: String(d.counts.portal ?? 0) }, { label: 'SMS confirmed delivered', value: String(o.delivered ?? 0), tone: 'ok', note: live ? `${o.sent ?? 0} sent, awaiting confirmation` : 'SMS is not connected' }, { label: 'SMS that failed', value: String(o.failed ?? 0), tone: o.failed ? 'warn' : undefined }]} />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[26rem_minmax(0,1fr)]">
        <Panel><h2 className="mb-3 text-xl">New broadcast</h2>
          <QuickForm action={sendBroadcastAction} cols={1} submit="Send now" pending="Sending" fields={[
            { name: 'type', label: 'Type', type: 'select', required: true, value: 'announcement', options: Object.entries(TYPES).map(([value, label]) => ({ value, label })) },
            { name: 'audience', label: 'Who gets it', type: 'select', required: true, value: 'all', options: AUDIENCES.map((a) => ({ value: a, label: `${audienceLabel(a)} (${d.counts[a] ?? 0})` })) },
            { name: 'channel', label: 'Send by', type: 'select', required: true, value: 'in_app', options: [{ value: 'in_app', label: 'Client portal notification' }, { value: 'sms', label: 'SMS' }], hint: live ? 'Sent through your Africa’s Talking account. Each message costs SMS credit.' : 'SMS is not connected. Connect Africa’s Talking under Integrations to send by SMS.' },
            { name: 'subject', label: 'Subject' }, { name: 'body', label: 'Message', type: 'textarea', rows: 4 }]} /></Panel>
        <Section title="Sent" className="mt-0"><DataTable dateKey="createdAt" dateLabel="Sent" defaultSort={{ key: 'createdAt', dir: 'desc' }} columns={[{ key: 'subject', header: 'Subject', sub: 'typeLabel' }, { key: 'audienceLabel', header: 'Audience', hideBelow: '2xl' }, { key: 'channel', header: 'Channel', hideBelow: '2xl' }, { key: 'recipients', header: 'People', format: 'int', align: 'right' }, { key: 'delivered', header: 'Reached', format: 'int', align: 'right' }, { key: 'confirmed', header: 'Confirmed', format: 'int', align: 'right', hideBelow: '2xl' }, { key: 'failed', header: 'Failed', format: 'int', align: 'right', hideBelow: '2xl' }, { key: 'createdAt', header: 'Sent', format: 'datetime', hideBelow: 'md' }]} rows={d.rows} empty="Nothing sent yet." /></Section>
      </div>
    </>
  );
}
