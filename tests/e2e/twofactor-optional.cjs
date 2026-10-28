/*
 * Two-step sign-in when it is OPTIONAL (TWO_FACTOR_ROLES not set), against a server run like production (DEMO_LOGINS=0) on an empty database
 * whose first administrator was made with `npm run db:create-admin`. (twofactor.cjs covers the compulsory case.)
 *   node tests/e2e/twofactor-optional.cjs <app url> <first-admin reset link> <email>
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
const path = (p) => new URL(p.url()).pathname;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const signOut = async () => { await p.getByRole('button', { name: 'Account menu' }).click(); await Promise.all([p.waitForURL((u) => u.pathname === '/login'), p.getByText('Sign out').click()]); };
  const signIn = async (to) => { await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW); await Promise.all([p.waitForURL((u) => u.pathname === to), p.click('button[type=submit]')]); };

  await p.goto(LINK); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login'), p.click('button[type=submit]')]);
  console.log('--- optional: an administrator is not forced');
  await signIn('/overview');
  ok('an administrator signs in with a password alone and lands in the app', path(p) === '/overview');
  await p.goto(BASE + '/account');
  const panel = p.locator('section, div').filter({ hasText: 'Two-step sign-in' }).last();
  const text = await p.locator('main').innerText();
  ok('the account page says it is optional and suggested', /optional, and we suggest it/.test(text));
  ok('it does not say it is compulsory', !/must use two-step/.test(text));

  console.log('--- turning it on by choice');
  await p.getByRole('button', { name: 'Set up two-step sign-in' }).click();
  await p.locator('p.select-all').waitFor();
  const secret = (await p.locator('p.select-all').innerText()).replace(/\s/g, '');
  await p.fill('input[name=code]', code(secret)); await p.locator('form:has(input[name=code]) button[type=submit]').click();
  await p.locator('ul[aria-label="Recovery codes"]').waitFor();
  const rec = await p.locator('ul[aria-label="Recovery codes"] li').allInnerTexts();
  await p.check('input[type=checkbox]'); await p.getByRole('button', { name: 'Done', exact: true }).click();
  await p.locator('text=/On since/').waitFor();
  ok('it is on, and the account page offers Turn off', (await p.getByRole('button', { name: 'Turn off', exact: true }).count()) === 1);
  await signOut();

  console.log('--- once on, a code is asked for');
  await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  ok('the password alone now leads to the code page', path(p) === '/login/code');
  await p.fill('input[name=code]', code(secret, 1));
  await Promise.all([p.waitForURL((u) => u.pathname !== '/login/code'), p.click('button[type=submit]')]);
  ok('the right code opens the app', path(p) === '/overview', path(p));
  // the code was used once; a replay is refused
  await signOut(); await p.fill('input[name=email]', EMAIL); await p.fill('input[name=password]', PW);
  await Promise.all([p.waitForURL((u) => u.pathname === '/login/code'), p.click('button[type=submit]')]);
  await p.fill('input[name=code]', code(secret, 1)); await p.click('button[type=submit]');
  await p.locator('form [role=alert]').first().waitFor();
  ok('the same code cannot be used twice', path(p) === '/login/code');

  console.log('--- turning it off again by choice (needs the password and a code)');
  await p.fill('input[name=code]', rec[0]); await Promise.all([p.waitForURL((u) => u.pathname !== '/login/code'), p.click('button[type=submit]')]);
  await p.goto(BASE + '/account'); await p.getByRole('button', { name: 'Turn off', exact: true }).click();
  const dlg = p.getByRole('dialog'); await dlg.locator('input[name=password]').fill(PW); await dlg.locator('input[name=code]').fill(rec[1]);
  await dlg.locator('button[type=submit]').click();
  await p.getByRole('button', { name: 'Set up two-step sign-in' }).waitFor();
  ok('it is off again', true);
  await signOut(); await signIn('/overview');
  ok('and sign-in is back to a password alone', path(p) === '/overview');

  await browser.close();
  console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
