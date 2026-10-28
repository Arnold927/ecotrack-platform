import { Boxes } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { inventoryOverview, CATEGORIES } from '@/server/business/inventory';
import { PageHeader, Ledger, Section, EmptyState } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { createAssetAction, updateAssetAction } from '@/app/actions/hr';
import type { QField } from '@/components/quick-form';

export const metadata = { title: 'Inventory' };

export default async function InventoryPage() {
  const u = await requireCan('inventory:manage');
  const { rows, people } = await inventoryOverview(u);
  const fields = (a?: (typeof rows)[number]): QField[] => [
    { name: 'name', label: 'Item', value: a?.name ?? '', span: 2 }, { name: 'category', label: 'Category', type: 'select', required: true, value: a?.category ?? 'Equipment', options: CATEGORIES.map((c) => ({ value: c, label: c })) },
    { name: 'quantity', label: 'Quantity', type: 'number', value: a?.quantity ?? 1 }, { name: 'model', label: 'Make or model', value: a?.model ?? '' }, { name: 'serial', label: 'Serial number', value: a?.serial ?? '' },
    { name: 'location', label: 'Where it is kept', value: a?.location ?? '' }, { name: 'department', label: 'Department', value: a?.department ?? '' },
    { name: 'condition', label: 'Condition', type: 'select', required: true, value: a?.condition ?? 'good', options: [{ value: 'good', label: 'Good' }, { value: 'fair', label: 'Fair' }, { value: 'poor', label: 'Poor' }] },
    { name: 'status', label: 'Status', type: 'select', required: true, value: a?.status ?? 'available', options: [{ value: 'available', label: 'Available' }, { value: 'in_use', label: 'In use' }, { value: 'maintenance', label: 'In maintenance' }, { value: 'retired', label: 'Retired' }] },
    { name: 'assignedTo', label: 'Assigned to', type: 'select', value: a?.assignedTo ?? '', options: people.map((p) => ({ value: p.id, label: p.name })) },
  ];
  return (
    <>
      <PageHeader title="Inventory" description="Equipment, protective gear and supplies: where each item is, who has it and what shape it is in."
        actions={<FormDialog trigger="Add item" title="Add an item" action={createAssetAction} submit="Add item" fields={fields()} />} />
      <Ledger items={[{ label: 'Items', value: String(rows.length) }, { label: 'In use', value: String(rows.filter((r) => r.status === 'in_use').length) }, { label: 'In maintenance', value: String(rows.filter((r) => r.status === 'maintenance').length), tone: 'warn' }, { label: 'Low stock', value: String(rows.filter((r) => r.low).length), tone: 'danger' }]} />
      <Section title="All items">
        {rows.length ? <DataTable exportName="inventory" searchPlaceholder="Search items" filters={[{ key: 'category', label: 'Category' }, { key: 'status', label: 'Status' }]} defaultSort={{ key: 'name', dir: 'asc' }}
          columns={[{ key: 'name', header: 'Item', sub: 'model' }, { key: 'category', header: 'Category', hideBelow: 'md' }, { key: 'quantity', header: 'Qty', format: 'int', align: 'right' }, { key: 'location', header: 'Kept at', hideBelow: 'lg' }, { key: 'who', header: 'Assigned to', hideBelow: 'sm' }, { key: 'condition', header: 'Condition', format: 'status', hideBelow: 'md' }, { key: 'status', header: 'Status', format: 'status' }]}
          rows={rows} />
          : <EmptyState icon={Boxes} title="No items yet" description="Add the equipment and supplies you want to keep track of." />}
        {rows.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{rows.slice(0, 0).map(() => null)}<h2 className="text-xl">Edit an item</h2></div>}
        <div className="mt-2 flex flex-wrap gap-2">{rows.map((a, i) => <FormDialog key={a.id} trigger={[a.name, a.who || a.location].filter(Boolean).join(' · ') || `Item ${i + 1}`} icon={false} size="sm" title={`Edit ${a.name}`} action={updateAssetAction} hidden={{ id: a.id }} resetOnSuccess={false} submit="Save" fields={fields(a)} />)}</div>
      </Section>
    </>
  );
}
