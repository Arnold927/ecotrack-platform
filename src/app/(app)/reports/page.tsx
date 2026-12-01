import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { actingOrg } from '@/server/env/acting';
import { ENV_REPORT_KINDS, listSchedules } from '@/server/env/reports';
import { ActionButton } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { setScheduleAction } from '@/app/actions/environment';
import { fmtDate } from '@/lib/utils';
import { reportsOverview, REPORT_KINDS } from '@/server/reports';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { generateReportAction } from '@/app/actions/admin';
import { FileBarChart } from 'lucide-react';

export const metadata = { title: 'Reports' };
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default async function ReportsPage() {
  const u = await requireCan('reports:generate');
  const a = await actingOrg(u);
  const d = await reportsOverview(u, a?.orgId);
  const envKinds = d.kinds.filter((k) => (ENV_REPORT_KINDS as readonly string[]).includes(k));
  const schedules = a && envKinds.length ? await listSchedules(u, a.orgId) : [];
  const write = can(u.role, 'env:write');
  const targetOrg = a?.orgId ?? u.orgId;
  const today = new Date(), start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)), end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  return (
    <>
      <PageHeader title="Reports" description="Generate a report for a period. Each one gets a fingerprint and a public check link, so a funder, regulator or auditor can confirm the figures are exactly what was issued."
        actions={d.kinds.length > 0 && !!targetOrg && <FormDialog trigger="New report" title="Generate a report" action={generateReportAction} submit="Generate" fields={[{ name: 'kind', label: 'Report', type: 'select', required: true, value: d.kinds[0], options: d.kinds.map((k) => ({ value: k, label: REPORT_KINDS[k].title })), span: 2 }, { name: 'from', label: 'From', type: 'date', value: iso(start) }, { name: 'to', label: 'To', type: 'date', value: iso(end) }]} />} />
      {d.kinds.length > 0 && <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{d.kinds.map((k) => <Panel key={k}><h2 className="text-xl">{REPORT_KINDS[k].title}</h2><p className="mt-1 text-sm text-muted">{REPORT_KINDS[k].blurb}</p></Panel>)}</div>}
      {envKinds.length > 0 && a && (
        <Section title="Scheduled reports" description={`${a.name}. The report is made by itself after each month or year ends, and you are told when it is ready.`}>
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">{envKinds.flatMap((k) => (['monthly', 'annual'] as const).map((f) => {
            const s = schedules.find((x) => x.kind === k && x.frequency === f); const on = !!s?.active;
            return <li key={`${k}-${f}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><span className="font-medium">{REPORT_KINDS[k].title}</span> <span className="text-muted">· {f === 'monthly' ? 'every month' : 'every year'}{s?.lastPeriodEnd ? `, last made for the period ending ${fmtDate(s.lastPeriodEnd)}` : ''}</span></span>
              <span className="flex items-center gap-2">{on && <Badge tone="ok">On</Badge>}{write && <ActionButton action={setScheduleAction} values={{ kind: k, frequency: f, active: on ? 'false' : 'true' }} variant={on ? 'ghost' : 'secondary'} pending="Saving">{on ? 'Switch off' : 'Switch on'}</ActionButton>}</span>
            </li>; }))}</ul>
        </Section>
      )}
      <Section title="Generated reports">{d.rows.length ? <DataTable dateKey="createdAt" dateLabel="Generated" rowHref="/reports/{id}" defaultSort={{ key: 'createdAt', dir: 'desc' }} columns={[{ key: 'title', header: 'Report', sub: 'by' }, { key: 'createdAt', header: 'Generated', format: 'datetime', hideBelow: 'sm' }]} rows={d.rows} />
        : <EmptyState icon={FileBarChart} title="No reports yet" description="Choose New report to generate the first one." />}</Section>
    </>
  );
}
