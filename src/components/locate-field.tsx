'use client';
import * as React from 'react';
import { LocateFixed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

/** Fills hidden lat/lon fields from the phone's location. Optional: the report works without it. */
export function LocateField() {
  const [pos, setPos] = React.useState<{ lat: number; lon: number } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const find = () => {
    if (!navigator.geolocation) { toast.error('This device cannot share its location. Describe the place instead.'); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: Number(p.coords.latitude.toFixed(6)), lon: Number(p.coords.longitude.toFixed(6)) }); setBusy(false); },
      () => { setBusy(false); toast.error('Could not get your location. Describe the place instead.'); },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };
  return (
    <div className="grid gap-2">
      {pos && <><input type="hidden" name="lat" value={pos.lat} /><input type="hidden" name="lon" value={pos.lon} /></>}
      <Button type="button" variant="secondary" onClick={find} loading={busy}><LocateFixed /> {pos ? 'Location added. Update it' : 'Use my location'}</Button>
      {pos && <p className="text-sm text-muted">Pinned at {pos.lat}, {pos.lon}. This helps the county find the spot and send the nearest crew.</p>}
    </div>
  );
}
