'use client';
import * as React from 'react';

/** While a route is running and this page is open, sends the driver's position every 30 seconds so the office can see the vehicle. */
export function PositionReporter() {
  React.useEffect(() => {
    if (!('geolocation' in navigator)) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition((p) => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      fetch('/api/fleet/position', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lat: p.coords.latitude, lon: p.coords.longitude }) }).catch(() => {});
    }, () => {}, { enableHighAccuracy: true, maximumAge: 15_000 });
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  return null;
}
