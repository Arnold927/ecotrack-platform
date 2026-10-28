import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { hrOverview, STAGES } from '@/server/hr/people';
import { LEAVE_TYPES } from '@/domain/payroll';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { addCandidateAction, closeJobAction, createEmployeeAction, decideAdvanceAction, decideLeaveAction, moveCandidateAction, postJobAction } from '@/app/actions/hr';
import { fmtDate, fmtKes } from '@/lib/utils';

export const metadata = { title: 'People' };

export default async function HrPage() {
  const u = await requireCan('hr:read');
  const d = await hrOverview(u);
  const canWrite = can(u.role, 'hr:write');
  const active = d.emps.filter((e) => e.status === 'active');
  return (
    <>
      <PageHeader title="People" description="Staff records, leave, advances and hiring. Pay is calculated in the Payroll section from what you record here."
        actions={canWrite && <FormDialog trigger="Add employee" title="Add an employee" action={createEmployeeAction} submit="Add employee" fields={[{ name: 'name', label: 'Full name' }, { name: 'jobTitle', label: 'Job title' }, { name: 'department', label: 'Department', value: 'Operations' }, { name: 'contractType', label: 'Contract', type: 'select', required: true, value: 'permanent', options: [{ value: 'permanent', label: 'Permanent' }, { value: 'contract', label: 'Fixed-term contract' }, { value: 'casual', label: 'Casual' }] }, { name: 'grossSalaryKes', label: 'Gross monthly pay (KES)', type: 'number' }, { name: 'startDate', label: 'Start date', type: 'date', value: new Date().toISOString().slice(0, 10) }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'kraPin', label: 'KRA PIN' }, { name: 'nssfNo', label: 'NSSF number' }, { name: 'shaNo', label: 'SHA number' }, { name: 'userId', label: 'Sign-in account', type: 'select', options: d.unlinkedUsers.map((x) => ({ value: x.id, label: `${x.name} (${x.email})` })), hint: 'Link a user so they can clock in and see payslips.' }]} />} />
      <Ledger items={[{ label: 'Active staff', value: String(active.length) }, { label: 'Monthly gross pay', value: fmtKes(active.reduce((a, e) => a + e.grossSalaryKes, 0)) }, { label: 'Leave waiting', value: String(d.leave.length), tone: 'primary' }, { label: 'Open jobs', value: String(d.jobs.length) }]} />
      {canWrite && (d.leave.length > 0 || d.advances.length > 0) && (
        <Section title="Waiting for a decision">
          <Panel padded={false}><ul className="divide-y divide-line">
            {d.leave.map(({ r, name }) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><div><p className="font-medium">{name} · {LEAVE_TYPES[r.type as keyof typeof LEAVE_TYPES] ?? r.type}</p><p className="text-muted">{fmtDate(r.fromDate)} to {fmtDate(r.toDate)}{r.reason ? ` · ${r.reason}` : ''}</p></div><div className="flex gap-2"><ActionButton action={decideLeaveAction} values={{ id: r.id, decision: 'approved' }} variant="primary">Approve</ActionButton><ActionButton action={decideLeaveAction} values={{ id: r.id, decision: 'declined' }}>Decline</ActionButton></div></li>)}
            {d.advances.map(({ a, name }) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><div><p className="font-medium">{name} · advance of {fmtKes(a.amountKes)}</p><p className="text-muted">{a.reason}</p></div><div className="flex gap-2"><ActionButton action={decideAdvanceAction} values={{ id: a.id, decision: 'approved' }} variant="primary">Approve and pay</ActionButton><ActionButton action={decideAdvanceAction} values={{ id: a.id, decision: 'declined' }}>Decline</ActionButton></div></li>)}
          </ul></Panel>
        </Section>)}
      <Section title="Staff"><DataTable exportName="staff" searchPlaceholder="Search staff" filters={[{ key: 'department', label: 'Department' }, { key: 'status', label: 'Status' }]} rowHref="/hr/{id}" defaultSort={{ key: 'name', dir: 'asc' }}
        columns={[{ key: 'name', header: 'Name', sub: 'jobTitle' }, { key: 'department', header: 'Department', hideBelow: 'md' }, { key: 'contractType', header: 'Contract', hideBelow: 'lg' }, { key: 'startDate', header: 'Started', format: 'date', hideBelow: 'md' }, { key: 'attendance30', header: 'Days in, 30d', format: 'int', align: 'right', hideBelow: 'sm' }, ...(canWrite ? [{ key: 'grossSalaryKes', header: 'Gross pay', format: 'kes' as const, align: 'right' as const }] : []), { key: 'status', header: 'Status', format: 'status' }]} rows={d.emps} empty="No employees yet." /></Section>
      <Section title="Hiring" actions={canWrite && <FormDialog trigger="Post a job" title="Post a job" action={postJobAction} submit="Post job" fields={[{ name: 'title', label: 'Job title', span: 2 }, { name: 'department', label: 'Department' }]} />}>
        {d.jobs.length ? <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{d.jobs.map((j) => (
          <Panel key={j.id}><div className="flex items-start justify-between gap-2"><div><h3 className="text-base">{j.title}</h3><p className="text-sm text-muted">{j.department ?? 'General'} · {j.candidates.length} candidate{j.candidates.length === 1 ? '' : 's'}</p></div>{canWrite && <div className="flex gap-2"><FormDialog trigger="Add candidate" icon={false} size="sm" title={`Add a candidate for ${j.title}`} action={addCandidateAction} hidden={{ jobId: j.id }} submit="Add" fields={[{ name: 'name', label: 'Name' }, { name: 'contact', label: 'Phone or email' }]} /><ActionButton action={closeJobAction} values={{ id: j.id }}>Close</ActionButton></div>}</div>
            <ul className="mt-3 divide-y divide-line text-sm">{j.candidates.map((c) => <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{c.name}{c.contact ? <span className="text-muted"> · {c.contact}</span> : null}</span><span className="flex flex-wrap items-center gap-2"><StatusBadge status={c.stage === 'rejected' ? 'rejected' : c.stage === 'hired' ? 'approved' : 'in_progress'} /><span className="text-muted">{c.stage}</span>
              {canWrite && c.stage !== 'hired' && c.stage !== 'rejected' && <><ActionButton action={moveCandidateAction} values={{ id: c.id, stage: STAGES[Math.min(STAGES.indexOf(c.stage as never) + 1, 4)] }}>Advance</ActionButton><ActionButton action={moveCandidateAction} values={{ id: c.id, stage: 'rejected' }}>Reject</ActionButton></>}</span></li>)}</ul></Panel>))}</div>
          : <p className="text-sm text-muted">No open jobs.</p>}
      </Section>
    </>
  );
}
