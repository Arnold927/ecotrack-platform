import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { listSites } from '@/server/env/data';
import { defaultPeriod, footprintReport } from '@/server/env/footprint';
import { DEFAULT_FACTORS, SCOPE_LABEL, co2Text, type Scope } from '@/domain/footprint';
import { METRICS, type MetricKey } from '@/domain/environment';
import { PageHeader, Ledger, Section, Panel, type LedgerItem } from '@/components/page';
import { MonthlyBars } from '@/components/env-charts';
import { COLORS } from '@/lib/chart-colors';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Input, Select } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { resetFactorAction, setFactorAction } from '@/app/actions/environment';
import { fmtDate, fmtDec, fmtPct } from '@/lib/utils';

export const metadata = { title: 'Carbon footprint' };
const scopeOf = (k: MetricKey): Scope | null => { const m = METRICS[k] as { scope?: Scope }; return m.scope ?? null; };
const DEFAULT_HAS = (m: string) => DEFAULT_FACTORS.some((f) => f.metric === m);
const iso = /^\d{4}-\d{2}-\d{2}$/;
const t1 = (kg: number) => { const c = co2Text(kg); return `${fmtDec(c.value, c.unit === 't' ? 1 : 0)} ${c.unit}`; };

export default async function FootprintPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; site?: string }> }) {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const q = await searchParams;
  const def = defaultPeriod();
  const from = q.from && iso.test(q.from) ? q.from : def.from, to = q.to && iso.test(q.to) ? q.to : def.to;
  const siteId = q.site && /^[0-9a-f-]{36}$/.test(q.site) ? q.site : null;
  const write = can(u.role, 'env:write');
  const sites = await listSites(u, a.orgId);
  let r: Awaited<ReturnType<typeof footprintReport>> | null = null, problem: string | null = null;
  try { r = await footprintReport(u, a.orgId, from, to, siteId); } catch (e) { problem = e instanceof Error ? e.message : 'Could not work out the footprint.'; }

  const form = (
    <form method="get" className="mb-6 flex flex-wrap items-end gap-3 text-sm">
      <label className="grid gap-1"><span className="text-muted">From</span><Input type="date" name="from" defaultValue={from} className="w-40" /></label>
      <label className="grid gap-1"><span className="text-muted">To</span><Input type="date" name="to" defaultValue={to} className="w-40" /></label>
      {sites.length > 1 && <label className="grid gap-1"><span className="text-muted">Site</span><Select name="site" defaultValue={siteId ?? ''} className="w-48"><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>}
      <Button type="submit" variant="secondary">Show</Button>
    </form>
  );
  if (!r) return (<><PageHeader title="Carbon footprint" description={a.name} />{form}<div role="alert"><Panel className="text-sm text-danger">{problem}</Panel></div></>);

  const tot = r.footprint.totalKg, prev = r.previous.footprint.totalKg;
  // A comparison is only fair when the earlier period was recorded for most of its days.
  const change = prev > 0 && r.previous.coverage >= 0.8 ? ((tot - prev) / prev) * 100 : null;
  const items: LedgerItem[] = [
    { label: 'Total footprint', value: fmtDec(co2Text(tot).value, co2Text(tot).unit === 't' ? 1 : 0), unit: `${co2Text(tot).unit} CO2e`, note: change == null ? `Not enough records in the ${r.days} days before to compare` : `${change > 0 ? '+' : ''}${fmtPct(change)} on the ${r.days} days before` },
    ...([1, 2, 3] as Scope[]).map((s) => ({ label: SCOPE_LABEL[s], value: fmtDec(co2Text(r!.footprint.byScope[s]).value, co2Text(r!.footprint.byScope[s]).unit === 't' ? 1 : 0), unit: `${co2Text(r!.footprint.byScope[s]).unit} CO2e` })),
    ...(r.perPerson != null ? [{ label: 'Per person on site', value: fmtDec(r.perPerson / 1000, 2), unit: 't CO2e' }] : []),
  ];
  const months = r.months.map((m) => ({ label: m.label, s1: m[1] / 1000, s2: m[2] / 1000, s3: m[3] / 1000 }));
  // Every activity that has a scope gets a row, including ones with no starting value (a refrigerant), so nothing that counts toward the footprint can be left out of view.
  const scoped = (Object.keys(METRICS) as MetricKey[]).filter((k) => scopeOf(k) != null).sort((x, y) => scopeOf(x)! - scopeOf(y)!);
  const factorFor = (m: string) => r!.factors.find((f) => f.metric === m);
  const factorFields = (m: string) => [{ name: 'metric', label: '', type: 'hidden' as const, value: m }, { name: 'kgCo2ePerUnit', label: `kg CO2e per ${METRICS[m as keyof typeof METRICS]?.unit}`, type: 'number' as const, value: factorFor(m)?.kgCo2ePerUnit }, { name: 'source', label: 'Where this factor comes from', span: 2 as const, hint: 'Name the published table and year, so an auditor can check it.' }];

  return (
    <>
      <PageHeader title="Carbon footprint" description={`${a.name}, ${fmtDate(from)} to ${fmtDate(to)}${siteId ? `, ${sites.find((s) => s.id === siteId)?.name ?? 'one site'}` : ', all sites'}. Activity records multiplied by emission factors, grouped by scope.`} />
      {form}
      {!r.hasData ? <Panel className="text-sm text-muted">No readings fall in this period. Enter bills and fuel on <a className="underline" href="/environment/data">Meters and readings</a>.</Panel> : <>
        <Ledger items={items} />
        {r.footprint.missingFactor.length > 0 && <div role="alert" className="mt-4"><Panel className="text-sm text-warn">There are records with no emission factor ({r.footprint.missingFactor.map((m) => METRICS[m].label).join(', ')}), so the total is lower than it should be. Set them under Emission factors below.</Panel></div>}
        <Panel className="mt-4 text-sm"><p className="font-medium">What this footprint covers</p>
          <p className="mt-1 text-muted">Scope 1: fuel and refrigerant gas. Scope 2: purchased electricity. Scope 3: mains water, wastewater, waste to disposal, business travel, commuting and freight carried by others. <span className="text-ink">Not covered:</span> purchased goods and services, capital goods, fuel and energy upstream, use and end of life of what you sell, leased assets, franchises and investments. This is a partial Scope 3. Do not describe it as a complete inventory.</p></Panel>
        <Section title="By month" description="Tonnes of CO2e, stacked by scope."><Panel><MonthlyBars name="Footprint" unit="t CO2e" data={months} series={[{ key: 's1', label: 'Scope 1', color: COLORS.c }, { key: 's2', label: 'Scope 2', color: COLORS.d }, { key: 's3', label: 'Scope 3', color: COLORS.b }]} /></Panel></Section>
        <Section title="What makes it up" description="Each line is the quantity used times its factor.">
          <div tabIndex={0} role="region" aria-label="Footprint by activity" className="overflow-x-auto rounded-md border border-line bg-surface"><table className="w-full text-left text-sm">
            <thead className="bg-sunken text-muted"><tr><th className="px-4 py-2 font-medium">Activity</th><th className="px-4 py-2 font-medium">Scope</th><th className="px-4 py-2 text-right font-medium">Quantity</th><th className="px-4 py-2 text-right font-medium">Factor</th><th className="px-4 py-2 text-right font-medium">CO2e</th><th className="px-4 py-2 text-right font-medium">Share</th></tr></thead>
            <tbody className="divide-y divide-line">{r.footprint.lines.map((l) => (
              <tr key={l.metric}><td className="px-4 py-2">{l.label}</td><td className="px-4 py-2">{l.scope}</td><td className="num px-4 py-2 text-right">{fmtDec(l.quantity, 0)} {l.unit}</td><td className="num px-4 py-2 text-right">{l.kgCo2ePerUnit}</td><td className="num px-4 py-2 text-right">{t1(l.kgCo2e)}</td><td className="num px-4 py-2 text-right">{tot > 0 ? fmtDec((l.kgCo2e / tot) * 100, 0) : 0}%</td></tr>))}</tbody>
          </table></div>
        </Section>
        {r.avoidedKg > 0 && <Section title="Emissions avoided by recovery"><Panel className="text-sm"><p><span className="num text-base">{t1(r.avoidedKg)} CO2e</span> avoided by material recovered and verified through the platform in this period.</p><p className="mt-1 text-muted">Shown beside the footprint and never taken off it. Avoided emissions are a different kind of claim from emissions released.</p></Panel></Section>}
      </>}
      <Section title="Emission factors" description="Each activity uses the factor below. The starting values are indicative. Replace them with the figures your reporting standard or auditor accepts, and say where they come from.">
        <Panel className="mb-3 text-sm"><p className="font-medium">Confirm the factors before you issue a figure.</p><p className="mt-1 text-muted">The starting factor for grid electricity is a placeholder, not an official Kenya value. Factors you set here apply to every period, including past ones.</p></Panel>
        <div tabIndex={0} role="region" aria-label="Emission factors" className="overflow-x-auto rounded-md border border-line bg-surface"><table className="w-full text-left text-sm">
          <thead className="bg-sunken text-muted"><tr><th className="px-4 py-2 font-medium">Activity</th><th className="px-4 py-2 text-right font-medium">kg CO2e per unit</th><th className="px-4 py-2 font-medium">Source</th><th className="px-4 py-2" /></tr></thead>
          <tbody className="divide-y divide-line">{scoped.map((m) => { const f = factorFor(m); return (
            <tr key={m}><td className="px-4 py-2">{METRICS[m].label} <span className="text-muted">per {METRICS[m].unit}</span><span className="ml-2 text-xs text-muted">Scope {scopeOf(m)}</span></td>
              <td className="num px-4 py-2 text-right">{f ? f.kgCo2ePerUnit : <Badge tone="warn">Not set</Badge>}</td>
              <td className="px-4 py-2 text-muted">{f ? f.source : 'No starting value. It depends on the gas, so set one and name the gas.'} {f?.overridden && <Badge tone="primary">Your value</Badge>}</td>
              <td className="px-4 py-2"><div className="flex justify-end gap-2">{write && <FormDialog trigger={f ? 'Change' : 'Set factor'} size="sm" icon={false} title={`Factor for ${METRICS[m].label.toLowerCase()}`} action={setFactorAction} submit="Save factor" fields={factorFields(m)} />}{write && f?.overridden && <ActionButton action={resetFactorAction} values={{ metric: m }} variant="ghost" pending="Resetting">{DEFAULT_HAS(m) ? 'Reset' : 'Remove'}</ActionButton>}</div></td></tr>); })}</tbody>
        </table></div>
      </Section>
    </>
  );
}
