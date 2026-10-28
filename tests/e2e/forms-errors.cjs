/**
 * What a person sees when a form goes wrong: sign-in with a bad password, empty sign-in, forgot password, request access, bad reset and invite links.
 *   NODE_PATH=<dir with playwright> node tests/e2e/forms-errors.cjs
 * Changes no data (a request-access submit with a blank form is refused).
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:9002';
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 800 }]]) {
    const ctx = await browser.newContext({ viewport: vp }); const p = await ctx.newPage();

    await p.goto(BASE + '/login', { waitUntil: 'networkidle' });
    await p.click('button[type=submit]'); await wait(1200);
    const inv = await p.locator('[aria-invalid=true]').count();
    ok(`${label} sign-in: empty submit marks the fields and says what is wrong`, inv >= 1 && (await p.locator('[role=alert]').count()) >= 1, `invalid=${inv}`);
    ok(`${label} sign-in: focus moves to the first field to fix`, await p.evaluate(() => document.activeElement?.getAttribute('aria-invalid') === 'true'));
    ok(`${label} sign-in: the error is tied to its field`, await p.evaluate(() => { const e = document.querySelector('[aria-invalid=true]'); const id = e?.getAttribute('aria-describedby'); return !!id && !!document.getElementById(id)?.textContent.trim(); }));

    await p.fill('input[name=email]', 'administrator@ecotrack.test'); await p.fill('input[name=password]', 'wrong-password-123');
    await p.click('button[type=submit]'); await wait(1500);
    const msg = (await p.locator('[role=alert]').allInnerTexts()).join(' ');
    ok(`${label} sign-in: wrong password shows a message in the form, not only a toast`, /password|incorrect|wrong|not match|invalid/i.test(msg), msg || 'no alert');
    ok(`${label} sign-in: still on the sign-in page`, new URL(p.url()).pathname === '/login');

    await p.goto(BASE + '/forgot', { waitUntil: 'networkidle' });
    await p.click('button[type=submit]'); await wait(1200);
    ok(`${label} forgot: empty submit asks for an email`, (await p.locator('[role=alert]').count()) >= 1);

    await p.goto(BASE + '/request-access', { waitUntil: 'networkidle' });
    await p.click('button[type=submit]'); await wait(1200);
    ok(`${label} request access: blank form lists what is missing`, (await p.locator('[aria-invalid=true]').count()) >= 2, `invalid=${await p.locator('[aria-invalid=true]').count()}`);

    await p.goto(BASE + '/reset/not-a-real-token', { waitUntil: 'networkidle' });
    ok(`${label} reset: a dead link says so before asking for a password`, (await p.getByRole('heading', { name: /can.t be used/ }).count()) === 1 && (await p.locator('input[type=password]').count()) === 0);
    ok(`${label} reset: offers a way to get a new link`, (await p.getByRole('link', { name: /new link/i }).count()) === 1);
    await p.goto(BASE + '/invite/not-a-real-token', { waitUntil: 'networkidle' });
    ok(`${label} invite: a dead link explains what to do`, (await p.getByRole('heading', { name: /can.t be used/ }).count()) === 1 && (await p.locator('input[type=password]').count()) === 0);
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(`${label} invite: does not scroll sideways`, over <= 1, `${over}px`);
    await ctx.close();
  }
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
