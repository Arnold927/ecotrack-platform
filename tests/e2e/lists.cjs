/**
 * Search, filter, sort, paging and export on the list screens, in a real browser against a running server (default http://localhost:9002).
 *   NODE_PATH=<dir with playwright> node tests/e2e/lists.cjs
 * Read-only: it changes nothing in the data.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:9002';
const PASSWORD = process.env.DEMO_PASSWORD || 'EcoTrack#2026';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(browser, email, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  const p = await ctx.newPage();
  await p.goto(BASE + '/login');
  await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASSWORD);
  await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
  return { ctx, p };
}
const rowCount = (p) => p.locator('tbody tr').count();
const summary = async (p) => (await p.locator('[aria-live=polite]').first().textContent().catch(() => '')) || '';
const urlQ = (p) => new URL(p.url()).searchParams;
async function settle(p, ms = 900) { await wait(ms); await p.waitForLoadState('networkidle').catch(() => {}); }

(async () => {
  const browser = await chromium.launch();
  const { ctx, p } = await login(browser, 'administrator@ecotrack.test');

  // ── a server-driven table: collections ──
  await p.goto(BASE + '/collections', { waitUntil: 'networkidle' });
  const total = await p.locator('text=/of [0-9,]+$/').first().textContent().catch(() => '');
  ok('collections: table, search box and pager are there', (await p.locator('[data-table-search]').count()) === 1 && /of\s+[\d,]+/.test(total || ''), total || 'no pager text');
  const firstCode = (await p.locator('tbody tr td').first().textContent())?.trim() || '';
  await p.locator('[data-table-search]').fill(firstCode);
  await settle(p);
  ok('collections: typing in search puts it in the URL and narrows the rows', urlQ(p).get('q') === firstCode && (await rowCount(p)) >= 1 && (await rowCount(p)) <= 5, `q=${urlQ(p).get('q')} rows=${await rowCount(p)}`);
  ok('collections: result count reads "n of N match"', /match/.test(await p.locator('main').innerText()));
  await p.locator('[data-table-search]').fill('zzzz-no-such-thing');
  await settle(p);
  ok('collections: no match shows a clear message and a way out', (await p.getByText('Nothing matches').count()) === 1 && (await p.getByRole('button', { name: /Clear search and filters/ }).count()) === 1);
  await p.getByRole('button', { name: /Clear search and filters/ }).click();
  await settle(p);
  ok('collections: clearing restores the list and the URL', !urlQ(p).get('q') && (await rowCount(p)) > 3);

  await p.selectOption('select[aria-label="Stream"]', 'organic');
  await settle(p);
  const streams = await p.locator('tbody tr').evaluateAll((trs) => trs.map((r) => r.innerText));
  ok('collections: stream filter keeps only that stream', urlQ(p).get('f_stream') === 'organic' && streams.length > 0 && streams.every((t) => /organic/i.test(t)), `${streams.length} rows`);
  await p.getByRole('button', { name: /^Clear/ }).first().click();
  await settle(p);

  await p.selectOption('select[aria-label="Rows per page"]', '10');
  await settle(p);
  ok('collections: page size 10 gives at most 10 rows', urlQ(p).get('size') === '10' && (await rowCount(p)) <= 10);
  const before = await p.locator('tbody tr td').first().textContent();
  if (await p.getByRole('button', { name: 'Next page' }).isEnabled().catch(() => false)) {
    await p.getByRole('button', { name: 'Next page' }).click();
    await settle(p);
    const after = await p.locator('tbody tr td').first().textContent();
    ok('collections: next page shows different rows and keeps the page in the URL', urlQ(p).get('page') === '2' && after !== before);
    await p.getByRole('button', { name: 'First page' }).click(); await settle(p);
    ok('collections: first page goes back', !urlQ(p).get('page'));
  } else ok('collections: has more than one page at size 10', false, 'no next page; seed has too few pickups');

  await p.getByRole('button', { name: /Weight/ }).click(); await settle(p);
  ok('collections: clicking a header sorts on the server', urlQ(p).get('sort') === 'weightKg' && urlQ(p).get('dir') === 'asc');
  await p.getByRole('button', { name: /Weight/ }).click(); await settle(p);
  ok('collections: second click reverses it', urlQ(p).get('dir') === 'desc');

  await p.fill('input[aria-label="Collected from"]', '2001-01-01'); await p.fill('input[aria-label="Collected to"]', '2001-01-02'); await settle(p);
  ok('collections: date range with nothing in it shows no rows', urlQ(p).get('from') === '2001-01-01' && (await p.getByText('Nothing matches').count()) === 1);

  // direct URL = same state (shareable)
  await p.goto(BASE + '/collections?f_stream=organic&size=10&sort=weightKg&dir=desc', { waitUntil: 'networkidle' });
  ok('collections: opening a saved URL restores the filter and sort', (await p.locator('select[aria-label="Stream"]').inputValue()) === 'organic' && (await p.locator('select[aria-label="Rows per page"]').inputValue()) === '10');

  // pressing "/" focuses search
  await p.locator('main').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await p.keyboard.press('/');
  ok('"/" focuses the search box', await p.evaluate(() => document.activeElement?.hasAttribute('data-table-search')));

  // export
  const res = await p.request.get(BASE + '/api/export/collections?f_stream=organic');
  const body = await res.text();
  ok('export: CSV with a header row and only the filtered rows', res.status() === 200 && /text\/csv/.test(res.headers()['content-type']) && body.split('\r\n')[0].includes('Code') && body.split('\r\n').slice(1).every((l) => !l || /organic/.test(l)), `${res.status()}`);
  for (const kind of ['manifests', 'processing', 'audit']) { const r = await p.request.get(`${BASE}/api/export/${kind}`); ok(`export: ${kind} downloads for an administrator`, r.status() === 200, String(r.status())); }
  ok('export: unknown kind is a 404', (await p.request.get(BASE + '/api/export/passwords')).status() === 404);

  // other server-driven pages open and filter
  for (const [path, filterLabel] of [['/manifests', 'Status'], ['/admin/audit', 'Record type']]) {
    await p.goto(BASE + path, { waitUntil: 'networkidle' });
    const sel = p.locator(`select[aria-label="${filterLabel}"]`);
    const opts = await sel.locator('option').count();
    ok(`${path}: has a ${filterLabel} filter with choices`, opts > 1, `${opts} options`);
    if (opts > 1) {
      const v = await sel.locator('option').nth(1).getAttribute('value');
      await sel.selectOption(v); await settle(p);
      ok(`${path}: choosing "${v}" is reflected in the URL`, urlQ(p).get(`f_${filterLabel === 'Record type' ? 'entity' : 'status'}`) === v);
    }
  }

  const rec = await login(browser, 'recycler@ecotrack.test');
  await rec.p.goto(BASE + '/processing', { waitUntil: 'networkidle' });
  const pst = rec.p.locator('select[aria-label="Status"]');
  ok('/processing: recycler has a Status filter with choices', (await pst.locator('option').count()) > 1);
  if ((await pst.locator('option').count()) > 1) { await pst.selectOption({ index: 1 }); await settle(rec.p); ok('/processing: choosing a status reaches the URL', !!urlQ(rec.p).get('f_status')); }
  await rec.ctx.close();

  // card lists
  await p.goto(BASE + '/fleet', { waitUntil: 'networkidle' });
  const cards = await p.locator('main a[href^="/fleet/"]').count();
  if (cards > 0) {
    const reg = (await p.locator('main a[href^="/fleet/"] h3').first().textContent())?.trim() || '';
    await p.locator('[data-table-search]').fill(reg); await wait(300);
    ok('fleet: search narrows the cards', (await p.locator('main a[href^="/fleet/"]').count()) >= 1 && (await p.locator('main a[href^="/fleet/"]').count()) <= cards);
    await p.locator('[data-table-search]').fill('zzzz'); await wait(300);
    ok('fleet: no match explains itself', (await p.getByText('Nothing matches').count()) === 1);
  } else ok('fleet: shows vehicles', false, 'no cards');
  await p.goto(BASE + '/tasks', { waitUntil: 'networkidle' });
  ok('tasks: board keeps its three columns with search and toggles', (await p.locator('section[aria-label="To do"], section[aria-label="In progress"], section[aria-label="Done"]').count()) === 3 && (await p.getByRole('button', { name: 'Overdue' }).count()) === 1);
  await p.getByRole('button', { name: 'Overdue' }).click(); await wait(200);
  ok('tasks: the Overdue toggle is pressed', (await p.getByRole('button', { name: 'Overdue' }).getAttribute('aria-pressed')) === 'true');

  // narrow screens: no sideways scrolling of the page
  await ctx.close();
  const m = await login(browser, 'administrator@ecotrack.test', { width: 390, height: 800 });
  for (const path of ['/collections', '/manifests', '/finance/invoices', '/fleet', '/tasks', '/admin/users']) {
    await m.p.goto(BASE + path, { waitUntil: 'networkidle' });
    const over = await m.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(`phone width: ${path} does not scroll sideways`, over <= 1, `${over}px too wide`);
  }
  await m.ctx.close();

  // roles
  const acc = await login(browser, 'accountant@ecotrack.test');
  await acc.p.goto(BASE + '/finance/invoices', { waitUntil: 'networkidle' });
  const bal = await acc.p.locator('tfoot').count();
  ok('invoices: footer carries the totals of everything matching', bal === 1);
  await acc.p.selectOption('select[aria-label="Status"]', 'overdue'); await settle(acc.p);
  ok('invoices: the computed "overdue" status filters', urlQ(acc.p).get('f_status') === 'overdue');
  await acc.ctx.close();

  const col = await login(browser, 'collector@ecotrack.test');
  ok('collector cannot export invoices', (await col.p.request.get(BASE + '/api/export/invoices')).status() === 403);
  await col.p.goto(BASE + '/finance/invoices');
  ok('collector is sent to "no access" for finance', new URL(col.p.url()).pathname === '/forbidden');
  await col.ctx.close();
  const anon = await browser.newContext(); const ar = await anon.request.get(BASE + '/api/export/collections');
  ok('signed-out export is refused', ar.status() === 401);
  await anon.close();

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
