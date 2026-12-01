'use client';
import * as React from 'react';
import { Download, Upload } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent } from '@/components/ui/dialog';
import type { ActionState } from '@/server/action';

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;
type Result = { total: number; imported: number; checkOnly: boolean; errors: { row: number; message: string }[] };

/** Load past bills and readings from a CSV file. The file is checked as a whole and saved only if every row is fine. */
export function EntryImport({ action, measures }: { action: Action; measures: { key: string; label: string; unit: string }[] }) {
  const [open, setOpen] = React.useState(false);
  const [result, setResult] = React.useState<Result | null>(null);
  const bad = result && result.errors.length > 0;
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setResult(null); }}>
      <DialogTrigger asChild><Button variant="secondary" className="h-auto min-h-9 whitespace-normal py-1 text-left"><Upload /> Import past bills (CSV)</Button></DialogTrigger>
      <DialogContent title="Import past bills and readings" description="For building a baseline: a year or two of bills in one go. Save your spreadsheet as CSV, one row per bill." className="max-w-xl">
        <div className="grid gap-4">
          <Button asChild variant="secondary" className="justify-self-start"><a href="/api/env/import-template" download><Download /> Download the template</a></Button>
          <details className="text-sm"><summary className="cursor-pointer text-muted hover:text-ink">The measures you can use in the “metric” column</summary>
            <ul className="mt-2 grid max-h-48 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">{measures.map((m) => <li key={m.key}><code className="num text-xs">{m.key}</code> <span className="text-muted">{m.label}, {m.unit}</span></li>)}</ul></details>
          <ActionForm inlineError action={action} onSuccess={(s) => { const r = s.data as unknown as Result; setResult(r); if (r && !r.errors.length && !r.checkOnly) setTimeout(() => setOpen(false), 1800); }}>
            <FormField name="file" label="CSV file" hint="Columns: site, metric, period_start, period_end, quantity, cost_kes, quality, meter, note. Up to 1,000 rows."><Input type="file" accept=".csv,text/csv" className="h-auto py-1.5" /></FormField>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="checkOnly" value="true" className="size-4 accent-[hsl(var(--primary))]" />Only check the file. Do not save anything.</label>
            <div><SubmitButton pendingLabel="Checking"><Upload /> Import</SubmitButton></div>
          </ActionForm>
          {result && (
            <div role="status" className={`rounded-md border p-4 text-sm ${bad ? 'border-danger/40 bg-danger-soft' : 'border-ok/40 bg-ok-soft'}`}>
              {bad ? <>
                <p className="font-semibold">Nothing was saved. {result.errors.length} {result.errors.length === 1 ? 'row has' : 'rows have'} a problem.</p>
                <ul className="mt-2 grid max-h-56 gap-1 overflow-y-auto">{result.errors.slice(0, 60).map((e, i) => <li key={i}><span className="num font-semibold">Row {e.row}:</span> {e.message}</li>)}</ul>
                {result.errors.length > 60 && <p className="mt-1 text-muted">Showing the first 60. Fix these and try again.</p>}
              </> : result.checkOnly ? <p className="font-semibold">All {result.total} rows are fine. Run it again without “only check” to save them.</p>
                : <p className="font-semibold">{result.imported} {result.imported === 1 ? 'entry' : 'entries'} imported.</p>}
            </div>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
