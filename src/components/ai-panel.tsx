'use client';
import * as React from 'react';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { QuickForm, type QField } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import type { ActionState } from '@/server/action';
import type { IssueAdvice, CarbonAdvice, OutlookAdvice } from '@/server/ai/features';

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;
type Data = ({ kind: 'issue' } & IssueAdvice) | ({ kind: 'carbon' } & CarbonAdvice) | ({ kind: 'outlook' } & OutlookAdvice);

const kg = (n: number) => `${Math.round(n).toLocaleString('en-KE')} kg`;
const URGENCY_TONE: Record<string, 'danger' | 'warn' | 'neutral'> = { urgent: 'danger', high: 'warn', normal: 'neutral', low: 'neutral' };

function Issue({ d }: { d: IssueAdvice }) {
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{d.responsibleTeam}</span><Badge tone={URGENCY_TONE[d.urgency] ?? 'neutral'}>{d.urgency[0].toUpperCase() + d.urgency.slice(1)}</Badge></div>
      <p>{d.urgencyStatement}</p>
      <ol className="grid list-decimal gap-1.5 pl-5">{d.suggestedActions.map((a, i) => <li key={i}>{a}</li>)}</ol>
    </div>
  );
}

function Carbon({ d }: { d: CarbonAdvice }) {
  return (
    <div className="grid gap-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-line p-3"><p className="text-muted">From the factor table</p><p className="num text-xl font-semibold">{kg(d.tableKgCo2e)} CO₂e</p><p className="text-muted">{d.factorPerKg} kg per kg of {d.material.toLowerCase()}. This is the figure to use.</p></div>
        <div className="rounded-md border border-line p-3"><p className="text-muted">The AI engine’s planning estimate</p><p className="num text-xl font-semibold">{kg(d.estimateKgCo2e)} CO₂e</p><p className="text-muted">Likely between {kg(d.lowKgCo2e)} and {kg(d.highKgCo2e)}.</p></div>
      </div>
      {d.differsFromTable && <p role="status" className="rounded-md border border-warn/40 bg-warn/10 px-3 py-2">The AI engine’s estimate is far from the factor table. Use the table figure, and check the assumptions below before relying on either.</p>}
      <div className="flex flex-wrap gap-2"><Badge tone="neutral">Climate benefit {d.climateRating}</Badge><Badge tone={d.creditReadiness === 'high' ? 'ok' : d.creditReadiness === 'medium' ? 'warn' : 'neutral'}>Credit readiness {d.creditReadiness}</Badge></div>
      <p>{d.explanation}</p>
      {d.assumptions.length > 0 && <div><h4 className="mb-1 font-semibold">Assumptions</h4><ul className="grid list-disc gap-1 pl-5">{d.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
      {d.evidenceNeeded.length > 0 && <div><h4 className="mb-1 font-semibold">Evidence a buyer would ask for</h4><ul className="grid list-disc gap-1 pl-5">{d.evidenceNeeded.map((a, i) => <li key={i}>{a}</li>)}</ul></div>}
    </div>
  );
}

function Outlook({ d }: { d: OutlookAdvice }) {
  return (
    <div className="grid gap-3 text-sm">
      <div className="overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-line-strong text-left text-muted"><th className="py-1.5 pr-3 font-semibold">Week of</th><th className="py-1.5 pr-3 text-right font-semibold">Straight-line trend</th><th className="py-1.5 text-right font-semibold">The AI engine</th></tr></thead>
        <tbody>{d.weeks.map((w, i) => <tr key={w.label} className="border-b border-line"><td className="py-1.5 pr-3">{w.label}</td><td className="num py-1.5 pr-3 text-right">{kg(d.baseline[i].value)}</td><td className="num py-1.5 text-right">{kg(w.value)} <span className="text-muted">({kg(w.low)} to {kg(w.high)})</span></td></tr>)}</tbody></table></div>
      <p>{d.explanation}</p>
      {d.drivers.length > 0 && <ul className="grid list-disc gap-1 pl-5">{d.drivers.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </div>
  );
}

/**
 * A button (and, for the carbon page, a few fields) that asks the AI engine and shows the answer under it.
 * Answers are advice: they are not saved and never change a record.
 */
export function AiPanel({ action, fields = [], hidden, submit, connected, canConnect, intro }: { action: Action; fields?: QField[]; hidden?: Record<string, string>; submit: string; connected: boolean; canConnect: boolean; intro?: string }) {
  const [data, setData] = React.useState<Data | null>(null);
  if (!connected) {
    return (
      <div className="flex items-start gap-3 text-sm text-muted"><Sparkles className="mt-0.5 size-4 shrink-0" />
        <p>The AI engine is not connected, so this advice is off. {canConnect ? <>Connect it under <Link className="text-primary underline dark:text-ink" href="/admin/integrations">Integrations</Link>.</> : 'Ask an administrator to connect it.'}</p></div>
    );
  }
  return (
    <div className="grid gap-4">
      {intro && <p className="text-sm text-muted">{intro}</p>}
      <QuickForm action={action} fields={fields} hidden={hidden} cols={1} submit={submit} pending="Asking the AI engine" resetOnSuccess={false} variant="secondary" onDone={(s) => setData((s.data as Data) ?? null)} />
      {data && (
        <div className="grid gap-3 border-t border-line pt-4" aria-live="polite">
          {data.kind === 'issue' && <Issue d={data} />}
          {data.kind === 'carbon' && <Carbon d={data} />}
          {data.kind === 'outlook' && <Outlook d={data} />}
          <p className="text-xs text-muted">Advice from the AI engine. It can be wrong, so check it before acting. It is not saved and changes no records.</p>
        </div>)}
    </div>
  );
}
