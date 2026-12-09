// Real sign-in flow against scripts/qa/mock-supabase.cjs (started here on port 8790).
//   PLAYWRIGHT=<path to playwright> node scripts/qa/auth.cjs
const { spawn } = require('child_process'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const BASE = 'http://127.0.0.1:8790';
const fails = []; const ok = (cond, what) => { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) fails.push(what); };
const api = async (p, body) => (await fetch(BASE + p, body ? { method: 'POST', body: JSON.stringify(body) } : {})).json();
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, 'mock-supabase.cjs'), '8790'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const b = await chromium.launch(); const errs = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    const err = async () => { await p.waitForSelector('#lgErr:not([hidden])', { timeout: 5000 }); return p.locator('#lgErr').innerText(); };
    const creds = async (email, pw) => { await p.fill('[name=email]', email); await p.fill('[name=password]', pw); await p.click('#loginForm [type=submit]'); };
    await p.goto(BASE + '/?lang=ru'); await p.evaluate(() => { localStorage.setItem('fn.lang', 'ru'); }); await p.reload();
    ok(await p.locator('#roleList').count() === 0 && await p.locator('[name=email]').count() === 1, 'server mode: e-mail form, no demo role picker');
    await creds('new@fn.uz', 'wrong-password'); ok((await err()).includes('Неверная'), 'wrong password -> clear error');
    // first login: enrol TOTP
    await creds('new@fn.uz', 'Temp-Password-1'); await p.waitForSelector('.mfa-qr');
    const secret = (await p.locator('code.mono').innerText()).trim();
    ok(await p.locator('.mfa-qr').evaluate((i) => i.complete && i.naturalWidth > 0), 'QR image renders (bare SVG from the server)'); ok(secret.length >= 16, 'enrolment shows QR and manual key');
    await p.fill('[name=code]', '000000'); await p.click('#loginForm [type=submit]'); ok((await err()).includes('Код'), 'wrong code -> error, stays on step');
    await p.fill('[name=code]', (await api('/__test/totp?secret=' + secret)).code); await p.click('#loginForm [type=submit]');
    await p.waitForSelector('[name=pw1]'); ok(true, 'after 2FA: forced change of temporary password');
    await p.fill('[name=pw1]', 'New-Password-2026'); await p.fill('[name=pw2]', 'New-Password-2027'); await p.click('#loginForm [type=submit]'); ok((await err()).includes('не совпадают'), 'mismatch caught');
    await p.fill('[name=pw1]', 'Temp-Password-1'); await p.fill('[name=pw2]', 'Temp-Password-1'); await p.click('#loginForm [type=submit]'); ok((await err()).includes('отличаться'), 'same password refused');
    await p.fill('[name=pw1]', 'New-Password-2026'); await p.fill('[name=pw2]', 'New-Password-2026'); await p.click('#loginForm [type=submit]');
    await p.waitForSelector('.page'); const top = await p.locator('#top').innerText();
    ok(top.includes('Rahimova'), 'signed in as the profile person (' + top.split('\n').find((l) => l.includes('Rahimova')) + ')');
    let st = await api('/__test/state'); ok(st.users.u1.password === 'New-Password-2026' && !st.users.u1.profile.must_change_password && st.users.u1.factors.filter((f) => f.status === 'verified').length === 1, 'server: password changed, flag cleared, one verified factor');
    ok(JSON.stringify(st.audit) === JSON.stringify([['auth.password', 'u1'], ['auth.login', 'u1']]), 'audit: password + login ' + JSON.stringify(st.audit));
    ok(!(await p.evaluate(() => Object.keys(localStorage).concat(Object.values(sessionStorage)).join(' '))).includes('eyJ'), 'no access token in browser storage');
    // reload restores the session without a new login record
    await p.reload(); await p.waitForSelector('.page'); st = await api('/__test/state'); ok(st.audit.length === 2, 'reload: session restored, no extra login entry');
    // logout
    await p.click('[data-action=logout]'); await p.waitForSelector('[name=email]'); await p.waitForTimeout(400); st = await api('/__test/state');
    ok(st.audit.at(-1)[0] === 'auth.logout' && !(await p.evaluate(() => sessionStorage.getItem('fn.auth'))), 'logout: audited, saved session removed');
    await p.reload(); await p.waitForTimeout(500); ok(await p.locator('[name=email]').isVisible(), 'after logout reload shows sign-in, not the app');
    // second login with existing factor; language switch mid-flow keeps the step
    await creds('head@fn.uz', 'Head-Password-12'); await p.waitForSelector('[name=code]');
    await p.click('[data-seg="lang"] [data-seg-v="uz"]').catch(() => {}); ok(await p.locator('[name=code]').count() === 1, 'language switch keeps the 2FA step');
    await p.fill('[name=code]', (await api('/__test/totp?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).code); await p.click('#loginForm [type=submit]');
    await p.waitForSelector('.page'); ok((await p.locator('#top').innerText()).includes('Toshmatov'), 'existing user: code only, then in');
    await p.click('[data-action=logout]'); await p.waitForSelector('[name=email]');
    // switched-off account
    await creds('off@fn.uz', 'Off-Password-123'); await p.waitForSelector('[name=code]');
    await p.fill('[name=code]', (await api('/__test/totp?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).code); await p.click('#loginForm [type=submit]');
    const e1 = await err(); ok(await p.locator('[name=email]').count() === 1 && e1.length > 10, 'switched-off account: refused (' + e1 + ')');
    // society role without its organisation: no republic-wide fallback
    await creds('noscope@fn.uz', 'NoScope-Pass-12'); await p.waitForSelector('[name=code]');
    await p.fill('[name=code]', (await api('/__test/totp?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).code); await p.click('#loginForm [type=submit]');
    await err(); ok(await p.locator('[name=email]').count() === 1, 'accountant with no organisation: refused');
    // rate limit
    await api('/__test/reset', {}); for (let i = 0; i < 6; i++) await creds('x@fn.uz', 'bad-password-x');
    ok((await err()).length > 10, 'too many attempts -> rate-limit message');
    // expired 15-min token: short expiry is renewed in the background
    await api('/__test/reset', { expiresIn: 70 }); await p.reload();
    await creds('head@fn.uz', 'Head-Password-12'); await p.waitForSelector('[name=code]');
    await p.fill('[name=code]', (await api('/__test/totp?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).code); await p.click('#loginForm [type=submit]'); await p.waitForSelector('.page');
    await p.waitForTimeout(12000); st = await api('/__test/state'); ok(st.calls.filter((c) => c.endsWith('?refresh_token')).length >= 1, 'token renewed before it expires');
    st = await api('/__test/state'); ok(!st.calls.includes('GLOBAL LOGOUT'), 'logout ends this device only');
    ok(errs.length === 0, 'no page errors ' + errs.join('; '));
  } finally { await b.close(); srv.kill(); }
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed'); process.exit(fails.length ? 1 : 0);
})();
