/*
 * Two-step sign-in in a real browser, against a server run like production (DEMO_LOGINS=0) on an empty database whose first administrator
 * was made with `npm run db:create-admin`.
 *   node tests/e2e/twofactor.cjs <app url> <first-admin reset link> <email> [screenshot folder]
 */
const { chromium } = require('playwright');
const { createHmac } = require('node:crypto');
const fs = require('node:fs');
const [BASE, LINK, EMAIL, SHOTS] = [process.argv[2], process.argv[3], process.argv[4], process.argv[5]];
const PW = 'Brand-new-pass-2026';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32dec(s) { let bits = 0, v = 0; const out = []; for (const ch of s.replace(/[\s=]/g, '').toUpperCase()) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); }
function code(secret, offset = 0) {
  const step = Math.floor(Date.now() / 30000) + offset; const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', b32dec(secret)).update(m).digest(); const o = h[h.length - 1] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
let failed = 0; const ok = (name, cond, extra) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!cond) failed++; };
const shot = async (p, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const path = (p) => new URL(p.url()).pathname;
let signOut;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  if (process.env.THEME) await ctx.addInitScript((t) => { try { localStorage.setItem('et_theme', t); } catch {} }, process.env.THEME);
  const p = await ctx.newPage(); const errs = [];
  signOut = async () => { await p.getByRole('button', { name: 'Account menu' }).click(); await Promise.all([p.waitForURL((u) => u.pathname === '/login'), p.getByText('Sign out').click()]); }; p.on('pageerror', (e) => errs.push(String(e).slice(0, 120)));

  console.log('--- first sign-in: choose a password');
  await p.goto(LINK); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login'), p.click('button[type=submit]')]);
  ok('the one-time link lets the new administrator choose a password', path(p) === '/login');
  ok('demo accounts are not offered', (await p.locator('text=Demo accounts').count()) === 0);
  ok('privacy, terms and help links are on the sign-in page', (await p.locator('a[href="/privacy"]').count()) === 1 && (await p.locator('a[href="/terms"]').count()) === 1 && (await p.locator('a[href="/help"]').count()) === 1);

  console.log('--- an administrator is taken to set up two-step sign-in');
  await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/setup'), p.click('button[type=submit]')]);
  ok('after the password they land on setup, not the app', path(p) === '/login/setup');
  const secret = (await p.locator('p.select-all').innerText()).replace(/\s/g, '');
  ok('a QR code and a typed key are shown', (await p.locator('[aria-label="QR code for your authenticator app"] svg').count()) === 1 && /^[A-Z2-7]{32}$/.test(secret));
  await shot(p, '1-setup');
  // nothing opens in the meantime
  const r1 = await p.context().request.get(BASE + '/api/search?q=a'); ok('the half-signed-in session cannot use the API', r1.status() === 401, String(r1.status()));
  const r2 = await p.context().request.get(BASE + '/overview', { maxRedirects: 0 }); ok('and cannot open a page', r2.status() >= 300 && r2.status() < 400 && (r2.headers().location || '').includes('/login'), String(r2.status()));
  await p.goto(BASE + '/login/setup');

  console.log('--- setup');
  await p.fill('input[name=code]', '000000'); await p.click('button[type=submit]');
  await p.locator('form [role=alert]').first().waitFor();
  ok('a wrong code is refused with a message', /not right/.test(await p.locator('form [role=alert]').first().innerText()));
  await p.fill('input[name=code]', code(secret)); await p.click('button[type=submit]');
  await p.locator('ul[aria-label="Recovery codes"]').waitFor();
  const recovery = await p.locator('ul[aria-label="Recovery codes"] li').allInnerTexts();
  ok('ten recovery codes are shown once', recovery.length === 10 && recovery.every((c) => /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(c)));
  await shot(p, '2-recovery-codes');
  const cont = p.locator('button:has-text("Continue to EcoImpact")');
  ok('Continue stays disabled until they say the codes are saved', await cont.isDisabled());
  ok('they are still not signed in at this point', (await p.context().request.get(BASE + '/api/search?q=a')).status() === 401);
  await p.check('input[type=checkbox]'); await Promise.all([p.waitForURL((u) => u.pathname === '/overview'), cont.click()]);
  ok('then they are in the app', path(p) === '/overview');
  ok('the first screen of a brand-new organisation loads without an error', (await p.locator('text=Something went wrong').count()) === 0);

  console.log('--- account page');
  await p.goto(BASE + '/account'); await p.waitForSelector('text=Two-step sign-in');
  ok('it shows two-step as on with ten recovery codes', /On since/.test(await p.locator('main').innerText()) && /10 recovery codes left/.test(await p.locator('main').innerText()));
  ok('administrators cannot turn it off', (await p.locator('button:has-text("Turn off")').count()) === 0 && /must use two-step/.test(await p.locator('main').innerText()));
  await shot(p, '3-account');

  console.log('--- the help button');
  await p.getByRole('button', { name: 'Get help' }).click();
  const wa = await p.locator('a:has-text("WhatsApp")').first().getAttribute('href');
  ok('help shows the support number', (await p.locator('text=0759 657 590').count()) > 0 && (await p.locator('a[href="tel:+254759657590"]').count()) > 0);
  ok('WhatsApp opens with who and where already written', wa.startsWith('https://wa.me/254759657590?text=') && decodeURIComponent(wa).includes('Arnold Test') && decodeURIComponent(wa).includes('Page: /account'), decodeURIComponent(wa).split('\n').slice(0, 3).join(' | '));
  await p.waitForTimeout(500); await shot(p, '4-help-menu'); await p.keyboard.press('Escape');

  console.log('--- signing in again needs a code');
  await signOut();
  await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  ok('the password alone leads to the code page', path(p) === '/login/code');
  const r3 = await p.context().request.get(BASE + '/api/export/collections', { maxRedirects: 0 }); ok('still no access while the code is outstanding', r3.status() === 401 || r3.status() === 403 || r3.status() === 302, String(r3.status()));
  await shot(p, '5-enter-code');
  await p.fill('input[name=code]', '123456'); await p.click('button[type=submit]');
  await p.locator('form [role=alert]').first().waitFor();
  ok('a wrong code is refused', /not right/.test(await p.locator('form [role=alert]').first().innerText()) && path(p) === '/login/code');
  // setup used the current 30-second step, so the next step's code is the one that works (a used code can never be replayed)
  await p.fill('input[name=code]', code(secret, 1)); await Promise.all([p.waitForURL((u) => u.pathname === '/overview'), p.click('button[type=submit]')]);
  ok('the right code opens the app', path(p) === '/overview');

  console.log('--- lost phone: a recovery code');
  await signOut();
  await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  await p.fill('input[name=code]', recovery[0].toLowerCase().replace('-', ' ')); await Promise.all([p.waitForURL((u) => u.pathname === '/account'), p.click('button[type=submit]')]);
  const acct = await p.locator('main').innerText();
  ok('a recovery code works, typed any way, and sends them to their account page', path(p) === '/account' && /signed in with a recovery code/.test(acct));
  ok('nine are left', /9 recovery codes left/.test(acct));
  await signOut();
  await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  await p.fill('input[name=code]', recovery[0]); await p.click('button[type=submit]'); await p.locator('form [role=alert]').first().waitFor();
  ok('the same recovery code cannot be used twice', path(p) === '/login/code');

  console.log('--- the whole menu on an empty, production-style database');
  await p.goto(BASE + '/login'); await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  await p.fill('input[name=code]', recovery[1]); await Promise.all([p.waitForURL((u) => u.pathname === '/account'), p.click('button[type=submit]')]);
  const links = [...new Set((await p.locator('aside a[href^="/"]').evaluateAll((e) => e.map((a) => a.getAttribute('href')))).map((h) => h.split('#')[0]))];
  const bad = [];
  for (const h of links) { errs.length = 0; const r = await p.goto(BASE + h, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => null); const txt = await p.locator('main').innerText().catch(() => ''); if (!r || r.status() >= 400 || /Something went wrong/.test(txt) || errs.length) bad.push(`${h} ${r ? r.status() : 'no response'} ${/Something went wrong/.test(txt) ? 'ERROR PAGE' : ''} ${errs[0] || ''}`); }
  ok(`all ${links.length} menu pages open without an error`, bad.length === 0, bad.join('; '));
  await p.goto(BASE + '/admin/users'); const users = await p.locator('main').innerText();
  ok('the Users page shows two-step as on and offers no reset for yourself', /two-step on/.test(users) && (await p.locator('button:has-text("Reset two-step")').count()) === 0);

  console.log('--- onboarding a finance colleague');
  await p.goto(BASE + '/admin/users'); await p.getByRole('button', { name: 'Invite someone' }).click();
  await p.fill('input[name=email]', 'accountant@prodsim.test'); await p.selectOption('select[name=role]', 'accountant');
  await p.getByRole('button', { name: 'Create invitation' }).click();
  const link = (await p.locator('code').first().innerText()).trim(); await p.getByRole('button', { name: 'Done', exact: true }).click();
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }); const q = await ctx2.newPage();
  await q.goto(link); await q.fill('input[name=name]', 'Acc Ountant'); await q.fill('input[name=password]', PW);
  await Promise.all([q.waitForURL((u) => u.pathname === '/login/setup'), q.click('button[type=submit]')]);
  ok('an invited accountant is taken to two-step setup straight after accepting', path(q) === '/login/setup' && /Accountant accounts must use/.test(await q.locator('main').innerText()));
  const secret2 = (await q.locator('p.select-all').innerText()).replace(/\s/g, '');
  await q.fill('input[name=code]', code(secret2)); await q.click('button[type=submit]'); await q.locator('ul[aria-label="Recovery codes"]').waitFor();
  await q.check('input[type=checkbox]'); await Promise.all([q.waitForURL((u) => u.pathname === '/overview'), q.locator('button:has-text("Continue to EcoImpact")').click()]);
  ok('they finish setup and are in', path(q) === '/overview');
  await p.goto(BASE + '/admin/users'); const row = p.locator('li', { hasText: 'accountant@prodsim.test' });
  ok('the administrator sees their two-step as on', /two-step on/.test(await row.innerText()));

  console.log('--- the administrator resets it (lost phone and codes)');
  await row.getByRole('button', { name: 'Reset two-step', exact: true }).click(); await p.getByRole('button', { name: 'Reset two-step sign-in', exact: true }).click();
  const toastSeen = await p.locator('text=/Two-step sign-in reset\\./').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
  if (!toastSeen) console.log('   toaster content:', JSON.stringify(await p.locator('[data-sonner-toaster]').innerText().catch(() => 'none')), '| dialog open:', await p.getByRole('dialog').count());
  ok('the administrator is told the reset worked', toastSeen);
  await q.goto(BASE + '/overview');
  ok('their open session stops working at once', path(q) === '/login');
  await q.fill('input[name=email]', 'accountant@prodsim.test'); await q.fill('input[name=password]', PW);
  await Promise.all([q.waitForURL((u) => u.pathname === '/login/setup'), q.click('button[type=submit]')]);
  ok('next sign-in goes through setup again', path(q) === '/login/setup');
  await ctx2.close();

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
