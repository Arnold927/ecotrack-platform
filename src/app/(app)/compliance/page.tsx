import Link from 'next/link';
import { requireCan } from '@/server/auth/session';
import { complianceOverview } from '@/server/regulator/compliance';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { DataTable } from '@/components/data-table';
import { FormDialog, ActionButton } from '@/components/quick-form';
import { AttentionList, type Attention } from '@/components/attention';
import { RespondForm } from './respond';
import { completeTaskAction, createTaskAction, contractorUpdateAction, registerTrainingAction } from '@/app/actions/regulator';
import { LICENSE_TYPES, REPORT_TYPES } from '@/domain/regulation';
import { fmtDate, fmtDateTime, fmtInt, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Compliance' };

export default async function CompliancePage() {
  const u = await requireCan('compliance:read');
  const d = await complianceOverview(u);
  const lt = (k: string) => LICENSE_TYPES[k as keyof typeof LICENSE_TYPES]?.label ?? k;
  const openTasks = d.tasks.filter((x) => x.status !== 'done');
  const attention: Attention[] = [
    ...d.licences.filter((l) => l.status === 'active' && l.expiresAt <= d.soon).map((l) => ({ title: `${lt(l.licenseType)} ${l.expiresAt < d.today ? 'has expired' : 'expires soon'}`, detail: `${l.number}, ${fmtDate(l.expiresAt)}`, href: '/licensing/apply', tone: (l.expiresAt < d.today ? 'danger' : 'warn') as 'danger' | 'warn' })),
    ...d.cases.filter((c) => c.status !== 'resolved').map((c) => ({ title: `Enforcement case ${c.code}`, detail: c.violation, href: '#cases', tone: 'danger' as const })),
    ...d.vehicles.map((v) => ({ title: `${v.reg}: a permit, inspection or insurance is due`, detail: [v.nemaPermitExpiry && `permit ${fmtDate(v.nemaPermitExpiry)}`, v.inspectionExpiry && `inspection ${fmtDate(v.inspectionExpiry)}`, v.insuranceExpiry && `insurance ${fmtDate(v.insuranceExpiry)}`].filter(Boolean).join(', '), href: '/fleet', tone: 'warn' as const })),
    ...openTasks.filter((x) => x.dueDate < d.today).map((x) => ({ title: `Overdue: ${x.title}`, detail: `${x.authority}, due ${fmtDate(x.dueDate)}`, href: '#tasks', tone: 'danger' as const })),
  ];
  return (
    <>
      <PageHeader title="Compliance" description="Your licences, inspections, permits and the obligations you owe to NEMA, the county and others, in one place." />
      <Ledger items={[
        { label: 'Active licences', value: fmtInt(d.licences.filter((l) => l.status === 'active' && l.expiresAt >= d.today).length), tone: 'ok' },
        { label: 'Obligations open', value: fmtInt(openTasks.length) },
        { label: 'Overdue', value: fmtInt(openTasks.filter((x) => x.dueDate < d.today).length), tone: 'danger' },
        { label: 'Open enforcement cases', value: fmtInt(d.cases.filter((c) => c.status !== 'resolved').length), tone: d.cases.some((c) => c.status !== 'resolved') ? 'danger' : undefined },
      ]} />
      <Section title="Needs attention"><AttentionList items={attention} empty="You are up to date." /></Section>

      {d.jobs.length > 0 && (
        <Section title="Jobs assigned by the city" description="Reports residents sent to the county that were assigned to you.">
          <div className="grid gap-3">{d.jobs.map((j) => (
            <Panel key={j.id} className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="font-medium">{REPORT_TYPES[j.type as keyof typeof REPORT_TYPES]?.label ?? j.type} · {j.locationText}</p><p className="text-sm text-muted">{j.code} · {fmtDateTime(j.createdAt)}{j.assignedNote ? ` · ${j.assignedNote}` : ''}</p></div>
              <div className="flex items-center gap-2"><StatusBadge status={j.status} />
                {j.status === 'assigned' && <ActionButton action={contractorUpdateAction} values={{ reportId: j.id, status: 'in_progress' }}>Start work</ActionButton>}
                <ActionButton action={contractorUpdateAction} values={{ reportId: j.id, status: 'resolved' }} variant="primary">Mark done</ActionButton></div>
            </Panel>))}</div>
        </Section>
      )}

      <Section title="Licences">
        <DataTable dense searchPlaceholder="Search licences" empty="No licences yet. Apply from the Licensing page." columns={[{ key: 'number', header: 'Number', format: 'code' }, { key: 'type', header: 'Licence' }, { key: 'expires', header: 'Expires', format: 'date' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={d.licences.map((l) => ({ id: l.id, number: l.number, type: lt(l.licenseType), expires: l.expiresAt, status: l.status === 'active' && l.expiresAt < d.today ? 'expired' : l.status }))} />
      </Section>

      <Section title="Obligations" description="Returns, permits and reports you owe to an authority.">
        <div id="tasks" />
        <div className="mb-3"><FormDialog trigger="Add obligation" title="Add an obligation" action={createTaskAction} submit="Add" fields={[
          { name: 'authority', label: 'Authority', type: 'select', required: true, value: 'NEMA', options: ['NEMA', 'County government', 'KRA', 'Ministry of Health', 'NSSF', 'Other'].map((v) => ({ value: v, label: v })) },
          { name: 'dueDate', label: 'Due', type: 'date' }, { name: 'title', label: 'What is due', span: 2, placeholder: 'Annual environmental audit report' }, { name: 'relatedTo', label: 'Related to', placeholder: 'Facility or vehicle', span: 2 },
        ]} /></div>
        {d.tasks.length ? <Panel padded={false}><ul className="divide-y divide-line">{d.tasks.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div><p className="font-medium">{x.title}</p><p className="text-muted">{x.authority}{x.relatedTo ? ` · ${x.relatedTo}` : ''} · due {fmtDate(x.dueDate)}</p></div>
            <div className="flex items-center gap-2"><StatusBadge status={x.status !== 'done' && x.dueDate < d.today ? 'overdue' : x.status} />{x.status !== 'done' && <ActionButton action={completeTaskAction} values={{ taskId: x.id }}>Mark done</ActionButton>}</div>
          </li>))}</ul></Panel> : <Panel className="text-sm text-muted">No obligations recorded.</Panel>}
      </Section>

      <Section title="Inspections">
        <DataTable dense searchPlaceholder="Search inspections" empty="You have not been inspected yet." columns={[{ key: 'code', header: 'Reference', format: 'code' }, { key: 'date', header: 'Visit', format: 'date' }, { key: 'inspector', header: 'Officer', hideBelow: 'md' }, { key: 'result', header: 'Result', format: 'status' }, { key: 'actions', header: 'Actions required', hideBelow: 'lg' }]}
          rows={d.inspections.map((x) => ({ id: x.i.id, code: x.i.code, date: x.i.scheduledFor, inspector: x.inspector, result: x.i.result ?? x.i.status, actions: x.i.actions }))} />
      </Section>

      <Section title="Enforcement cases">
        <div id="cases" />
        {d.cases.length ? <div className="grid gap-3">{d.cases.map((c) => (
          <Panel key={c.id}>
            <div className="flex flex-wrap items-center gap-3"><span className="font-semibold tracking-wide">{c.code}</span><StatusBadge status={c.status} /><StatusBadge status={c.severity} /><span className="text-sm text-muted">Penalty {fmtKes(c.penaltyKes)}{c.dueAt ? ` · respond by ${fmtDate(c.dueAt)}` : ''}</span></div>
            <p className="mt-1.5 text-sm">{c.violation}</p>
            <ol className="mt-2 grid gap-1 border-l-2 border-line pl-3 text-sm">{c.timeline.slice(-4).map((e, k) => <li key={k}><span className="text-muted">{fmtDate(e.at)}</span> · {e.event}</li>)}</ol>
            {c.status !== 'resolved' && <div className="mt-3"><RespondForm caseId={c.id} /></div>}
          </Panel>))}</div> : <Panel className="text-sm text-muted">No enforcement cases against you.</Panel>}
      </Section>

      {d.contracts.length > 0 && <Section title="City contracts"><DataTable dense searchPlaceholder="Search contracts" columns={[{ key: 'muni', header: 'County', sub: 'scope' }, { key: 'ends', header: 'Ends', format: 'date' }, { key: 'resp', header: 'Respond within' }, { key: 'fee', header: 'Annual fee', format: 'kes', align: 'right' }]} rows={d.contracts.map((c) => ({ id: c.c.id, muni: c.muni, scope: c.c.scope, ends: c.c.endsOn, resp: `${c.c.targetResponseHours} h`, fee: c.c.annualFeeKes }))} /></Section>}

      <Section title="Guidance and training">
        <div className="grid gap-4 md:grid-cols-2">
          <Panel><h3 className="mb-2 text-base">Documents</h3>{d.docs.length ? <ul className="grid gap-2 text-sm">{d.docs.map((x) => <li key={x.id}><span className="font-medium">{x.title}</span><span className="text-muted"> · {x.kind}</span>{x.body && <p className="text-muted">{x.body}</p>}</li>)}</ul> : <p className="text-sm text-muted">Nothing published yet.</p>}</Panel>
          <Panel><h3 className="mb-2 text-base">Training</h3>{d.events.length ? <ul className="grid gap-3 text-sm">{d.events.map((x) => <li key={x.id} className="flex items-start justify-between gap-3"><div><p className="font-medium">{x.title}</p><p className="text-muted">{x.startsAt ? fmtDateTime(x.startsAt) : 'Self-paced'}{x.description ? ` · ${x.description}` : ''}</p></div>{d.registered.has(x.id) ? <StatusBadge status="accepted" /> : <ActionButton action={registerTrainingAction} values={{ eventId: x.id }}>Register</ActionButton>}</li>)}</ul> : <p className="text-sm text-muted">No sessions scheduled.</p>}</Panel>
        </div>
      </Section>
      <p className="mt-6 text-sm text-muted">Need to renew? <Link href="/licensing" className="text-primary underline dark:text-ink">Open Licensing</Link>.</p>
    </>
  );
}
