/**
 * Role access sweep against a running server (default http://localhost:9002).
 *  1. Every page route that is not dynamic, opened as every demo account: reachable, or sent to /forbidden.
 *  2. Compared with the sidebar: anything in the sidebar must open, and anything that opens but is not in the sidebar is listed
 *     (those are pages reached from inside other pages, which is fine, or gaps worth a look).
 *  3. Every internal link found on every page a role can open must itself open for that role. A link that leads to a
 *     "no access" page is a button the person should never have been shown.
 *   NODE_PATH=<dir with playwright> node tests/e2e/access-sweep.cjs [email ...]
 * Exits 1 when a sidebar item does not open or a visible link leads to "no access".
 */
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const BASE = process.env.BASE_URL || 'http://localhost:9002';
const PASSWORD = process.env.DEMO_PASSWORD || 'EcoTrack#2026';
const ALL = ['admin', 'administrator', 'fleet', 'accountant', 'clients', 'collector', 'client', 'recycler', 'recycler2', 'municipality', 'nema', 'producer', 'producer2', 'pro', 'ngo', 'greenbelt', 'funder', 'resident', 'envmanager', 'hotel', 'consultant', 'verifier'].map((u) => `${u}@ecotrack.test`);
const APP = path.join(__dirname, '../../src/app');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name === 'page.tsx' ? [path.join(d, e.name)] : []);
const routes = walk(APP).map((f) => '/' + path.relative(APP, path.dirname(f)).split(path.sep).filter((s) => !/^\(.*\)$/.test(s)).join('/')).map((r) => (r === '/.' ? '/' : r)).filter((r) => !r.includes('[') && !['/login', '/forgot', '/forbidden', '/offline', '/request-access', '/verify', '/'].includes(r)).sort();
const SKIP_LINK = /^\/(api|_next|logout|verify|icons)|\.(pdf|csv|png|ico)$|^\/(login|forgot)/;

(async () => {
  const emails = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
  const browser = await chromium.launch();
  let bad = 0; const notice = [];
  for (const email of emails) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    await p.goto(BASE + '/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', PASSWORD);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
    const home = new URL(p.url()).pathname;
    const navLinks = new Set((await p.locator('aside a[href^="/"], nav a[href^="/"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')))).map((h) => h.split('#')[0]));
    const open = async (url) => {
      const r = await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
      const final = new URL(p.url()).pathname;
      if (!r) return 'error';
      if (final === '/forbidden') return 'forbidden';
      if (final.startsWith('/login')) return 'login';
      const s = r.status();
      return s === 200 ? 'ok' : s === 404 ? 'notfound' : 'error:' + s;
    };
    const state = {};
    for (const r of routes) state[r] = await open(r);
    // 1 + 2
    for (const l of navLinks) { if (!routes.includes(l) && l !== home) continue; if (state[l] && state[l] !== 'ok') { bad++; console.log(`FAIL ${email} sidebar item ${l} -> ${state[l]}`); } }
    const extra = routes.filter((r) => state[r] === 'ok' && !navLinks.has(r) && r !== home);
    notice.push(`${email.padEnd(28)} opens ${extra.length} page(s) that are not in its sidebar: ${extra.join(' ')}`);
    // 3: links on every page this role can open
    const seen = new Map();
    for (const r of [home, ...routes.filter((x) => state[x] === 'ok')]) {
      await p.goto(BASE + r, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null);
      const hrefs = await p.locator('main a[href^="/"]').evaluateAll((els) => els.map((e) => [e.getAttribute('href'), (e.textContent || '').trim().slice(0, 40)]));
      for (const [h, label] of hrefs) { const u = h.split('#')[0]; if (!u || SKIP_LINK.test(u) || seen.has(u)) continue; seen.set(u, { from: r, label }); }
    }
    for (const [u, info] of seen) {
      const s = state[u] ?? await open(u);
      if (s === 'forbidden' || s === 'notfound' || s.startsWith('error')) { bad++; console.log(`FAIL ${email} link "${info.label}" on ${info.from} -> ${u} is ${s}`); }
    }
    console.log(`${email.padEnd(28)} ${[...Object.values(state)].filter((x) => x === 'ok').length}/${routes.length} routes open, ${seen.size} distinct links checked`);
    await ctx.close();
  }
  console.log('\n' + notice.join('\n'));
  await browser.close();
  console.log(bad ? `\n${bad} problem(s)` : '\nNo access problems found'); process.exit(bad ? 1 : 0);
})();
