import Link from 'next/link';
import { Droplets } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { environmentOverview, SITE_KINDS, targetsWithProgress } from '@/server/env/data';
import { emsOverview } from '@/server/env/ems';
import { attentionItems } from '@/server/env/alerts';
import { PageHeader, Ledger, Section, Panel, EmptyState, type LedgerItem } from '@/components/page';
import { AttentionList, type Attention } from '@/components/attention';
import { MonthlyBars } from '@/components/env-charts';
import { COLORS } from '@/lib/chart-colors';
import { FormDialog } from '@/components/quick-form';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { createSiteAction } from '@/app/actions/environment';
import { co2Text } from '@/domain/footprint';
import { fmtDate, fmtDec, fmtInt, fmtPct } from '@/lib/utils';

export const metadata = { title: 'Environment' };

const siteFields = [
  { name: 'name', label: 'Site name', placeholder: 'Main factory, Head office' },
  { name: 'kind', label: 'Kind of site', type: 'select' as const, required: true, value: 'office', options: Object.entries(SITE_KINDS).map(([value, label]) => ({ value, label })) },
  { name: 'address', label: 'Address or area', span: 2 as const },
  { name: 'headcount', label: 'People on site', type: 'number' as const, hint: 'Used for figures per person.' },
  { name: 'floorAreaM2', label: 'Floor area (m²)', type: 'number' as const, hint: 'Optional.' },
];

export default async function EnvironmentPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const { site } = await searchParams;
  const siteId = site && /^[0-9a-f-]{36}$/.test(site) ? site : null;
  const ov = await environmentOverview(u, a.orgId, siteId);
  const write = can(u.role, 'env:write');
  const [targets, ems, due] = await Promise.all([targetsWithProgress(u, a.orgId), emsOverview(u, a.orgId), attentionItems(a.orgId)]);
  const k = ov.kpis;
  const fp = co2Text(ov.footprint.totalKg);
  const chg = (key: Parameters<typeof ov.change>[0]) => { const c = ov.change(key); return c == null ? undefined : `${c > 0 ? '+' : ''}${fmtPct(c)} on the month before`; };

  if (!ov.sites.length) return (
    <>
      <PageHeader title="Environment" description={`${a.name}. Track electricity, fuel, water and waste, set targets and report on them.`} />
      <EmptyState icon={Droplets} title="Start with a site" description="A site is a place you measure: a factory, an office, a farm. Add one, then add its meters and the amounts from your latest bills."
        action={write ? <FormDialog trigger="Add a site" title="Add a site" action={createSiteAction} submit="Add site" fields={siteFields} /> : undefined} />
    </>
  );

  const attention: Attention[] = [];
  for (const g of targets.filter((x) => x.progress.status === 'behind')) attention.push({ title: `Target behind: ${g.title}`, detail: `Now ${fmtDec(g.progress.current, 1)} ${g.unit}; the path to the goal says ${fmtDec(g.progress.expectedNow, 1)} by today.`, href: '/environment/targets', tone: 'warn' });
  for (const g of targets.filter((x) => x.overdue)) attention.push({ title: `Target date passed: ${g.title}`, detail: `Due ${fmtDate(g.dueOn)} and not yet met.`, href: '/environment/targets', tone: 'danger' });
  for (const m of ov.stale.slice(0, 4)) attention.push({ title: `No recent entry for ${m.name}`, detail: m.last ? `Last entry covers up to ${m.last}.` : 'Nothing entered yet.', href: '/environment/data', tone: 'warn' });
  // Permits and requirements, overdue actions and findings, due documents and drills, quiet meters and unconfirmed handovers come from one list, the same one the daily reminders use.
  for (const d of due) attention.push({ title: d.title, detail: d.detail, href: d.href, tone: d.tone });
  for (const f of ov.flagged.slice(0, 4)) attention.push({ title: `${f.flag === 'high' ? 'Unusually high' : 'Unusually low'} reading: ${f.site}`, detail: `${fmtDec(f.quantity, 1)} for ${f.from} to ${f.to}. Check it on Meters and readings.`, href: '/environment/data', tone: 'warn' });
  if (ems.overdue === 0 && ems.open.length) attention.push({ title: `${ems.open.length} audit ${ems.open.length === 1 ? 'finding is' : 'findings are'} open`, href: '/ems', tone: 'warn' });

  const items: LedgerItem[] = [
    { label: 'Grid electricity, last 12 months', value: fmtInt(ov.last12.electricity_grid ?? 0), unit: 'kWh', note: chg('electricity_grid') },
    { label: 'Water taken in', value: fmtInt(k.waterWithdrawn), unit: 'm³', note: k.waterReuseRate != null ? `${fmtDec(k.waterReuseRate, 0)}% reused` : undefined },
    { label: 'Diesel and petrol', value: fmtInt((ov.last12.fuel_diesel ?? 0) + (ov.last12.fuel_petrol ?? 0)), unit: 'L' },
    { label: 'Waste kept out of disposal', value: k.diversion == null ? '–' : fmtDec(k.diversion, 0), unit: k.diversion == null ? undefined : '%', tone: k.diversion != null && k.diversion >= 50 ? 'ok' : undefined },
    { label: 'Footprint, scopes 1 to 3', value: fmtDec(fp.value, fp.unit === 't' ? 1 : 0), unit: `${fp.unit} CO2e`, href: '/footprint' },
  ];
  const months = ov.months.map((m, i) => ({ label: m.label, ...m.sum, co2: ov.monthlyCo2[i] / 1000, fuel: (m.sum.fuel_diesel ?? 0) + (m.sum.fuel_petrol ?? 0), water: (m.sum.water_municipal ?? 0) + (m.sum.water_borehole ?? 0) }));

  return (
    <>
      <PageHeader title="Environment" description={`${a.name}. The last 12 months${siteId ? `, ${ov.sites.find((s) => s.id === siteId)?.name ?? 'one site'} only` : ', all sites'}.`}
        actions={write && <><FormDialog trigger="Add a site" title="Add a site" action={createSiteAction} submit="Add site" fields={siteFields} /><Button asChild variant="primary"><Link href="/environment/data">Enter readings</Link></Button></>} />
      {ov.sites.length > 1 && (
        <nav aria-label="Choose a site" className="mb-4 flex flex-wrap gap-2 text-sm">
          <Link href="/environment" aria-current={!siteId ? 'page' : undefined} className={`rounded-full border px-3 py-1 ${!siteId ? 'border-primary bg-primary-soft font-medium' : 'border-line hover:bg-sunken'}`}>All sites</Link>
          {ov.sites.map((s) => <Link key={s.id} href={`/environment?site=${s.id}`} aria-current={siteId === s.id ? 'page' : undefined} className={`rounded-full border px-3 py-1 ${siteId === s.id ? 'border-primary bg-primary-soft font-medium' : 'border-line hover:bg-sunken'}`}>{s.name}</Link>)}
        </nav>
      )}
      {!ov.hasData ? <Panel className="mb-6 text-sm"><p className="font-medium">No readings yet.</p><p className="mt-1 text-muted">Add a meter on <Link className="underline" href="/environment/data">Meters and readings</Link> and enter the amounts from your last few bills. Charts and the footprint appear as soon as there is something to show.</p></Panel> : <Ledger items={items} />}
      <Section title="Needs attention"><AttentionList items={attention} empty="No gaps, missed targets or open findings." /></Section>
      {ov.hasData && <>
        <Section title="Electricity" description="Grid electricity and solar used on site, kWh per month."><Panel><MonthlyBars name="Electricity" unit="kWh" data={months} series={[{ key: 'electricity_grid', label: 'Grid', color: COLORS.c }, { key: 'electricity_solar', label: 'Solar', color: COLORS.b }]} /></Panel></Section>
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Water" description="Mains and borehole water taken in, m³ per month."><Panel><MonthlyBars name="Water" unit="m³" height={220} data={months} series={[{ key: 'water_municipal', label: 'Mains', color: COLORS.a }, { key: 'water_borehole', label: 'Borehole or river', color: COLORS.primary }]} /></Panel></Section>
          <Section title="Waste" description="What went to disposal and what was kept out of it, kg per month."><Panel><MonthlyBars name="Waste" unit="kg" height={220} data={months} series={[{ key: 'waste_recycled', label: 'Recycled', color: COLORS.a }, { key: 'waste_organic', label: 'Composted', color: COLORS.b }, { key: 'waste_general', label: 'To disposal', color: COLORS.c }, { key: 'waste_hazardous', label: 'Hazardous', color: COLORS.d }]} /></Panel></Section>
        </div>
        <Section title="Footprint" description="Tonnes of CO2e per month, from your activity data and emission factors." actions={<Button asChild variant="secondary" size="sm"><Link href="/footprint">Open footprint</Link></Button>}><Panel><MonthlyBars name="Footprint" unit="t CO2e" height={200} data={months} series={[{ key: 'co2', label: 'CO2e', color: COLORS.primary }]} /></Panel></Section>
      </>}
      <Section title="Targets" actions={<Button asChild variant="secondary" size="sm"><Link href="/environment/targets">All targets</Link></Button>}>
        {targets.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{targets.slice(0, 5).map((g) => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span><span className="font-medium">{g.title}</span> <span className="text-muted">· {g.good === 'down' ? 'cut' : 'raise'} by {g.changePct}% by {fmtDate(g.dueOn)}</span></span><StatusBadge status={g.progress.status} /></li>))}</ul>
          : <Panel className="text-sm text-muted">No targets yet. A target says, for example, “use 10% less electricity than last year by 31 December”.</Panel>}
      </Section>
    </>
  );
}
