import { ClipboardCheck } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { listSites, targetsWithProgress } from '@/server/env/data';
import { ACTION_STATUS } from '@/server/env/register';
import { AUDIT_KINDS, emsOverview, FINDING_KINDS, OBJECTIVE_STATUS, SIGNIFICANT_FROM } from '@/server/env/ems';
import { ACCEPT } from '@/server/env/evidence';
import { PageHeader, Ledger, Section, Panel, type LedgerItem } from '@/components/page';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { addFindingAction, attachEvidenceAction, closeFindingAction, completeAuditAction, createActionAction, createAspectAction, deleteActionAction, setActionStatusAction, createAuditAction, createObjectiveAction, deleteAspectAction, setObjectiveStatusAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';

export const metadata = { title: 'Environmental management system' };
const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const scale = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));

export default async function EmsPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const [ov, targets] = await Promise.all([emsOverview(u, a.orgId), targetsWithProgress(u, a.orgId)]);
  const significant = ov.aspects.filter((x) => x.significant).length;
  const items: LedgerItem[] = [
    { label: 'Significant aspects', value: String(significant), note: `${ov.aspects.length} aspects in the register` },
    { label: 'Objectives achieved', value: `${ov.objectives.filter((o) => o.status === 'achieved').length} of ${ov.objectives.length}` },
    { label: 'Open findings', value: String(ov.open.length), tone: ov.open.length ? 'warn' : undefined, note: ov.overdue ? `${ov.overdue} overdue` : undefined },
    { label: 'Last internal audit', value: ov.lastInternalAudit ? fmtDate(ov.lastInternalAudit) : 'None yet' },
    { label: 'Last management review', value: ov.lastReview ? fmtDate(ov.lastReview) : 'None yet' },
  ];
  const doneAudits = ov.audits.filter((x) => x.status === 'done');
  return (
    <>
      <PageHeader title="Environmental management system" description={`${a.name}. The records an ISO 14001 system keeps: what affects the environment, what you are doing about it, and what audits found. This helps you keep the records. It does not certify anything.`} />
      <Ledger items={items} />

      <Section title="Environmental aspects" description={`What your activities do to the environment. Severity times likelihood of ${SIGNIFICANT_FROM} or more is treated as significant.`}
        actions={write && <FormDialog trigger="Add an aspect" buttonVariant="primary" title="Add an environmental aspect" action={createAspectAction} submit="Add aspect" fields={[
          { name: 'activity', label: 'Activity', placeholder: 'Boiler operation', span: 2 }, { name: 'aspect', label: 'Aspect', placeholder: 'Diesel burned' }, { name: 'impact', label: 'Impact', placeholder: 'Air pollution, greenhouse gases' },
          { name: 'severity', label: 'Severity (1 to 5)', type: 'select', required: true, value: '3', options: scale }, { name: 'likelihood', label: 'Likelihood (1 to 5)', type: 'select', required: true, value: '3', options: scale },
          { name: 'controls', label: 'Controls in place', type: 'textarea' }, { name: 'owner', label: 'Who is responsible' }]} />}>
        {ov.aspects.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.aspects.map((x) => (
          <li key={x.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium">{x.aspect} <span className="font-normal text-muted">· {x.activity}</span></p><p className="text-muted">{x.impact}{x.controls ? ` · Controls: ${x.controls}` : ''}{x.owner ? ` · ${x.owner}` : ''}</p></div>
            <div className="flex items-center gap-2"><Badge tone={x.significant ? 'danger' : 'neutral'}>{x.significant ? 'Significant' : 'Not significant'} · {x.score}</Badge>{write && <ActionButton action={deleteAspectAction} values={{ id: x.id }} variant="ghost" pending="Removing">Remove</ActionButton>}</div>
          </li>))}</ul> : <Panel className="text-sm text-muted">No aspects yet. Start with the activities that use the most energy, water or fuel, or produce hazardous waste.</Panel>}
      </Section>

      <Section title="Objectives" description="What you intend to achieve, linked to an aspect and, where it is measured, a target."
        actions={write && <FormDialog trigger="Add an objective" title="Add an objective" action={createObjectiveAction} submit="Add objective" fields={[
          { name: 'title', label: 'Objective', placeholder: 'Halve diesel use at the boiler', span: 2 },
          { name: 'aspectId', label: 'Aspect', type: 'select', options: ov.aspects.map((x) => ({ value: x.id, label: x.aspect })) }, { name: 'targetId', label: 'Measured by target', type: 'select', options: targets.map((x) => ({ value: x.id, label: x.title })) },
          { name: 'owner', label: 'Who is responsible' }, { name: 'dueOn', label: 'Due', type: 'date' }, { name: 'note', label: 'Note', span: 2 }]} />}>
        {ov.objectives.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.objectives.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><span className="font-medium">{o.title}</span><br /><span className="text-muted">{o.aspect ? `Aspect: ${o.aspect}` : 'No aspect linked'}{o.target ? ` · Target: ${o.target}` : ''}{o.owner ? ` · ${o.owner}` : ''}{o.dueOn ? ` · due ${fmtDate(o.dueOn)}${o.overdue ? ', overdue' : ''}` : ''}</span></span>
            <span className="flex items-center gap-2"><Badge tone={o.status === 'achieved' ? 'ok' : o.status === 'missed' || o.overdue ? 'danger' : 'neutral'}>{OBJECTIVE_STATUS[o.status as keyof typeof OBJECTIVE_STATUS] ?? o.status}</Badge>
              {write && o.status !== 'achieved' && <ActionButton action={setObjectiveStatusAction} values={{ id: o.id, status: 'achieved' }} pending="Saving">Mark achieved</ActionButton>}
              {write && o.status === 'planned' && <ActionButton action={setObjectiveStatusAction} values={{ id: o.id, status: 'in_progress' }} variant="ghost" pending="Saving">Start</ActionButton>}</span>
          </li>))}</ul> : <Panel className="text-sm text-muted">No objectives yet.</Panel>}
      </Section>

      <Section title="Audits and management reviews" description="Plan them, record what was found, and keep the evidence with them."
        actions={write && <FormDialog trigger="Plan an audit or review" title="Plan an audit or review" action={createAuditAction} submit="Add to programme" fields={[
          { name: 'kind', label: 'Kind', type: 'select', required: true, options: opts(AUDIT_KINDS) }, { name: 'heldOn', label: 'Date', type: 'date', value: today() },
          { name: 'title', label: 'Title', placeholder: 'Annual internal audit 2026', span: 2 }, { name: 'auditor', label: 'Auditor or chair' }, { name: 'scope', label: 'Scope' }]} />}>
        {ov.audits.length ? <ul className="grid gap-4">{ov.audits.map((x) => (
          <li key={x.id}><Panel>
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-base font-semibold">{x.title}</h3><p className="text-sm text-muted">{AUDIT_KINDS[x.kind as keyof typeof AUDIT_KINDS]} · {fmtDate(x.heldOn)}{x.auditor ? ` · ${x.auditor}` : ''}{x.scope ? ` · ${x.scope}` : ''}</p></div><StatusBadge status={x.status === 'done' ? 'completed' : 'planned'} /></div>
            {x.summary && <p className="mt-2 text-sm">{x.summary}</p>}
            {x.findings.length > 0 && <ul className="mt-3 divide-y divide-line rounded-md border border-line text-sm">{x.findings.map((f) => (
              <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2"><div className="min-w-0"><p><Badge tone={f.kind === 'major_nc' ? 'danger' : f.kind === 'minor_nc' ? 'warn' : 'neutral'}>{FINDING_KINDS[f.kind as keyof typeof FINDING_KINDS]}</Badge> {f.clause ? <span className="num text-muted">clause {f.clause}</span> : null}</p><p className="mt-1">{f.description}</p><p className="text-muted">{f.owner ? `${f.owner} · ` : ''}{f.status === 'open' ? (f.dueOn ? `due ${fmtDate(f.dueOn)}` : 'no date set') : `closed ${f.closedOn ? fmtDate(f.closedOn) : ''}${f.closeNote ? `: ${f.closeNote}` : ''}`}</p>
                  {f.actions.length > 0 && <ul aria-label="Corrective actions" className="mt-2 grid gap-1.5 border-l-2 border-line pl-3">{f.actions.map((act) => (
                    <li key={act.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0"><span className="font-medium">{act.description}</span><span className="block text-muted">{act.owner ? `${act.owner} · ` : ''}due {fmtDate(act.dueOn)}{act.overdue ? ', overdue' : ''}{act.rootCause ? ` · cause: ${act.rootCause}` : ''}{act.effectiveness ? ` · checked: ${act.effectiveness}` : ''}</span></span>
                      <span className="flex flex-wrap items-center gap-1.5"><Badge tone={act.status === 'verified' ? 'ok' : act.overdue ? 'danger' : act.status === 'done' ? 'info' : 'neutral'}>{ACTION_STATUS[act.status as keyof typeof ACTION_STATUS] ?? act.status}</Badge>
                        {write && f.status === 'open' && <>
                          {act.status === 'open' && <ActionButton action={setActionStatusAction} values={{ id: act.id, status: 'in_progress' }} variant="ghost" pending="Saving">Start</ActionButton>}
                          {(act.status === 'open' || act.status === 'in_progress') && <ActionButton action={setActionStatusAction} values={{ id: act.id, status: 'done' }} pending="Saving">Done</ActionButton>}
                          {act.status === 'done' && <FormDialog trigger="Checked: it worked" size="sm" icon={false} title="Check that the action worked" description="An action is only effective if the problem did not come back. Say how you checked." action={setActionStatusAction} hidden={{ id: act.id, status: 'verified' }} submit="Save" fields={[{ name: 'effectiveness', label: 'How you checked', type: 'textarea', span: 2 }]} />}
                          <ActionButton action={deleteActionAction} values={{ id: act.id }} variant="ghost" pending="Removing">Remove</ActionButton></>}</span>
                    </li>))}</ul>}
                  {write && f.status === 'open' && <div className="mt-2"><FormDialog trigger="Add corrective action" size="sm" title="Add a corrective action" description="What will be done to fix this and to stop it happening again." action={createActionAction} hidden={{ findingId: f.id }} submit="Add action" fields={[{ name: 'description', label: 'What will be done', type: 'textarea', span: 2 }, { name: 'rootCause', label: 'Root cause', span: 2 }, { name: 'owner', label: 'Who' }, { name: 'dueOn', label: 'Due', type: 'date' }]} /></div>}</div>
                {write && f.status === 'open' && <FormDialog trigger="Close" size="sm" icon={false} title="Close this finding" description="Every corrective action must be finished first, and for a nonconformity checked. Say what was done, so the next auditor can see it." action={closeFindingAction} submit="Close finding" fields={[{ name: 'id', label: '', type: 'hidden', value: f.id }, { name: 'closeNote', label: 'What was done', type: 'textarea' }]} />}
                {f.status === 'closed' && <Badge tone="ok">Closed</Badge>}</li>))}</ul>}
            {write && <div className="mt-3 flex flex-wrap gap-2">
              <FormDialog trigger="Add a finding" size="sm" title="Record a finding" action={addFindingAction} submit="Save finding" fields={[
                { name: 'auditId', label: '', type: 'hidden', value: x.id }, { name: 'kind', label: 'Kind', type: 'select', required: true, options: opts(FINDING_KINDS) }, { name: 'clause', label: 'ISO 14001 clause', placeholder: '6.1.2' },
                { name: 'description', label: 'What was found', type: 'textarea' }, { name: 'owner', label: 'Who will fix it' }, { name: 'dueOn', label: 'Fix by', type: 'date' }]} />
              {x.status !== 'done' && <FormDialog trigger="Mark as done" size="sm" icon={false} title="Mark as done" action={completeAuditAction} submit="Save" fields={[{ name: 'id', label: '', type: 'hidden', value: x.id }, { name: 'summary', label: 'Outcome in a few lines', type: 'textarea' }]} />}
              <FormDialog trigger="Attach report" size="sm" icon={false} title="Attach a file to this audit" description="PDF, image, spreadsheet or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity: 'audit', entityId: x.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
            </div>}
          </Panel></li>))}</ul> : <EmptyBlock />}
        {doneAudits.length > 0 && <p className="mt-3 text-xs text-muted">{doneAudits.length} completed.</p>}
      </Section>
    </>
  );
}
function EmptyBlock() { return <Panel className="flex items-center gap-3 text-sm text-muted"><ClipboardCheck className="size-5" aria-hidden /> No audits or reviews planned yet. ISO 14001 expects an internal audit and a management review at least once a year.</Panel>; }
