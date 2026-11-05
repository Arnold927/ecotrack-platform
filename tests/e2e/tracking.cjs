/**
 * Vehicle tracking in a real browser, against the demo database (needs the seeded demo data and DEMO_LOGINS=1).
 *   NODE_PATH=<dir with playwright> node tests/e2e/tracking.cjs [baseUrl]
 * Covers only the tracking screens: live map, playback, activity report, depots and dumpsites, tracker keys on a vehicle, the check on a
 * pickup, who may open them, and an accessibility and sideways-scroll check of each in light and dark at desktop and phone width.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.argv[2] || 'http://localhost:9002', PW = 'EcoTrack#2026';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const SHOTS = process.env.SHOTS_DIR || '';
let failed = 0; const ok = (name, cond, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!cond) failed++; };
const path = (p) => new URL(p.url()).pathname;

async function login(browser, email, vp = { width: 1280, height: 900 }, theme) {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block' });
  if (theme) await ctx.addInitScript((t) => { try { localStorage.setItem('et_theme', t); } catch {} }, theme);
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(String(e).slice(0, 160)));
  await p.goto(BASE + '/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
  return { ctx, p };
}
const settle = (p) => p.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});

(async () => {
  const browser = await chromium.launch();
  const { ctx, p } = await login(browser, 'administrator@ecotrack.test');

  console.log('--- menu and live map');
  await p.goto(BASE + '/fleet'); await settle(p);
  const menu = await p.locator('aside a[href^="/fleet"]').evaluateAll((e) => e.map((a) => a.textContent.trim()));
  ok('the Fleet menu has Live map, Vehicle activity and Depots and dumpsites', ['Live map', 'Vehicle activity', 'Depots and dumpsites'].every((x) => menu.some((m) => m.includes(x))), menu.join(' | '));
  await p.goto(BASE + '/fleet/live'); await settle(p);
  ok('the live map page opens', (await p.locator('h1').innerText()) === 'Live map');
  ok('all three vehicles are listed', (await p.locator('ul[aria-label=Vehicles] > li').count()) === 3);
  ok('a vehicle with no tracker says so', /No tracker, and the driver has not shared a position/.test(await p.locator('ul[aria-label=Vehicles]').innerText()));
  ok('the map is drawn', (await p.locator('.leaflet-container').count()) === 1);
  ok('depot and dumpsite circles are on the map', (await p.locator('.leaflet-container path.leaflet-interactive').count()) >= 2);
  const chips = await p.locator('[role=group][aria-label="Show vehicles"] button').allInnerTexts();
  ok('there are filter buttons with counts', chips.length >= 2 && /All\s*3/.test(chips[0]), chips.join(' | '));
  await p.locator('[role=group][aria-label="Show vehicles"] button').nth(1).click();
  ok('choosing one narrows the list', (await p.locator('ul[aria-label=Vehicles] > li').count()) < 3);
  await p.locator('[role=group][aria-label="Show vehicles"] button').first().click();
  await p.getByRole('button', { name: 'Refresh' }).click();
  ok('Refresh works without an error', p.errors.length === 0, p.errors.join(' '));

  console.log('--- a tracker reporting, live');
  await p.goto(BASE + '/fleet'); await settle(p);
  const kdk = await p.locator('a[href^="/fleet/"]', { hasText: 'KDK 482T' }).first().getAttribute('href');
  const vid = kdk.split('/').pop();
  await p.goto(BASE + kdk); await settle(p);
  ok('the vehicle page has a Tracker section with the demo tracker', /VWM-T01/.test(await p.locator('main').innerText()));
  const now = new Date().toISOString();
  const r1 = await ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': 'evk_demo_tracker_key_t01' }, data: { device: 'VWM-T01', at: now, lat: -1.2185, lon: 36.9105, speedKmh: 42, ignition: true } });
  ok('the demo tracker key is accepted', r1.status() === 200 && (await r1.json()).accepted === 1, String(r1.status()));
  const r2 = await ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': 'evk_demo_tracker_key_t01' }, data: { device: 'VWM-T01', at: now, lat: -1.2185, lon: 36.9105 } });
  ok('sending the same position again is not counted twice', (await r2.json()).duplicates === 1);
  const r3 = await ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': 'evk_wrong' }, data: { device: 'VWM-T01', lat: -1.2, lon: 36.9 } });
  ok('a wrong key is refused', r3.status() === 401);
  const r4 = await ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': 'evk_demo_tracker_key_t01' }, data: { device: 'VWM-T01', lat: 99, lon: 36.9 } });
  ok('nonsense is refused with a reason', r4.status() === 400 && /Invalid position/.test(await r4.text()));
  const r5 = await ctx.request.post(BASE + '/api/fleet/device', { data: { device: 'VWM-T01', lat: -1.2, lon: 36.9 } });
  ok('no key at all is refused', r5.status() === 401);
  await p.goto(BASE + '/fleet/live'); await settle(p);
  const card = p.locator('ul[aria-label=Vehicles] > li', { hasText: 'KDK 482T' });
  ok('the live map now shows that vehicle moving at 42 km/h', /Moving/.test(await card.innerText()) && /42 km\/h/.test(await card.innerText()), (await card.innerText()).replace(/\n/g, ' | '));

  console.log('--- playback of a recorded day');
  await p.goto(BASE + `/fleet/reports?vehicle=${vid}&from=${new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10)}&to=${new Date().toISOString().slice(0, 10)}`); await settle(p);
  const replay = p.locator('a:has-text("Replay")').first();
  ok('the report offers a replay for a day with data', (await replay.count()) === 1);
  await Promise.all([p.waitForURL(/\/track\?date=/, { timeout: 30000 }), replay.click()]); await settle(p);
  ok('the track page opens', /\/track\?date=/.test(p.url()));
  const slider = p.locator('input[type=range]');
  ok('there is a slider through the day', (await slider.count()) === 1);
  const max = Number(await slider.getAttribute('max'));
  ok('the track has many positions', max > 50, `max ${max}`);
  await p.getByRole('button', { name: 'Play replay' }).click();
  await p.waitForTimeout(1500);
  const v1 = Number(await slider.inputValue());
  ok('Play moves the slider', v1 > 0, `at ${v1}`);
  await p.getByRole('button', { name: 'Pause replay' }).click();
  const hold = Number(await slider.inputValue()); await p.waitForTimeout(700);
  ok('Pause holds it', Number(await slider.inputValue()) === hold);
  await p.getByRole('button', { name: '25×' }).click();
  ok('the speed buttons say which is chosen', (await p.getByRole('button', { name: '25×' }).getAttribute('aria-pressed')) === 'true');
  await p.getByRole('button', { name: 'Back to the start' }).click();
  ok('Start goes back to the beginning', Number(await slider.inputValue()) === 0);
  await slider.fill(String(Math.floor(max / 2)));
  ok('dragging the slider moves the clock', /\d\d:\d\d:\d\d/.test(await p.locator('p.num').first().innerText()));
  const stopBtn = p.getByRole('button', { name: /Show the stop at/ }).first();
  if (await stopBtn.count()) { await stopBtn.click(); ok('Show on a stop jumps the slider there', Number(await slider.inputValue()) !== Math.floor(max / 2)); }
  ok('stops are listed with where they were', (await p.locator('#stops-h').count()) === 1);
  ok('the pickups for the day are listed with a check', /Vehicle was there|Vehicle was elsewhere|No tracking data/.test(await p.locator('main').innerText()));
  ok('no script errors on the track page', p.errors.length === 0, p.errors.join(' '));

  console.log('--- the activity report');
  await p.goto(BASE + '/fleet/reports?from=' + new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10)); await settle(p);
  ok('it opens with a table of vehicles', (await p.locator('table').first().locator('tbody tr').count()) >= 2);
  ok('it shows distance and speeding totals', /Distance/.test(await p.locator('main').innerText()) && /Speeding events/.test(await p.locator('main').innerText()));
  const csv = await ctx.request.get(await p.locator('a:has-text("Download CSV")').getAttribute('href').then((h) => BASE + h));
  const csvText = await csv.text();
  ok('the CSV downloads with a header and a row per vehicle', csv.status() === 200 && /^﻿?"Vehicle","From","To"/.test(csvText) && csvText.split('\r\n').length >= 3, csvText.split('\r\n')[0].slice(0, 60));
  ok('the pickup section shows a result summary', (await p.locator('ul[aria-label="Pickup checks, by result"] li').count()) >= 1);
  ok('a pickup the vehicle never reached is flagged', /Vehicle was elsewhere/.test(await p.locator('main').innerText()));
  await p.locator('#vehicle').selectOption(vid); await p.getByRole('button', { name: 'Show report' }).click(); await settle(p);
  ok('choosing a vehicle gives its day by day', (await p.locator('h2', { hasText: 'day by day' }).count()) === 1);
  await p.goto(BASE + '/fleet/reports?from=2020-01-01&to=2020-12-31'); await settle(p);
  ok('too long a range is explained, not a crash', /at most 31 days/.test(await p.locator('main').innerText()));
  await p.goto(BASE + '/fleet/reports?from=junk&to=junk'); await settle(p);
  ok('junk dates fall back to the last 7 days', (await p.locator('h1').innerText()) === 'Vehicle activity');

  console.log('--- the check on a single pickup');
  await p.goto(BASE + '/fleet/reports?pickups=all&from=' + new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10)); await settle(p);
  const awayRow = p.locator('tr', { hasText: 'Vehicle was elsewhere' }).first();
  await Promise.all([p.waitForURL(/\/collections\//, { timeout: 30000 }), awayRow.locator('a').first().click()]); await settle(p);
  ok('the pickup page says where the vehicle was', /Where the vehicle was/.test(await p.locator('main').innerText()) && /Vehicle was elsewhere/.test(await p.locator('main').innerText()));

  console.log('--- depots and dumpsites');
  await p.goto(BASE + '/fleet/places'); await settle(p);
  ok('the two demo places are listed', (await p.locator('ul.divide-y > li:has-text("Kisauni depot")').count()) === 1 && (await p.locator('ul.divide-y > li:has-text("Mombasa mainland dumpsite")').count()) === 1);
  await p.getByRole('button', { name: 'Add a place' }).first().click();
  const dlg = p.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Add place' }).click();
  await dlg.getByText('Check the highlighted fields').waitFor({ timeout: 15000 });
  ok('an empty form says what is missing', /Required/.test(await dlg.innerText()) && /Enter a number/.test(await dlg.innerText()));
  await dlg.getByLabel('Name').fill('Test transfer yard'); await dlg.getByLabel('Kind').selectOption('other'); await dlg.getByLabel('Radius (metres)').fill('150'); await dlg.getByLabel('Latitude').fill('-1.25'); await dlg.getByLabel('Longitude').fill('36.88');
  await dlg.getByRole('button', { name: 'Add place' }).click();
  await p.locator('ul.divide-y > li:has-text("Test transfer yard")').waitFor({ timeout: 15000 });
  ok('a new place is added', true);
  const row = p.locator('ul.divide-y > li:has-text("Test transfer yard")');
  await row.getByRole('button', { name: 'Edit' }).click();
  await p.getByRole('dialog').getByLabel('Radius (metres)').fill('99999'); await p.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await p.waitForTimeout(800);
  ok('a radius that is too large is refused', (await p.getByRole('dialog').count()) === 1 && /5,000|at most/i.test(await p.getByRole('dialog').innerText()));
  await p.keyboard.press('Escape');
  await p.locator('ul.divide-y > li:has-text("Test transfer yard")').getByRole('button', { name: 'Remove' }).click();
  await p.waitForFunction(() => !document.querySelector('main')?.innerText.includes('Test transfer yard'), null, { timeout: 15000 });
  ok('a place can be removed', true);

  console.log('--- tracker keys on a vehicle');
  await p.goto(BASE + kdk); await settle(p);
  await p.getByRole('button', { name: 'Add a tracker' }).click();
  let d2 = p.getByRole('dialog');
  await d2.getByLabel('Tracker number').fill('a b'); await d2.getByRole('button', { name: 'Add tracker' }).click(); await p.waitForTimeout(600);
  ok('a bad tracker number is refused', /Use letters, numbers/.test(await p.getByRole('dialog').innerText()));
  await d2.getByLabel('Tracker number').fill('E2E-777'); await d2.getByRole('button', { name: 'Add tracker' }).click();
  const keyEl = p.locator('code', { hasText: /^evk_/ }); await keyEl.waitFor({ timeout: 15000 });
  const key1 = (await keyEl.innerText()).trim();
  ok('the new tracker gets a key, shown once', /^evk_[A-Za-z0-9_-]{20,}$/.test(key1));
  ok('the key dialog explains how to send positions', /POST \/api\/fleet\/device/.test(await p.getByRole('dialog').innerText()));
  await p.getByRole('button', { name: 'Done' }).click();
  const send = (k, dev = 'E2E-777') => ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': k }, data: { device: dev, lat: -1.23, lon: 36.9, at: new Date().toISOString() } });
  ok('that key works for that tracker', (await send(key1)).status() === 200);
  ok('but not for another tracker number', (await send(key1, 'VWM-T01')).status() === 401);
  const li = p.locator('ul.divide-y > li:has-text("E2E-777")'); await li.waitFor();
  await p.reload(); await settle(p);
  ok('the page says it has reported', /reported/.test(await p.locator('ul.divide-y > li:has-text("E2E-777")').innerText()) && !/has not reported yet/.test(await p.locator('ul.divide-y > li:has-text("E2E-777")').innerText()));
  await p.locator('ul.divide-y > li:has-text("E2E-777")').getByRole('button', { name: 'New key' }).click();
  const k2el = p.locator('code', { hasText: /^evk_/ }); await k2el.waitFor({ timeout: 15000 });
  const key2 = (await k2el.innerText()).trim();
  await p.getByRole('button', { name: 'Done' }).click();
  ok('a new key is different', key2 !== key1);
  ok('the old key stops working', (await send(key1)).status() === 401);
  ok('the new key works', (await send(key2)).status() === 200);
  await p.locator('ul.divide-y > li:has-text("E2E-777")').getByRole('button', { name: 'Switch off' }).click();
  await p.locator('ul.divide-y > li:has-text("E2E-777")').getByText('Switched off').waitFor({ timeout: 15000 });
  ok('a switched-off tracker is refused', (await send(key2)).status() === 401);
  await p.locator('ul.divide-y > li:has-text("E2E-777")').getByRole('button', { name: 'Remove' }).click();
  await p.waitForFunction(() => !document.querySelector('main')?.innerText.includes('E2E-777'), null, { timeout: 15000 });
  ok('a tracker can be removed', true);
  await ctx.close();

  console.log('--- who can open these screens');
  const pages = ['/fleet/live', '/fleet/reports', '/fleet/places', `/fleet/${vid}/track`];
  for (const [email, expect] of [['fleet@ecotrack.test', true], ['collector@ecotrack.test', false], ['client@ecotrack.test', false], ['accountant@ecotrack.test', false], ['recycler@ecotrack.test', false]]) {
    const a = await login(browser, email);
    const out = [];
    for (const h of pages) { await a.p.goto(BASE + h); await a.p.waitForLoadState('domcontentloaded'); const heads = await a.p.locator('h1').allInnerTexts().catch(() => []); out.push(path(a.p) === h && !/no access|not found|sign in/i.test(heads.join(' '))); }
    ok(`${email.split('@')[0]} ${expect ? 'can' : 'cannot'} open them`, expect ? out.every(Boolean) : out.every((x) => !x), out.join(','));
    const ep = await a.ctx.request.post(BASE + '/api/fleet/device', { headers: { 'x-api-key': 'evk_demo_tracker_key_t01' }, data: { device: 'VWM-T01', lat: -1.2, lon: 36.9 } });
    if (email === 'collector@ecotrack.test') ok('a signed-in user needs the tracker key anyway, not their session', ep.status() === 200);
    await a.ctx.close();
  }
  const anon = await browser.newContext(); const ar = await anon.request.get(BASE + '/fleet/live', { maxRedirects: 0 });
  ok('signed out, the live map sends you to sign in', ar.status() >= 300 && ar.status() < 400 && /login/.test(ar.headers().location || ''), String(ar.status()));
  const ex = await anon.request.get(BASE + '/api/export/vehicle-activity');
  ok('signed out, the CSV is refused', ex.status() === 401);
  await anon.close();

  console.log('--- accessibility and layout of each new screen');
  const checks = [['/fleet/live'], ['/fleet/reports'], ['/fleet/places'], [`/fleet/${vid}/track?date=${new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10)}`], [kdk]];
  const bad = [];
  for (const theme of ['light', 'dark']) for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 800 }]]) {
    const a = await login(browser, 'administrator@ecotrack.test', vp, theme);
    for (const [h] of checks) {
      await a.p.goto(BASE + h); await settle(a.p);
      const over = await a.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) bad.push(`${name}/${theme} ${h} scrolls sideways +${over}px`);
      await a.p.evaluate(AXE);
      const v = await a.p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }).then((x) => x.violations.map((q) => `${q.id}: ${q.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`)));
      v.forEach((m) => bad.push(`${name}/${theme} ${h} ${m}`));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await a.p.screenshot({ path: `${SHOTS}/${name}-${theme}-${h.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png` }); }
    }
    await a.ctx.close();
  }
  ok('no accessibility violations and no sideways scrolling on the new screens', bad.length === 0, bad.slice(0, 6).join(' || '));
  if (bad.length) console.log(bad.join('\n'));

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
