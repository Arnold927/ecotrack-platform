import { ShieldCheck } from 'lucide-react';
import { eq, inArray } from 'drizzle-orm';
import { requireCan } from '@/server/auth/session';
import { listInspections } from '@/server/regulator/inspections';
import { db, t } from '@/db';
import { PageHeader, Ledger, Section } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { scheduleInspectionAction } from '@/app/actions/regulator';
import { fmtInt } from '@/lib/utils';

export const metadata = { title: 'Inspections' };

export default async function InspectionsPage() {
  const u = await requireCan('inspections:manage');
  const rows = await listInspections(u);
  const orgs = await db.select({ id: t.organizations.id, name: t.organizations.name, type: t.organizations.type }).from(t.organizations).where(inArray(t.organizations.type, ['operator', 'recycler', 'municipality'])).orderBy(t.organizations.name);
  const today = new Date().toISOString().slice(0, 10);
  const done = rows.filter((r) => r.i.status === 'completed');
  const upcoming = rows.filter((r) => r.i.status === 'scheduled');
  void eq;
  return (
    <>
      <PageHeader title="Inspections" description="Schedule site visits, record what the officer found and open enforcement when a site fails."
        actions={<FormDialog trigger="Schedule inspection" title="Schedule an inspection" description="The organisation is told the date so it can prepare." action={scheduleInspectionAction} submit="Schedule" fields={[
          { name: 'targetOrgId', label: 'Organisation', type: 'select', required: true, span: 2, options: orgs.map((o) => ({ value: o.id, label: `${o.name} (${o.type})` })) },
          { name: 'scheduledFor', label: 'Visit date', type: 'date', value: today },
        ]} />} />
      <Ledger items={[
        { label: 'Scheduled', value: fmtInt(upcoming.length) },
        { label: 'Overdue', value: fmtInt(upcoming.filter((r) => r.i.scheduledFor < today).length), tone: 'danger' },
        { label: 'Completed', value: fmtInt(done.length) },
        { label: 'Passed first time', value: done.length ? `${Math.round((done.filter((r) => r.i.result === 'pass').length / done.length) * 100)}%` : '–', tone: 'ok' },
      ]} />
      <Section title="All inspections">
        <DataTable dateKey="date" dateLabel="Visit" searchPlaceholder="Search by organisation or reference" filters={[{ key: 'status', label: 'Status' }, { key: 'result', label: 'Result' }]} rowHref="/inspections/{id}" defaultSort={{ key: 'date', dir: 'desc' }} empty="No inspections scheduled."
          columns={[{ key: 'code', header: 'Reference', format: 'code' }, { key: 'org', header: 'Organisation', sub: 'facility' }, { key: 'date', header: 'Visit', format: 'date' }, { key: 'inspector', header: 'Officer', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }, { key: 'result', header: 'Result', format: 'status' }]}
          rows={rows.map((r) => ({ id: r.i.id, code: r.i.code, org: r.org, facility: r.facility, date: r.i.scheduledFor, inspector: r.inspector, status: r.i.status === 'scheduled' && r.i.scheduledFor < today ? 'overdue' : r.i.status, result: r.i.result }))} />
      </Section>
      <p className="mt-6 flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4" />A failed inspection opens an enforcement case automatically when you have permission to enforce.</p>
    </>
  );
}
