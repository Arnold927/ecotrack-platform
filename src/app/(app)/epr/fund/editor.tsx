'use client';
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { saveAllocationsAction } from '@/app/actions/epr';

type Row = { category: string; sharePct: number; note: string };
export function AllocationEditor({ initial }: { initial: Row[] }) {
  const [rows, setRows] = React.useState<Row[]>(initial.length ? initial : [{ category: '', sharePct: 100, note: '' }]);
  const total = rows.reduce((a, r) => a + (Number(r.sharePct) || 0), 0);
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <ActionForm inlineError action={saveAllocationsAction}>
      <input type="hidden" name="payload" value={JSON.stringify({ shares: rows.filter((r) => r.category.trim()) })} />
      <ul className="grid gap-2">{rows.map((r, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-center gap-2">
          <Input aria-label="Category" placeholder="Category" value={r.category} onChange={(e) => set(i, { category: e.target.value })} />
          <Input aria-label="Share in percent" inputMode="numeric" className="num" value={r.sharePct} onChange={(e) => set(i, { sharePct: Number(e.target.value.replace(/\D/g, '')) })} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 /></Button>
        </li>))}</ul>
      <div className="flex items-center justify-between gap-3"><Button type="button" variant="ghost" size="sm" onClick={() => setRows([...rows, { category: '', sharePct: 0, note: '' }])}><Plus /> Add category</Button>
        <p className={`num text-sm font-semibold ${total === 100 ? 'text-ok' : 'text-danger'}`}>{total}% of 100%</p></div>
      <SubmitButton variant="primary" pendingLabel="Saving" disabled={total !== 100}>Save allocation</SubmitButton>
    </ActionForm>
  );
}
