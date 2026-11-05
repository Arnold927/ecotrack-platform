/* EcoImpact service worker: keeps the field screens and the maps people have looked at working with weak or no signal. */
const VERSION = 'v3';
const SHELL = `ecotrack-shell-${VERSION}`;   // the offline page
const PAGES = `ecotrack-pages-${VERSION}`;   // field pages saved for offline use
const STATIC = `ecotrack-static-${VERSION}`; // built scripts and styles
const TILES = `ecotrack-tiles-${VERSION}`;   // map tiles that have been looked at
const KEEP = [SHELL, PAGES, STATIC, TILES];
const OFFLINE_URL = '/offline';
const MAX_PAGES = 60, MAX_TILES = 1500;
let tilePuts = 0;
const SLOW_MS = 6000; // with a saved copy to show, give the network this long before using it

// Only these are saved. Keep in step with src/lib/offline/pages.ts.
const FIELD = ['collect', 'collections', 'facilities', 'routes', 'bins', 'community', 'portal', 'help'];
const isField = (p) => FIELD.some((x) => p === '/' + x || p.startsWith('/' + x + '/'));
const isTile = (url) => /\/\d{1,2}\/\d+\/\d+(@2x)?\.(png|jpe?g|webp)$/i.test(url.pathname);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll([OFFLINE_URL])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trim(cacheName, max) {
  const c = await caches.open(cacheName); const keys = await c.keys();
  if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max + Math.ceil(max / 10)).map((k) => c.delete(k)));
}

/** Fetch a page and keep a copy. Redirects (such as a sign-in bounce) and errors are never kept. */
async function fetchAndKeep(req) {
  const r = await fetch(req);
  if (r.ok && !r.redirected && r.type === 'basic') { const c = await caches.open(PAGES); await c.put(new Request(req.url), r.clone()); trim(PAGES, MAX_PAGES); }
  return r;
}

// Keep in step with DEFAULT_SUPPORT_PHONE and DEFAULT_SUPPORT_PHONE_2 in src/lib/support.ts. A phone call works with no data, so it belongs on this page.
const SUPPORT = { show: '0759 657 590', tel: '+254759657590', show2: '0724 406 054', tel2: '+254724406054' };
const GUIDE = '/help/field';
const LABEL = { collect: 'Collect', collections: 'Collections', facilities: 'Facilities', routes: 'Routes', bins: 'Smart bins', community: 'Your neighbourhood', portal: 'Your account' };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * What to show when a page is not saved and there is no signal. It is plain HTML on purpose: the app's own offline route cannot be shown
 * at another address, because the app would try to start itself from the wrong page and show an error.
 */
async function offlinePage() {
  let top = [], more = 0, guide = false;
  try {
    const c = await caches.open(PAGES); const paths = [...new Set((await c.keys()).map((k) => new URL(k.url).pathname))].sort();
    top = paths.filter((p) => p.split('/').length === 2 && p !== '/help'); guide = paths.includes(GUIDE);
    more = paths.length - top.length - (guide ? 1 : 0) - (paths.includes('/help') ? 1 : 0);
  } catch { /* no list */ }
  const items = top.map((p) => `<li><a href="${esc(p)}">${esc(LABEL[p.slice(1)] || p)}</a></li>`).join('') + (guide ? `<li><a href="${GUIDE}">Field guide: working with no signal</a></li>` : '');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · EcoImpact</title>
<style>:root{color-scheme:light dark;--bg:#f3f5f7;--ink:#13222b;--muted:#51616b;--link:#0f4c5c}@media(prefers-color-scheme:dark){:root{--bg:#0b1419;--ink:#e8eef1;--muted:#9fb0b9;--link:#e8eef1}}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:26rem;padding:1.5rem;text-align:center}
h1{font-size:1.9rem;margin:.5rem 0}p{color:var(--muted);margin:.5rem 0}ul{list-style:none;padding:0;margin:.5rem 0}li{margin:.35rem 0}a{color:var(--link);font-weight:600;text-underline-offset:4px}</style></head>
<body><main id="main"><h1>You are offline</h1><p>This page was not saved on your phone. Pickups you record on the Collect screen are stored here and sent when you are back online.</p>
${items ? `<p>Saved on this phone:</p><ul>${items}</ul>${more > 0 ? `<p>and ${more} more page${more === 1 ? '' : 's'} you opened recently, such as a route.</p>` : ''}` : '<p>Nothing else is saved on this phone yet. Open the pages you need while you have signal and they will be here next time.</p>'}
<p><a href="javascript:location.reload()">Try again</a></p><p>Need help? <a href="tel:${SUPPORT.tel}">Call ${SUPPORT.show}</a> or <a href="tel:${SUPPORT.tel2}">${SUPPORT.show2}</a></p></main></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

async function pageResponse(e) {
  const req = e.request; const url = new URL(req.url);
  const field = isField(url.pathname);
  const cached = field ? await caches.match(new Request(url.href), { cacheName: PAGES, ignoreVary: true }) : null;
  const net = field ? fetchAndKeep(req) : fetch(req);
  if (field) e.waitUntil(net.catch(() => {}));
  if (!cached) return net.catch(() => offlinePage());
  // A saved copy exists. Prefer fresh, but never make someone on a weak connection wait for it.
  const winner = await Promise.race([net.catch(() => null), new Promise((res) => setTimeout(() => res(null), SLOW_MS))]);
  return winner || cached;
}

async function tileResponse(req) {
  const c = await caches.open(TILES);
  const hit = await c.match(req.url);
  if (hit) return hit;
  try {
    // Ask for it in a form we are allowed to keep (cross-origin images without CORS are opaque and count as several MB each).
    const r = await fetch(new Request(req.url, { mode: 'cors', credentials: 'omit' }));
    if (r.ok) { c.put(req.url, r.clone()); if (++tilePuts % 40 === 0) trim(TILES, MAX_TILES); return r; }
    return r;
  } catch {
    try { return await fetch(req); } catch { return Response.error(); } // shown as a failed tile, which the map reports
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== location.origin) {
    if (req.destination === 'image' && isTile(url)) e.respondWith(tileResponse(req));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  // Built assets never change for a given URL: cache first.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(caches.open(STATIC).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  if (req.mode === 'navigate') e.respondWith(pageResponse(e));
});

// A signed-out device must not keep the last person's pages. Keep only the offline page.
async function forgetPages() {
  await caches.delete(PAGES);
  const c = await caches.open(SHELL);
  for (const k of await c.keys()) if (new URL(k.url).pathname !== OFFLINE_URL) await c.delete(k);
}

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'signed-out') e.waitUntil(forgetPages());
  // Save pages ahead of time, one at a time so a weak connection is not swamped. Only field pages are accepted.
  if (d.type === 'warm' && Array.isArray(d.urls)) {
    e.waitUntil((async () => {
      for (const u of d.urls.slice(0, 24)) {
        try { const url = new URL(u, location.origin); if (url.origin === location.origin && isField(url.pathname)) await fetchAndKeep(new Request(url.href, { credentials: 'same-origin' })); } catch { /* offline: stop quietly */ break; }
      }
    })());
  }
  if (d.type === 'list-pages' && e.source) {
    e.waitUntil(caches.open(PAGES).then(async (c) => e.source.postMessage({ type: 'pages', paths: (await c.keys()).map((k) => new URL(k.url).pathname) })));
  }
});

self.addEventListener('sync', (e) => {
  if (e.tag === 'ecotrack-flush') {
    e.waitUntil(self.clients.matchAll().then((cs) => cs.forEach((c) => c.postMessage({ type: 'flush' }))));
  }
});
