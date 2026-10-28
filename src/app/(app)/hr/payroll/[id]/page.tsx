import { notFound } from 'next/navigation';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { runDetail } from '@/server/hr/payroll';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { StatusBadge } from '@/components/ui/badge';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { approveRunAction, discardRunAction, payRunAction } from '@/app/actions/hr';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Pay run' };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireCan('hr:write');
  const { id } = await params;
  const d = await runDetail(u, id);
  if (!d) notFound();
  const { run, totals: x } = d;
  const th = 'px-3 py-2 text-right font-semibold';
  return (
    <>
      <PageHeader back={{ href: '/hr/payroll', label: 'All pay runs' }} title={`Payroll ${run.period}`} description={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={run.status} /> Prepared by {d.preparedBy ?? 'unknown'}{d.approvedBy ? ` · approved by ${d.approvedBy}` : ''}</span>}
        actions={<>
          {run.status === 'draft' && can(u.role, 'finance:approve') && <ActionButton action={approveRunAction} values={{ runId: run.id }} variant="primary" size="md">Approve and post</ActionButton>}
          {run.status === 'draft' && <ActionButton action={discardRunAction} values={{ runId: run.id }} size="md">Discard draft</ActionButton>}
          {run.status === 'approved' && can(u.role, 'finance:write') && <FormDialog trigger="Mark salaries paid" icon={false} buttonVariant="primary" title="Mark salaries paid" action={payRunAction} hidden={{ runId: run.id }} submit="Record payment" fields={[{ name: 'method', label: 'Paid by', type: 'select', required: true, value: 'mpesa', options: [{ value: 'mpesa', label: 'M-Pesa' }, { value: 'bank', label: 'Bank transfer' }, { value: 'cash', label: 'Cash' }] }]} />}
        </>} />
      <Ledger items={[{ label: 'Gross pay', value: fmtKes(x.gross) }, { label: 'Net pay', value: fmtKes(x.net), tone: 'ok' }, { label: 'PAYE', value: fmtKes(x.paye) }, { label: 'Employer on-costs', value: fmtKes(x.nssfEr + x.ahlEr), note: 'NSSF and housing levy' }]} />
      <Section title="Payslips">
        <div className="overflow-x-auto rounded-md border border-line bg-surface scroll-thin"><table className="w-full border-collapse text-sm">
          <thead><tr className="border-b border-line-strong bg-sunken/60 text-left text-muted"><th className="px-3 py-2 font-semibold">Employee</th><th className={th}>Gross</th><th className={th}>NSSF</th><th className={th}>SHIF</th><th className={th}>Housing</th><th className={th}>PAYE</th><th className={th}>Advance</th><th className={th}>Net</th><th className="relative px-3 py-2"><span className="sr-only">Payslip</span></th></tr></thead>
          <tbody>{d.slips.map(({ p, name, title }) => <tr key={p.id} className="border-b border-line"><td className="px-3 py-2"><p className="font-medium">{name}</p><p className="text-muted">{title}</p></td>{[p.gross, p.nssf, p.shif, p.housingLevy, p.paye, p.otherDeductions].map((v, i) => <td key={i} className="num px-3 py-2 text-right">{v ? fmtKes(v) : '–'}</td>)}<td className="num px-3 py-2 text-right font-semibold">{fmtKes(p.net)}</td><td className="px-3 py-2 text-right"><a className="text-primary underline dark:text-ink" href={`/api/pdf/payslip/${p.id}`}>PDF</a></td></tr>)}
            <tr className="border-t-2 border-ink/80 font-bold"><td className="px-3 py-2.5">Total</td>{[x.gross, x.nssfEmp, x.shif, x.ahlEmp, x.paye, x.advances, x.net].map((v, i) => <td key={i} className="num px-3 py-2.5 text-right">{fmtKes(v)}</td>)}<td /></tr></tbody></table></div>
      </Section>
      <Section title="To remit to the authorities" description="Amounts held in payable accounts until paid. Statutory deadlines are normally the 9th of the following month for PAYE, SHIF and housing levy, and the 15th for NSSF. Confirm with each authority.">
        <Panel padded={false}><table className="w-full text-sm"><tbody>
          {[['KRA: PAYE', x.paye], ['NSSF: employee and employer shares', x.nssfEmp + x.nssfEr], ['SHA: SHIF', x.shif], ['KRA: Affordable housing levy, employee and employer', x.ahlEmp + x.ahlEr]].map(([l, v]) => <tr key={String(l)} className="border-b border-line last:border-0"><td className="px-4 py-2.5">{l}</td><td className="num px-4 py-2.5 text-right">{fmtKes(Number(v))}</td></tr>)}</tbody></table></Panel>
      </Section>
    </>
  );
}
