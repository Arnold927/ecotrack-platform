'use client';
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { savePayeBandsAction } from '@/app/actions/admin';
import { bandsProblem, computePayslip, DEFAULT_RATES, taxOnBands, type Band } from '@/domain/payroll';
import { fmtKes } from '@/lib/utils';

type Row = { upTo: string; ratePct: string };
const toRows = (bands: Band[]): Row[] => bands.map((b) => ({ upTo: b.upTo === null ? '' : String(b.upTo), ratePct: String(Math.round(b.rate * 10000) / 100) }));
const toBands = (rows: Row[]): Band[] => rows.map((r, k) => ({ upTo: k === rows.length - 1 ? null : Number(r.upTo), rate: Math.round(Number(r.ratePct) * 100) / 10000 }));

/** The PAYE bands as a table the administrator can change, with a worked example so a wrong band is obvious before it is saved. */
export function BandsEditor({ initial, custom }: { initial: Band[]; custom: boolean }) {
  const [rows, setRows] = React.useState<Row[]>(toRows(initial));
  const [gross, setGross] = React.useState('100000');
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const bands = toBands(rows);
  const readable = rows.every((r, k) => (k === rows.length - 1 || (r.upTo.trim() !== '' && Number.isFinite(Number(r.upTo)))) && r.ratePct.trim() !== '' && Number.isFinite(Number(r.ratePct)));
  const problem = readable ? bandsProblem(bands) : 'Fill in every limit and rate.';
  const g = Number(gross.replace(/,/g, ''));
  const example = !problem && Number.isFinite(g) && g > 0 ? computePayslip(g, { ...DEFAULT_RATES, paye: bands }) : null;
  const before = JSON.stringify(toRows(initial)) === JSON.stringify(rows);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">Tax on monthly taxable pay, by band. {custom ? 'These are your own bands.' : 'These are the built-in bands; change them if the Finance Act or KRA says otherwise.'}</p>
      <ActionForm inlineError action={savePayeBandsAction}>
        <input type="hidden" name="payload" value={JSON.stringify({ bands: rows.map((r, k) => ({ upTo: k === rows.length - 1 ? null : Number(r.upTo), ratePct: Number(r.ratePct) })) })} />
        <ul className="grid gap-2">
          {rows.map((r, i) => {
            const last = i === rows.length - 1;
            const from = i === 0 ? 0 : Number(rows[i - 1].upTo) || 0;
            return (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2">
                <label className="grid gap-1 text-sm">
                  <span className="text-muted">{last ? `Above KES ${from.toLocaleString('en-KE')}` : i === 0 ? 'First band, up to (KES a month)' : `Up to (KES a month), from ${from.toLocaleString('en-KE')}`}</span>
                  {last ? <Input value="No upper limit" disabled aria-label="Last band has no upper limit" /> : <Input inputMode="decimal" className="num" value={r.upTo} onChange={(e) => set(i, { upTo: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`Band ${i + 1} upper limit in shillings a month`} />}
                </label>
                <label className="grid gap-1 text-sm"><span className="text-muted">Rate (%)</span><Input inputMode="decimal" className="num" value={r.ratePct} onChange={(e) => set(i, { ratePct: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`Band ${i + 1} rate in percent`} /></label>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove band ${i + 1}`} disabled={rows.length < 2} onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 /></Button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="ghost" size="sm" disabled={rows.length >= 12} onClick={() => setRows([...rows.slice(0, -1), { upTo: '', ratePct: rows[rows.length - 1].ratePct }, rows[rows.length - 1]])}><Plus /> Add a band</Button>
          {problem && <p className="text-sm text-danger" role="status">{problem}</p>}
        </div>
        <div className="rounded-md border border-line bg-sunken/50 p-3 text-sm">
          <label className="flex flex-wrap items-center gap-2"><span className="text-muted">Check it: monthly gross pay (KES)</span><Input inputMode="numeric" className="num w-32" value={gross} onChange={(e) => setGross(e.target.value.replace(/[^\d,]/g, ''))} aria-label="Monthly gross pay to try" /></label>
          {example ? <p className="mt-2">Taxable pay <span className="num font-medium">{fmtKes(example.taxable)}</span>. Tax on the bands <span className="num font-medium">{fmtKes(taxOnBands(example.taxable, bands))}</span>, less relief, gives PAYE of <span className="num font-semibold">{fmtKes(example.paye)}</span>. Take-home <span className="num font-medium">{fmtKes(example.net)}</span>.</p> : <p className="mt-2 text-muted">Fix the bands above to see a worked example.</p>}
        </div>
        <SubmitButton variant="primary" pendingLabel="Saving" disabled={!!problem || before}>Save tax bands</SubmitButton>
      </ActionForm>
      {custom && (
        <ActionForm inlineError action={savePayeBandsAction}>
          <input type="hidden" name="payload" value={JSON.stringify({ reset: true, bands: [] })} />
          <SubmitButton variant="secondary" pendingLabel="Resetting">Go back to the built-in bands</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
