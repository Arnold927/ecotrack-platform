import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { payrollOverview } from '@/server/hr/payroll';
import { currentPeriod } from '@/domain/finance';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { createRunAction } from '@/app/actions/hr';
import { fmtKes } from '@/lib/utils';

export const metadata = { title: 'Payroll' };

export default async function PayrollPage() {
  const u = await requireCan('hr:write');
  const { runs, rates } = await payrollOverview(u);
  const last = runs.find((r) => r.status !== 'draft');
  return (
    <>
      <PageHeader title="Payroll" description="Prepare the month's pay, have someone else approve it, and the books are posted. PAYE, NSSF, SHIF and housing levy are worked out for every employee."
        actions={can(u.role, 'hr:write') && !!u.orgId && <FormDialog trigger="Prepare payroll" title="Prepare payroll" description="Calculates a payslip for every active employee with a salary. Nothing is posted until it is approved." action={createRunAction} submit="Prepare" fields={[{ name: 'period', label: 'Month', value: currentPeriod(), hint: 'Format YYYY-MM' }]} />} />
      <Ledger items={[{ label: 'Runs', value: String(runs.length) }, { label: 'Last approved gross', value: fmtKes(last?.totalGross ?? 0) }, { label: 'Last approved net', value: fmtKes(last?.totalNet ?? 0), tone: 'ok' }, { label: 'Waiting for approval', value: String(runs.filter((r) => r.status === 'draft').length), tone: 'primary' }]} />
      <Section title="Pay runs"><DataTable rowHref="/hr/payroll/{id}" defaultSort={{ key: 'period', dir: 'desc' }} columns={[{ key: 'period', header: 'Month', format: 'code' }, { key: 'totalGross', header: 'Gross', format: 'kes', align: 'right' }, { key: 'totalNet', header: 'Net', format: 'kes', align: 'right' }, { key: 'status', header: 'Status', format: 'status' }]} rows={runs} empty="No payroll yet. Prepare the first month." /></Section>
      <Section title="Rates in use" description="Check these against KRA, NSSF and SHA before paying staff. An administrator can override them in the organisation settings.">
        <Panel><dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-muted">PAYE bands (monthly)</dt><dd>{rates.paye.map((b, i) => `${i === 0 ? '' : ' · '}${b.upTo ? `up to ${b.upTo.toLocaleString('en-KE')}` : 'above'} at ${(b.rate * 100).toFixed(1).replace('.0', '')}%`)}</dd></div>
          <div><dt className="text-muted">Personal relief</dt><dd>{fmtKes(rates.personalRelief)} a month</dd></div>
          <div><dt className="text-muted">NSSF</dt><dd>{(rates.nssfRate * 100).toFixed(0)}% of pay up to {fmtKes(rates.nssfUpperLimit)}, matched by the employer</dd></div>
          <div><dt className="text-muted">SHIF</dt><dd>{(rates.shifRate * 100).toFixed(2)}% of gross, at least {fmtKes(rates.shifMinimum)}</dd></div>
          <div><dt className="text-muted">Affordable housing levy</dt><dd>{(rates.housingRate * 100).toFixed(1)}% of gross, matched by the employer</dd></div>
          <div><dt className="text-muted">Taken off before PAYE</dt><dd>NSSF, SHIF and housing levy</dd></div>
        </dl></Panel>
      </Section>
    </>
  );
}
