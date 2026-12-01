'use client';
import * as React from 'react';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import { ActionForm, FormField, SubmitButton } from '@/components/action-form';
import { Checkbox } from '@/components/ui/misc';
import { Select } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { EmptyState, Panel } from '@/components/page';
import { StreamTag } from '@/components/ui/badge';
import { fmtDateTime, kgText, STREAM_LABEL, type StreamKey } from '@/lib/utils';
import { createManifestAction } from '@/app/actions/chain';

type Pickup = { id: string; code: string; stream: StreamKey; weightKg: number; source: string | null; collectedAt: string };
type Facility = { id: string; name: string; type: string; accepts: string[]; org: string };
type Vehicle = { id: string; reg: string; capacityKg: number; permitExpiry: string | null };

export function NewManifestForm({ pickups, facilities, vehicles, drivers, initialStream, meId }: { pickups: Pickup[]; facilities: Facility[]; vehicles: Vehicle[]; drivers: { id: string; name: string }[]; initialStream?: string; meId: string }) {
  const streams = [...new Set(pickups.map((p) => p.stream))];
  const [stream, setStream] = React.useState<StreamKey | null>((streams.includes(initialStream as StreamKey) ? initialStream : streams[0]) as StreamKey ?? null);
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const today = new Date().toISOString().slice(0, 10);
  const expired = (v: Vehicle) => !!v.permitExpiry && v.permitExpiry < today;
  // Start on a vehicle that can actually be dispatched, so the first thing a person sees is not a warning.
  const [vehicleId, setVehicleId] = React.useState((vehicles.find((v) => !expired(v)) ?? vehicles[0])?.id ?? '');
  const list = pickups.filter((p) => p.stream === stream);
  const total = list.filter((p) => picked.has(p.id)).reduce((a, p) => a + p.weightKg, 0);
  const veh = vehicles.find((v) => v.id === vehicleId);
  const permitBad = !!veh?.permitExpiry && veh.permitExpiry < today;
  const overload = !!veh && veh.capacityKg > 0 && total > veh.capacityKg * 1.1;
  const dests = facilities.filter((f) => stream && f.accepts.includes(stream));

  if (pickups.length === 0) return <EmptyState title="Every pickup is already on a manifest" description="New pickups recorded by your collectors will appear here." action={<Button asChild variant="primary"><Link href="/collect">Record a pickup</Link></Button>} />;

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <ActionForm inlineError action={createManifestAction} className="gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid">
      <div>
        <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Waste stream">
          {streams.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={stream === s} onClick={() => { setStream(s); setPicked(new Set()); }}
              className={`rounded border px-3 py-1.5 text-sm ${stream === s ? 'border-primary bg-primary-soft font-semibold' : 'border-line-strong hover:bg-sunken'}`}>
              {STREAM_LABEL[s]} <span className="text-muted">({pickups.filter((p) => p.stream === s).length})</span>
            </button>
          ))}
        </div>
        <Panel padded={false}>
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={list.length > 0 && list.every((p) => picked.has(p.id))} onCheckedChange={(v) => setPicked(v ? new Set(list.map((p) => p.id)) : new Set())} aria-label="Select all" /> Select all {list.length}</label>
            <span className="text-muted">A manifest carries one stream</span>
          </div>
          <ul className="divide-y divide-line">
            {list.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-sunken/50">
                  <Checkbox checked={picked.has(p.id)} onCheckedChange={() => toggle(p.id)} aria-label={`Select ${p.code}`} />
                  {picked.has(p.id) && <input type="hidden" name="collectionIds" value={p.id} />}
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.source ?? 'Unnamed source'}</span><span className="text-sm text-muted">{p.code} · {fmtDateTime(p.collectedAt)}</span></span>
                  <span className="num font-medium">{kgText(p.weightKg)}</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid content-start gap-4 lg:sticky lg:top-20">
        <Panel className="grid gap-4">
          <div><p className="text-sm text-muted">Declared weight</p><p className="num display text-4xl font-bold">{kgText(total)}</p><p className="text-sm text-muted">{picked.size} {picked.size === 1 ? 'pickup' : 'pickups'}{stream && <> of <StreamTag stream={stream} className="inline-flex" /></>}</p></div>
          <FormField name="destinationFacilityId" label="Destination">
            <Select defaultValue=""><option value="" disabled>Choose a facility</option>{dests.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.org})</option>)}</Select>
          </FormField>
          {dests.length === 0 && stream && <p className="text-sm text-warn">No facility accepts {STREAM_LABEL[stream].toLowerCase()} waste yet.</p>}
          <FormField name="vehicleId" label="Vehicle">
            <Select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg} · {kgText(v.capacityKg)}{expired(v) ? ' · permit expired' : ''}</option>)}</Select>
          </FormField>
          {permitBad && <p className="flex gap-2 text-sm text-danger"><TriangleAlert className="size-4 shrink-0" /> {veh!.reg} has an expired NEMA permit. Renew it before dispatch.</p>}
          {overload && <p className="flex gap-2 text-sm text-warn"><TriangleAlert className="size-4 shrink-0" /> This load is heavier than {veh!.reg} can carry.</p>}
          <FormField name="driverId" label="Driver"><Select defaultValue={drivers.find((d) => d.id === meId)?.id ?? ''}><option value="">Me</option>{drivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></FormField>
          <SubmitButton variant="action" size="lg" pendingLabel="Signing" disabled={picked.size === 0}>Sign and dispatch</SubmitButton>
          <p className="text-xs text-muted">Signing records your name, the time and a fingerprint of this load. Editing it afterwards would break the signature.</p>
        </Panel>
      </div>
    </ActionForm>
  );
}
