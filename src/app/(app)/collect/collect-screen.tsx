'use client';
import * as React from 'react';
import { Check, Crosshair, Minus, Plus, Printer, Save, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';
import { Qr } from '@/components/qr';
import { PageHeader } from '@/components/page';
import { cn, fmtDateTime, STREAM_BG, STREAM_LABEL, type StreamKey } from '@/lib/utils';
import { enqueue, listQueue, subscribeQueue, discard, type QueuedCollection } from '@/lib/offline/queue';
import { newClientRef, newTagToken, tagUrl } from '@/lib/tag';

type Client = { id: string; name: string; location: string | null };
type Vehicle = { id: string; reg: string };
type Recent = { id: string; code: string; stream: StreamKey; kg: number; source: string | null; at: string; tag: string };

const STREAMS: { key: StreamKey; hint: string }[] = [
  { key: 'recyclable', hint: 'Bottles, paper, cans' },
  { key: 'organic', hint: 'Food and garden waste' },
  { key: 'general', hint: 'Mixed, goes to disposal' },
  { key: 'hazardous', hint: 'Chemicals, batteries, medical' },
  { key: 'ewaste', hint: 'Electronics and cables' },
];

type Fix = { lat: number; lon: number; acc: number } | null;
type Saved = { clientRef: string; tag: string; stream: StreamKey; kg: number; source: string; at: string; code?: string };

export function CollectScreen({ clients, vehicles, recent, collector }: { clients: Client[]; vehicles: Vehicle[]; recent: Recent[]; collector: string }) {
  const [stream, setStream] = React.useState<StreamKey | null>(null);
  const [kg, setKg] = React.useState('');
  const [clientId, setClientId] = React.useState('');
  const [other, setOther] = React.useState('');
  const [vehicleId, setVehicleId] = React.useState(vehicles[0]?.id ?? '');
  const [notes, setNotes] = React.useState('');
  const [fix, setFix] = React.useState<Fix>(null);
  const [geo, setGeo] = React.useState<'idle' | 'locating' | 'fixed' | 'denied'>('idle');
  const [saved, setSaved] = React.useState<Saved | null>(null);
  const [queue, setQueue] = React.useState<QueuedCollection[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [origin, setOrigin] = React.useState('');

  const locate = React.useCallback(() => {
    if (!('geolocation' in navigator)) { setGeo('denied'); return; }
    setGeo('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => { setFix({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }); setGeo('fixed'); },
      () => setGeo('denied'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  }, []);

  React.useEffect(() => {
    setOrigin(window.location.origin);
    locate();
    const refresh = () => listQueue().then(setQueue).catch(() => {});
    refresh();
    const unsub = subscribeQueue(refresh);
    const onSynced = (e: Event) => {
      const d = (e as CustomEvent).detail as { clientRef: string; code?: string };
      setSaved((s) => (s && s.clientRef === d.clientRef ? { ...s, code: d.code } : s));
    };
    window.addEventListener('et:synced', onSynced);
    return () => { unsub(); window.removeEventListener('et:synced', onSynced); };
  }, [locate]);

  const weight = Number(kg);
  const step = (d: number) => setKg((v) => String(Math.max(0, Math.round((Number(v || 0) + d) * 10) / 10)));

  async function save() {
    setError(null);
    if (!stream) return setError('Choose the waste stream.');
    if (!(weight > 0)) return setError('Enter the weight in kilograms.');
    if (!clientId && !other.trim()) return setError('Choose where it was collected.');
    const clientRef = newClientRef(), tag = newTagToken(), at = new Date().toISOString();
    const source = clientId ? clients.find((c) => c.id === clientId)?.name ?? '' : other.trim();
    try {
      await enqueue({
        clientRef, kind: 'collection',
        payload: {
          tagToken: tag, stream, weightKg: weight, clientId: clientId || null, sourceName: source, vehicleId: vehicleId || null, notes: notes.trim() || null,
          lat: fix?.lat ?? null, lon: fix?.lon ?? null, accuracyM: fix ? Math.round(fix.acc) : null, collectedAt: at,
        },
      });
    } catch { toast.error('This phone could not store the pickup. Free some space and try again.'); return; }
    setSaved({ clientRef, tag, stream, kg: weight, source, at });
    setKg(''); setNotes(''); // keep stream and source: the next stop is often the same
    navigator.vibrate?.(30);
  }

  const pendingRefs = new Set(queue.map((q) => q.clientRef));

  if (saved) {
    const synced = !pendingRefs.has(saved.clientRef);
    return (
      <div className="max-w-md">
        <div className={cn('rounded-md border px-4 py-3 text-sm', synced ? 'border-ok/40 bg-ok-soft text-ok' : 'border-info/40 bg-info-soft text-info')} role="status">
          <p className="flex items-center gap-2 font-semibold"><Check className="size-4" /> {synced ? 'Saved and synced' : 'Saved on this phone'}</p>
          <p>{synced ? `Recorded as ${saved.code ?? 'a new pickup'}.` : 'It will sync by itself when there is signal. Nothing is lost if you close the app.'}</p>
        </div>
        <div className="tag-print ticket mt-5 [--notch-y:3.4rem]">
          <div className="flex items-baseline justify-between px-5 pb-3 pt-4">
            <div><p className="flex items-center gap-2 text-sm"><span className={cn('size-2.5 rounded-[2px]', STREAM_BG[saved.stream])} />{STREAM_LABEL[saved.stream]}</p><p className="display text-2xl font-bold">{saved.source}</p></div>
            <p className="num text-right"><span className="display text-3xl font-bold">{saved.kg}</span> <span className="text-muted">kg</span></p>
          </div>
          <div className="perforation mx-3" />
          <div className="flex items-center gap-5 px-5 py-5">
            <Qr value={tagUrl(origin, saved.tag)} size={132} />
            <div className="min-w-0 text-sm">
              <p className="text-muted">Tag</p><p className="num text-xl font-bold tracking-widest">{saved.tag}</p>
              <p className="mt-2 text-muted">{fmtDateTime(saved.at)}</p><p className="text-muted">{collector}</p>
              <p className="mt-2 text-xs text-muted">Scan to see where this load went.</p>
            </div>
          </div>
        </div>
        <div className="no-print mt-5 grid gap-2">
          <Button variant="action" size="lg" onClick={() => setSaved(null)}>Record the next pickup</Button>
          <Button variant="secondary" onClick={() => { document.body.classList.add('printing-tag'); window.print(); document.body.classList.remove('printing-tag'); }}><Printer /> Print tag</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md pb-24">
      <PageHeader title="Record a pickup" description="Works with no signal. Pickups sync when you are back online." />

      <fieldset className="mt-6">
        <legend className="mb-2 text-sm font-medium">What did you collect?</legend>
        <div className="grid grid-cols-2 gap-2">
          {STREAMS.map((s, i) => (
            <label key={s.key} className={cn('relative flex min-h-[4.5rem] cursor-pointer flex-col justify-center rounded-md border-2 px-3 py-2 transition-colors', i === 4 && 'col-span-2', stream === s.key ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-line-strong')}>
              <input type="radio" name="stream" value={s.key} checked={stream === s.key} onChange={() => setStream(s.key)} className="peer sr-only" />
              <span className="flex items-center gap-2 font-semibold"><span className={cn('size-3 rounded-[3px]', STREAM_BG[s.key])} />{STREAM_LABEL[s.key]}</span>
              <span className="text-xs text-muted">{s.hint}</span>
              {stream === s.key && <Check className="absolute right-2 top-2 size-4 text-primary dark:text-ink" />}
              <span className="absolute inset-0 rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-ring" />
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-6">
        <label htmlFor="kg" className="mb-2 block text-sm font-medium">Weight</label>
        <div className="flex items-stretch gap-2">
          <Button type="button" variant="secondary" className="size-14" onClick={() => step(-5)} aria-label="Minus 5 kilograms"><Minus /></Button>
          <div className="relative flex-1">
            <Input id="kg" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))} placeholder="0" className="num h-14 pr-12 text-center text-3xl font-bold display" aria-describedby="kg-unit" />
            <span id="kg-unit" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted">kg</span>
          </div>
          <Button type="button" variant="secondary" className="size-14" onClick={() => step(5)} aria-label="Plus 5 kilograms"><Plus /></Button>
        </div>
      </div>

      <div className="mt-6 grid gap-4">
        <div>
          <label htmlFor="client" className="mb-2 block text-sm font-medium">Collected from</label>
          <Select id="client" value={clientId} onChange={(e) => setClientId(e.target.value)} className="h-11">
            <option value="">Choose a client</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value="">Someone else (type below)</option>
          </Select>
          {!clientId && <Input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Name of the place or person" className="mt-2 h-11" aria-label="Other source" />}
        </div>
        {vehicles.length > 0 && (
          <div>
            <label htmlFor="veh" className="mb-2 block text-sm font-medium">Vehicle</label>
            <Select id="veh" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="h-11"><option value="">Not in a vehicle</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg}</option>)}</Select>
          </div>
        )}
        <details className="group text-sm">
          <summary className="cursor-pointer text-muted hover:text-ink">Add a note</summary>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-2" maxLength={500} placeholder="Contamination, access problems, anything the recycler should know" />
        </details>
      </div>

      <div className="mt-5 flex items-center gap-2 text-sm text-muted" aria-live="polite">
        {geo === 'fixed' && fix ? (<><Crosshair className="size-4 text-ok" /> Location captured, within {Math.round(fix.acc)} m</>) :
          geo === 'locating' ? (<><Crosshair className="size-4 animate-pulse" /> Finding your location</>) :
            (<><TriangleAlert className="size-4 text-warn" /> No location. The pickup will be saved without a map point.</>)}
        {geo !== 'locating' && <Button type="button" variant="link" size="sm" onClick={locate}>{geo === 'fixed' ? 'Refresh' : 'Try again'}</Button>}
      </div>

      {error && <p role="alert" className="mt-4 rounded border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 p-3 backdrop-blur md:static md:mt-6 md:border-0 md:bg-transparent md:p-0">
        <Button variant="action" size="lg" className="w-full" onClick={save}><Save /> Save pickup</Button>
      </div>

      {(queue.length > 0 || recent.length > 0) && (
        <section className="mt-10">
          <h2 className="mb-2 text-xl">Your recent pickups</h2>
          <ul className="divide-y divide-line rounded-md border border-line bg-surface">
            {queue.map((q) => (
              <li key={q.clientRef} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0"><p className="truncate font-medium">{String(q.payload.sourceName)} · {String(q.payload.weightKg)} kg</p><p className="text-xs text-muted">{STREAM_LABEL[q.payload.stream as StreamKey]} · {fmtDateTime(q.queuedAt)}</p>{q.error && <p className="text-xs text-danger">{q.error}</p>}</div>
                <div className="flex items-center gap-2">{q.error ? <Badge tone="danger">Rejected</Badge> : <Badge tone="info">Waiting to sync</Badge>}{q.error && <Button variant="ghost" size="icon-sm" aria-label="Discard this pickup" onClick={() => void discard(q.clientRef)}><X /></Button>}</div>
              </li>
            ))}
            {recent.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0"><p className="truncate font-medium">{r.source ?? 'Unnamed'} · {r.kg} kg</p><p className="text-xs text-muted">{STREAM_LABEL[r.stream]} · {fmtDateTime(r.at)}</p></div>
                <span className="num text-xs text-muted">{r.code}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
