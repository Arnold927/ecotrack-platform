import { Mountain, AlertTriangle } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { landfillOverview, READING_PRESETS } from '@/server/regulator/landfill';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/misc';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/quick-form';
import { TrendArea } from '@/components/charts';
import { addLogAction, recordReadingAction } from '@/app/actions/regulator';
import { fmtDate, fmtDateTime, fmtDec, fmtInt } from '@/lib/utils';

export const metadata = { title: 'Landfill' };
const KIND = { leachate: 'Leachate', groundwater: 'Groundwater', gas: 'Landfill gas', air: 'Air quality' } as const;

export default async function LandfillPage() {
  const u = await requireCan('landfill:read');
  const sites = await landfillOverview(u);
  const write = can(u.role, 'landfill:write');
  if (!sites.length) return (<><PageHeader title="Landfill" /><EmptyState icon={Mountain} title="No disposal sites" description="Disposal sites appear here once a municipality registers one under Facilities." /></>);
  const breaches = sites.flatMap((s) => s.latest.filter((l) => l.breach));
  return (
    <>
      <PageHeader title="Landfill" description="Remaining airspace worked out from what is actually delivered, plus the environmental readings the site must keep." />
      <Ledger items={[
        { label: 'Disposal sites', value: fmtInt(sites.length) },
        { label: 'Remaining capacity', value: fmtInt(sites.reduce((a, s) => a + s.remaining, 0) / 1000), unit: 'kt' },
        { label: 'Daily intake, last 30 days', value: fmtDec(sites.reduce((a, s) => a + s.tonnesPerDay, 0), 1), unit: 't/day' },
        { label: 'Readings over the limit', value: fmtInt(breaches.length), tone: breaches.length ? 'danger' : 'ok' },
      ]} />
      {sites.map((s) => (
        <Section key={s.f.id} title={s.f.name} description={`${s.org}${s.f.address ? ` · ${s.f.address}` : ''}`}
          actions={write && <><FormDialog trigger="Add reading" title={`Reading at ${s.f.name}`} description="Limits shown are examples. Use the limits in your licence conditions." action={recordReadingAction} hidden={{ facilityId: s.f.id }} submit="Save reading" fields={[
            { name: 'kind', label: 'Type', type: 'select', required: true, value: 'leachate', options: Object.entries(KIND).map(([v, label]) => ({ value: v, label })) },
            { name: 'parameter', label: 'Parameter', placeholder: Object.values(READING_PRESETS).flat()[0].parameter, hint: 'Examples: COD, Methane, Nitrate, PM10.' },
            { name: 'value', label: 'Value', type: 'number' }, { name: 'unit', label: 'Unit', placeholder: 'mg/L' },
            { name: 'limitValue', label: 'Limit', type: 'number', hint: 'From your licence conditions.' },
          ]} />
          <FormDialog trigger="Log entry" title="Site log" action={addLogAction} hidden={{ facilityId: s.f.id }} submit="Add entry" fields={[
            { name: 'kind', label: 'Kind', type: 'select', required: true, value: 'incident', options: [{ value: 'incident', label: 'Incident' }, { value: 'cover', label: 'Daily cover' }, { value: 'compaction', label: 'Compaction' }, { value: 'waste_pickers', label: 'Waste pickers on site' }, { value: 'maintenance', label: 'Maintenance' }] },
            { name: 'note', label: 'Note', type: 'textarea' },
          ]} /></>}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <Panel className="grid content-start gap-3">
              <div><p className="text-sm text-muted">Capacity used</p><p className="num display text-4xl font-bold">{fmtDec(s.usedPct * 100, 0)}<span className="ml-1 text-lg text-muted">%</span></p></div>
              <Progress label="Cell capacity used" value={s.usedPct * 100} tone={s.usedPct > 0.9 ? 'danger' : s.usedPct > 0.75 ? 'warn' : 'primary'} />
              <dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-muted">Remaining</dt><dd className="num font-semibold">{fmtInt(s.remaining)} t</dd></div><div><dt className="text-muted">Intake</dt><dd className="num font-semibold">{fmtDec(s.tonnesPerDay, 1)} t/day</dd></div></dl>
              <p className="rounded border border-line bg-sunken px-3 py-2 text-sm">{s.daysLeft != null ? <>At the current tracked intake, about <b>{fmtInt(Math.round(s.daysLeft / 365 * 10) / 10)} years</b> remain.</> : 'No tracked deliveries in the last 30 days.'} <span className="text-muted">Intake counts only loads recorded on manifests, so informal dumping is not included.</span></p>
            </Panel>
            <div className="grid gap-4">
              <Panel padded={false}>
                {s.latest.length ? <ul className="divide-y divide-line">{s.latest.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                    <span><span className="font-medium">{l.parameter}</span> <span className="text-muted">· {KIND[l.kind as keyof typeof KIND] ?? l.kind} · {fmtDate(l.readAt)}</span></span>
                    <span className="flex items-center gap-2"><span className="num font-semibold">{l.value} {l.unit}</span>{l.limitValue != null && <span className="text-muted">limit {l.limitValue}</span>}{l.breach ? <Badge tone="danger"><AlertTriangle className="size-3" /> Over limit</Badge> : l.limitValue != null ? <Badge tone="ok">Within limit</Badge> : null}</span>
                  </li>))}</ul> : <p className="p-4 text-sm text-muted">No readings recorded.</p>}
              </Panel>
              {(() => {
                const top = s.latest[0]; if (!top) return null;
                const series = s.history.filter((h) => h.parameter === top.parameter && h.kind === top.kind).slice(0, 24).reverse().map((h) => ({ label: fmtDate(h.readAt), value: h.value }));
                return series.length > 2 ? <Panel><p className="mb-2 text-sm text-muted">{top.parameter} over time ({top.unit})</p><TrendArea data={series} name={top.parameter} unit={top.unit} height={160} /></Panel> : null;
              })()}
            </div>
          </div>
          {s.logs.length > 0 && <div className="mt-4"><DataTable dateKey="at" dateLabel="When" dense pageSize={5} searchPlaceholder="Search site log" columns={[{ key: 'at', header: 'When', format: 'datetime' }, { key: 'kind', header: 'Kind', format: 'status' }, { key: 'note', header: 'Note' }, { key: 'by', header: 'By', hideBelow: 'md' }]} rows={s.logs.map((l) => ({ id: l.l.id, at: l.l.loggedAt, kind: l.l.kind, note: l.l.note, by: l.by }))} /></div>}
        </Section>
      ))}
      <p className="sr-only">{fmtDateTime(new Date())}</p>
    </>
  );
}
