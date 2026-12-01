/**
 * Browser walk through the assurance features, against a running server seeded with the demo data.
 *   NODE_PATH=<dir with playwright> node tests/e2e/assurance.cjs
 * Needs a freshly seeded database (npm run db:reset && npm run db:seed): it confirms a handover and changes a factor, so a second run fails.
 * Covers: the attention list, the registers, bulk import, handover confirmation, verifier code and sign-off, the public check page,
 * the client PDF, report branding, the biodiversity map and file buttons, and refrigerant factors.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:9002', PW = process.env.DEMO_PASSWORD || 'EcoTrack#2026';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };

async function login(browser, who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(BASE + '/login'); await p.fill('input[name=email]', who + '@ecotrack.test'); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
  return { ctx, p, errors };
}
const go = (p, url) => p.goto(BASE + url, { waitUntil: 'networkidle', timeout: 60000 });
const text = (p) => p.locator('main').innerText();

(async () => {
  const browser = await chromium.launch();

  // ---- the organisation: what needs attention, and the registers
  { const { ctx, p, errors } = await login(browser, 'envmanager');
    await go(p, '/environment'); let t = await text(p);
    ok(/Air emission licence \(boiler\) has expired/.test(t), 'dashboard says the expired permit has expired');
    ok(/Effluent discharge licence expires on/.test(t), 'dashboard says the effluent licence expires soon');
    ok(/has gone quiet/.test(t), 'dashboard names the quiet meter');
    ok(/has not confirmed a handover/.test(t), 'dashboard names the unconfirmed handover');
    for (const [url, needle] of [['/ems/legal', 'Effluent discharge licence'], ['/ems/risks', 'Effluent over the licence limit'], ['/ems/documents', 'Environmental policy'], ['/ems/readiness', 'Chemical spill drill'], ['/ems', 'Add the discharge licence conditions']]) {
      await go(p, url); ok((await text(p)).includes(needle), `${url} lists "${needle}"`);
    }
    // bulk import: a bad file is explained row by row, then a good one is saved
    await go(p, '/environment/data');
    const csvBad = 'site,metric,period_start,period_end,quantity,cost_kes,quality,meter,note\nGilgil dairy farm,electricity_grid,2020-01-01,2020-01-31,100,,measured,,\nNowhere,fuel_diesel,2020-01-01,2020-01-31,5,,,,\n';
    await p.getByRole('button', { name: /Import past bills/ }).click();
    await p.setInputFiles('input[type=file][name=file]', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from(csvBad) });
    await p.getByRole('button', { name: /^Import$/ }).click();
    await p.waitForSelector('[role=status]', { timeout: 15000 });
    ok(/Nothing was saved/.test(await p.locator('[role=status]').innerText()) && /Row 3/.test(await p.locator('[role=status]').innerText()), 'a bad CSV is refused with the row number');
    const csvGood = 'site,metric,period_start,period_end,quantity,cost_kes,quality,meter,note\nGilgil dairy farm,electricity_grid,2020-01-01,2020-01-31,100,2500,estimated,,old bill\nGilgil dairy farm,electricity_grid,2020-02-01,2020-02-29,110,,measured,,\n';
    await p.setInputFiles('input[type=file][name=file]', { name: 'good.csv', mimeType: 'text/csv', buffer: Buffer.from(csvGood) });
    await p.getByRole('button', { name: /^Import$/ }).click();
    await p.waitForFunction(() => /2 entries imported/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    ok(/2 entries imported/.test(await p.evaluate(() => document.body.innerText)), 'a good CSV is imported');
    // footprint: a refrigerant has no built-in factor and can be set
    await go(p, '/footprint'); t = await text(p);
    ok(/Refrigerant topped up/.test(t) && /Not set/.test(t), 'footprint lists the refrigerant with "Not set"');
    await p.getByRole('row', { name: /Refrigerant/ }).getByRole('button', { name: 'Set factor' }).click();
    await p.fill('input[name=kgCo2ePerUnit]', '1430'); await p.fill('input[name=source]', 'R134a, IPCC AR4 100-year GWP');
    await p.getByRole('button', { name: 'Save factor' }).click();
    await p.waitForFunction(() => !/Not set/.test(document.querySelector('main').innerText), null, { timeout: 15000 }).catch(() => {});
    await go(p, '/footprint'); ok(!/Not set/.test(await text(p)), 'the refrigerant factor is saved');
    ok(errors.length === 0, 'no script errors for the organisation: ' + errors.join('|')); await ctx.close(); }

  // ---- the receiver confirms a handover
  { const { ctx, p } = await login(browser, 'recycler');
    await go(p, '/handovers'); ok(/Rift Valley Dairies/.test(await text(p)), 'the recycler sees the dairy’s handover');
    await p.getByRole('button', { name: 'Confirm weight' }).first().click();
    await p.fill('input[name=confirmedKg]', '860'); await p.getByRole('button', { name: 'Confirm', exact: true }).click();
    await p.waitForFunction(() => /confirmed/i.test(document.querySelector('main').innerText), null, { timeout: 15000 }).catch(() => {});
    await go(p, '/handovers'); ok(!(await p.getByRole('button', { name: 'Confirm weight' }).count()), 'the confirmed handover leaves the queue of things to confirm');
    await ctx.close(); }

  // ---- a verifier: code from a client, then sign off the dairy's approved report
  let code;
  { const { ctx, p } = await login(browser, 'hotel');
    await go(p, '/environment/access');
    await p.getByRole('button', { name: 'Create a sharing code' }).click();
    await p.selectOption('select[name=access]', 'read');
    await p.getByRole('button', { name: 'Create code' }).click();
    await p.waitForSelector('code', { timeout: 15000 });
    code = (await p.locator('[role=dialog] code').first().innerText()).trim();
    ok(/^ECO-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code), 'the client creates a verifier code');
    await ctx.close(); }
  { const { ctx, p } = await login(browser, 'verifier');
    ok(new URL(p.url()).pathname === '/verification', 'a verifier lands on its queue');
    await p.getByRole('button', { name: /Enter a client’s code/ }).click();
    await p.fill('input[name=code]', code); await p.getByRole('button', { name: 'Link client' }).click();
    await p.waitForFunction(() => /Lakeview Lodge/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    await go(p, '/verification'); ok(/Lakeview Lodge/.test(await text(p)), 'the verifier now lists the hotel as a client');
    ok(/Waiting for you \(1\)/.test(await text(p)), 'one approved report is waiting');
    await p.locator('a[href^="/verification/"]').first().click();
    await p.waitForURL(/\/verification\/[0-9a-f-]+/);
    const reportUrl = new URL(p.url()).pathname;
    ok(/Approved by the organisation/.test(await text(p)), 'the report shows it was approved by the organisation');
    // a read-only role cannot reach the organisation's write pages
    await go(p, '/environment/access'); ok(new URL(p.url()).pathname === '/forbidden', 'a verifier cannot open the access page');
    await go(p, reportUrl);
    await p.getByRole('button', { name: 'Sign as verified' }).click();
    await p.fill('textarea[name=note]', 'Sampled three bills against the figures.'); await p.getByRole('button', { name: 'Sign', exact: true }).click();
    await p.waitForFunction(() => /Verified independently/.test(document.querySelector('main').innerText), null, { timeout: 15000 }).catch(() => {});
    await go(p, reportUrl); ok(/Verified independently/.test(await text(p)), 'the report is signed as verified');
    await ctx.close(); }

  // ---- the consultancy: branding, then the client PDF
  { const { ctx, p } = await login(browser, 'consultant');
    await go(p, '/consultancy/branding');
    await p.setInputFiles('input[type=file][name=file]', { name: 'logo.png', mimeType: 'image/png', buffer: PNG });
    await p.fill('input[name=footerText]', 'GreenAudit Kenya Ltd, Westlands, Nairobi');
    await p.getByRole('button', { name: 'Save branding' }).click();
    await p.waitForFunction(() => document.querySelector('img[alt*="logo"]'), null, { timeout: 15000 }).catch(() => {});
    await go(p, '/consultancy/branding'); ok((await p.locator('img[alt*="logo"]').count()) === 1, 'the saved logo is shown in the preview');
    await go(p, '/consultancy');
    await p.locator('li', { hasText: 'Rift Valley Dairies' }).getByRole('button', { name: 'Open workspace' }).click();
    await p.waitForURL((u) => u.pathname.startsWith('/environment'), { timeout: 30000 });
    await go(p, '/reports'); await p.locator('a[href^="/reports/"]').first().click();
    await p.waitForURL(/\/reports\/[0-9a-f-]+/);
    const id = new URL(p.url()).pathname.split('/').pop();
    const res = await p.request.get(`${BASE}/api/pdf/report/${id}`);
    const buf = await res.body();
    ok(res.status() === 200 && buf.subarray(0, 5).toString() === '%PDF-' && buf.length > 5000, `the client PDF downloads (${buf.length} bytes)`);
    await ctx.close(); }

  // ---- biodiversity: map, coordinates and file buttons
  { const { ctx, p, errors } = await login(browser, 'hotel');
    await go(p, '/biodiversity'); await p.waitForTimeout(1500);
    ok((await p.locator('.leaflet-container').count()) > 0, 'the biodiversity page draws a map');
    ok((await p.getByRole('button', { name: /Attach photo or file/ }).count()) >= 3, 'species records, activities and habitats have attach buttons');
    ok(errors.length === 0, 'no script errors on the biodiversity page: ' + errors.join('|')); await ctx.close(); }

  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
