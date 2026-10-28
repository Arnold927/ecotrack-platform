/**
 * Pretends to be a vehicle tracker, so the live map can be seen moving without any hardware.
 *   npm run demo:tracker -- --url http://localhost:3000 --key evk_demo_tracker_key_t01 --device VWM-T01 [--every 5] [--speed 40]
 * Drives a loop around Kasarani and sends one position every few seconds, with the engine state and speed. Press Ctrl+C to stop.
 */
import { parseArgs } from './_args';

const { values } = parseArgs(process.argv.slice(2));
const arg = (k: string) => values[k];

const url = (arg('url') ?? 'http://localhost:3000').replace(/\/$/, '');
const key = arg('key') ?? 'evk_demo_tracker_key_t01';
const device = arg('device') ?? 'VWM-T01';
const every = Math.max(1, Number(arg('every') ?? 5));
const kmh = Math.max(5, Number(arg('speed') ?? 40));

const loop = [[-1.2268, 36.8982], [-1.2185, 36.9105], [-1.2002, 36.9210], [-1.2093, 36.8880], [-1.2268, 36.8982]] as const;
const km = (a: readonly number[], b: readonly number[]) => Math.hypot((a[0] - b[0]) * 111.195, (a[1] - b[1]) * 111.195 * Math.cos((a[0] * Math.PI) / 180));

let leg = 0, along = 0;
async function tick() {
  const [a, b] = [loop[leg], loop[leg + 1]];
  const len = km(a, b);
  along += (kmh * every) / 3600;
  if (along >= len) { along = 0; leg = (leg + 1) % (loop.length - 1); }
  const f = Math.min(1, along / len);
  const body = { device, at: new Date().toISOString(), lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, speedKmh: Math.round(kmh * (0.9 + Math.random() * 0.2)), ignition: true };
  try {
    const res = await fetch(`${url}/api/fleet/device`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify(body) });
    console.log(new Date().toLocaleTimeString(), res.status, await res.text());
  } catch (e) { console.log('Could not reach', url, String(e)); }
}
console.log(`Sending positions for ${device} to ${url} every ${every} s at about ${kmh} km/h. Ctrl+C to stop.`);
void tick(); setInterval(tick, every * 1000);
