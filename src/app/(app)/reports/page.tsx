import { requireCan } from '@/server/auth/session';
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
  const d = await reportsOverview(u);
  const today = new Date(), start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)), end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
  return (
    <>
      <PageHeader title="Reports" description="Generate a report for a period. Each one gets a fingerprint and a public check link, so a funder, regulator or auditor can confirm the figures are exactly what was issued."
        actions={d.kinds.length > 0 && !!u.orgId && <FormDialog trigger="New report" title="Generate a report" action={generateReportAction} submit="Generate" fields={[{ name: 'kind', label: 'Report', type: 'select', required: true, value: d.kinds[0], options: d.kinds.map((k) => ({ value: k, label: REPORT_KINDS[k].title })), span: 2 }, { name: 'from', label: 'From', type: 'date', value: iso(start) }, { name: 'to', label: 'To', type: 'date', value: iso(end) }]} />} />
      {d.kinds.length > 0 && <div className="mt-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{d.kinds.map((k) => <Panel key={k}><h2 className="text-xl">{REPORT_KINDS[k].title}</h2><p className="mt-1 text-sm text-muted">{REPORT_KINDS[k].blurb}</p></Panel>)}</div>}
      <Section title="Generated reports">{d.rows.length ? <DataTable dateKey="createdAt" dateLabel="Generated" rowHref="/reports/{id}" defaultSort={{ key: 'createdAt', dir: 'desc' }} columns={[{ key: 'title', header: 'Report', sub: 'by' }, { key: 'createdAt', header: 'Generated', format: 'datetime', hideBelow: 'sm' }]} rows={d.rows} />
        : <EmptyState icon={FileBarChart} title="No reports yet" description="Choose New report to generate the first one." />}</Section>
    </>
  );
}
