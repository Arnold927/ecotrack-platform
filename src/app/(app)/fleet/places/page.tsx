import { MapPinned } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { listPlaces } from '@/server/fleet/tracking';
import { PageHeader, Panel, Section, EmptyState } from '@/components/page';
import { MapView } from '@/components/map';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { Badge } from '@/components/ui/badge';
import { createPlaceAction, deletePlaceAction, updatePlaceAction } from '@/app/actions/fleet';
import { PLACE_KIND_LABEL, type PlaceKind } from '@/domain/tracking';

export const metadata = { title: 'Depots and dumpsites' };

const KINDS = (Object.keys(PLACE_KIND_LABEL) as PlaceKind[]).map((value) => ({ value, label: PLACE_KIND_LABEL[value] }));
const fields = (p?: { name: string; kind: string; lat: number; lon: number; radiusM: number }) => [
  { name: 'name', label: 'Name', placeholder: 'Kigali depot', value: p?.name, span: 2 as const },
  { name: 'kind', label: 'Kind', type: 'select' as const, required: true, options: KINDS, value: p?.kind ?? 'depot' },
  { name: 'radiusM', label: 'Radius (metres)', type: 'number' as const, value: p?.radiusM ?? 200, hint: 'How far from the centre still counts as being there.' },
  { name: 'lat', label: 'Latitude', type: 'number' as const, value: p?.lat, placeholder: '-4.0435', hint: 'In Google Maps, press and hold the spot: the two numbers shown are latitude, longitude.' },
  { name: 'lon', label: 'Longitude', type: 'number' as const, value: p?.lon, placeholder: '39.6682' },
];

export default async function PlacesPage() {
  const u = await requireCan('fleet:read');
  const places = await listPlaces(u);
  const canWrite = can(u.role, 'fleet:write');
  return (
    <>
      <PageHeader back={{ href: '/fleet/live', label: 'Live map' }} title="Depots and dumpsites" description="Places worth timing. The activity report counts how long each vehicle spends inside them, and the live map shows them as circles."
        actions={canWrite && <FormDialog trigger="Add a place" title="Add a depot, dumpsite or other place" description="A circle on the map: a centre and how far from it still counts." action={createPlaceAction} submit="Add place" fields={fields()} />} />
      {places.length === 0
        ? <EmptyState icon={MapPinned} title="No places yet" description="Add your depot and the dumpsites your vehicles use, so reports can show how long they spend at each." />
        : <>
          <Panel padded={false} className="overflow-hidden"><MapView height={360} markers={[]} fitKey={places.length} zones={places.map((p) => ({ lat: p.lat, lon: p.lon, radiusM: p.radiusM, label: p.name, sub: PLACE_KIND_LABEL[p.kind] }))} /></Panel>
          <Section title="Places">
            <ul className="divide-y divide-line rounded-md border border-line bg-surface text-sm">
              {places.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div><p className="font-medium">{p.name}</p><p className="num text-muted">{p.lat.toFixed(5)}, {p.lon.toFixed(5)} · {p.radiusM} m</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={p.kind === 'dumpsite' ? 'warn' : p.kind === 'depot' ? 'primary' : 'neutral'}>{PLACE_KIND_LABEL[p.kind]}</Badge>
                    {canWrite && <>
                      <FormDialog trigger="Edit" icon={false} size="sm" title={`Edit ${p.name}`} action={updatePlaceAction} hidden={{ id: p.id }} resetOnSuccess={false} submit="Save" fields={fields(p)} />
                      <ActionButton action={deletePlaceAction} values={{ id: p.id }}>Remove</ActionButton>
                    </>}
                  </div>
                </li>))}
            </ul>
          </Section>
        </>}
    </>
  );
}
