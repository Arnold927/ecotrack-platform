export const dynamic = 'force-dynamic';

// A few lines in the server log when a browser reports a hydration mismatch. Capped so it cannot be used to fill the log.
let windowStart = 0, count = 0;
export async function POST(req: Request) {
  const now = Date.now();
  if (now - windowStart > 60_000) { windowStart = now; count = 0; }
  if (++count > 20) return new Response(null, { status: 204 });
  try {
    const raw = (await req.text()).slice(0, 4000);
    const d = JSON.parse(raw) as Record<string, unknown>;
    const s = (v: unknown, n = 120) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, n);
    const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 6).map((x) => s(x, 80)) : []);
    console.warn('[hydration]', JSON.stringify({ msg: s(d.msg, 160), path: s(d.path, 120), net: s(d.net, 10), visible: s(d.visible, 10), theme: s(d.theme, 6), width: Number(d.w) || null, onlyInBrowser: list(d.onlyLive), onlyInFreshRender: list(d.onlyFresh), shape: d.shape && typeof d.shape === 'object' ? { at: Number((d.shape as Record<string, unknown>).at) || 0, live: s((d.shape as Record<string, unknown>).live, 200), fresh: s((d.shape as Record<string, unknown>).fresh, 200), liveCount: Number((d.shape as Record<string, unknown>).liveCount) || 0, freshCount: Number((d.shape as Record<string, unknown>).freshCount) || 0 } : null, nav: s(d.nav, 20), swControlled: d.controlled === true, ms: Number(d.ms) || null }));
  } catch { /* ignore malformed reports */ }
  return new Response(null, { status: 204 });
}
