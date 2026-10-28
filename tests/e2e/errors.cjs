/* Submit every dialog form as it opens (empty or with its defaults) and look at what the user sees. usage: node errors.cjs <auditdir> <accounts> */
const { chromium } = require('playwright'); const fs = require('fs');
const OUT = process.argv[2]; const WHO = process.argv[3].split(','); const BASE = 'http://localhost:9002', PW = 'EcoTrack#2026';
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const slug = (s) => (s.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root').slice(0, 50);
(async () => {
  const b = await chromium.launch(); const res = [];
  for (const who of WHO) {
    const paths = JSON.parse(fs.readFileSync(`${OUT}/${who}.json`, 'utf8')).paths;
    for (const [sz, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 800 }]]) {
      const ctx = await b.newContext({ viewport: vp }); const p = await ctx.newPage();
      await p.goto(BASE + '/login'); await p.fill('input[name=email]', who + '@ecotrack.test'); await p.fill('input[name=password]', PW);
      await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]);
      for (const h of paths) {
        await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
        const n = await p.locator('main button[aria-haspopup="dialog"]').count();
        for (let i = 0; i < n; i++) {
          const trig = p.locator('main button[aria-haspopup="dialog"]').nth(i);
          if (!(await trig.isVisible().catch(() => false))) continue;
          const name = ((await trig.innerText().catch(() => '')) || '').trim().slice(0, 40);
          if (/Void|Approve|Send back|Run monthly|Mark salaries/.test(name)) continue;
          await trig.scrollIntoViewIfNeeded().catch(() => {}); await trig.click().catch(() => {});
          const dlg = p.locator('[role=dialog]').first();
          if (!(await dlg.isVisible({ timeout: 3000 }).catch(() => false))) continue;
          const sub = dlg.locator('button[type=submit]').first();
          if (!(await sub.count())) { await p.keyboard.press('Escape'); continue; }
          const rec = { who, path: h, size: sz, trigger: name };
          await sub.click().catch(() => {}); await p.waitForTimeout(1200);
          const open = await dlg.isVisible().catch(() => false);
          rec.closed = !open;
          if (open) {
            Object.assign(rec, await p.evaluate(() => {
              const d = document.querySelector('[role=dialog]'); const inv = [...d.querySelectorAll('[aria-invalid=true]')];
              const alerts = [...d.querySelectorAll('[role=alert]')].filter((a) => a.textContent.trim());
              const ae = document.activeElement;
              return { invalid: inv.length, alerts: alerts.map((a) => a.textContent.trim().slice(0, 90)), describedOk: inv.every((x) => (x.getAttribute('aria-describedby') || '').split(' ').some((i) => document.getElementById(i))),
                focusOnInvalid: inv.includes(ae), focusInDialog: d.contains(ae), toastOnly: !alerts.length };
            }));
            await p.evaluate(AXE);
            rec.axe = await p.evaluate(() => axe.run(document.querySelector('[role=dialog]'), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }).then((x) => x.violations.map((v) => v.id + ':' + v.nodes.length)));
            if (sz === 'desktop' && res.filter((r) => !r.closed).length < 40) await p.screenshot({ path: `${OUT}/eshots/${who}__${slug(h)}__${slug(name)}.jpg`, type: 'jpeg', quality: 55 }).catch(() => fs.mkdirSync(`${OUT}/eshots`, { recursive: true }));
            await p.keyboard.press('Escape'); await p.waitForTimeout(300);
          } else { await p.goto(BASE + h, { waitUntil: 'networkidle' }).catch(() => {}); }
          res.push(rec);
        }
      }
      await ctx.close();
    }
  }
  fs.writeFileSync(`${OUT}/errors_${WHO[0]}.json`, JSON.stringify(res)); await b.close();
})();
