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
    // duplicated tab: the copy gets the sign-in screen, the original keeps working
    const dup = await ctx.newPage(); await dup.goto(BASE + '/');
    await dup.evaluate((kv) => { for (const [k, v] of kv) sessionStorage.setItem(k, v); }, await p.evaluate(() => Object.entries(sessionStorage)));
    await dup.reload(); await dup.waitForSelector('#lgErr:not([hidden])'); ok(await dup.locator('[name=email]').isVisible(), 'duplicated tab: sign-in screen with a note');
    await p.reload(); await p.waitForSelector('.page'); ok((await p.locator('#top').innerText()).includes('Rahimova'), 'original tab still signed in');
    await dup.close();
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
    // administrator script: create from a CSV, sign in with the temporary password, reset with 2FA removal, switch off
    const fs = require('fs'), os = require('os'), { execFileSync } = require('child_process');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fnusers-')), envs = { ...process.env, FN_API: BASE, FN_SERVICE_KEY: 'test-service-key', FN_OUT: tmp };
    const users = (...a) => { try { return execFileSync('python', [path.join(__dirname, '..', 'users.py'), ...a], { env: envs, encoding: 'utf8' }); } catch (e) { return 'EXIT ' + e.status + ' ' + e.stdout + e.stderr; } };
    fs.writeFileSync(path.join(tmp, 'bad.csv'), ['full_name;email;role;scope', 'A;not-an-email;acc;R10-S1', 'B;b@fn.uz;region;R10-S1', ''].join('\n'));
    const bad = users('add', path.join(tmp, 'bad.csv')); ok(bad.includes('nothing created') && bad.includes('line 2') && bad.includes('line 3'), 'users.py: bad file refused as a whole');
    fs.writeFileSync(path.join(tmp, 'people.csv'), ['﻿full_name;email;role;scope', '# example;x@y.uz;acc;R10-S1', 'N. Karimova;nk@fn.uz;acc;r10-s1', 'O. Alimov;head@fn.uz;head;', ''].join('\n'));
    const out = users('add', path.join(tmp, 'people.csv')); ok(/1 created, 1 skipped, 0 failed/.test(out), 'users.py add: new one made, existing one skipped');
    const pwFile = fs.readdirSync(tmp).find((f) => f.startsWith('new-accounts')); const row = fs.readFileSync(path.join(tmp, pwFile), 'utf8').split(/\r?\n/)[1].split(';');
    ok(/^([A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4}$/.test(row[4]) && row[3] === 'R10-S1', 'temporary password in the private file: ' + row[4].replace(/./g, '*').slice(0, 6) + '…');
    await creds('nk@fn.uz', row[4]); await p.waitForSelector('.mfa-qr'); const sec2 = (await p.locator('code.mono').innerText()).trim();
    await p.fill('[name=code]', (await api('/__test/totp?secret=' + sec2)).code); await p.click('#loginForm [type=submit]'); await p.waitForSelector('[name=pw1]');
    await p.fill('[name=pw1]', 'Karimova-Own-Pass1'); await p.fill('[name=pw2]', 'Karimova-Own-Pass1'); await p.click('#loginForm [type=submit]'); await p.waitForSelector('.page');
    ok((await p.locator('#top').innerText()).includes('Karimova'), 'new account: temporary password -> 2FA -> own password -> in');
    await p.click('[data-action=logout]'); await p.waitForSelector('[name=email]');
    const rs = users('reset', 'nk@fn.uz', '--2fa'); const pw2 = (rs.match(/password\s+(\S+)/) || [])[1];
    await creds('nk@fn.uz', pw2 || 'x'); await p.waitForSelector('.mfa-qr'); ok(true, 'reset --2fa: new temporary password works, phone app set up again');
    await p.click('[data-auth=cancel]'); await p.waitForSelector('[name=email]');
    users('off', 'nk@fn.uz'); await creds('nk@fn.uz', pw2); const offMsg = await err(); ok(offMsg.length > 10 && await p.locator('[name=email]').count() === 1, 'off: cannot sign in');
    ok(/nk@fn.uz .*OFF/.test(users('list')), 'list shows the switched-off account');
    fs.rmSync(tmp, { recursive: true, force: true });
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
