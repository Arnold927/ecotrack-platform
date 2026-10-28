/* Full-screen audit worker. usage: node screens.cjs <outdir> <accounts,comma|PUBLIC> [variants,comma] */
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const OUT = process.argv[2]; const WHO = process.argv[3].split(',');
const BASE = 'http://localhost:9002', PW = 'EcoTrack#2026';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
// name, theme, viewport, sidebar ('0' open, '1' icon-only, undefined = the app's own default for that width)
const ALL_VARIANTS = {
  'desktop-light': ['desktop', 'light', { width: 1280, height: 900 }], 'phone-light': ['phone', 'light', { width: 390, height: 800 }],
  'desktop-dark': ['desktop', 'dark', { width: 1280, height: 900 }], 'phone-dark': ['phone', 'dark', { width: 390, height: 800 }],
  'tablet-light': ['tablet', 'light', { width: 820, height: 1000 }], 'tablet-dark': ['tablet', 'dark', { width: 820, height: 1000 }],
  'laptop-light': ['laptop', 'light', { width: 1024, height: 768 }],
  'tablet-open-light': ['tabletopen', 'light', { width: 820, height: 1000 }, '0'],
  'desktop-icons-light': ['desktopicons', 'light', { width: 1280, height: 900 }, '1'], 'desktop-icons-dark': ['desktopicons', 'dark', { width: 1280, height: 900 }, '1'],
};
// 4th argument picks variants, e.g. tablet-light,laptop-light. Default is the original four.
const VARIANTS = (process.argv[4] || 'desktop-light,phone-light,desktop-dark,phone-dark').split(',').map((k) => ALL_VARIANTS[k]);
const slug = (s) => (s.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root').slice(0, 80);
const norm = (h) => h.split(/[?#]/)[0].replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}/g, '/:id').replace(/\/[A-Za-z0-9_-]{20,}/g, '/:tok');
const PUBLIC = ['/', '/login', '/help', '/help/field', '/privacy', '/terms', '/forgot', '/request-access', '/verify', '/offline', '/this-page-does-not-exist', '/reset/badtoken', '/invite/badtoken', '/verify/badtoken'];

async function inspect(p, rec, doKeys) {
  rec.title = await p.title();
  Object.assign(rec, await p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map((h) => +h.tagName[1]);
    let skips = 0; for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 1) skips++;
    return { lang: document.documentElement.lang, h1: hs.filter((x) => x === 1).length, headingSkips: skips, mains: document.querySelectorAll('main,[role=main]').length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      // regions the person has to scroll sideways to read in full (tables wider than their box)
      sideScroll: [...document.querySelectorAll('main *')].filter((e) => { const s = getComputedStyle(e); return /(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && vis(e); }).map((e) => (e.getAttribute('aria-label') || e.tagName) + ' +' + (e.scrollWidth - e.clientWidth)).slice(0, 3) };
  }));
  await p.evaluate(AXE);
  rec.axe = await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }).then((x) => x.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, eg: v.nodes.slice(0, 2).map((n) => n.target.join(' ') + ' :: ' + ((n.failureSummary || '').split('\n')[1] || '').trim().slice(0, 160)) }))));
  if (doKeys) {
    const keys = [];
    await p.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
    for (let i = 0; i < 45; i++) {
      await p.keyboard.press('Tab');
      keys.push(await p.evaluate(() => {
        const e = document.activeElement; if (!e || e === document.body) return { body: true };
        const s = getComputedStyle(e); const r = e.getBoundingClientRect();
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
        const label = (e.getAttribute('aria-label') || e.innerText || e.getAttribute('placeholder') || e.getAttribute('name') || e.getAttribute('href') || '').trim().slice(0, 40);
        return { tag: e.tagName.toLowerCase(), label, ring: !!ring, w: Math.round(r.width), h: Math.round(r.height), inView: r.bottom > 0 && r.top < innerHeight, key: e.tagName + '|' + label };
      }));
    }
    rec.firstTab = keys[0]?.label || '';
    rec.noFocusRing = [...new Set(keys.filter((k) => !k.body && !k.ring).map((k) => `${k.tag}:${k.label}`))].slice(0, 6);
    rec.focusOffscreen = [...new Set(keys.filter((k) => !k.body && !k.inView).map((k) => `${k.tag}:${k.label}`))].length;
    const uniq = new Set(keys.map((k) => k.key)).size; rec.tabUnique = uniq; rec.tabTotal = keys.length;
  }
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  for (const who of WHO) {
    const pub = who === 'PUBLIC';
    let paths = pub ? PUBLIC : null;
    for (const [sz, theme, vp, navState] of VARIANTS) {
      const ctx = await browser.newContext({ viewport: vp });
      await ctx.addInitScript(([t, n]) => { try { localStorage.setItem('et_theme', t); if (n != null) localStorage.setItem('et_nav', n); } catch {} }, [theme, navState]);
      const p = await ctx.newPage();
      const errs = []; const bad = [];
      p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
      p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));
      p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !r.url().includes('/_next/')) bad.push(`${r.status()} ${new URL(r.url()).pathname}`); });
      if (!pub) {
        await p.goto(BASE + '/login'); await p.fill('input[name=email]', who + '@ecotrack.test'); await p.fill('input[name=password]', PW);
        await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
      }
      if (!paths) {
        const home = new URL(p.url()).pathname;
        const nav = (await p.locator('aside a[href^="/"]').evaluateAll((e) => e.map((a) => a.getAttribute('href')))).map((h) => h.split('#')[0]);
        paths = [...new Set([home, ...nav, '/account'])];
        // discover one instance of each detail-page pattern
        const seen = new Set(paths.map(norm));
        for (const h of [...paths]) {
          await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
          const links = await p.locator('main a[href^="/"]').evaluateAll((e) => e.map((a) => a.getAttribute('href')));
          for (const l of links) { if (/^\/(api|logout|_next)|\.(pdf|csv|png)$/.test(l)) continue; const k = norm(l); if (!seen.has(k) && /:id|:tok/.test(k)) { seen.add(k); paths.push(l); } }
        }
      }
      for (const h of paths) {
        errs.length = 0; bad.length = 0;
        const r = await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => null);
        await p.waitForTimeout(250);
        const rec = { who, path: h, size: sz, theme, status: r ? r.status() : 0, final: new URL(p.url()).pathname };
        await inspect(p, rec, sz === 'desktop' && theme === 'light');
        if (sz === 'phone') { await p.setViewportSize({ width: 320, height: 700 }); await p.waitForTimeout(150); rec.overflow320 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); await p.setViewportSize(vp); }
        rec.errors = [...errs]; rec.badResponses = [...bad];
        const f = `${OUT}/shots/${who}__${slug(h)}__${sz}__${theme}.jpg`;
        fs.mkdirSync(path.dirname(f), { recursive: true });
        await p.screenshot({ path: f, fullPage: true, type: 'jpeg', quality: 55 }).catch(() => {});
        results.push(rec);
      }
      await ctx.close();
      fs.writeFileSync(`${OUT}/${who}.json`, JSON.stringify({ paths, results: results.filter((r) => r.who === who) }, null, 1));
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
