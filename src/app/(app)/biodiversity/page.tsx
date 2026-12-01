import { Leaf } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { ACTIVITY_KINDS, biodiversityOverview, CONDITIONS, DEFAULT_BIO_PERIOD, HABITAT_TYPES, IUCN, METHODS, TAXA, THREATENED } from '@/server/env/bio';
import { addDaysStr } from '@/domain/environment';
import { PageHeader, Ledger, Section, Panel, EmptyState, type LedgerItem } from '@/components/page';
import { FilteredList, type ListItem } from '@/components/filtered-list';
import { FormDialog } from '@/components/quick-form';
import { MapView, type MapMarker } from '@/components/map';
import { ACCEPT } from '@/server/env/evidence';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { addActivityAction, addCheckAction, attachEvidenceAction, addHabitatAction, addObservationAction, setHabitatConditionAction } from '@/app/actions/environment';
import { fmtDate, fmtDec, fmtInt } from '@/lib/utils';
import { Paperclip } from 'lucide-react';

export const metadata = { title: 'Biodiversity and conservation' };
const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));
const attach = (entity: string, id: string, what: string) => (
  <FormDialog trigger="Attach photo or file" size="sm" icon={false} title={`Attach a photo or file to ${what}`} description="A photo, survey sheet, permit or report. PDF, image, spreadsheet or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity, entityId: id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note' }]} />
);
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default async function BiodiversityPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const { from, to } = DEFAULT_BIO_PERIOD();
  const ov = await biodiversityOverview(u, a.orgId, from, to);
  const siteOpts = ov.sites.map((s) => ({ value: s.id, label: s.name }));
  const habOpts = ov.habitats.map((h) => ({ value: h.id, label: `${h.site}: ${h.name}` }));
  const plantings = ov.activities.filter((x) => x.kind === 'tree_planting').map((x) => ({ value: x.id, label: `${x.title}, ${fmtDate(x.doneOn)} (${x.quantity} trees)` }));

  if (!ov.sites.length) return (<><PageHeader title="Biodiversity and conservation" description={a.name} /><EmptyState icon={Leaf} title="Add a site first" description="Habitats, species records and conservation work belong to a site. Add one on Meters and readings." /></>);

  const r = ov.restoration;
  const items: LedgerItem[] = [
    { label: 'Species recorded, last 12 months', value: fmtInt(ov.richness), note: `${fmtInt(ov.individuals)} individuals in ${fmtInt(ov.records)} records` },
    { label: 'Threatened species', value: fmtInt(ov.threatened.length), tone: ov.threatened.length ? 'warn' : undefined, note: 'Vulnerable, endangered or critically endangered' },
    { label: 'Habitat under care', value: fmtDec(ov.habitatHa, 1), unit: 'ha', note: ov.habitatPoor ? `${ov.habitatPoor} in poor condition` : undefined },
    { label: 'Trees planted, last 12 months', value: fmtInt(r.treesPlanted) },
    { label: 'Tree survival', value: r.survival == null ? '–' : fmtDec(r.survival * 100, 0), unit: r.survival == null ? undefined : '%', note: r.checkedShare != null ? `${fmtDec(r.checkedShare * 100, 0)}% of trees planted have been checked` : 'No survival checks yet', tone: r.survival != null && r.survival < 0.7 ? 'warn' : undefined },
  ];
  const markers: MapMarker[] = [
    ...ov.sites.filter((x) => x.lat != null && x.lon != null).map((x) => ({ lat: x.lat!, lon: x.lon!, label: x.name, sub: 'Site', color: '#0F4C5C', radius: 10 })),
    ...ov.habitats.filter((h) => h.lat != null && h.lon != null).map((h) => ({ lat: h.lat!, lon: h.lon!, label: h.name, sub: `${HABITAT_TYPES[h.type as keyof typeof HABITAT_TYPES] ?? h.type}, ${CONDITIONS[h.condition as keyof typeof CONDITIONS] ?? h.condition} condition`, color: '#2E7D4F', radius: 9 })),
    ...ov.observations.filter((o) => o.lat != null && o.lon != null).slice(0, 200).map((o) => ({ lat: o.lat!, lon: o.lon!, label: o.commonName, sub: `${o.count} seen, ${fmtDate(o.observedOn)}`, color: THREATENED.includes(o.iucn) ? '#C23B2E' : '#E39B00', radius: 6 })),
  ];
  const obsItems: ListItem[] = ov.observations.map((o) => ({
    key: o.id, text: `${o.commonName} ${o.scientificName ?? ''} ${o.site} ${o.observer ?? ''}`, facets: { taxon: o.taxon, iucn: o.iucn, site: o.site }, sort: { date: o.observedOn },
    node: <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span><span className="font-medium">{o.commonName}</span>{o.scientificName ? <i className="text-muted"> {o.scientificName}</i> : null}<br /><span className="text-muted">{o.count} seen · {fmtDate(o.observedOn)} · {o.site} · {METHODS[o.method as keyof typeof METHODS] ?? o.method}{o.observer ? ` · ${o.observer}` : ''}</span></span><span className="flex flex-wrap items-center gap-2">{o.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {o.files}</Badge>}{write && attach('observation', o.id, o.commonName)}<Badge tone="neutral">{TAXA[o.taxon as keyof typeof TAXA] ?? o.taxon}</Badge>{o.iucn !== 'unknown' && <Badge tone={THREATENED.includes(o.iucn) ? 'warn' : 'neutral'}>{IUCN[o.iucn as keyof typeof IUCN] ?? o.iucn}</Badge>}</span></li>,
  }));

  return (
    <>
      <PageHeader title="Biodiversity and conservation" description={`${a.name}. Habitats you look after, species you have seen, and the conservation work you have done. The last 12 months.`}
        actions={write && <>
          <FormDialog trigger="Record a species" buttonVariant="primary" title="Record a species" description="One line for each kind of animal or plant seen on a visit. IUCN status is how at risk the species is worldwide." action={addObservationAction} submit="Save record" fields={[
            { name: 'siteId', label: 'Site', type: 'select', required: true, options: siteOpts }, { name: 'habitatId', label: 'Area', type: 'select', options: habOpts },
            { name: 'observedOn', label: 'Date seen', type: 'date', value: today() }, { name: 'taxon', label: 'Kind', type: 'select', required: true, options: opts(TAXA) },
            { name: 'commonName', label: 'Common name', placeholder: 'Hadada ibis' }, { name: 'scientificName', label: 'Scientific name' },
            { name: 'count', label: 'How many', type: 'number', value: 1 }, { name: 'iucn', label: 'IUCN status', type: 'select', required: true, value: 'unknown', options: opts(IUCN) },
            { name: 'method', label: 'How it was found', type: 'select', required: true, value: 'walk', options: opts(METHODS) }, { name: 'observer', label: 'Seen by' },
            { name: 'lat', label: 'Latitude', type: 'number', hint: 'Optional.' }, { name: 'lon', label: 'Longitude', type: 'number', hint: 'Optional.' }, { name: 'note', label: 'Note', span: 2 }]} />
          <FormDialog trigger="Record conservation work" title="Record conservation work" description="Work already done: planting, clearing invasive plants, restoring a wetland." action={addActivityAction} submit="Save" fields={[
            { name: 'siteId', label: 'Site', type: 'select', required: true, options: siteOpts }, { name: 'habitatId', label: 'Area', type: 'select', options: habOpts },
            { name: 'kind', label: 'Kind of work', type: 'select', required: true, options: Object.entries(ACTIVITY_KINDS).map(([value, k]) => ({ value, label: `${k.label} (${k.unit})` })) },
            { name: 'doneOn', label: 'Date done', type: 'date', value: today() }, { name: 'title', label: 'Title', placeholder: 'Riparian planting, north bank', span: 2 },
            { name: 'quantity', label: 'Amount done', type: 'number', hint: 'Trees, hectares, metres or people, by the kind of work.' }, { name: 'plannedQuantity', label: 'Amount planned', type: 'number' },
            { name: 'costKes', label: 'Cost (KES)', type: 'number' }, { name: 'note', label: 'Note' }]} />
        </>} />
      <Ledger items={items} />


      {markers.length > 0 && <Section title="Map" description="Your sites, habitat areas and the species records that have a position. Records with no position are listed below but not shown here.">
        <Panel padded={false} className="overflow-hidden"><MapView height={380} markers={markers} /></Panel>
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: '#0F4C5C' }} />Site</span><span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: '#2E7D4F' }} />Habitat area</span><span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: '#E39B00' }} />Species record</span><span><span className="mr-1 inline-block size-2.5 rounded-full align-middle" style={{ background: '#C23B2E' }} />Threatened species</span></p>
      </Section>}

      <Section title="Habitats" description="Areas you manage or that are affected by your operations." actions={write && <FormDialog trigger="Add an area" title="Add a habitat area" action={addHabitatAction} submit="Add area" fields={[
        { name: 'siteId', label: 'Site', type: 'select', required: true, options: siteOpts }, { name: 'name', label: 'Name', placeholder: 'River frontage' },
        { name: 'type', label: 'Type', type: 'select', required: true, options: opts(HABITAT_TYPES) }, { name: 'areaHa', label: 'Size (hectares)', type: 'number' },
        { name: 'condition', label: 'Condition', type: 'select', required: true, value: 'fair', options: opts(CONDITIONS) }, { name: 'lat', label: 'Latitude', type: 'number', hint: 'Optional. Puts the area on the map.' }, { name: 'lon', label: 'Longitude', type: 'number' }, { name: 'note', label: 'Note', span: 2 }]} />}>
        {ov.habitats.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.habitats.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><span className="font-medium">{h.name}</span> <span className="text-muted">· {HABITAT_TYPES[h.type as keyof typeof HABITAT_TYPES] ?? h.type} · {h.site}{h.areaHa != null ? ` · ${fmtDec(h.areaHa, 1)} ha` : ''}</span></span>
            <span className="flex flex-wrap items-center gap-2"><StatusBadge status={h.condition} />{h.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {h.files}</Badge>}{write && attach('habitat', h.id, h.name)}{write && <FormDialog trigger="Change condition" size="sm" icon={false} title={`Condition of ${h.name}`} action={setHabitatConditionAction} submit="Save" fields={[{ name: 'id', label: '', type: 'hidden', value: h.id }, { name: 'condition', label: 'Condition now', type: 'select', required: true, value: h.condition, options: opts(CONDITIONS) }]} />}</span>
          </li>))}</ul> : <Panel className="text-sm text-muted">No areas yet.</Panel>}
      </Section>

      {ov.threatened.length > 0 && <Section title="Threatened species seen"><ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.threatened.map((s) => <li key={s.name} className="flex justify-between gap-2 px-4 py-3 text-sm"><span className="font-medium">{s.name}</span><span className="text-muted">{IUCN[s.iucn as keyof typeof IUCN]} · {s.count} seen · last {fmtDate(s.last)}</span></li>)}</ul></Section>}

      <Section title="Conservation work" description="Planting and restoration, with the survival checks that show whether it worked."
        actions={write && plantings.length > 0 && <FormDialog trigger="Check a planting" title="Check how many trees are alive" description="Count the trees from this planting that are still alive." action={addCheckAction} submit="Save check" fields={[
          { name: 'activityId', label: 'Planting', type: 'select', required: true, options: plantings, span: 2 }, { name: 'checkedOn', label: 'Date counted', type: 'date', value: today() }, { name: 'alive', label: 'Trees alive', type: 'number' }, { name: 'note', label: 'Note', span: 2 }]} />}>
        {ov.activities.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{ov.activities.slice(0, 15).map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <span><span className="font-medium">{x.title}</span><br /><span className="text-muted">{ACTIVITY_KINDS[x.kind as keyof typeof ACTIVITY_KINDS]?.label} · {fmtDec(x.quantity, 0)} {x.unit}{x.plannedQuantity ? ` of ${fmtDec(x.plannedQuantity, 0)} planned` : ''} · {fmtDate(x.doneOn)} · {x.site}</span></span>
            <span className="flex flex-wrap items-center gap-2">{x.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {x.files}</Badge>}{write && attach('activity', x.id, x.title)}
            {x.kind === 'tree_planting' && (x.latest ? <Badge tone={(x.survival ?? 0) >= 0.7 ? 'ok' : 'warn'}>{fmtDec((x.survival ?? 0) * 100, 0)}% alive, checked {fmtDate(x.latest.checkedOn)}</Badge> : <Badge tone="neutral">Not checked yet</Badge>)}</span>
          </li>))}</ul> : <Panel className="text-sm text-muted">No work recorded yet.</Panel>}
      </Section>

      <Section title="Species records" description="Newest first.">
        <FilteredList list noun="record" className="divide-y divide-line rounded-md border border-line bg-surface" placeholder="Search species" pageSize={12}
          facets={[{ key: 'taxon', label: 'Kind', labels: TAXA as Record<string, string> }, { key: 'iucn', label: 'IUCN status', labels: IUCN as Record<string, string> }, { key: 'site', label: 'Site' }]} sorts={[{ key: 'date', label: 'Newest first', dir: 'desc' }]}
          items={obsItems} empty={<Panel className="text-sm text-muted">No species recorded in the last 12 months.</Panel>} />
      </Section>
      <p className="mt-6 text-xs text-muted">Counts cover {fmtDate(addDaysStr(to, -364))} to {fmtDate(to)}. Species are counted once, by scientific name or, if there is none, by common name.</p>
    </>
  );
}
