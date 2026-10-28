/**
 * Do all the screens look like one product? For every page of every account it records the things that make a page look like
 * part of the family (heading size and face, page margins, panel corners, body font, where the content starts) and lists the pages
 * that differ from what almost every other page does.
 *   NODE_PATH=<playwright> node tests/e2e/conform.cjs <dir> <account,...|PUBLIC> [light|dark] [width]   (needs <dir>/<account>.json from screens.cjs for the page list)
 *   python3 tests/e2e/conform-report.py <dir>
 */
const { chromium } = require('playwright'); const fs = require('fs');
const OUT = process.argv[2]; const WHO = process.argv[3].split(','); const THEME = process.argv[4] || 'light'; const WIDTH = +(process.argv[5] || 1280);
const BASE = 'http://localhost:9002', PW = 'EcoTrack#2026';
(async () => {
  const browser = await chromium.launch();
  const rows = [];
  for (const who of WHO) {
    const pub = who === 'PUBLIC';
    const src = JSON.parse(fs.readFileSync(`${OUT}/${who}.json`, 'utf8'));
    const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 900 } });
    await ctx.addInitScript((t) => { try { localStorage.setItem('et_theme', t); localStorage.setItem('et_nav', '0'); } catch {} }, THEME);
    const p = await ctx.newPage();
    if (!pub) {
      await p.goto(BASE + '/login'); await p.fill('input[name=email]', who + '@ecotrack.test'); await p.fill('input[name=password]', PW);
      await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
    }
    for (const h of src.paths) {
      await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
      const m = await p.evaluate(() => {
        const cs = (e, k) => (e ? getComputedStyle(e)[k] : null);
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
        const main = document.querySelector('main'); const h1 = [...document.querySelectorAll('h1')].find(vis);
        const shell = !!document.querySelector('aside nav'); const mr = main?.getBoundingClientRect(); const hr = h1?.getBoundingClientRect();
        const panels = [...document.querySelectorAll('main .border.rounded-md, main [class*="rounded-md"][class*="border"]')].filter(vis).slice(0, 12);
        const radii = [...new Set(panels.map((e) => cs(e, 'borderTopLeftRadius')))];
        const fonts = new Set(); document.querySelectorAll('body *').forEach((e) => { if (vis(e) && e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) fonts.add(cs(e, 'fontFamily').split(',')[0].replace(/["']/g, '').trim()); });
        const h2 = [...document.querySelectorAll('main h2')].filter(vis);
        const btn = [...document.querySelectorAll('main button, main a')].filter((e) => vis(e) && /bg-primary|bg-action/.test(e.className));
        return {
          shell, title: document.title,
          h1Size: cs(h1, 'fontSize'), h1Weight: cs(h1, 'fontWeight'), h1Stretch: cs(h1, 'fontStretch'), h1Color: cs(h1, 'color'),
          h1Left: hr && mr ? Math.round(hr.left - mr.left) : null, h1Top: hr && mr ? Math.round(hr.top - mr.top) : null,
          mainLeft: mr ? Math.round(mr.left) : null, mainWidth: mr ? Math.round(mr.width) : null, mainPadL: cs(main, 'paddingLeft'), mainPadT: cs(main, 'paddingTop'), mainMax: cs(main, 'maxWidth'),
          bodyBg: cs(document.body, 'backgroundColor'), bodyFont: cs(document.body, 'fontFamily').split(',')[0].replace(/["']/g, ''), bodyColor: cs(document.body, 'color'),
          radii, fonts: [...fonts], h2Sizes: [...new Set(h2.map((e) => cs(e, 'fontSize')))], h2Weights: [...new Set(h2.map((e) => cs(e, 'fontWeight')))],
          primaryBtnBg: [...new Set(btn.map((e) => cs(e, 'backgroundColor')))], primaryBtnRadius: [...new Set(btn.map((e) => cs(e, 'borderTopLeftRadius')))],
          hasDesc: !!(h1 && h1.parentElement && h1.parentElement.querySelector('p')),
        };
      });
      rows.push({ who, path: h, theme: THEME, width: WIDTH, ...m });
    }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(`${OUT}/conform_${WHO.join('_').slice(0, 40)}_${THEME}_${WIDTH}.json`, JSON.stringify(rows, null, 1));
  console.log('pages recorded:', rows.length);
})().catch((e) => { console.error(e); process.exit(1); });
