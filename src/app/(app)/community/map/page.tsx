import { requireCan } from '@/server/auth/session';
import { dropOffPoints } from '@/server/community';
import { PageHeader, Panel } from '@/components/page';
import { MapView } from '@/components/map';
import { STREAM_LABEL } from '@/lib/utils';

export const metadata = { title: 'Drop-off points' };
const TYPE: Record<string, string> = { mrf: 'Recycling centre', recycling: 'Recycling plant', compost: 'Compost plant', transfer: 'Transfer station', treatment: 'Treatment plant' };

export default async function DropOffPage() {
  await requireCan('citizen:report');
  const pts = await dropOffPoints();
  return (
    <>
      <PageHeader title="Drop-off points" description="Where sorted waste is accepted. Call ahead to check opening hours." />
      <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel padded={false} className="overflow-hidden"><MapView height={440} markers={pts.map((p) => ({ lat: p.lat, lon: p.lon, label: p.name, sub: p.accepts.map((a) => STREAM_LABEL[a as keyof typeof STREAM_LABEL] ?? a).join(', ') }))} /></Panel>
        <ul className="grid gap-3">{pts.map((p) => <li key={p.id}><Panel><p className="font-medium">{p.name}</p><p className="text-sm text-muted">{TYPE[p.type] ?? p.type} · {p.org}{p.address ? ` · ${p.address}` : ''}</p><p className="mt-1 text-sm">Accepts: {p.accepts.map((a) => STREAM_LABEL[a as keyof typeof STREAM_LABEL] ?? a).join(', ') || 'ask on site'}</p></Panel></li>)}</ul>
      </div>
    </>
  );
}
