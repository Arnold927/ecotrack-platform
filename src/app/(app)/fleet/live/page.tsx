import Link from 'next/link';
import { Car, MapPinned } from 'lucide-react';
import { requireCan } from '@/server/auth/session';
import { liveFleet } from '@/server/fleet/tracking';
import { PageHeader, Ledger, EmptyState } from '@/components/page';
import { LiveFleet } from '@/components/live-fleet';
import { buttonVariants } from '@/components/ui/button';

export const metadata = { title: 'Live map' };
export const dynamic = 'force-dynamic';

export default async function LiveMapPage() {
  const u = await requireCan('fleet:read');
  const now = Date.now();
  const { vehicles, places } = await liveFleet(u, new Date(now));
  const n = (s: string) => vehicles.filter((v) => v.state === s).length;
  return (
    <>
      <PageHeader title="Live map" description="Where every vehicle is now. The map refreshes every 30 seconds while this page is open."
        actions={<>
          <Link href="/fleet/reports" className={buttonVariants({ variant: 'secondary' })}>Activity report</Link>
          <Link href="/fleet/places" className={buttonVariants({ variant: 'secondary' })}><MapPinned className="size-4" aria-hidden /> Depots and dumpsites</Link>
        </>} />
      {vehicles.length === 0
        ? <EmptyState icon={Car} title="No vehicles yet" description="Add a vehicle, then add a tracker to it, or have the driver open the route page on their phone." action={<Link href="/fleet" className={buttonVariants({ variant: 'primary' })}>Go to vehicles</Link>} />
        : <>
          <Ledger items={[{ label: 'Vehicles', value: String(vehicles.length) }, { label: 'Moving', value: String(n('moving')), tone: 'ok' }, { label: 'Engine on, not moving', value: String(n('idling')), tone: n('idling') ? 'warn' : undefined }, { label: 'Not reporting', value: String(n('offline') + n('no_position')) }]} />
          <div className="mt-8"><LiveFleet vehicles={vehicles} places={places} now={now} /></div>
        </>}
    </>
  );
}
