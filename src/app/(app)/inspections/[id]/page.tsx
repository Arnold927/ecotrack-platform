import { notFound } from 'next/navigation';
import { Check, X } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { getInspection } from '@/server/regulator/inspections';
import { PageHeader, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { checklistFor } from '@/domain/regulation';
import { fmtDate, fmtDateTime } from '@/lib/utils';
import { InspectionForm } from './form';
import { can } from '@/server/rbac';
import { AiPanel } from '@/components/ai-panel';
import { adviseIssueAction } from '@/app/actions/ai';
import { claudeStatus } from '@/server/ai/claude';

export const metadata = { title: 'Inspection' };

export default async function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('inspections:manage');
  const { id } = await params;
  const r = await getInspection(u, id);
  if (!r) notFound();
  const { i } = r;
  const items = checklistFor(r.orgType);
  const ai = i.status === 'completed' && can(u.role, 'ai:use') ? await claudeStatus(u.orgId) : null;
  return (
    <>
      <PageHeader back={{ href: '/inspections', label: 'Inspections' }} title={i.code} description={<span className="flex items-center gap-3"><StatusBadge status={i.status} />{i.result && <StatusBadge status={i.result} />}{r.org}</span>} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {i.status === 'completed' ? (
          <Panel>
            <h2 className="mb-3 text-xl">Checklist</h2>
            <ul className="grid gap-2 text-sm">{Object.entries(i.checklist).map(([k, v]) => <li key={k} className="flex items-start gap-2">{v ? <Check className="mt-0.5 size-4 text-ok" /> : <X className="mt-0.5 size-4 text-danger" />}<span className={v ? '' : 'font-medium'}>{k}</span></li>)}</ul>
            {i.findings && <div className="mt-5"><h3 className="text-base">Findings</h3><p className="mt-1 text-sm text-muted">{i.findings}</p></div>}
            {i.actions && <div className="mt-4"><h3 className="text-base">Actions required</h3><p className="mt-1 text-sm text-muted">{i.actions}</p></div>}
          </Panel>
        ) : <InspectionForm inspectionId={i.id} items={items} />}
        <Panel className="self-start">
          <KeyValue cols={1} items={[{ label: 'Organisation', value: r.org }, { label: 'Facility', value: r.facility }, { label: 'Visit date', value: fmtDate(i.scheduledFor) }, { label: 'Officer', value: r.inspector }, { label: 'Completed', value: i.completedAt ? fmtDateTime(i.completedAt) : null }]} />
        </Panel>
        {ai && <Panel className="self-start lg:col-start-2"><h2 className="mb-3 text-xl">Suggested follow-up</h2><AiPanel action={adviseIssueAction} hidden={{ source: 'inspection', id: i.id }} submit="Ask the AI engine for follow-up steps" connected={ai.connected} canConnect={can(u.role, 'integrations:manage')} intro="The AI engine reads the findings and suggests who should follow up and the corrective steps. Penalties and legal outcomes stay with the officer." /></Panel>}
      </div>
    </>
  );
}
