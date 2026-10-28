import { requireCan } from '@/server/auth/session';
import { myHr } from '@/server/hr/people';
import { LEAVE_TYPES } from '@/domain/payroll';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { clockAction, requestAdvanceAction, requestLeaveAction } from '@/app/actions/hr';
import { fmtDate, fmtKes } from '@/lib/utils';
import { UserCog } from 'lucide-react';

export const metadata = { title: 'My time and pay' };
const hm = (d: Date | null) => (d ? new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(d) : '–');

export default async function MyHrPage() {
  const u = await requireCan('self:hr');
  const d = await myHr(u);
  if (!d) return <><PageHeader title="My time and pay" /><EmptyState icon={UserCog} title="No employee record yet" description="Ask HR to create your employee record and link it to your sign-in. Then you can clock in, ask for leave and see payslips here." /></>;
  const t = d.todayRow;
  return (
    <>
      <PageHeader title="My time and pay" description={`${d.e.jobTitle} · ${d.e.department}`}
        actions={!t?.clockIn ? <ActionButton action={clockAction} values={{ dir: 'in' }} variant="primary" size="md">Clock in</ActionButton> : !t.clockOut ? <ActionButton action={clockAction} values={{ dir: 'out' }} variant="primary" size="md">Clock out</ActionButton> : undefined} />
      <Ledger items={[{ label: 'Today', value: t?.clockIn ? `${hm(t.clockIn)} – ${t.clockOut ? hm(t.clockOut) : 'now'}` : 'Not clocked in' }, { label: 'Annual leave left', value: String(d.bal.left), unit: `of ${d.bal.entitlement} days` }, { label: 'Days in, last 14', value: String(d.att.length) }]} />
      <div className="mt-8 flex flex-wrap gap-2">
        <FormDialog trigger="Ask for leave" title="Ask for leave" action={requestLeaveAction} submit="Send request" fields={[{ name: 'type', label: 'Type', type: 'select', required: true, value: 'annual', options: Object.entries(LEAVE_TYPES).map(([value, label]) => ({ value, label })) }, { name: 'fromDate', label: 'From', type: 'date' }, { name: 'toDate', label: 'To', type: 'date' }, { name: 'reason', label: 'Reason', type: 'textarea', rows: 2 }]} />
        <FormDialog trigger="Ask for an advance" icon={false} title="Ask for a salary advance" description="It is taken from your next payslip. You can ask for up to half your monthly pay." action={requestAdvanceAction} submit="Send request" fields={[{ name: 'amountKes', label: 'Amount (KES)', type: 'number' }, { name: 'reason', label: 'What it is for', type: 'textarea', rows: 2 }]} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Section title="Payslips" className="mt-0"><Panel padded={false}>{d.payslips.length ? <ul className="divide-y divide-line text-sm">{d.payslips.map(({ p, period }) => <li key={p.id} className="flex items-center justify-between gap-2 px-4 py-3"><span>{period} · net <span className="num font-semibold">{fmtKes(p.net)}</span></span><a className="text-primary underline dark:text-ink" href={`/api/pdf/payslip/${p.id}`}>Download PDF</a></li>)}</ul> : <p className="px-4 py-6 text-sm text-muted">No approved payslips yet.</p>}</Panel></Section>
        <Section title="My requests" className="mt-0"><Panel padded={false}><ul className="divide-y divide-line text-sm">
          {d.leave.map((l) => <li key={l.id} className="flex items-center justify-between gap-2 px-4 py-3"><span>{LEAVE_TYPES[l.type as keyof typeof LEAVE_TYPES] ?? l.type}, {fmtDate(l.fromDate)} to {fmtDate(l.toDate)}</span><StatusBadge status={l.status} /></li>)}
          {d.advances.map((a) => <li key={a.id} className="flex items-center justify-between gap-2 px-4 py-3"><span>Advance {fmtKes(a.amountKes)}</span><StatusBadge status={a.status === 'recovered' ? 'paid' : a.status} /></li>)}
          {!d.leave.length && !d.advances.length && <li className="px-4 py-6 text-muted">Nothing requested yet.</li>}</ul></Panel></Section>
      </div>
    </>
  );
}
