/**
 * Accessibility and layout audit against a running server (default http://localhost:9002).
 * Opens every menu page of 15 demo accounts at desktop (1280px) and phone (390px) width and runs axe-core
 * (WCAG 2.0/2.1/2.2 A and AA rules) on each. Also fails if a page scrolls sideways. Set SHOTS_DIR to keep a screenshot of every page.
 *   NODE_PATH=<dir with playwright> node tests/e2e/a11y.cjs
 * axe finds roughly a third of accessibility problems: it is a floor, not a substitute for using the screens with a keyboard and a screen reader.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || '';
const BASE = process.env.BASE_URL || 'http://localhost:9002', PW = process.env.DEMO_PASSWORD || 'EcoTrack#2026';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const accounts = ['admin', 'administrator', 'fleet', 'accountant', 'clients', 'collector', 'client', 'recycler', 'municipality', 'nema', 'producer', 'pro', 'ngo', 'funder', 'resident', 'envmanager', 'hotel', 'consultant', 'verifier'].map((u) => u + '@ecotrack.test');
const sizes = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 800 } };
const slug = (s) => s.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root';
(async () => {
  const browser = await chromium.launch();
  const rules = {}; const overflow = []; let pages = 0;
  for (const email of accounts) {
    const hrefs = new Set();
    for (const [sz, vp] of Object.entries(sizes)) {
      const ctx = await browser.newContext({ viewport: vp });
      const p = await ctx.newPage();
      await p.goto(BASE + '/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PW);
      await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
      if (sz === 'desktop') {
        (await p.locator('aside a[href^="/"]').evaluateAll((e) => e.map((a) => a.getAttribute('href')))).forEach((h) => hrefs.add(h.split('#')[0]));
        hrefs.add(new URL(p.url()).pathname);
      }
      for (const h of hrefs) {
        await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
        pages++;
        const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over > 1) overflow.push(`${email} ${sz} ${h} +${over}px`);
        await p.evaluate(AXE);
        const r = await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }).then((x) => x.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n')[1]), n: v.nodes.length }))));
        for (const v of r) { const k = v.id; (rules[k] ??= { ...v, n: 0, pages: new Set(), samples: v.nodes }); rules[k].n += v.n; rules[k].pages.add(`${sz}:${h}`); }
        if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${sz}__${email.split('@')[0]}__${slug(h)}.png` }); }
      }
      await ctx.close();
    }
  }
  await browser.close();
  console.log('pages audited:', pages);
  for (const [id, v] of Object.entries(rules)) console.log(`\n[${v.impact}] ${id} — ${v.help}\n  nodes ${v.n}, pages ${v.pages.size}: ${[...v.pages].slice(0, 6).join(', ')}\n  e.g. ${v.samples.slice(0, 2).join('\n       ')}`);
  console.log('\noverflow:', overflow.length ? '\n' + overflow.join('\n') : 'none');
  process.exit(Object.keys(rules).length || overflow.length ? 1 : 0);
})();
