/**
 * Walks every menu item for every demo account against a running server (default http://localhost:9002).
 * It also opens the first row link of each list page, so detail pages get visited too.
 *   NODE_PATH=<dir with playwright> node tests/e2e/crawl-all.cjs [email ...]
 * Exits 1 on any HTTP error, uncaught page error, console error or error screen.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:9002';
const PASSWORD = process.env.DEMO_PASSWORD || 'EcoTrack#2026';
const ALL = ['admin', 'administrator', 'fleet', 'accountant', 'clients', 'collector', 'client', 'recycler', 'recycler2', 'municipality', 'nema', 'producer', 'producer2', 'pro', 'ngo', 'greenbelt', 'funder', 'resident', 'envmanager', 'hotel', 'consultant', 'verifier'].map((u) => `${u}@ecotrack.test`);
const IGNORE = /ERR_TUNNEL|openstreetmap|tile\.|Failed to load resource.*(tile|osm)/i;

(async () => {
  const emails = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
  const browser = await chromium.launch();
  let bad = 0, pages = 0;
  for (const email of emails) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    let errs = [];
    p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 160)));
    p.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
    await p.goto(BASE + '/login');
    await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASSWORD);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
    const home = new URL(p.url()).pathname;
    const links = new Set([home]);
    for (const a of await p.locator('aside a[href^="/"], nav a[href^="/"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')))) links.add(a.split('#')[0]);
    const visit = async (path) => {
      errs = []; pages++;
      const r = await p.goto(BASE + path, { waitUntil: 'networkidle', timeout: 90000 }).catch((e) => ({ status: () => 0, err: e.message.slice(0, 80) }));
      const status = r.status();
      const text = await p.evaluate(() => (document.querySelector('main') ?? document.body).innerText).catch(() => '');
      const broken = /something went wrong|application error|this page could not be found|forbidden/i.test(text.slice(0, 400));
      const ok = status === 200 && !errs.length && !broken;
      if (!ok) { bad++; console.log(`FAIL ${email} ${path} status=${status} ${broken ? '[error screen] ' : ''}${errs.slice(0, 2).join(' | ')}`); }
      return ok;
    };
    for (const path of links) {
      await visit(path);
      // First detail link below a list page, e.g. /manifests -> /manifests/<id>.
      const detail = await p.evaluate((base) => document.querySelector(`main a[href^="${base}/"]`)?.getAttribute('href') ?? null, path);
      if (detail && !detail.includes('#') && !detail.endsWith('/new')) await visit(detail);
    }
    console.log(`${email.padEnd(30)} ${links.size} menu items checked`);
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `\n${bad} problem(s) in ${pages} pages` : `\nAll ${pages} pages loaded cleanly`);
  process.exit(bad ? 1 : 0);
})();
