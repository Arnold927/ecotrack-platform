import { requireCan } from '@/server/auth/session';
import { listReports } from '@/server/regulator/citizen';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { MapView } from '@/components/map';
import { REPORT_TYPES } from '@/domain/regulation';
import { fmtInt, fmtDec } from '@/lib/utils';

export const metadata = { title: 'Citizen reports' };
const COLOR: Record<string, string> = { new: '#C2410C', acknowledged: '#B7791F', assigned: '#2F6FDE', in_progress: '#2F6FDE', resolved: '#3E9B4F', rejected: '#7A6F66' };

export default async function CitizenReportsPage() {
  const u = await requireCan('citizen:triage');
  const rows = await listReports(u);
  const open = rows.filter((r) => !['resolved', 'rejected'].includes(r.r.status));
  const resolved = rows.filter((r) => r.r.resolvedAt);
  const avgH = resolved.length ? resolved.reduce((a, r) => a + (r.r.resolvedAt!.getTime() - r.r.createdAt.getTime()) / 36e5, 0) / resolved.length : null;
  const label = (k: string) => REPORT_TYPES[k as keyof typeof REPORT_TYPES]?.label ?? k;
  return (
    <>
      <PageHeader title="Citizen reports" description="Problems residents report from the app. Acknowledge quickly, assign to a contractor, and the resident is told at each step." />
      <Ledger items={[
        { label: 'Open', value: fmtInt(open.length) },
        { label: 'Not yet acknowledged', value: fmtInt(rows.filter((r) => r.r.status === 'new').length), tone: rows.some((r) => r.r.status === 'new') ? 'warn' : undefined },
        { label: 'Average time to resolve', value: avgH != null ? fmtDec(avgH, 0) : '–', unit: 'hours' },
        { label: 'Resident rating', value: (() => { const x = rows.map((r) => r.r.feedbackRating).filter((n): n is number => n != null); return x.length ? fmtDec(x.reduce((a, b) => a + b, 0) / x.length, 1) : '–'; })(), unit: '/ 5' },
      ]} />
      <Section title="Map of open reports"><MapView height={320} markers={open.filter((r) => r.r.lat != null && r.r.lon != null).map((r) => ({ lat: r.r.lat!, lon: r.r.lon!, label: label(r.r.type), sub: `${r.r.locationText} · ${r.r.status.replace('_', ' ')}`, color: COLOR[r.r.status], href: `/citizen-reports/${r.r.id}` }))} /></Section>
      <Section title="All reports">
        <DataTable dateKey="at" dateLabel="Reported" searchPlaceholder="Search location or reference" filters={[{ key: 'status', label: 'Status' }, { key: 'type', label: 'Type' }, { key: 'priority', label: 'Priority' }]} rowHref="/citizen-reports/{id}" defaultSort={{ key: 'at', dir: 'desc' }}
          columns={[{ key: 'code', header: 'Reference', format: 'code' }, { key: 'type', header: 'Type', sub: 'location' }, { key: 'zone', header: 'Zone', hideBelow: 'md' }, { key: 'priority', header: 'Priority', format: 'status', hideBelow: 'md' }, { key: 'assignee', header: 'Assigned to', hideBelow: 'lg' }, { key: 'at', header: 'Reported', format: 'datetime', hideBelow: 'sm' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={rows.map((r) => ({ id: r.r.id, code: r.r.code, type: label(r.r.type), location: r.r.locationText, zone: r.zone, priority: r.r.priority, assignee: r.assignee, at: r.r.createdAt, status: r.r.status }))} />
      </Section>
    </>
  );
}
