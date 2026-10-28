import { eq, inArray } from 'drizzle-orm';
import { requireCan } from '@/server/auth/session';
import { contractPerformance, controlRoom, zoneAnalysis } from '@/server/regulator/municipal';
import { landfillHeadroom, operatorLeague } from '@/server/queries/overview';
import { db, t } from '@/db';
import { PageHeader, Ledger, Section, Panel } from '@/components/page';
import { DataTable } from '@/components/data-table';
import { MapView } from '@/components/map';
import { FormDialog } from '@/components/quick-form';
import { createContractAction } from '@/app/actions/regulator';
import { REPORT_TYPES } from '@/domain/regulation';
import { fmtDec, fmtInt, fmtKes } from '@/lib/utils';

export const metadata = { title: 'City control room' };
const COLOR: Record<string, string> = { new: '#C2410C', acknowledged: '#B7791F', assigned: '#2F6FDE', in_progress: '#2F6FDE' };

export default async function MunicipalPage() {
  const u = await requireCan('municipal:manage');
  const [room, zones, contracts, league, headroom] = await Promise.all([controlRoom(u), zoneAnalysis(u), contractPerformance(u), operatorLeague(10), landfillHeadroom()]);
  const contractors = await db.select({ id: t.organizations.id, name: t.organizations.name }).from(t.organizations).where(inArray(t.organizations.type, ['operator', 'cbo'])).orderBy(t.organizations.name);
  const zoneRows = await db.select({ id: t.zones.id, name: t.zones.name }).from(t.zones);
  void eq;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHeader title="City control room" description="Where waste is, who is responsible for it, and where the service is falling short." />
      <Ledger items={[
        { label: 'Open reports', value: fmtInt(room.open.length) },
        { label: 'Past 48 hours', value: fmtInt(room.overdue.length), tone: room.overdue.length ? 'danger' : 'ok' },
        { label: 'Average time to resolve', value: room.avgResolveH != null ? fmtDec(room.avgResolveH, 0) : '–', unit: 'hours' },
        { label: 'Resident rating', value: room.rating != null ? fmtDec(room.rating, 1) : '–', unit: `/ 5 (${room.ratingCount})` },
      ]} />
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section><h2 className="mb-3 text-xl">Open problems</h2><MapView height={340} markers={room.open.filter((x) => x.r.lat != null && x.r.lon != null).map((x) => ({ lat: x.r.lat!, lon: x.r.lon!, label: REPORT_TYPES[x.r.type as keyof typeof REPORT_TYPES]?.label ?? x.r.type, sub: x.r.locationText, color: COLOR[x.r.status], href: `/citizen-reports/${x.r.id}` }))} /></section>
        <section><h2 className="mb-3 text-xl">By type</h2>
          <Panel>{room.byType.length ? <ul className="grid gap-2 text-sm">{room.byType.map(([k, n]) => <li key={k} className="flex justify-between"><span>{REPORT_TYPES[k as keyof typeof REPORT_TYPES]?.label ?? k}</span><span className="num font-semibold">{n}</span></li>)}</ul> : <p className="text-sm text-muted">No open reports.</p>}</Panel>
          {headroom && <Panel className="mt-4 text-sm"><p className="text-muted">Disposal capacity left</p><p className="num display text-3xl font-bold">{fmtDec((headroom.total ? (headroom.total - headroom.used) / headroom.total : 0) * 100, 0)}<span className="text-base text-muted"> %</span></p><p className="text-muted">{headroom.name}</p></Panel>}
        </section>
      </div>
      <Section title="Zones" description="Waste collected in the last 30 days against the population each zone serves.">
        <DataTable searchPlaceholder="Search zone" defaultSort={{ key: 'kg', dir: 'desc' }} empty="No zones configured."
          columns={[{ key: 'name', header: 'Zone' }, { key: 'population', header: 'Residents', format: 'int', align: 'right', hideBelow: 'md' }, { key: 'kg', header: 'Collected', format: 'kg', align: 'right' }, { key: 'perCapita', header: 'kg per resident', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'recovery', header: 'Recovered', format: 'pct', align: 'right' }, { key: 'reports', header: 'Open reports', format: 'int', align: 'right' }, { key: 'bins', header: 'Bins nearly full', format: 'int', align: 'right', hideBelow: 'lg' }]}
          rows={zones.map((z) => ({ id: z.id, name: z.name, population: z.population, kg: z.kg, perCapita: z.kgPerCapita, recovery: z.recoveryShare, reports: z.openReports, bins: z.fullBins }))} />
      </Section>
      <Section title="Contractors" description="Performance over the last 90 days against the targets in each contract."
        actions={<FormDialog trigger="Add contract" title="Record a service contract" action={createContractAction} submit="Save contract" fields={[
          { name: 'contractorOrgId', label: 'Contractor', type: 'select', required: true, span: 2, options: contractors.map((c) => ({ value: c.id, label: c.name })) },
          { name: 'zoneId', label: 'Zone', type: 'select', options: zoneRows.map((z) => ({ value: z.id, label: z.name })) },
          { name: 'annualFeeKes', label: 'Annual fee (KES)', type: 'number' }, { name: 'scope', label: 'Scope of work', type: 'textarea', rows: 2 },
          { name: 'startsOn', label: 'Starts', type: 'date', value: today }, { name: 'endsOn', label: 'Ends', type: 'date' },
          { name: 'targetResponseHours', label: 'Respond within (hours)', type: 'number', value: 24 }, { name: 'targetCoveragePct', label: 'Coverage target (%)', type: 'number', value: 95 },
        ]} />}>
        <DataTable searchPlaceholder="Search contractor" empty="No contracts recorded."
          columns={[{ key: 'org', header: 'Contractor', sub: 'scope' }, { key: 'zone', header: 'Zone', hideBelow: 'md' }, { key: 'target', header: 'Respond within', hideBelow: 'lg' }, { key: 'avg', header: 'Average response', format: 'dec', align: 'right', hideBelow: 'md' }, { key: 'within', header: 'On time', format: 'pct', align: 'right' }, { key: 'coverage', header: 'Coverage', format: 'pct', align: 'right' }, { key: 'fee', header: 'Annual fee', format: 'kes', align: 'right', hideBelow: 'lg' }, { key: 'status', header: 'Standing', format: 'status' }]}
          rows={contracts.map((c) => ({ id: c.c.id, org: c.org, scope: c.c.scope, zone: c.zone, target: `${c.c.targetResponseHours} h`, avg: c.avgResponse, within: c.withinTarget, coverage: c.coverage, fee: c.c.annualFeeKes, status: c.c.endsOn < today ? 'expired' : c.breached ? 'overdue' : 'active' }))} />
      </Section>
      <Section title="Operators by recovery" description="Share of collected waste that was diverted from disposal, from verified weights.">
        <DataTable searchPlaceholder="Search operator" empty="No operator activity yet." columns={[{ key: 'name', header: 'Operator' }, { key: 'kg', header: 'Collected', format: 'kg', align: 'right' }, { key: 'share', header: 'Recovered', format: 'pct', align: 'right' }]} rows={league.map((l) => ({ id: l.id, name: l.name, kg: Number(l.kg), share: Number(l.kg) ? Number(l.recovered) / Number(l.kg) : null }))} />
      </Section>
      <p className="mt-6 text-sm text-muted">{fmtKes(contracts.reduce((a, c) => a + c.c.annualFeeKes, 0))} a year is committed to contractors.</p>
    </>
  );
}
