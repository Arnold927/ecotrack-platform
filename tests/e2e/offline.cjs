/**
 * Weak and missing connections, in a real browser against a production build (the service worker only runs in production).
 *   node tests/e2e/offline.cjs [baseUrl]
 * For the map checks start a tile server and build with NEXT_PUBLIC_MAP_TILE_URL pointing at it; set TILES=http://localhost:9100 to run them.
 * Exits 1 if anything fails.
 */
const { chromium } = require('playwright');
const net = require('net'), http = require('http');
const TARGET = new URL(process.argv[2] || 'http://localhost:9002'), PW = 'EcoTrack#2026', TILES = process.env.TILES || '';
const BASE = 'http://localhost:9210'; // the app, reached through a proxy we can switch off
// Playwright's offline switch does not reach the service worker, so to really lose the connection we stop the proxy (and the tile server).
function link(port, make) {
  const conns = new Set(); let srv = null;
  const up = () => new Promise((res) => { srv = make(conns); srv.listen(port, '127.0.0.1', res); });
  const down = () => new Promise((res) => { if (!srv) return res(); srv.close(); conns.forEach((c) => c.destroy()); srv = null; res(); });
  return { up, down };
}
const proxy = link(9210, (conns) => net.createServer((c) => {
  const u = net.connect(+TARGET.port, TARGET.hostname); conns.add(c); conns.add(u); c.pipe(u); u.pipe(c);
  const done = () => { c.destroy(); u.destroy(); conns.delete(c); conns.delete(u); }; c.on('error', done); u.on('error', done); c.on('close', done); u.on('close', done);
}));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const tiles = link(9100, (conns) => { const s = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'image/png', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }); r.end(PNG); }); s.on('connection', (c) => { conns.add(c); c.on('close', () => conns.delete(c)); }); return s; });
async function offline(ctx) { await ctx.setOffline(true); await proxy.down(); await tiles.down(); }
async function online(ctx) { await proxy.up(); await tiles.up(); await ctx.setOffline(false); }
let fail = 0; const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${extra ? '  ' + extra : ''}`); if (!c) fail++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(b, email, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'allow', ...opts }); const p = await ctx.newPage(); p.setDefaultTimeout(60000);
  await p.goto(BASE + '/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login')), p.click('button[type=submit]')]);
  return [ctx, p];
}
const cacheKeys = (p, prefix) => p.evaluate(async (pre) => { const out = []; for (const k of await caches.keys()) if (k.startsWith(pre)) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname + (new URL(r.url).search || '')); } return out; }, prefix);

async function slow(b, name, latency, kbps) {
  // Throttled from the first request, with nothing cached, like a first visit on a bad connection.
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); p.setDefaultTimeout(180000);
  const cdp = await ctx.newCDPSession(p); await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  let bytes = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: (kbps * 1024) / 8, uploadThroughput: (kbps * 1024) / 8 });
  const step = async (label, fn) => { bytes = 0; const t0 = Date.now(); await fn(); const s = (Date.now() - t0) / 1000; console.log(`      ${name}: ${label} ${s.toFixed(1)}s, ${(bytes / 1024).toFixed(0)} KB`); return s; };
  let s = await step('sign-in page ready', async () => { await p.goto(BASE + '/login', { waitUntil: 'load' }); await p.waitForSelector('input[name=email]'); });
  ok(s < 45, `${name}: the sign-in page is usable in under 45 s`, `${s.toFixed(1)} s`);
  s = await step('sign in and reach the first screen', async () => { await p.fill('input[name=email]', 'collector@ecotrack.test'); await p.fill('input[name=password]', PW); await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login')), p.click('button[type=submit]')]); await p.waitForSelector('main h1'); });
  ok(s < 60, `${name}: signing in reaches the first screen in under 60 s`, `${s.toFixed(1)} s`);
  s = await step('Collect screen ready to use', async () => { await p.goto(BASE + '/collect', { waitUntil: 'load' }); await p.waitForSelector('main h1'); await p.waitForSelector('label:has-text("Recyclable")'); });
  ok(s < 60, `${name}: the Collect screen is ready in under 60 s`, `${s.toFixed(1)} s`);
  await ctx.close();
}

(async () => {
  await proxy.up(); await tiles.up();
  const b = await chromium.launch();

  console.log('--- slow connections');
  await slow(b, 'slow 3G (400 kbps, 400 ms)', 400, 400);
  await slow(b, '2G (100 kbps, 800 ms)', 800, 100);

  console.log('--- offline: collector');
  let [ctx, p] = await login(b, 'collector@ecotrack.test');
  await p.goto(BASE + '/collect'); await p.waitForSelector('main h1');
  await p.evaluate(() => navigator.serviceWorker.ready); await sleep(500);
  // the page-warm runs when the browser is idle, a few seconds after the first page
  for (let i = 0; i < 30; i++) { if ((await cacheKeys(p, 'ecotrack-pages-')).length >= 3) break; await sleep(1000); }
  const saved = await cacheKeys(p, 'ecotrack-pages-');
  ok(saved.includes('/collect'), 'Collect page is saved on the phone', saved.join(' '));
  ok(saved.length >= 3, 'other field pages are saved ahead of time', `${saved.length} pages`);
  ok(!saved.some((s) => /^\/(finance|hr|admin|payroll)/.test(s)), 'finance, HR and admin pages are never saved');

  await offline(ctx);
  await p.goto(BASE + '/collect', { waitUntil: 'domcontentloaded' });
  ok(await p.locator('main h1').first().isVisible(), 'Collect opens with no connection', await p.locator('main h1').first().innerText().catch(() => ''));
  await p.waitForSelector('button:has-text("Save pickup")', { timeout: 20000 });
  ok(/Offline/.test(await p.locator('button[aria-label*="ffline"], button[aria-label*="synced"]').first().getAttribute('aria-label').catch(() => '')), 'the sync indicator says offline');
  await p.locator('label:has-text("Recyclable")').first().click();
  await p.fill('#kg', '12.5');
  await p.selectOption('#client', { index: 1 });
  await p.click('button:has-text("Save pickup")');
  await p.waitForSelector('text=Saved on this phone', { timeout: 15000 }).then(() => ok(true, 'a pickup is stored on the phone while offline')).catch(() => ok(false, 'a pickup is stored on the phone while offline'));
  const waiting = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('ecotrack-offline'); r.onsuccess = () => { const t = r.result.transaction('queue').objectStore('queue').count(); t.onsuccess = () => res(t.result); }; r.onerror = () => res(-1); }));
  ok(waiting >= 1, 'the pickup is waiting in the offline queue', `${waiting} waiting`);

  await p.goto(BASE + '/finance', { waitUntil: 'domcontentloaded' }).catch(() => {});
  ok(await p.locator('h1:has-text("You are offline")').count() > 0, 'a page that was not saved shows the offline page, not an error', (await p.locator('body').innerText()).slice(0, 80).replace(/\n/g, ' '));
  ok(await p.locator('a:has-text("Collect")').count() > 0, 'the offline page lists what is saved');

  await online(ctx);
  await p.goto(BASE + '/collect'); await p.waitForTimeout(500);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  let left = waiting; for (let i = 0; i < 20 && left > 0; i++) { await sleep(1000); left = await p.evaluate(() => new Promise((res) => { const r = indexedDB.open('ecotrack-offline'); r.onsuccess = () => { const t = r.result.transaction('queue').objectStore('queue').count(); t.onsuccess = () => res(t.result); }; })); }
  ok(left === 0, 'the queued pickup syncs when the connection returns', `${left} left`);
  await ctx.close();

  console.log('--- offline: forms');
  [ctx, p] = await login(b, 'resident@ecotrack.test');
  await p.goto(BASE + '/community/report'); await p.waitForSelector('form');
  await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
  await offline(ctx);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.fill('textarea', 'Overflowing bin near the market, offline test').catch(() => {});
  const text = p.locator('input[name=locationText], input[name=location]').first(); if (await text.count()) await text.fill('Market road').catch(() => {});
  await p.locator('form button[type=submit]').first().click();
  await p.waitForTimeout(2500);
  const body = await p.locator('body').innerText();
  ok(/No connection/.test(body), 'submitting with no connection says so and keeps the form', (body.match(/Something went wrong[^.]*/) || [''])[0]);
  ok(!/Something went wrong|Application error/.test(body), 'no error page appears');
  ok(await p.locator('form').count() > 0, 'the form is still on screen');
  await p.click('button[aria-label="Account menu"]'); await p.click('text=Sign out'); await p.waitForTimeout(2000);
  const after = await p.locator('body').innerText();
  ok(/No connection/.test(after) && !/Something went wrong/.test(after), 'signing out with no connection says so instead of crashing');
  await online(ctx); await ctx.close();

  if (TILES) {
    console.log('--- offline: maps');
    [ctx, p] = await login(b, 'administrator@ecotrack.test', { viewport: { width: 1100, height: 800 } });
    await p.goto(BASE + '/facilities'); await p.waitForSelector('.leaflet-tile-loaded', { timeout: 30000 });
    const online = await p.locator('.leaflet-tile-loaded').count();
    ok(online > 0, 'tiles load from the configured provider', `${online} tiles`);
    await p.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
    const kept = (await cacheKeys(p, 'ecotrack-tiles-')).length;
    ok(kept >= online, 'tiles that were looked at are kept', `${kept} kept`);
    const btn = p.locator('button:has-text("Save this map for offline")');
    ok(await btn.count() === 1, 'the save-for-offline button is offered with a configured provider');
    await btn.click(); await p.waitForSelector('button:has-text("Saved")', { timeout: 60000 });
    const more = (await cacheKeys(p, 'ecotrack-tiles-')).length;
    ok(more > kept, 'saving the map keeps more tiles', `${more} kept`);
    await offline(ctx);
    await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await p.waitForTimeout(4000);
    const off = await p.locator('.leaflet-tile-loaded').count();
    ok(off > 0, 'the map still shows its background with no connection', `${off} tiles`);
    ok(await p.locator('text=map background could not load').count() === 0, 'no "could not load" notice when saved tiles are available');
    await ctx.close();
  }
  await proxy.down(); await tiles.down(); await b.close(); console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
