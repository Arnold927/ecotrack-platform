import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { employeeDetail } from '@/server/hr/people';
import { LEAVE_TYPES } from '@/domain/payroll';
import { PageHeader, Ledger, Section, Panel, KeyValue } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { FormDialog } from '@/components/quick-form';
import { addHrRecordAction, updateEmployeeAction } from '@/app/actions/hr';
import { fmtDate, fmtDateTime, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Employee' };

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('hr:read');
  const { id } = await params;
  const d = await employeeDetail(u, id);
  if (!d) notFound();
  const { e } = d;
  const canWrite = can(u.role, 'hr:write');
  return (
    <>
      <PageHeader back={{ href: '/hr', label: 'All staff' }} title={e.name} description={<span className="inline-flex items-center gap-2">{e.jobTitle} · {e.department} <StatusBadge status={e.status === 'exited' ? 'closed' : e.status === 'on_leave' ? 'pending' : 'active'} /></span>}
        actions={canWrite && <>
          <FormDialog trigger="Add review or warning" icon={false} title={`Record for ${e.name}`} action={addHrRecordAction} hidden={{ employeeId: e.id }} submit="Save record" fields={[{ name: 'kind', label: 'Type', type: 'select', required: true, value: 'review', options: [{ value: 'review', label: 'Performance review' }, { value: 'disciplinary', label: 'Disciplinary note' }] }, { name: 'rating', label: 'Rating (reviews)', type: 'select', options: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} of 5` })) }, { name: 'note', label: 'Note', type: 'textarea', rows: 4 }]} />
          <FormDialog trigger="Edit" icon={false} title={`Edit ${e.name}`} action={updateEmployeeAction} hidden={{ id: e.id }} resetOnSuccess={false} submit="Save" fields={[{ name: 'name', label: 'Full name', value: e.name }, { name: 'jobTitle', label: 'Job title', value: e.jobTitle }, { name: 'department', label: 'Department', value: e.department }, { name: 'contractType', label: 'Contract', type: 'select', required: true, value: e.contractType, options: [{ value: 'permanent', label: 'Permanent' }, { value: 'contract', label: 'Fixed-term contract' }, { value: 'casual', label: 'Casual' }] }, { name: 'grossSalaryKes', label: 'Gross monthly pay (KES)', type: 'number', value: e.grossSalaryKes }, { name: 'startDate', label: 'Start date', type: 'date', value: e.startDate }, { name: 'status', label: 'Status', type: 'select', required: true, value: e.status, options: [{ value: 'active', label: 'Active' }, { value: 'on_leave', label: 'On leave' }, { value: 'exited', label: 'Left the company' }] }, { name: 'phone', label: 'Phone', value: e.phone ?? '' }, { name: 'kraPin', label: 'KRA PIN', value: e.kraPin ?? '' }, { name: 'nssfNo', label: 'NSSF number', value: e.nssfNo ?? '' }, { name: 'shaNo', label: 'SHA number', value: e.shaNo ?? '' }]} />
        </>} />
      <Ledger items={[{ label: 'Gross monthly pay', value: canWrite ? fmtKes(e.grossSalaryKes) : 'Restricted' }, { label: 'Annual leave left', value: String(d.bal.left), unit: `of ${d.bal.entitlement} days` }, { label: 'Started', value: fmtDate(e.startDate) }, { label: 'Contract', value: e.contractType }]} />
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="mb-3 text-xl">Details</h2><KeyValue cols={2} items={[{ label: 'Phone', value: e.phone }, { label: 'KRA PIN', value: e.kraPin }, { label: 'NSSF number', value: e.nssfNo }, { label: 'SHA number', value: e.shaNo }]} /></Panel>
        <Panel><h2 className="mb-3 text-xl">Recent attendance</h2>{d.att.length ? <ul className="grid gap-1 text-sm">{d.att.map((a) => <li key={a.id} className="flex justify-between"><span>{fmtDate(a.workDate)}</span><span className="num text-muted">{a.clockIn ? new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(a.clockIn) : '–'} to {a.clockOut ? new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(a.clockOut) : 'still in'}</span></li>)}</ul> : <p className="text-sm text-muted">No clock-ins yet.</p>}</Panel>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section title="Leave" className="mt-0"><Panel padded={false}>{d.leave.length ? <ul className="divide-y divide-line text-sm">{d.leave.map((l) => <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-2.5"><span>{LEAVE_TYPES[l.type as keyof typeof LEAVE_TYPES] ?? l.type}, {fmtDate(l.fromDate)} to {fmtDate(l.toDate)}</span><StatusBadge status={l.status} /></li>)}</ul> : <p className="px-4 py-6 text-sm text-muted">No leave requests.</p>}</Panel></Section>
        {canWrite && <Section title="Payslips" className="mt-0"><Panel padded={false}>{d.payslips.length ? <ul className="divide-y divide-line text-sm">{d.payslips.map(({ p, period, status }) => <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-2.5"><span>{period} · net {fmtKes(p.net)}</span><span className="inline-flex items-center gap-3"><StatusBadge status={status} /><a className="text-primary underline dark:text-ink" href={`/api/pdf/payslip/${p.id}`}>PDF</a></span></li>)}</ul> : <p className="px-4 py-6 text-sm text-muted">No payslips yet.</p>}</Panel></Section>}
      </div>
      {canWrite && <Section title="Reviews and notes">{d.records.length ? <div className="grid gap-2">{d.records.map(({ r, by }) => <Panel key={r.id}><p className="text-sm text-muted">{r.kind === 'review' ? `Review, ${r.rating} of 5` : 'Disciplinary note'} · {by ?? 'Unknown'} · {fmtDateTime(r.createdAt)}</p><p className="mt-1">{r.note}</p></Panel>)}</div> : <p className="text-sm text-muted">Nothing recorded.</p>}</Section>}
    </>
  );
}
