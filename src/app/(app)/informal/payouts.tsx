'use client';
import * as React from 'react';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Panel } from '@/components/page';
import { fmtKes } from '@/lib/utils';
import { markPaidAction } from '@/app/actions/epr';

export function PayoutList({ items }: { items: { id: string; who: string; detail: string; kes: number }[] }) {
  const [sel, setSel] = React.useState<string[]>(items.map((i) => i.id));
  const total = items.filter((i) => sel.includes(i.id)).reduce((a, i) => a + i.kes, 0);
  return (
    <Panel padded={false}>
      <ActionForm action={markPaidAction} className="gap-0" onSuccess={() => setSel([])}>
        {sel.map((id) => <input key={id} type="hidden" name="submissionIds" value={id} />)}
        <ul className="divide-y divide-line">{items.map((i) => (
          <li key={i.id}><label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-sunken">
            <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((x) => x !== i.id))} />
            <span className="font-medium">{i.who}</span><span className="text-muted">{i.detail}</span><span className="num ml-auto font-semibold">{fmtKes(i.kes)}</span></label></li>))}</ul>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3"><Input name="reference" aria-label="M-Pesa reference" placeholder="M-Pesa reference" className="max-w-56" /><SubmitButton variant="primary" disabled={!sel.length} pendingLabel="Saving">Mark {fmtKes(total)} as paid</SubmitButton></div>
      </ActionForm>
    </Panel>
  );
}
