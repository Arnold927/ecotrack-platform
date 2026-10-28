'use client';
import * as React from 'react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select } from '@/components/ui/form';
import { Panel } from '@/components/page';
import { computeBatch, validateBatch } from '@/domain/carbon';
import { fmtDec, kgText, STREAM_LABEL } from '@/lib/utils';
import { recordBatchAction } from '@/app/actions/chain';

type Load = { id: string; code: string; stream: string; remainingKg: number; facility: string };
const FACTOR_FOR: Record<string, string> = { organic: 'organic_compost', recyclable: 'mixed_recyclables', ewaste: 'ewaste' };
const METHOD: Record<string, string> = { organic: 'Windrow composting', recyclable: 'Manual sort and bale', ewaste: 'Dismantling and sorting', hazardous: 'Treatment', general: 'Treatment' };
const PRODUCT: Record<string, string> = { organic: 'Finished compost', recyclable: 'Sorted bales', ewaste: 'Recovered components' };

export function NewBatchForm({ loads, factors, initial }: { loads: Load[]; factors: { key: string; label: string }[]; initial?: string }) {
  const [id, setId] = React.useState(loads.find((l) => l.id === initial)?.id ?? loads[0].id);
  const load = loads.find((l) => l.id === id)!;
  const [received, setReceived] = React.useState(String(load.remainingKg));
  const [out, setOut] = React.useState(''); const [res, setRes] = React.useState('');
  const [factorKey, setFactorKey] = React.useState(FACTOR_FOR[load.stream] ?? '');
  React.useEffect(() => { setReceived(String(load.remainingKg)); setFactorKey(FACTOR_FOR[load.stream] ?? ''); }, [load.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = Number(received), o = Number(out), s = Number(res);
  const issue = out !== '' && res !== '' ? validateBatch({ receivedKg: r, outputKg: o, residueKg: s }) : null;
  const factor = factors.find((f) => f.key === factorKey);
  const preview = out !== '' && res !== '' && !issue && r > 0 ? computeBatch({ receivedKg: r, outputKg: o, residueKg: s, factor: factorKey ? { key: factorKey, avoidedKgCo2ePerKg: 0 } : null }) : null;
  const loss = r > 0 && out !== '' && res !== '' ? Math.max(0, r - o - s) : null;

  return (
    <ActionForm inlineError action={recordBatchAction} className="gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]">
      <Panel className="grid gap-4 sm:grid-cols-2">
        <FormField name="manifestId" label="Load" className="sm:col-span-2">
          <Select value={id} onChange={(e) => setId(e.target.value)}>{loads.map((l) => <option key={l.id} value={l.id}>{l.code} · {STREAM_LABEL[l.stream as keyof typeof STREAM_LABEL]} · {kgText(l.remainingKg)} left · {l.facility}</option>)}</Select>
        </FormField>
        <FormField name="material" label="Material"><Input key={load.id} defaultValue={load.stream === 'organic' ? 'Food and garden waste' : load.stream === 'recyclable' ? 'Mixed recyclables' : ''} /></FormField>
        <FormField name="method" label="Method"><Input key={load.id + 'm'} defaultValue={METHOD[load.stream]} /></FormField>
        <FormField name="receivedKg" label="Weight taken into this batch (kg)"><Input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} className="num" /></FormField>
        <FormField name="factorKey" label="Emissions factor" hint="Set under Settings. Applied to recovered weight."><Select value={factorKey} onChange={(e) => setFactorKey(e.target.value)}><option value="">None</option>{factors.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select></FormField>
        <FormField name="outputKg" label="Recovered output (kg)"><Input inputMode="decimal" value={out} onChange={(e) => setOut(e.target.value)} className="num" /></FormField>
        <FormField name="outputProduct" label="Output product"><Input key={load.id + 'p'} defaultValue={PRODUCT[load.stream]} /></FormField>
        <FormField name="residueKg" label="Residue sent to disposal (kg)"><Input inputMode="decimal" value={res} onChange={(e) => setRes(e.target.value)} className="num" /></FormField>
        <FormField name="residueReason" label="Why residue"><Input placeholder="Contamination, unsorted plastics" /></FormField>
        <FormField name="energyKwh" label="Energy used (kWh)" hint="Optional."><Input inputMode="decimal" className="num" /></FormField>
        {issue && <p role="alert" className="text-sm text-danger sm:col-span-2">{issue.message}</p>}
      </Panel>
      <div className="grid content-start gap-4 lg:sticky lg:top-20">
        <Panel className="grid gap-3">
          <div><p className="text-sm text-muted">Diverted from disposal</p><p className="num display text-4xl font-bold">{preview ? fmtDec(preview.diversionRate * 100, 0) : '–'}<span className="ml-1 text-lg text-muted">%</span></p></div>
          <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
            <div><dt className="text-muted">Grade</dt><dd className="display text-2xl font-bold">{preview?.ecoGrade ?? '–'}</dd></div>
            <div><dt className="text-muted">Lost in process</dt><dd className="num text-xl font-semibold">{loss != null ? kgText(loss) : '–'}</dd></div>
          </dl>
          <p className="text-xs text-muted">Moisture and process losses are normal for organics. The final emissions figure uses the factor you chose{factor ? ` (${factor.label})` : ''} and is fixed when you save.</p>
          <SubmitButton variant="action" size="lg" pendingLabel="Saving" disabled={!!issue}>Save batch</SubmitButton>
        </Panel>
      </div>
    </ActionForm>
  );
}
