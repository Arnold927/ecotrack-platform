import { Gauge, Paperclip, Trash2 } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { can } from '@/server/rbac';
import { requireActing } from '@/server/env/acting';
import { listEntries, listMeters, listSites, SITE_KINDS } from '@/server/env/data';
import { ACCEPT } from '@/server/env/evidence';
import { METRICS, METRIC_KEYS, CATEGORY_LABEL } from '@/domain/environment';
import { PageHeader, Section, Panel, EmptyState } from '@/components/page';
import { FilteredList, type ListItem } from '@/components/filtered-list';
import { ActionButton, FormDialog } from '@/components/quick-form';
import { RotateKeyButton, SecretFormDialog } from '@/components/secret-reveal';
import { EntryImport } from '@/components/entry-import';
import { metricGuide } from '@/server/env/import';
import { isQuiet } from '@/domain/environment';
import { Badge } from '@/components/ui/badge';
import { archiveSiteAction, attachEvidenceAction, clearFlagAction, createMeterAction, importEntriesAction, createSiteAction, deleteEntryAction, recordEntryAction, rotateMeterKeyAction } from '@/app/actions/environment';
import { fmtDate, fmtDec, fmtKes } from '@/lib/utils';

export const metadata = { title: 'Meters and readings' };
const todayIso = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

export default async function DataPage() {
  const u = await requireCan('env:read');
  const a = await requireActing(u);
  const write = can(u.role, 'env:write');
  const [sites, meters, entries] = await Promise.all([listSites(u, a.orgId), listMeters(u, a.orgId), listEntries(u, a.orgId, { limit: 400 })]);
  const siteOpts = sites.map((s) => ({ value: s.id, label: s.name }));
  const metricOpts = METRIC_KEYS.map((k) => ({ value: k, label: `${CATEGORY_LABEL[METRICS[k].category]}: ${METRICS[k].label} (${METRICS[k].unit})` }));
  const periodMeters = meters.filter((m) => m.mode === 'period').map((m) => ({ value: m.id, label: `${m.code}, ${m.name}` }));
  const registerMeters = meters.filter((m) => m.mode === 'register').map((m) => ({ value: m.id, label: `${m.code}, ${m.name}` }));

  const entryItems: ListItem[] = entries.map((e) => {
    const def = METRICS[e.metric as keyof typeof METRICS];
    return {
      key: e.id, text: `${def?.label ?? e.metric} ${e.site} ${e.meter ?? ''} ${e.note ?? ''} ${e.periodStart} ${e.periodEnd}`,
      facets: { metric: e.metric, site: e.site, source: e.source, quality: e.quality, check: e.flag ? 'flagged' : 'ok' }, sort: { date: e.periodEnd, qty: e.quantity },
      node: (
        <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <div className="min-w-0"><p className="font-medium">{def?.label ?? e.metric} <span className="num font-normal">{fmtDec(e.quantity, 1)} {def?.unit}</span></p>
            <p className="text-muted">{e.site}{e.meter ? ` · ${e.meter}` : ''} · {e.periodStart === e.periodEnd ? fmtDate(e.periodStart) : `${fmtDate(e.periodStart)} to ${fmtDate(e.periodEnd)}`}{e.costKes != null ? ` · ${fmtKes(e.costKes)}` : ''}</p>
            {e.note && <p className="text-muted">{e.note}</p>}</div>
          <div className="flex flex-wrap items-center gap-2">
            {e.quality === 'estimated' && <Badge tone="warn">Estimate</Badge>}
            {e.handoverId && <Badge tone="neutral">From a handover</Badge>}
            {e.flag && <Badge tone="warn">{e.flag === 'high' ? 'Unusually high' : 'Unusually low'}</Badge>}
            {e.flag && write && <ActionButton action={clearFlagAction} values={{ id: e.id }} variant="secondary" pending="Saving">It is correct</ActionButton>}
            {e.source !== 'manual' && <Badge tone={e.source === 'device' ? 'info' : 'neutral'}>{e.source === 'device' ? 'From a meter' : 'Entered by consultant'}</Badge>}
            {e.files > 0 && <Badge tone="primary"><Paperclip className="size-3" /> {e.files} {e.files === 1 ? 'file' : 'files'}</Badge>}
            {write && <>
              <FormDialog trigger="Attach proof" buttonVariant="secondary" size="sm" icon={false} title="Attach a bill, photo or certificate" description="PDF, image, CSV, spreadsheet or document, up to 5 MB." action={attachEvidenceAction} hidden={{ entity: 'entry', entityId: e.id }} submit="Attach" fields={[{ name: 'file', label: 'File', type: 'file', accept: ACCEPT }, { name: 'note', label: 'Note', hint: 'Optional, for example “KPLC bill, October”.' }]} />
              <ActionButton action={deleteEntryAction} values={{ id: e.id }} variant="ghost" pending="Deleting"><Trash2 /> <span className="sr-only">Delete this entry</span></ActionButton>
            </>}
          </div>
        </li>
      ),
    };
  });

  return (
    <>
      <PageHeader title="Meters and readings" description={`${a.name}. Enter what each meter or bill shows. Entries that cover a period are spread over its days, so a bill that crosses two months is counted in both.`}
        actions={write && sites.length > 0 && <>
          <FormDialog trigger="Enter a bill or amount" buttonVariant="primary" title="Enter a bill or amount" description="Choose a meter, or choose the site and what was measured. Dates are the first and last day the amount covers." action={recordEntryAction} submit="Save entry" fields={[
            { name: 'meterId', label: 'Meter', type: 'select', options: periodMeters, hint: 'Leave empty if you have no meter set up for it.', span: 2 },
            { name: 'siteId', label: 'Site (if no meter)', type: 'select', options: siteOpts },
            { name: 'metric', label: 'What was measured (if no meter)', type: 'select', options: metricOpts },
            { name: 'periodStart', label: 'First day', type: 'date' }, { name: 'periodEnd', label: 'Last day', type: 'date' },
            { name: 'quantity', label: 'Amount used', type: 'number' }, { name: 'costKes', label: 'Cost (KES)', type: 'number', hint: 'Optional.' },
            { name: 'quality', label: 'Where the figure comes from', type: 'select', required: true, value: 'measured', options: [{ value: 'measured', label: 'A meter or a bill' }, { value: 'estimated', label: 'My best estimate' }], hint: 'A verifier sees which entries are estimates.' },
            { name: 'note', label: 'Note', span: 2 },
          ]} />
          <EntryImport action={importEntriesAction} measures={metricGuide()} />
          {registerMeters.length > 0 && <FormDialog trigger="Enter a meter reading" title="Enter a meter reading" description="Type the figure on the meter. Use is worked out from the last reading." action={recordEntryAction} submit="Save reading" fields={[
            { name: 'meterId', label: 'Meter', type: 'select', required: true, options: registerMeters, span: 2 },
            { name: 'reading', label: 'Reading on the meter', type: 'number' }, { name: 'readOn', label: 'Day read', type: 'date', value: todayIso() },
            { name: 'note', label: 'Note', span: 2 },
          ]} />}
        </>} />

      {!sites.length ? <EmptyState icon={Gauge} title="Add a site first" description="Meters belong to a site. A site is a factory, office, farm or any place you measure."
        action={write ? <FormDialog trigger="Add a site" title="Add a site" action={createSiteAction} submit="Add site" fields={[{ name: 'name', label: 'Site name' }, { name: 'kind', label: 'Kind of site', type: 'select', required: true, value: 'office', options: Object.entries(SITE_KINDS).map(([value, label]) => ({ value, label })) }, { name: 'headcount', label: 'People on site', type: 'number' }, { name: 'floorAreaM2', label: 'Floor area (m²)', type: 'number' }]} /> : undefined} /> : <>
        <Section title="Sites" description="Places you measure." actions={write && <FormDialog trigger="Add a site" title="Add a site" action={createSiteAction} submit="Add site" fields={[{ name: 'name', label: 'Site name' }, { name: 'kind', label: 'Kind of site', type: 'select', required: true, value: 'office', options: Object.entries(SITE_KINDS).map(([value, label]) => ({ value, label })) }, { name: 'address', label: 'Address or area', span: 2 }, { name: 'headcount', label: 'People on site', type: 'number' }, { name: 'floorAreaM2', label: 'Floor area (m²)', type: 'number' }, { name: 'lat', label: 'Latitude', type: 'number', hint: 'Optional. Puts the site on the biodiversity map.' }, { name: 'lon', label: 'Longitude', type: 'number' }]} />}>
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">{sites.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><span className="font-medium">{s.name}</span> <span className="text-muted">· {SITE_KINDS[s.kind as keyof typeof SITE_KINDS] ?? s.kind}{s.headcount ? ` · ${s.headcount} people` : ''}{s.floorAreaM2 ? ` · ${fmtDec(s.floorAreaM2, 0)} m²` : ''} · {meters.filter((m) => m.siteId === s.id).length} meters</span></span>
              {write && <ActionButton action={archiveSiteAction} values={{ id: s.id }} variant="ghost" pending="Removing">Remove</ActionButton>}
            </li>))}</ul>
        </Section>

        <Section title="Meters" description="A meter is anything you read: a utility meter, a fuel tank, a sub-meter. A meter with a key can send its own readings."
          actions={write && <SecretFormDialog usage="meter" trigger="Add a meter" title="Add a meter" action={createMeterAction} submit="Add meter" fields={[
            { name: 'siteId', label: 'Site', type: 'select', required: true, options: siteOpts }, { name: 'name', label: 'Name', placeholder: 'Main KPLC meter' },
            { name: 'code', label: 'Code', placeholder: 'EL-01', hint: 'Short and unique. A device uses it to identify itself.' },
            { name: 'metric', label: 'Measures', type: 'select', required: true, options: metricOpts },
            { name: 'mode', label: 'How it is read', type: 'select', required: true, value: 'period', options: [{ value: 'period', label: 'Amount for a period (from a bill)' }, { value: 'register', label: 'Running total shown on the meter' }] },
            { name: 'deviceKey', label: 'This meter or its data logger will send readings by itself', type: 'checkbox' },
          ]} />}>
          {meters.length ? <ul className="divide-y divide-line rounded-md border border-line bg-surface">{meters.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span><span className="font-medium">{m.name}</span> <span className="num text-muted">{m.code}</span><br /><span className="text-muted">{m.site} · {METRICS[m.metric as keyof typeof METRICS]?.label} · {m.mode === 'register' ? `running total${m.lastReading != null ? `, last ${fmtDec(m.lastReading, 1)} on ${fmtDate(m.lastReadingOn)}` : ', no reading yet'}` : 'amount per period'}</span></span>
              <span className="flex items-center gap-2">{m.hasKey && (isQuiet(m.lastSeenAt, m.createdAt) ? <Badge tone="warn">Quiet{m.lastSeenAt ? `, last heard ${fmtDate(m.lastSeenAt)}` : ', never heard from'}</Badge> : <Badge tone="info">Sends by itself{m.lastSeenAt ? `, last ${fmtDate(m.lastSeenAt)}` : ''}</Badge>)}{write && <RotateKeyButton usage="meter" action={rotateMeterKeyAction} id={m.id}>{m.hasKey ? 'New key' : 'Add device key'}</RotateKeyButton>}</span>
            </li>))}</ul> : <Panel className="text-sm text-muted">No meters yet. You can also enter bills without a meter, choosing the site and what was measured.</Panel>}
        </Section>

        <Section title="Entries" description="Every bill and reading, newest first. Attach the bill or a photo of the meter as proof.">
          <FilteredList list noun="entry" className="divide-y divide-line rounded-md border border-line bg-surface" placeholder="Search entries" pageSize={15}
            facets={[{ key: 'site', label: 'Site' }, { key: 'metric', label: 'Measure', labels: Object.fromEntries(METRIC_KEYS.map((k) => [k, METRICS[k].label])) }, { key: 'source', label: 'Source', labels: { manual: 'Entered here', device: 'From a meter', consultant: 'Entered by consultant' } }, { key: 'quality', label: 'Quality', labels: { measured: 'Measured', estimated: 'Estimate' } }, { key: 'check', label: 'Check', labels: { flagged: 'Flagged as unusual', ok: 'Not flagged' } }]}
            sorts={[{ key: 'date', label: 'Newest first', dir: 'desc' }, { key: 'qty', label: 'Largest amount', dir: 'desc' }]}
            items={entryItems} empty={<Panel className="text-sm text-muted">No entries yet. Use “Enter a bill or amount” above.</Panel>} />
        </Section>
      </>}
    </>
  );
}
