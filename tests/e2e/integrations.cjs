/**
 * End-to-end check in a real browser: starts the built app (npm run build first) on port 9003 against local stand-ins for the
 * mail server, Africa's Talking and Anthropic, then exercises invites, resets, SMS and the AI engine panels.
 * It changes the dev database (invites a user, resets two passwords), so run `npm run db:reset && npm run db:seed` after.
 *   NODE_PATH=<dir with playwright>:node_modules node tests/e2e/integrations.cjs
 */
const http = require('http'); const { spawn } = require('child_process');
const { SMTPServer } = require('smtp-server'); const { simpleParser } = require('mailparser');
const { chromium } = require('playwright');
const PW = 'EcoTrack#2026'; const BASE = 'http://localhost:9003';
const mails = [], atCalls = [], aiCalls = [];
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const smtp = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS', 'AUTH'], onData(st, _s, cb) { simpleParser(st).then((p) => { mails.push(p); cb(); }, cb); } });
  const smtpPort = await new Promise((r) => smtp.listen(0, '127.0.0.1', () => r(smtp.server.address().port)));
  const at = http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
    atCalls.push({ url: req.url, b }); res.writeHead(201, { 'content-type': 'application/json' });
    const to = new URLSearchParams(b).get('to')?.split(',') ?? [];
    res.end(JSON.stringify({ SMSMessageData: { Message: 'ok', Recipients: to.map((n, i) => ({ statusCode: 101, number: n, cost: 'KES 0.8', status: 'Success', messageId: 'ATXid_e2e' + atCalls.length + '_' + i })) } })); }); });
  const atPort = await listen(at);
  const ai = http.createServer((req, res) => { let b = ''; req.on('data', (c) => b += c); req.on('end', () => {
    aiCalls.push(b); const j = b ? JSON.parse(b) : {}; const sys = j.system || '';
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url.startsWith('/v1/models')) return res.end(JSON.stringify({ id: 'claude-sonnet-5-5', type: 'model', display_name: 'Claude Sonnet 5.5', created_at: '2026-01-01T00:00:00Z' }));
    let out;
    if (sys.includes('A resident reported')) out = { responsibleTeam: 'Collection crew', urgency: 'high', urgencyStatement: 'Clear it today before the rain.', suggestedActions: ['Send a crew with a tipper.', 'Photograph the site.', 'Tell the resident when it is done.'] };
    else if (sys.includes('avoided greenhouse-gas')) out = { estimateKgCo2e: 1400, lowKgCo2e: 1000, highKgCo2e: 1800, climateRating: 'B', creditReadiness: 'medium', explanation: 'Typical for mixed recyclables.', assumptions: ['Sorted bales'], evidenceNeeded: ['Weighbridge tickets'] };
    else out = { weeks: [1, 2, 3, 4].map((i) => ({ valueKg: 2000 + i, lowKg: 1500, highKg: 2600 })), drivers: ['Short rains start'], explanation: 'Slight rise.' };
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 5, output_tokens: 5 } })); }); });
  const aiPort = await listen(ai);

  const app = spawn('npx', ['next', 'start', '-p', '9003'], { cwd: '/home/claude/ecotrack-platform', env: { ...process.env, APP_URL: BASE, SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_SECURITY: 'none', SMTP_FROM: 'no-reply@ecotrack.test', AT_BASE_URL: `http://127.0.0.1:${atPort}`, AT_USERNAME: 'ecotrack', AT_API_KEY: 'k', ANTHROPIC_BASE_URL: `http://127.0.0.1:${aiPort}`, ANTHROPIC_API_KEY: 'sk-test' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

  const browser = await chromium.launch();
  const login = async (ctx, email, pw = PW) => { const p = await ctx.newPage(); await p.goto(BASE + '/login'); await p.fill('input[name=email]', email); await p.fill('input[name=password]', pw);
    await Promise.all([p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 }), p.click('button[type=submit]')]); return p; };
  try {
    // 1. Invite: link shown AND email sent
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await login(ctx, 'administrator@ecotrack.test');
    await p.goto(BASE + '/admin/users');
    await p.click('button:has-text("Invite someone")');
    const invitee = `e2e.${Date.now()}@example.com`;
    await p.fill('input[name=email]', invitee);
    await p.click('button:has-text("Create invitation")');
    await p.waitForSelector('text=Email sent to', { timeout: 20000 }).catch(() => {});
    const dlg = await p.locator('[role=dialog]').innerText();
    ok(dlg.includes('Email sent to ' + invitee), 'invite dialog says the email was sent');
    const link = (await p.locator('[role=dialog] code').innerText()).trim();
    ok(/\/invite\/[A-Za-z0-9_-]{20,}$/.test(link) && link.startsWith(BASE), 'invite dialog shows the link: ' + link.slice(0, 50) + '…');
    await new Promise((r) => setTimeout(r, 800));
    const m = mails.find((x) => String(x.to?.text).includes(invitee));
    ok(!!m && m.text.includes(link), 'the invitee received an email containing the same link');
    // the emailed link works
    const ctx2 = await browser.newContext(); const p2 = await ctx2.newPage();
    await p2.goto(link); await p2.fill('input[name=name]', 'E2E Hire'); await p2.fill('input[name=password]', 'Tr33-Hugger#2026');
    await Promise.all([p2.waitForURL((u) => !u.pathname.startsWith('/invite'), { timeout: 30000 }), p2.click('button[type=submit]')]);
    ok(!new URL(p2.url()).pathname.startsWith('/invite'), 'the emailed invitation link signs the new person in');
    await ctx2.close();

    // 2. Admin reset link: shown AND emailed
    await p.goto(BASE + '/admin/users');
    await p.locator('li:has-text("Grace Njeri") button:has-text("Reset link")').click();
    await p.waitForSelector('text=Email sent to', { timeout: 20000 }).catch(() => {});
    const d2 = await p.locator('[role=dialog]').innerText();
    ok(d2.includes('Email sent'), 'reset-link dialog says the email was sent');
    await new Promise((r) => setTimeout(r, 800));
    ok(mails.some((x) => String(x.to?.text).includes('accountant@ecotrack.test') && /\/reset\//.test(x.text)), 'Grace received the reset email');

    // 3. Self-service forgot password
    const ctx3 = await browser.newContext(); const p3 = await ctx3.newPage();
    const before = mails.length;
    await p3.goto(BASE + '/forgot'); await p3.fill('input[name=email]', 'fleet@ecotrack.test'); await p3.click('button[type=submit]');
    await p3.waitForSelector('text=on its way', { timeout: 15000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    const rm = mails.slice(before).find((x) => String(x.to?.text).includes('fleet@ecotrack.test'));
    ok(!!rm, 'forgot-password sends the email');
    const rl = rm && rm.text.match(/https?:\/\/\S+\/reset\/\S+/)?.[0];
    await p3.goto(rl); await p3.fill('input[name=password]', 'Fleet-New#2026'); await p3.click('button[type=submit]');
    await p3.waitForURL(/\/login/, { timeout: 20000 }).catch(() => {});
    ok(p3.url().includes('/login'), 'the emailed reset link lets the person choose a new password');
    // unknown email gets the same answer and no mail
    const n0 = mails.length; await p3.goto(BASE + '/forgot'); await p3.fill('input[name=email]', 'nobody@example.com'); await p3.click('button[type=submit]');
    await p3.waitForSelector('text=on its way', { timeout: 15000 }).catch(() => {}); await new Promise((r) => setTimeout(r, 1200));
    ok(mails.length === n0, 'an unknown address gets the same page and no email');
    await ctx3.close();

    // 4. SMS broadcast
    await p.goto(BASE + '/marketing');
    const p4 = await login(await browser.newContext({ viewport: { width: 1280, height: 900 } }), 'clients@ecotrack.test');
    await p4.goto(BASE + '/marketing');
    await p4.selectOption('select[name=channel]', 'sms'); await p4.fill('input[name=subject]', 'Holiday'); await p4.fill('textarea[name=body]', 'No pickups on Mashujaa Day.');
    await p4.click('button:has-text("Send now")');
    await p4.waitForSelector('text=accepted for sending', { timeout: 20000 }).catch(() => {});
    ok(await p4.locator('text=accepted for sending').count() > 0, 'broadcast reports how many SMS were accepted');
    ok(atCalls.some((c) => c.url === '/version1/messaging' && /Holiday/.test(decodeURIComponent(c.b))), "Africa's Talking received the broadcast");

    // 5. Integrations page
    const pi = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await pi.goto(BASE + '/login'); await pi.fill('input[name=email]', 'administrator@ecotrack.test'); await pi.fill('input[name=password]', PW);
    await Promise.all([pi.waitForURL((u) => !u.pathname.startsWith('/login')), pi.click('button[type=submit]')]);
    await pi.goto(BASE + '/admin/integrations');
    const body = await pi.locator('main').innerText();
    ok(['M-Pesa', "Africa’s Talking", 'Email (SMTP)', 'AI engine (Anthropic)'].every((x) => body.includes(x)), 'Integrations lists all four providers');
    ok((body.match(/Live \(server settings\)/g) ?? []).length === 3, 'email, SMS and the AI engine show as live; M-Pesa as simulated');
    ok(body.includes('Delivery Reports') && body.includes('/api/sms/delivery/'), 'the delivery-report URL is shown');

    // 6. The AI engine on a citizen report (municipality)
    const pm = await login(await browser.newContext({ viewport: { width: 1280, height: 900 } }), 'municipality@ecotrack.test');
    await pm.goto(BASE + '/citizen-reports');
    const href = await pm.locator('main a[href^="/citizen-reports/"]').first().getAttribute('href');
    await pm.goto(BASE + href);
    await pm.click('button:has-text("Ask the AI engine for a plan")');
    await pm.waitForSelector('text=Collection crew', { timeout: 20000 }).catch(() => {});
    ok(await pm.locator('text=Collection crew').count() > 0 && await pm.locator('text=Send a crew with a tipper').count() > 0, 'citizen report shows the AI engine’s suggested response');
    ok(await pm.locator('text=Advice from the AI engine').count() > 0, 'advice is labelled as the AI engine’s and unsaved');
    ok(aiCalls.some((b) => b.includes('<data label=')), 'the report text went to the AI engine fenced as data');

    // 7. Carbon page and outlook
    await p.goto(BASE + '/carbon');
    await p.selectOption('select[name=factorKey]', 'mixed_recyclables'); await p.fill('input[name=outputKg]', '1000'); await p.click('button:has-text("Estimate")');
    await p.waitForSelector('text=Climate benefit', { timeout: 20000 }).catch(() => {});
    const ct = await p.locator('main').innerText();
    ok(ct.includes('1,400') && ct.includes('Credit readiness medium'), 'carbon page shows the table figure and the AI engine’s estimate');
    await p.goto(BASE + '/analytics');
    if (await p.locator('button:has-text("Ask the AI engine for an outlook")').count()) {
      await p.click('button:has-text("Ask the AI engine for an outlook")'); await p.waitForSelector('text=Straight-line trend', { timeout: 20000 }).catch(() => {});
      ok(await p.locator('text=Straight-line trend').count() > 0, 'analytics shows the AI engine’s outlook beside the baseline');
    } else ok(false, 'analytics has the outlook panel');
  } catch (e) { console.log('ERROR', e.message); fails.push(e.message); }
  await browser.close(); app.kill(); try { require('child_process').execSync("pkill -f 'next-serve[r]' -P " + app.pid); } catch {} try { for (const pid of require('child_process').execSync('pgrep -f "next-serve[r]"').toString().split('\\n').filter(Boolean)) { const env = require('fs').readFileSync('/proc/' + pid + '/environ', 'utf8'); if (env.includes('APP_URL=' + BASE)) process.kill(Number(pid)); } } catch {} smtp.close(); at.close(); ai.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll checks passed'); process.exit(fails.length ? 1 : 0);
})();
