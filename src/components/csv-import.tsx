'use client';
import * as React from 'react';
import { Upload, Download } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Select, Textarea } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import type { ActionState } from '@/server/action';

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;
type Kind = { id: string; label: string; columns: string[]; sample: string };
type Result = { ok: number; failed: number; total: number; errors: { row: number; message: string }[] };

export function CsvImport({ action, kinds }: { action: Action; kinds: Kind[] }) {
  const [kind, setKind] = React.useState(kinds[0].id);
  const [csv, setCsv] = React.useState('');
  const [name, setName] = React.useState('pasted.csv');
  const [result, setResult] = React.useState<Result | null>(null);
  const k = kinds.find((x) => x.id === kind)!;
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(k.sample)}`;
  return (
    <div className="grid gap-4">
      <ActionForm inlineError action={action} onSuccess={(s) => { setResult(s.data as Result); }}>
        <input type="hidden" name="filename" value={name} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="kind" label="What are you importing?"><Select value={kind} onChange={(e) => { setKind(e.target.value); setResult(null); }}>{kinds.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select></FormField>
          <div className="grid content-end"><Button asChild variant="secondary"><a href={template} download={`${kind}-template.csv`}><Download /> Download template</a></Button></div>
        </div>
        <p className="text-sm text-muted">Columns: {k.columns.join(', ')}. The first row must be the column names. Only the name is required.</p>
        <label className="grid gap-1.5 text-sm font-medium">Choose a CSV file
          <input type="file" accept=".csv,text/csv" className="text-sm font-normal" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setName(f.name); setCsv(await f.text()); setResult(null); }} />
        </label>
        <FormField name="csv" label="Or paste the rows here"><Textarea rows={8} value={csv} onChange={(e) => setCsv(e.target.value)} className="num text-xs" /></FormField>
        <div><SubmitButton pendingLabel="Importing"><Upload /> Import</SubmitButton></div>
      </ActionForm>
      {result && (
        <div className="rounded-md border border-line bg-surface p-4">
          <p className="font-semibold">{result.ok} of {result.total} rows imported{result.failed ? `, ${result.failed} not imported` : ''}.</p>
          {result.errors.length > 0 && <ul className="mt-2 grid gap-1 text-sm">{result.errors.map((e) => <li key={e.row}><span className="num font-semibold">Row {e.row}:</span> {e.message}</li>)}</ul>}
        </div>)}
    </div>
  );
}
