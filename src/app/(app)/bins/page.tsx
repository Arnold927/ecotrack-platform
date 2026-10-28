import { Trash2 } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { binsOverview } from '@/server/fleet/bins';
import { routesOverview } from '@/server/fleet/routes';
import { PageHeader, Ledger, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList } from '@/components/filtered-list';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/misc';
import { MapView } from '@/components/map';
import { ActionButton } from '@/components/quick-form';
import { RotateKeyButton, SecretFormDialog } from '@/components/secret-reveal';
import { RoutePlanner } from '@/components/route-planner';
import { createBinAction, emptyBinAction, planRouteAction, rotateBinKeyAction } from '@/app/actions/fleet';
import { timeAgo, STREAM_LABEL } from '@/lib/utils';

export const metadata = { title: 'Smart bins' };
const tone = { ok: 'ok', high: 'warn', full: 'danger', offline: 'neutral' } as const;
const color = { ok: 'hsl(var(--ok))', high: 'hsl(var(--warn))', full: 'hsl(var(--danger))', offline: 'hsl(var(--faint))' };

export default async function BinsPage() {
  const u = await requireCan('fleet:read');
  const [bins, plan] = await Promise.all([binsOverview(u), routesOverview(u)]);
  const canWrite = can(u.role, 'fleet:write');
  const needs = bins.filter((b) => b.status === 'full' || b.status === 'high');
  return (
    <>
      <PageHeader title="Smart bins" description="Fill sensors report to EcoTrack. Full bins go on a route before they overflow."
        actions={canWrite && <>
          {needs.length > 0 && <RoutePlanner trigger="Plan pickup for full bins" action={planRouteAction} today={new Date().toISOString().slice(0, 10)} vehicles={plan.vehicles.filter((v) => v.status === 'active').map((v) => ({ id: v.id, label: `${v.reg} · ${v.cap} kg` }))} drivers={plan.drivers.map((d) => ({ id: d.id, label: d.name }))} clients={[]} requests={[]} bins={plan.bins.map((b) => ({ id: b.id, label: `${b.code}, ${b.location}`, sub: `${b.fill}% full` }))} preselectBins={needs.map((b) => b.id)} />}
          <SecretFormDialog trigger="Add bin" title="Add a smart bin" description="You will get a sensor key to put in the device. It is shown once." action={createBinAction} submit="Add bin" fields={[{ name: 'code', label: 'Bin code', placeholder: 'B-014' }, { name: 'stream', label: 'Waste stream', type: 'select', required: true, value: 'general', options: Object.entries(STREAM_LABEL).map(([value, label]) => ({ value, label })) }, { name: 'location', label: 'Location', span: 2, placeholder: 'Zimmerman gate, Kasarani' }, { name: 'lat', label: 'Latitude', type: 'number' }, { name: 'lon', label: 'Longitude', type: 'number' }, { name: 'capacityKg', label: 'Capacity (kg)', type: 'number', value: 240 }]} />
        </>} />
      <Ledger items={[{ label: 'Bins', value: String(bins.length) }, { label: 'Full', value: String(bins.filter((b) => b.status === 'full').length), tone: 'danger' }, { label: 'Filling up', value: String(bins.filter((b) => b.status === 'high').length), tone: 'warn' }, { label: 'Not reporting', value: String(bins.filter((b) => b.status === 'offline').length) }]} />
      {bins.length ? (
        <>
          <Panel padded={false} className="mt-8 overflow-hidden"><MapView height={320} markers={bins.map((b) => ({ lat: b.lat, lon: b.lon, label: `${b.code}, ${b.fillPct}%`, sub: b.location, color: color[b.status as keyof typeof color] }))} /></Panel>
          <Section title="All bins"><FilteredList noun="bin" placeholder="Search bin code or location"
            facets={[{ key: 'status', label: 'Status', labels: { full: 'Full', high: 'Filling up', ok: 'Fine', offline: 'Not reporting' }, order: ['full', 'high', 'ok', 'offline'] }, { key: 'stream', label: 'Stream', labels: STREAM_LABEL }]}
            sorts={[{ key: 'fill', label: 'Fullest first', dir: 'desc' }, { key: 'code', label: 'Bin code', dir: 'asc' }, { key: 'loc', label: 'Location', dir: 'asc' }]}
            items={bins.map((b) => ({ key: b.id, text: `${b.code} ${b.location} ${STREAM_LABEL[b.stream]}`, facets: { status: b.status, stream: b.stream }, sort: { fill: b.fillPct, code: b.code, loc: b.location }, node: (
            <Panel key={b.id} className="grid gap-2">
              <div className="flex items-start justify-between gap-2"><div><h2 className="text-xl">{b.code}</h2><p className="text-sm text-muted">{b.location} · {STREAM_LABEL[b.stream]}</p></div><Badge tone={tone[b.status as keyof typeof tone]}>{b.status === 'ok' ? 'Fine' : b.status === 'high' ? 'Filling up' : b.status === 'full' ? 'Full' : 'Not reporting'}</Badge></div>
              <Progress label={`${b.code} fill level`} value={b.fillPct} tone={b.status === 'full' ? 'danger' : b.status === 'high' ? 'warn' : 'primary'} />
              <p className="text-sm text-muted"><span className="num font-semibold text-ink">{b.fillPct}%</span> of {b.capacityKg} kg · {b.lastReadingAt ? `reported ${timeAgo(b.lastReadingAt)}` : 'no reading yet'}{b.hoursToFull != null && b.fillPct < 100 ? ` · full in about ${b.hoursToFull < 48 ? `${Math.max(1, Math.round(b.hoursToFull))} hours` : `${Math.round(b.hoursToFull / 24)} days`}` : ''}</p>
              {canWrite && <div className="flex flex-wrap gap-2"><ActionButton action={emptyBinAction} values={{ id: b.id }}>Mark emptied</ActionButton><RotateKeyButton action={rotateBinKeyAction} id={b.id}>New sensor key</RotateKeyButton></div>}
            </Panel>) }))} /></Section>
        </>) : <div className="mt-8"><EmptyState icon={Trash2} title="No smart bins yet" description="Add a bin, then put its sensor key in the device so readings arrive here." /></div>}
    </>
  );
}
