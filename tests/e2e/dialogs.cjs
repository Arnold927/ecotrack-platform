/* Dialog / form audit worker. usage: node dialogs.cjs <auditdir> <account,...> */
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const OUT = process.argv[2]; const WHO = process.argv[3].split(',');
const BASE = 'http://localhost:9002', PW = 'EcoTrack#2026';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const VAR = [['desktop', 'light', { width: 1280, height: 900 }], ['phone', 'light', { width: 390, height: 800 }], ['desktop', 'dark', { width: 1280, height: 900 }]];
const slug = (s) => (s.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root').slice(0, 70);
(async () => {
  const browser = await chromium.launch(); const res = [];
  for (const who of WHO) {
    const paths = JSON.parse(fs.readFileSync(`${OUT}/${who}.json`, 'utf8')).paths;
    for (const [sz, theme, vp] of VAR) {
      const ctx = await browser.newContext({ viewport: vp }); await ctx.addInitScript((t) => { try { localStorage.setItem('et_theme', t); } catch {} }, theme);
      const p = await ctx.newPage();
      await p.goto(BASE + '/login'); await p.fill('input[name=email]', who + '@ecotrack.test'); await p.fill('input[name=password]', PW);
      await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
      for (const h of paths) {
        await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
        const n = await p.locator('main button[aria-haspopup="dialog"], main [role=button][aria-haspopup="dialog"]').count();
        for (let i = 0; i < n; i++) {
          const trig = p.locator('main button[aria-haspopup="dialog"], main [role=button][aria-haspopup="dialog"]').nth(i);
          if (!(await trig.isVisible().catch(() => false))) continue;
          const tname = ((await trig.innerText().catch(() => '')) || (await trig.getAttribute('aria-label')) || '').trim().slice(0, 40);
          const rec = { who, path: h, size: sz, theme, trigger: tname };
          await trig.scrollIntoViewIfNeeded().catch(() => {});
          await trig.click().catch(() => {});
          const dlg = p.locator('[role=dialog],[role=alertdialog]').first();
          if (!(await dlg.isVisible({ timeout: 3000 }).catch(() => false))) { rec.problem = 'dialog did not open'; res.push(rec); continue; }
          await p.waitForTimeout(350);
          Object.assign(rec, await p.evaluate(() => {
            const d = document.querySelector('[role=dialog],[role=alertdialog]'); const r = d.getBoundingClientRect();
            const name = d.getAttribute('aria-labelledby') && document.getElementById(d.getAttribute('aria-labelledby'))?.textContent;
            const desc = d.getAttribute('aria-describedby') && document.getElementById(d.getAttribute('aria-describedby'))?.textContent;
            const f = [...d.querySelectorAll('input:not([type=hidden]),select,textarea')];
            return { heading: (name || '').trim(), hasDesc: !!desc, focusInside: d.contains(document.activeElement), fields: f.length,
              required: f.filter((x) => x.required || x.getAttribute('aria-required') === 'true').length,
              fitsWidth: r.left >= -1 && r.right <= innerWidth + 1, fitsHeight: r.height <= innerHeight + 1, scrollable: d.scrollHeight > d.clientHeight + 2,
              unlabelled: f.filter((x) => !x.labels?.length && !x.getAttribute('aria-label') && !x.getAttribute('aria-labelledby')).map((x) => x.name || x.type) };
          }));
          // focus trap
          let escaped = false;
          for (let k = 0; k < 40; k++) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => document.querySelector('[role=dialog],[role=alertdialog]')?.contains(document.activeElement)))) { escaped = true; break; } }
          rec.focusEscapes = escaped;
          await p.evaluate(AXE);
          rec.axe = await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }).then((x) => x.violations.filter((v) => !['region', 'landmark-one-main', 'page-has-heading-one'].includes(v.id)).map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, eg: v.nodes.slice(0, 2).map((m) => m.target.join(' ') + ' :: ' + ((m.failureSummary || '').split('\n')[1] || '').trim().slice(0, 140)) }))));
          if (theme === 'light') await p.screenshot({ path: `${OUT}/dshots/${who}__${slug(h)}__${slug(tname)}__${sz}.jpg`, type: 'jpeg', quality: 55 }).catch(() => fs.mkdirSync(`${OUT}/dshots`, { recursive: true }));
          if (theme === 'light') await p.screenshot({ path: `${OUT}/dshots/${who}__${slug(h)}__${slug(tname)}__${sz}.jpg`, type: 'jpeg', quality: 55 }).catch(() => {});
          // validation: only when a required field is empty, so nothing real can be saved
          const submit = dlg.locator('button[type=submit]').first();
          const emptyReq = await p.evaluate(() => [...document.querySelectorAll('[role=dialog] [required], [role=dialog] [aria-required=true]')].filter((x) => !x.value).length);
          if (sz === 'desktop' && theme === 'light' && emptyReq > 0 && (await submit.count())) {
            await submit.click().catch(() => {}); await p.waitForTimeout(900);
            rec.validation = await p.evaluate(() => {
              const d = document.querySelector('[role=dialog]'); if (!d) return { closedOnEmptySubmit: true };
              const inv = [...d.querySelectorAll('[aria-invalid=true]')];
              const alerts = [...d.querySelectorAll('[role=alert]')].filter((a) => a.textContent.trim());
              const native = [...d.querySelectorAll(':invalid')].length;
              return { invalidFields: inv.length, describedOk: inv.every((x) => { const id = x.getAttribute('aria-describedby'); return id && id.split(' ').some((i) => document.getElementById(i)); }), alerts: alerts.length, nativeInvalid: native, focusOnInvalid: inv.includes(document.activeElement) || (document.activeElement?.matches?.(':invalid') ?? false) };
            });
          }
          await p.keyboard.press('Escape'); await p.waitForTimeout(400);
          rec.closesOnEscape = !(await p.locator('[role=dialog],[role=alertdialog]').first().isVisible().catch(() => false));
          rec.focusReturns = await p.evaluate((t) => { const a = document.activeElement; return !!a && a !== document.body && (a.innerText || a.getAttribute('aria-label') || '').trim().startsWith(t.slice(0, 10)); }, tname);
          if (!rec.closesOnEscape) { await p.goto(BASE + h, { waitUntil: 'networkidle' }).catch(() => {}); }
          res.push(rec);
        }
        // header menus once per account on the first page
        if (h === paths[0]) {
          for (const sel of ['header button[aria-haspopup="menu"]', 'header button[aria-label*="otification"]']) {
            const t = p.locator(sel).first();
            if (await t.count() && (await t.isVisible())) {
              const rec = { who, path: h, size: sz, theme, trigger: sel };
              await t.click(); await p.waitForTimeout(400);
              await p.evaluate(AXE);
              rec.axe = await p.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((x) => x.violations.filter((v) => v.id !== 'region').map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, eg: v.nodes.slice(0, 2).map((m) => m.target.join(' ')) }))));
              await p.keyboard.press('Escape'); await p.waitForTimeout(250);
              rec.closesOnEscape = (await p.locator('[role=menu],[data-radix-popper-content-wrapper]').count()) === 0;
              res.push(rec);
            }
          }
        }
      }
      await ctx.close();
    }
    fs.writeFileSync(`${OUT}/dialogs_${who}.json`, JSON.stringify(res.filter((r) => r.who === who), null, 1));
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
