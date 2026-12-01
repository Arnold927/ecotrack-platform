import { notFound } from 'next/navigation';
import { inArray } from 'drizzle-orm';
import { requireUser } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { getReport } from '@/server/regulator/citizen';
import { db, t } from '@/db';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { MapView } from '@/components/map';
import { QuickForm } from '@/components/quick-form';
import { triageReportAction } from '@/app/actions/regulator';
import { REPORT_TYPES } from '@/domain/regulation';
import { fmtDateTime } from '@/lib/utils';
import { AiPanel } from '@/components/ai-panel';
import { adviseIssueAction } from '@/app/actions/ai';
import { claudeStatus } from '@/server/ai/claude';

export const metadata = { title: 'Citizen report' };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  const d = await getReport(u, id);
  if (!d) notFound();
  const { r } = d;
  const triage = can(u.role, 'citizen:triage') && !['resolved', 'rejected'].includes(r.status);
  const contractors = triage ? await db.select({ id: t.organizations.id, name: t.organizations.name }).from(t.organizations).where(inArray(t.organizations.type, ['operator', 'cbo'])).orderBy(t.organizations.name) : [];
  const ai = triage && can(u.role, 'ai:use') ? await claudeStatus(u.orgId) : null;
  return (
    <>
      <PageHeader back={{ href: can(u.role, 'citizen:triage') ? '/citizen-reports' : '/compliance', label: can(u.role, 'citizen:triage') ? 'Citizen reports' : 'Compliance' }} title={r.code}
        description={<span className="flex flex-wrap items-center gap-3"><StatusBadge status={r.status} /><StatusBadge status={r.priority} />{REPORT_TYPES[r.type as keyof typeof REPORT_TYPES]?.label ?? r.type}</span>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid gap-6">
          <Panel><KeyValue items={[{ label: 'Location', value: r.locationText }, { label: 'Zone', value: d.zone }, { label: 'Reported', value: fmtDateTime(r.createdAt) }, { label: 'Assigned to', value: d.assignee }, { label: 'Details', value: r.details }, { label: 'First response', value: r.firstResponseAt ? fmtDateTime(r.firstResponseAt) : 'Not yet' }, ...(can(u.role, 'citizen:triage') ? [{ label: 'Contact', value: r.contactPhone ?? r.contactEmail }] : [])]} /></Panel>
          {r.lat != null && r.lon != null && <MapView height={240} markers={[{ lat: r.lat, lon: r.lon, label: r.locationText }]} />}
          <Panel><h2 className="mb-3 text-xl">History</h2>
            <ol className="grid gap-2 border-l-2 border-line pl-4 text-sm">{d.events.map((e) => <li key={e.e.id}><span className="text-muted">{fmtDateTime(e.e.createdAt)}</span> · {e.e.event}{e.by && can(u.role, 'citizen:triage') ? <span className="text-muted"> ({e.by})</span> : null}</li>)}</ol>
          </Panel>
        </div>
        {triage && (
          <div className="grid gap-6 self-start">
          <Panel><h2 className="mb-3 text-xl">Update this report</h2>
            <QuickForm action={triageReportAction} cols={1} submit="Save update" resetOnSuccess={false} hidden={{ reportId: r.id }} fields={[
              { name: 'status', label: 'Status', type: 'select', required: true, value: r.status === 'new' ? 'acknowledged' : r.status, options: [{ value: 'acknowledged', label: 'Acknowledged' }, { value: 'assigned', label: 'Assign to a contractor' }, { value: 'in_progress', label: 'Work in progress' }, { value: 'resolved', label: 'Resolved' }, { value: 'rejected', label: 'Close without action' }] },
              { name: 'assignedOrgId', label: 'Contractor', type: 'select', value: r.assignedOrgId ?? '', options: contractors.map((c) => ({ value: c.id, label: c.name })), hint: 'Needed when assigning.' },
              { name: 'priority', label: 'Priority', type: 'select', required: true, value: r.priority, options: ['low', 'normal', 'high', 'urgent'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
              { name: 'note', label: 'Message for the resident', type: 'textarea', rows: 2 },
            ]} />
          </Panel>
          {ai && <Panel><h2 className="mb-3 text-xl">Suggested response</h2><AiPanel action={adviseIssueAction} hidden={{ source: 'citizen_report', id: r.id }} submit="Ask the AI engine for a plan" connected={ai.connected} canConnect={can(u.role, 'integrations:manage')} intro="The AI engine reads this report and suggests who should handle it, how urgent it is and what to do first." /></Panel>}
          </div>
        )}
      </div>
    </>
  );
}
