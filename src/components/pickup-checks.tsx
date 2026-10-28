import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { ScrollX } from '@/components/page';
import { fmtDateTime } from '@/lib/utils';
import { PICKUP_LABEL, type PickupStatus } from '@/domain/tracking';
import type { PickupRow } from '@/server/fleet/tracking';

export const PICKUP_TONE: Record<PickupStatus, 'ok' | 'danger' | 'warn' | 'neutral'> = { at_place: 'ok', away: 'danger', no_track: 'warn', no_vehicle: 'neutral', no_location: 'neutral' };

const dist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);
const offset = (s: number) => { const a = Math.abs(Math.round(s / 60)); return a < 1 ? 'at the recorded time' : `${a} min ${s < 0 ? 'before' : 'after'} the recorded time`; };

/** One line saying what the check found, in plain words. */
export function pickupDetail(r: Pick<PickupRow, 'status' | 'closestM' | 'offsetSeconds' | 'reference' | 'thresholdM'>): string {
  const what = r.reference === 'client' ? "the client's address" : 'the pickup location';
  switch (r.status) {
    case 'at_place': return `Within ${dist(r.closestM ?? 0)} of ${what}, ${offset(r.offsetSeconds ?? 0)}.`;
    case 'away': return `Came no closer than ${dist(r.closestM ?? 0)} to ${what} (allowed: ${dist(r.thresholdM ?? 0)}).`;
    case 'no_track': return 'The vehicle sent no position within 15 minutes of the pickup, so it cannot be checked.';
    case 'no_vehicle': return 'No vehicle was recorded on this pickup.';
    default: return 'This pickup has no location, and the client has none on file.';
  }
}

export function PickupChecks({ rows, showVehicle = true }: { rows: PickupRow[]; showVehicle?: boolean }) {
  if (rows.length === 0) return <p className="rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted">No pickups in this period.</p>;
  return (
    <ScrollX label="Pickups checked against the vehicle track" className="rounded-md border border-line bg-surface">
      <table className="w-full min-w-[40rem] text-sm">
        <thead className="bg-sunken text-left text-muted"><tr><th className="px-3 py-2 font-medium">Pickup</th><th className="px-3 py-2 font-medium">When</th>{showVehicle && <th className="px-3 py-2 font-medium">Vehicle</th>}<th className="px-3 py-2 font-medium">Check</th><th className="px-3 py-2 font-medium">Detail</th></tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-3 py-2"><Link href={`/collections/${r.id}`} className="num text-primary underline dark:text-ink">{r.code}</Link>{r.who && <span className="block text-muted">{r.who}</span>}</td>
              <td className="num px-3 py-2">{fmtDateTime(r.collectedAt)}</td>
              {showVehicle && <td className="px-3 py-2">{r.reg ?? <span className="text-muted">None</span>}</td>}
              <td className="px-3 py-2"><Badge tone={PICKUP_TONE[r.status]}>{PICKUP_LABEL[r.status]}</Badge></td>
              <td className="px-3 py-2 text-muted">{pickupDetail(r)}</td>
            </tr>))}
        </tbody>
      </table>
    </ScrollX>
  );
}
