import { requireCan } from '@/server/auth/session';
import { IMPORT_KINDS, recentImports } from '@/server/admin/import';
import { PageHeader, Panel, Section } from '@/components/page';
import { CsvImport } from '@/components/csv-import';
import { DataTable } from '@/components/data-table';
import { importAction } from '@/app/actions/admin';

export const metadata = { title: 'Import data' };

export default async function ImportPage() {
  const u = await requireCan('import:run');
  const jobs = await recentImports(u);
  const kinds = Object.entries(IMPORT_KINDS).map(([id, k]) => ({ id, label: k.label, columns: [...k.columns], sample: k.sample }));
  return (
    <>
      <PageHeader title="Import data" description="Bring in your existing client list or equipment register from a spreadsheet. Save the sheet as CSV first. Rows that are fine are imported; the others are listed with the reason so you can fix and re-upload just those." />
      <Panel className="mt-8 max-w-3xl"><CsvImport action={importAction} kinds={kinds} /></Panel>
      <Section title="Recent imports"><DataTable dateKey="createdAt" dateLabel="When" columns={[{ key: 'filename', header: 'File', sub: 'kind' }, { key: 'rowsTotal', header: 'Rows', format: 'int', align: 'right' }, { key: 'rowsOk', header: 'Imported', format: 'int', align: 'right' }, { key: 'rowsFailed', header: 'Not imported', format: 'int', align: 'right' }, { key: 'createdAt', header: 'When', format: 'datetime', hideBelow: 'md' }]} rows={jobs} empty="Nothing imported yet." /></Section>
    </>
  );
}
