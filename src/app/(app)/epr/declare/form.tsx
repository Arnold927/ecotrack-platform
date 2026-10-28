'use client';
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Input, Select } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Panel, EmptyState } from '@/components/page';
import { calcDeclaration, creditCovers, describePolicy, type Policy, type Rate } from '@/domain/epr';
import { fmtDec, fmtKes } from '@/lib/utils';
import { submitDeclarationAction } from '@/app/actions/epr';

type Credit = { id: string; serial: string; tonnes: number; stream: string; material: string };
export function DeclareForm({ policy, periods, rates, initial, credits }: { policy: Policy; periods: string[]; rates: Rate[]; initial: { material: string; tonnes: number }[]; credits: Credit[] }) {
  const [period, setPeriod] = React.useState(periods[0] ?? '');
  const [lines, setLines] = React.useState(initial.length ? initial.map((l) => ({ ...l, tonnes: String(l.tonnes) })) : [{ material: rates[0]?.material ?? '', tonnes: '' }]);
  const [picked, setPicked] = React.useState<string[]>([]);
  if (!periods.length) return <EmptyState title="You are up to date" description="Both the current and previous quarter have been declared." />;

  const parsed = lines.map((l) => ({ material: l.material, tonnes: Number(l.tonnes) || 0 }));
  const usable = !policy.creditsOffset ? [] : credits.filter((c) => parsed.some((l) => l.tonnes > 0 && creditCovers(c.stream, l.material)));
  const chosen = policy.creditsOffset ? credits.filter((c) => picked.includes(c.id)) : [];
  let calc: ReturnType<typeof calcDeclaration> | null = null; let err = '';
  try { calc = calcDeclaration(parsed.filter((l) => l.tonnes > 0), rates, chosen.map((c) => ({ tonnes: c.tonnes, stream: c.stream })), policy); } catch (e) { err = (e as Error).message; }
  const without = (() => { try { return calcDeclaration(parsed.filter((l) => l.tonnes > 0), rates, [], policy); } catch { return null; } })();
  const payload = JSON.stringify({ period, lines: parsed.filter((l) => l.tonnes > 0), creditIds: policy.creditsOffset ? picked : [] });

  return (
    <ActionForm inlineError action={submitDeclarationAction} className="gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem]">
      <input type="hidden" name="payload" value={payload} />
      <div className="grid gap-6">
        <Panel className="grid gap-4">
          <FormField name="period" label="Period"><Select value={period} onChange={(e) => setPeriod(e.target.value)}>{periods.map((p) => <option key={p}>{p}</option>)}</Select></FormField>
          <div>
            <p className="mb-2 text-sm font-medium">Packaging placed on the market, in tonnes</p>
            <ul className="grid gap-2">
              {lines.map((l, i) => (
                <li key={i} className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-center gap-2">
                  <Select aria-label="Material" value={l.material} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, material: e.target.value } : x)))}>{rates.map((r) => <option key={r.material}>{r.material}</option>)}</Select>
                  <Input aria-label="Tonnes" inputMode="decimal" className="num" value={l.tonnes} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, tonnes: e.target.value } : x)))} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 /></Button>
                </li>))}
            </ul>
            <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setLines([...lines, { material: rates[0]?.material ?? '', tonnes: '' }])}><Plus /> Add material</Button>
            <p className="mt-1 text-sm text-muted">Pre-filled from your products as a quarter of the yearly volume. Change it to what you actually placed.</p>
          </div>
        </Panel>
        {policy.creditsOffset && <Panel>
          <h2 className="mb-1 text-xl">{policy.basis === 'placed' ? 'Count verified credits against your fee' : 'Count verified credits toward your target'}</h2>
          <p className="mb-3 text-sm text-muted">Each credit is one batch of recovered material, independently verified. A credit is used up once you redeem it.</p>
          {usable.length ? <ul className="grid gap-2">{usable.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 rounded border border-line px-3 py-2.5 text-sm hover:bg-sunken has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="checkbox" className="size-4 accent-[hsl(var(--primary))]" checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />
              <span className="font-medium">{c.serial}</span><span className="text-muted">{c.material}</span><span className="num ml-auto font-semibold">{fmtDec(c.tonnes, 2)} t</span>
            </label>))}</ul> : <p className="text-sm text-muted">You hold no credits that match this declaration. Buy them in the credits market.</p>}
        </Panel>}
      </div>
      <div className="grid content-start gap-4 lg:sticky lg:top-20">
        <Panel className="grid gap-3">
          <div><p className="text-sm text-muted">Fee for {period}</p><p className="num display text-4xl font-bold">{calc ? fmtKes(calc.feeKes) : '–'}</p>
            {calc && without && without.feeKes !== calc.feeKes && <p className="text-sm text-ok">Saves {fmtKes(without.feeKes - calc.feeKes)} against paying with no credits.</p>}</div>
          {calc?.exempt && <p className="rounded border border-ok/40 bg-ok-soft px-3 py-2 text-sm text-ok">You are under {policy.exemptBelowTonnes} t this quarter, so no fee is due.</p>}
          {calc?.minimumApplied && <p className="rounded border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">The minimum fee of {fmtKes(policy.minimumFeeKes)} applies.</p>}
          {err && <p role="alert" className="text-sm text-danger">{err}</p>}
          {calc && (
            <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm">
              <div><dt className="text-muted">Placed</dt><dd className="num font-semibold">{fmtDec(calc.placedTonnes, 2)} t</dd></div><div><dt className="text-muted">{policy.basis === 'placed' ? 'Chargeable' : 'Target'}</dt><dd className="num font-semibold">{fmtDec(calc.obligationTonnes, 2)} t</dd></div>
              <div><dt className="text-muted">Covered</dt><dd className="num font-semibold">{fmtDec(calc.coveredTonnes, 2)} t</dd></div><div><dt className="text-muted">{policy.basis === 'placed' ? 'Not covered' : 'Shortfall'}</dt><dd className="num font-semibold">{fmtDec(calc.shortfallTonnes, 2)} t</dd></div>
            </dl>)}
          {calc && calc.creditTonnesUnused > 0.0005 && <p className="rounded border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">{fmtDec(calc.creditTonnesUnused, 2)} t of the credits you picked is more than the target needs. Unused credit is spent, so deselect one to keep it.</p>}
          <details className="text-sm text-muted"><summary className="cursor-pointer hover:text-ink">How this fee is worked out</summary><ul className="mt-2 grid gap-1">{describePolicy(policy).map((line) => <li key={line}>{line}</li>)}</ul></details>
          <SubmitButton variant="action" size="lg" pendingLabel="Submitting" disabled={!calc || calc.placedTonnes <= 0}>Submit to NEMA</SubmitButton>
        </Panel>
      </div>
    </ActionForm>
  );
}
