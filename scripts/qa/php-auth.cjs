// Real sign-in on the PHP server, end to end: local PHP 8.2 + MariaDB, the app in php mode, Playwright.
//   PLAYWRIGHT=... PHP=<php.exe> MYSQL=<mariadb.exe> node scripts/qa/php-auth.cjs
// Needs a MariaDB on 127.0.0.1:3307 with database fn_test for user fn/fnpass (see the notes in the commit).
const { spawn, execFileSync } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const ROOT = path.join(__dirname, '..', '..'), PORT = 8791, BASE = `http://localhost:${PORT}`;
const PHP = process.env.PHP || 'php', MYSQL = process.env.MYSQL || 'mariadb';
const fails = []; const ok = (c, w) => { console.log((c ? 'ok   ' : 'FAIL ') + w); if (!c) fails.push(w); };
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const unb32 = (s) => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const o = []; for (let i = 0; i + 8 <= bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(o); };
const totp = (sec, dt = 0) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor((Date.now() + dt) / 30000))); const h = crypto.createHmac('sha1', unb32(sec)).update(c).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
// a code the server has not seen yet for this account (each code works once): waits for the next 30 s step if needed
const freshCode = async (sec, email = 'admin@nazorat.test') => {
  const step = +sql(`SELECT totp_step FROM fn_users WHERE email = '${email}'`).trim();
  for (;;) { const now = Math.floor(Date.now() / 30000); if (step < now + 1) { const target = Math.max(step + 1, now); return totp(sec, target * 30000 + 1000 - Date.now()); } await new Promise((r) => setTimeout(r, 2000)); }
};
// codes are e-mailed: the test server writes each message to a folder; the newest unread one for an address is taken
const MAILDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fnmail-')); const seenMail = new Set();
const mailCode = async (to) => {
  for (let i = 0; i < 40; i++) {
    const f = fs.readdirSync(MAILDIR).sort().reverse().find((n) => !seenMail.has(n) && fs.readFileSync(path.join(MAILDIR, n), 'utf8').startsWith('To: ' + to + '\n') && /Kod \/ Код: \d{6}/.test(fs.readFileSync(path.join(MAILDIR, n), 'utf8')));
    if (f) { fs.readdirSync(MAILDIR).forEach((n) => seenMail.add(n)); return fs.readFileSync(path.join(MAILDIR, f), 'utf8').match(/Kod \/ Код: (\d{6})/)[1]; }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no code e-mailed to ' + to + ' in ' + MAILDIR + ': ' + fs.readdirSync(MAILDIR).map((n) => fs.readFileSync(path.join(MAILDIR, n), 'utf8').slice(0, 120)).join(' | '));
};
const sql = (q) => execFileSync(MYSQL, ['-ufn', '-pfnpass', '-h127.0.0.1', '-P3307', '-N', '-B', 'fn_test', '-e', q], { encoding: 'utf8' });

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fnphp-')); const TOKEN = crypto.randomBytes(24).toString('hex'), AUDIT = crypto.randomBytes(32).toString('hex');
  fs.copyFileSync(path.join(ROOT, 'server/php/app.php'), path.join(dir, 'app.php'));
  fs.writeFileSync(path.join(dir, 'orgs.json'), execFileSync(process.execPath, [path.join(ROOT, 'scripts/orgs.mjs')]));
  fs.writeFileSync(path.join(dir, 'config.php'), `<?php return ['db_host' => '127.0.0.1;port=3307', 'db_name' => 'fn_test', 'db_user' => 'fn', 'db_pass' => 'fnpass', 'totp_key' => '${crypto.randomBytes(32).toString('base64')}', 'audit_key' => '${AUDIT}', 'setup_token' => '${TOKEN}', 'mail_off' => true, 'mail_dir' => '${MAILDIR.replace(/\\/g, '/')}'];`);
  sql('DROP TABLE IF EXISTS fn_devices, fn_sessions, fn_attempts, fn_audit, fn_users, fn_meta, fn_state, fn_state_history, fn_rows, fn_rows_hist, fn_events, fn_requests, fn_logins');
  const srv = spawn(PHP, ['-S', `localhost:${PORT}`, '-t', ROOT, path.join(__dirname, 'php-router.php')], { env: { ...process.env, FN_APP_DIR: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
  let phpErr = ''; srv.stderr.on('data', (d) => { const s = String(d); if (process.env.PHPLOG) process.stderr.write(s); if (/Fatal|Warning|Notice|Deprecated|fn api/.test(s)) phpErr += s; });
  await new Promise((r) => setTimeout(r, 900));
  const post = (p, body, h = {}) => fetch(BASE + '/api' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FN': '1', ...h }, body: JSON.stringify(body) });
  const b = await chromium.launch(); const errs = [];
  try {
    // first administrator
    ok((await post('/setup', { full_name: 'Admin', email: 'admin@nazorat.test' }, { 'X-FN-Setup': 'wrong'.repeat(10) })).status === 403, 'setup: wrong token refused');
    const su = await (await post('/setup', { full_name: 'Bosh administrator', email: 'admin@nazorat.test' }, { 'X-FN-Setup': TOKEN })).json();
    ok(/^([A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4}$/.test(su.password || ''), 'setup: first admin with a temporary password');
    ok((await post('/setup', { full_name: 'X', email: 'x@nazorat.test' }, { 'X-FN-Setup': TOKEN })).status === 409, 'setup: works only once');
    sql('UPDATE fn_users SET created_at = NOW() - INTERVAL 3 DAY'); // an account older than the 12 h session limit must still sign in
    ok((await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status === 403, 'POST without X-FN header refused (CSRF)');
    ok((await post('/login', {}, { Origin: 'https://evil.example' })).status === 403, 'foreign Origin refused');
    ok(/argon2id/.test(sql("SELECT pw_hash FROM fn_users LIMIT 1")), 'passwords stored as Argon2id hashes');

    const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    const err = async () => { await p.waitForSelector('#lgErr:not([hidden])', { timeout: 6000 }); return p.locator('#lgErr').innerText(); };
    const submit = () => p.click('#loginForm [type=submit]');
    const logoutWait = async () => { await Promise.all([p.waitForEvent('load'), p.click('[data-action=logout]')]); await p.waitForSelector('[name=email]'); };
    const creds = async (e, pw) => { await ctx.clearCookies({ name: 'fn_dev' }); await p.fill('[name=email]', e); await p.fill('[name=password]', pw); await submit(); };
    const enrolAndIn = async (e, pw, newPw) => {
      await creds(e, pw); await p.waitForSelector('[name=code]'); const sec = await mailCode(e);
      await p.fill('[name=code]', sec); await submit(); if (newPw) { await p.waitForSelector('[name=pw1]'); await p.fill('[name=pw1]', newPw); await p.fill('[name=pw2]', newPw); await submit(); }
      await p.waitForSelector('.page'); return sec;
    };
    await p.goto(BASE + '/'); await p.evaluate(() => localStorage.setItem('fn.lang', 'ru')); await p.reload();
    await p.waitForSelector('[name=email]');
    ok(await p.locator('#roleList').count() === 0 && !(await p.content()).includes('data-action="resetDemo"'), 'sign-in screen: no role picker, no demo reset');
    await creds('admin@nazorat.test', 'wrong-password'); ok((await err()).includes('Неверная'), 'wrong password');
    await creds('nobody@nazorat.test', 'whatever-pass'); ok((await err()).includes('Неверная'), 'unknown e-mail: same message');
    await creds('admin@nazorat.test', su.password); await p.waitForSelector('[name=pw1]');
    ok(await p.locator('[name=code]').count() === 0, 'administrator: no second step, straight to the new password');
    ok((await fetch(BASE + '/api/admin/users')).status === 401, 'admin API closed without the session cookie');
    await p.fill('[name=pw1]', 'short'); await p.fill('[name=pw2]', 'short'); await submit(); ok(await p.locator('[name=pw1]').count() === 1, 'short password blocked');
    await p.fill('[name=pw1]', 'Admin-is-in-it-2026'); await p.fill('[name=pw2]', 'Admin-is-in-it-2026'); await submit(); ok((await err()).includes('почт'), 'password containing the e-mail name refused');
    await p.fill('[name=pw1]', 'qwerty123456'); await p.fill('[name=pw2]', 'qwerty123456'); await submit(); ok((await err()).length > 5 && await p.locator('[name=pw1]').count() === 1, 'common password refused');
    await p.fill('[name=pw1]', su.password); await p.fill('[name=pw2]', su.password); await submit(); ok((await err()).includes('отличаться'), 'same password refused');
    await p.fill('[name=pw1]', 'Bosh-Nazorat-2026x'); await p.fill('[name=pw2]', 'Bosh-Nazorat-2026x'); await submit(); await p.waitForSelector('.page');
    ok((await p.locator('#top').innerText()).includes('Bosh administrator'), 'admin signed in');
    const cookies = await ctx.cookies(); const sid = cookies.find((c) => c.name === 'fn_sid');
    ok(sid && sid.httpOnly && sid.secure && sid.sameSite === 'Strict' && sid.path === '/api/', 'session cookie: HttpOnly, Secure, SameSite=Strict, /api/ only');
    ok(!(await p.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).match(/[0-9a-f]{64}/), 'no session token in browser storage');

    // create a user in Settings
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#accNew');
    await p.fill('#accNew [name=full_name]', 'D. Rahimova'); await p.fill('#accNew [name=email]', 'acc@nazorat.test');
    await p.selectOption('#accNew [name=role]', 'acc'); await p.selectOption('#accNew [name=scope]', 'R10-S1'); await p.click('#accNew [type=submit]');
    await p.waitForSelector('.acc-pw'); const tmp = (await p.locator('.acc-pw').innerText()).trim(); ok(/^([A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4}$/.test(tmp), 'new user: temporary password shown once');
    await p.click('[data-acc=close]'); await p.waitForTimeout(400);
    // shared data on the server: a holiday added by the administrator
    await p.fill('#holAdd [name=d]', '2026-12-28'); await p.click('#holAdd button'); await p.waitForTimeout(2500); await p.waitForSelector('#holAdd');
    ok((await p.locator('.card', { hasText: '28.12.2026' }).count()) > 0 && sql("SELECT doc FROM fn_state WHERE part = 'holidays'").includes('2026-12-28'), 'holiday saved in MySQL and shown after reload');
    ok(sql("SELECT kind FROM fn_audit WHERE kind LIKE 'data.%'").includes('data.holidays'), 'data change written to the audit log');
    // server hardening
    const api = (path, body) => p.evaluate((x) => fetch('/api' + x.path, x.body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify(x.body) } : {}).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null) })), { path, body });
    const h = await api('/health'); ok(h.s === 200 && h.j.ok === true, 'health check goes through the database');
    const v = await api('/admin/audit/verify'); ok(v.s === 200 && v.j.ok === true && v.j.checked > 3, 'audit chain verifies');
    const uid = sql("SELECT id FROM fn_users WHERE email = 'acc@nazorat.test'").trim();
    ok((await api(`/admin/users/${uid}/active`, {})).s === 422 && sql(`SELECT active FROM fn_users WHERE id = ${uid}`).trim() === '1', 'missing "active" flag refused, account untouched');
    ok((await api(`/admin/users/${uid}/active`, { active: 'false' })).s === 422, 'textual flag refused');
    ok((await api(`/admin/users/${uid}/reset`, { mfa: 'yes' })).s === 422, 'textual 2FA-reset flag refused');
    ok((await api('/state', { part: 'holidays', doc: '{}', base: '1' })).s === 422, 'non-integer version refused');
    sql("INSERT INTO fn_users (email, full_name, role, pw_hash) VALUES ('admin2@nazorat.test', 'Ikkinchi admin', 'admin', 'x')");
    const a2 = sql("SELECT id FROM fn_users WHERE email = 'admin2@nazorat.test'").trim();
    ok((await api(`/admin/users/${a2}/active`, { active: false })).s === 200, 'second administrator can be switched off');
    sql(`UPDATE fn_users SET active = 1 WHERE id = ${a2}`);
    sql("UPDATE fn_users SET active = 0 WHERE email = 'admin@nazorat.test'");
    ok(sql(`SELECT COUNT(*) FROM fn_users WHERE role = 'admin' AND active = 1`).trim() === '1', 'setup for last-admin check');
    sql("UPDATE fn_users SET active = 1 WHERE email = 'admin@nazorat.test'");
    sql(`DELETE FROM fn_users WHERE id = ${a2}`);
    const kind2 = sql('SELECT kind FROM fn_audit WHERE id = 2').trim();
    sql("UPDATE fn_audit SET kind = 'tampered' WHERE id = 2");
    const v2 = await api('/admin/audit/verify'); ok(v2.j && v2.j.ok === false && v2.j.first_bad === 2, 'tampered journal entry detected');
    sql(`UPDATE fn_audit SET kind = '${kind2}' WHERE id = 2`);
    // switching to real work: the sample records are deleted, the site opens empty and without errors
    sql("INSERT INTO fn_rows (tbl, id, org, ver, doc, updated_at) VALUES ('closings', 'C-demo', 'R01-S1', 1, '{}', NOW())");
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#goLive');
    await p.fill('#goLive [name=w]', 'нет'); await p.click('#goLive button'); await p.waitForTimeout(500);
    ok(sql("SELECT v FROM fn_meta WHERE k = 'dataset'").trim() === 'demo', 'wrong confirmation word: nothing happens');
    await p.fill('#goLive [name=w]', 'РАБОТА'); await Promise.all([p.waitForEvent('load'), p.click('#goLive button')]); await p.waitForSelector('.page');
    ok(sql("SELECT v FROM fn_meta WHERE k = 'dataset'").trim() === 'live' && sql('SELECT COUNT(*) FROM fn_rows').trim() === '0', 'administrator switched to real work: sample records deleted');
    await p.evaluate(() => { location.hash = '#/dashboard'; }); await p.waitForSelector('[data-k=active]');
    ok((await p.locator('[data-k=active]').innerText()).trim() === '0', 'real work starts with no members');
    ok((await api('/admin/dataset', { mode: 'live', confirm: 'LIVE' })).s === 409, 'the switch happens only once');
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#accNew [name=full_name]');
    await p.fill('#accNew [name=full_name]', 'Dup'); await p.fill('#accNew [name=email]', 'acc@nazorat.test'); await p.selectOption('#accNew [name=role]', 'head'); await p.click('#accNew [type=submit]');
    await p.waitForSelector('.toast'); ok((await p.locator('.toast').last().innerText()).includes('уже есть'), 'duplicate e-mail refused');
    ok((await p.locator('#accounts tbody tr').count()) === 2, 'list shows both accounts');
    await logoutWait();

    // the new person: temporary password -> 2FA -> own password; no admin powers
    // the first sign-in: a code by e-mail (shown masked, a wrong one refused), then the own password
    await creds('acc@nazorat.test', tmp); await p.waitForSelector('[name=code]'); const usec = await mailCode('acc@nazorat.test');
    ok(!(await p.locator('#loginForm').innerText()).includes('acc@nazorat') && (await p.locator('#loginForm').innerText()).includes('ac•'), 'code e-mailed, the address shown masked');
    await p.fill('[name=code]', usec === '123456' ? '654321' : '123456'); await submit(); ok((await err()).includes('Код'), 'wrong code refused');
    await p.fill('[name=code]', usec); await submit(); await p.waitForSelector('[name=pw1]');
    await p.fill('[name=pw1]', 'Rahimova-Own-Pass-1'); await p.fill('[name=pw2]', 'Rahimova-Own-Pass-1'); await submit(); await p.waitForSelector('.page');
    ok((await p.locator('#top').innerText()).includes('Rahimova'), 'accountant signed in with own password');
    const dc = (await ctx.cookies()).find((c) => c.name === 'fn_dev');
    ok(dc && dc.httpOnly && dc.secure && dc.sameSite === 'Strict', 'device cookie: HttpOnly, Secure, SameSite=Strict');
    await logoutWait(); await p.fill('[name=email]', 'acc@nazorat.test'); await p.fill('[name=password]', 'Rahimova-Own-Pass-1'); await submit(); await p.waitForSelector('.page');
    ok(true, 'the same device after the own password change: no code again');
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForTimeout(600); ok(await p.locator('#accounts').count() === 0, 'accountant: no user administration');
    ok((await p.locator('.card', { hasText: '28.12.2026' }).count()) > 0, 'accountant sees the holiday the administrator saved (shared server data)');
    const ver = await p.evaluate(() => fetch('/api/state').then((r) => r.json()).then((d) => d.version));
    const st = (part, doc, base) => p.evaluate((a) => fetch('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify(a) }).then((r) => r.status), { part, doc, base });
    ok(await st('holidays', '{}', ver) === 403, 'accountant cannot change the holiday calendar');
    // records: one row each, checked against the person's organisation (R10-S1)
    const postRows = (body) => p.evaluate(([a, ds]) => fetch('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify({ dataset: ds, ...a }) }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => null) })), [body, sql("SELECT v FROM fn_meta WHERE k = 'dataset'").trim()]);
    const mem = (id, soc, extra = {}) => ({ tbl: 'members', id, doc: JSON.stringify({ id, society: soc, region: soc.split('-')[0], group: soc + '-G1', name: 'Test', doc: 'QA-' + id, joined: '2026-12-01T00:00:00.000Z', paid: 0, due: 1, status: 'active', ...extra }) });
    let r1 = await postRows({ rows: [{ ...mem('M-qa1', 'R10-S1'), base: 0 }], events: [{ kind: 'member', text: 'Test', obj: 'M-qa1', basis: '—' }] });
    ok(r1.s === 200 && r1.j.vers['members:M-qa1'] === 1, 'accountant saves a member of own society');
    ok((await postRows({ rows: [{ ...mem('M-qa1', 'R10-S1'), base: 0 }], events: [] })).s === 409, 'save on top of an old version of the record refused');
    ok((await postRows({ rows: [{ ...mem('M-qa1', 'R10-S1', { due: 2 }), base: 1 }], events: [] })).s === 200 && +sql("SELECT COUNT(*) FROM fn_rows_hist WHERE rid = 'M-qa1'").trim() === 1, 'replaced version of a record kept in history');
    ok((await postRows({ rows: [{ ...mem('M-qa2', 'R01-S1'), base: 0 }], events: [] })).s === 403, 'member of another society refused');
    ok((await postRows({ rows: [{ ...mem('M-qa1', 'R01-S1'), base: 2 }], events: [] })).s === 403, 'moving own record into another society refused');
    ok((await postRows({ rows: [{ ...mem('M-qa3', 'R10-S1', { paid: '<b>1</b>' }), base: 0 }], events: [] })).s === 422, 'markup in a numeric field refused');
    const ob = (extra) => ({ tbl: 'obligations', id: 'QA1-region', base: 0, doc: JSON.stringify({ id: 'QA1-region', from: 'R10-S1', to: 'R10', kind: 'society', rule: 'R-5.9', month: 0, amount: 100, paid: 0, status: 'pending', ...extra }) });
    ok((await postRows({ rows: [ob({ paid: 100, receipts: [{ reference: 'X1', amount: 100, date: '2026-01-05' }] })], events: [] })).s === 403, 'payer cannot confirm its own transfer');
    ok((await postRows({ rows: [ob({ paid: 100 })], events: [] })).s === 403, 'paid amount cannot be typed in without bank confirmations');
    ok((await postRows({ rows: [{ ...mem('M-qa9', 'R10-S99'), base: 0 }], events: [] })).s === 422, 'unknown organisation refused');
    ok((await postRows({ rows: [{ tbl: 'members', id: 'M-qa8', base: 0, doc: JSON.parse(JSON.stringify(mem('M-qa8', 'R10-S1').doc).replace('R10-S1-G1', 'R01-S1-G1')) }], events: [] })).s === 422, 'group of another society refused');
    // the issuer of an order is the person signed in; the issuer can never be faked away
    const ord = (extra) => ({ tbl: 'obligations', id: 'QA2-region', doc: JSON.stringify({ id: 'QA2-region', from: 'R10-S1', to: 'R10', kind: 'society', rule: 'R-5.9', month: 0, amount: 100, paid: 0, status: 'ordered', dueDate: '2026-02-06T00:00:00.000Z', ...extra }) });
    const myId = +sql("SELECT id FROM fn_users WHERE email = 'acc@nazorat.test'").trim();
    ok((await postRows({ rows: [{ ...ord({ orderNo: 'PT-1', createdById: myId + 1000 }), base: 0 }], events: [] })).s === 403, 'order issued in the name of another person refused');
    ok((await postRows({ rows: [{ ...ord({ orderNo: 'PT-1', createdById: myId }), base: 0 }], events: [] })).s === 200, 'order issued by the accountant');
    ok((await postRows({ rows: [{ ...ord({ orderNo: 'PT-1' }), base: 1 }], events: [] })).s === 403, 'issuer cannot be removed from the order');
    // a batch is all or nothing: a stale record in the middle leaves the others untouched
    const before = sql("SELECT COUNT(*) FROM fn_rows").trim();
    ok((await postRows({ rows: [{ ...mem('M-b1', 'R10-S1'), base: 0 }, { ...mem('M-qa1', 'R10-S1'), base: 0 }, { ...mem('M-b2', 'R10-S1'), base: 0 }], events: [{ kind: 'member', text: 'x', obj: 'M-b1', basis: '' }] })).s === 409
      && sql("SELECT COUNT(*) FROM fn_rows").trim() === before && sql("SELECT COUNT(*) FROM fn_events WHERE obj = 'M-b1'").trim() === '0', 'conflict in the middle of a batch: nothing written');
    // a closed month is frozen on the server too
    sql(`INSERT INTO fn_rows (tbl, id, org, ver, doc, updated_at) VALUES ('closings', 'C-qa', 'R10-S1', 1, '{"id":"C-qa","society":"R10-S1","year":2026,"month":0}', NOW())`);
    ok((await postRows({ rows: [{ tbl: 'bank', id: 'TXNQA1', base: 0, doc: JSON.stringify({ id: 'TXNQA1', date: '2026-01-14T19:00:00.000Z', month: 0, amount: 1000, payer: 'X', society: 'R10-S1', region: 'R10', status: 'matched', kind: 'memberDues' }) }], events: [] })).s === 403, 'receipt in a closed month refused');
    // a split must match the statute to the tiyin; a transfer made from it carries exactly its part
    const al = (rows, id = 'AL-qa1') => ({ tbl: 'allocations', id, base: 0, doc: JSON.stringify({ id, society: 'R10-S1', region: 'R10', month: 4, amount: 100.25, rule: 'R-5.9', effective: '2026-05-10', rows }) });
    const good = [{ to: 'region', pct: 20, sum: 20 }, { to: 'center', pct: 10, sum: 10 }, { to: 'society', pct: 60, sum: 60 }, { to: 'groups', pct: 10, sum: 10.25 }];
    ok((await postRows({ rows: [al([{ ...good[0], sum: 25 }, good[1], { ...good[2], sum: 55 }, good[3]])], events: [] })).s === 403, 'split with a wrong regional share refused');
    const obA = (amount) => ({ tbl: 'obligations', id: 'AL-qa1-region', base: 0, doc: JSON.stringify({ id: 'AL-qa1-region', allocationId: 'AL-qa1', from: 'R10-S1', to: 'R10', kind: 'society', rule: 'R-5.9', month: 4, amount, paid: 0, status: 'pending', dueDate: '2026-06-06T00:00:00.000Z' }) });
    ok((await postRows({ rows: [al(good), obA(21)], events: [] })).s === 403, 'transfer amount different from its split part refused');
    ok((await postRows({ rows: [al(good), obA(20)], events: [] })).s === 200, 'correct split and transfer saved together');
    // a page opened before the switch to real work saves nothing
    ok((await p.evaluate(() => fetch('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify({ dataset: 'demo', rows: [], events: [] }) }).then((r) => r.status))) === 409, 'save from a page of the earlier dataset refused');
    // a membership card number is unique
    ok((await postRows({ rows: [{ ...mem('M-qa21', 'R10-S1', { cardNo: 'SAM-777001' }), base: 0 }], events: [] })).s === 200
      && (await postRows({ rows: [{ ...mem('M-qa22', 'R10-S1', { cardNo: 'SAM-777001' }), base: 0 }], events: [] })).s === 403, 'card number used twice refused');
    // an accountant enters data but never closes a month; transfer terms are fixed once issued
    ok((await postRows({ rows: [{ tbl: 'closings', id: 'C-qa2', base: 0, doc: JSON.stringify({ id: 'C-qa2', society: 'R10-S1', year: 2026, month: 3, control: 0 }) }], events: [] })).s === 403, 'accountant cannot close a month');
    const ordVer = +sql("SELECT ver FROM fn_rows WHERE tbl = 'obligations' AND id = 'QA2-region'").trim();
    ok((await postRows({ rows: [{ ...ord({ orderNo: 'PT-1', createdById: myId, receipts: [{ reference: 'B-1', amount: 100, date: '2026-02-03' }], paid: 100 }), base: ordVer }], events: [] })).s === 403, 'payer still cannot confirm after the new checks');
    sql("INSERT INTO fn_rows (tbl, id, org, ver, doc, updated_at) VALUES ('members', 'M-other', 'R01-S1', 1, '{\"id\":\"M-other\"}', NOW())");
    const mine = await p.evaluate(() => fetch('/api/state').then((r) => r.json()));
    ok(mine.rows.members.some((m) => m.id === 'M-qa1') && !mine.rows.members.some((m) => m.id === 'M-other'), 'records of another society never reach the accountant');
    ok(mine.events.some((e) => e.obj === 'M-qa1' && e.user.includes('Rahimova')), 'journal entry stamped by the server with the person');
    ok((await p.evaluate(() => fetch('/api/admin/users').then((r) => r.status))) === 403, 'admin API refused to the accountant');
    // through the interface: a member added by the accountant is on the server after a reload
    await p.evaluate(() => { location.hash = '#/members'; }); await p.waitForSelector('#mAdd'); await p.click('#mAdd');
    await p.fill('#newMember [name=name]', 'Server Sinov Aʼzo'); await p.fill('#newMember [name=doc]', 'QA-777001'); await p.fill('#newMember [name=order]', '№1-B');
    await p.click('#newMember button.primary'); await p.waitForTimeout(1500);
    ok(sql("SELECT COUNT(*) FROM fn_rows WHERE tbl = 'members' AND doc LIKE '%QA-777001%' AND org = 'R10-S1'").trim() === '1', 'member added in the interface stored as its own row');
    ok(sql("SELECT COUNT(*) FROM fn_events WHERE kind = 'member' AND label LIKE 'D. Rahimova%'").trim() !== '0', 'its journal entry stored by the server');
    await p.reload(); await p.waitForSelector('.page'); ok((await p.locator('#top').innerText()).includes('Rahimova'), 'reload keeps the session');
    await p.evaluate(() => { location.hash = '#/members?q=QA-777001'; }); await p.waitForTimeout(800);
    ok((await p.locator('#view').innerText()).includes('Server Sinov'), 'member still there after reload');
    await logoutWait(); await p.reload(); await p.waitForTimeout(700);
    ok(await p.locator('[name=email]').isVisible(), 'after sign-out a reload shows sign-in');
    // the same 2FA code cannot be used twice
    const used = usec; await creds('acc@nazorat.test', 'Rahimova-Own-Pass-1'); await p.waitForSelector('[name=code]');
    await p.fill('[name=code]', used); await submit(); ok((await err()).includes('Код'), 'a 2FA code already used is refused');
    await p.click('[data-auth=cancel]'); await p.waitForSelector('[name=email]');
    // lockout after 5 wrong passwords, even with the right one afterwards
    for (let i = 0; i < 5; i++) { await creds('acc@nazorat.test', 'bad-password-' + i); await err(); }
    await creds('acc@nazorat.test', 'Rahimova-Own-Pass-1'); ok((await err()).includes('попыток'), 'account locked for 15 min after 5 wrong passwords');

    // admin: reset password + 2FA (also unlocks), then switch off
    await enrolAndIn2(); async function enrolAndIn2() { await creds('admin@nazorat.test', 'Bosh-Nazorat-2026x'); await p.waitForSelector('.page'); }
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#accounts tbody tr');
    const row = p.locator('#accounts tbody tr', { hasText: 'acc@nazorat.test' });
    await row.locator('[data-acc^="reset2:"]').click(); await row.locator('[data-acc^="reset2:"]').click();
    await p.waitForSelector('.acc-pw');
    const tmp2 = (await p.locator('.acc-pw').innerText()).trim(); await p.click('[data-acc=close]');
    await logoutWait();
    await creds('acc@nazorat.test', tmp2); await p.waitForSelector('[name=code]'); ok(true, 'after a reset: unlocked, new temporary password, the e-mailed code asked again on this device');
    await p.click('[data-auth=cancel]'); await p.waitForSelector('[name=email]');
    await enrolAndIn2b(); async function enrolAndIn2b() { await creds('admin@nazorat.test', 'Bosh-Nazorat-2026x'); await p.waitForSelector('.page'); }
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#accounts tbody tr');
    await p.locator('#accounts tbody tr', { hasText: 'acc@nazorat.test' }).locator('[data-acc^="off:"]').click(); await p.waitForTimeout(600);
    ok((await p.locator('#accounts tbody tr', { hasText: 'acc@nazorat.test' }).innerText()).includes('Отключ'), 'switched off in the list');
    await logoutWait();
    await creds('acc@nazorat.test', tmp2); ok((await err()).length > 10, 'switched-off account cannot sign in');

    // audit journal: every entry chained with HMAC
    const rows = sql('SELECT at, IFNULL(user_id,""), kind, IFNULL(object,""), IFNULL(basis,""), IFNULL(ip,""), IFNULL(prev_hash,""), hash FROM fn_audit ORDER BY id').trim().split('\n').map((l) => l.split('\t'));
    let prev = null, chain = true;
    for (const [at, uid, kind, obj, basis, ipa, ph, h] of rows) {
      const exp = crypto.createHmac('sha256', AUDIT).update([prev ?? 'GENESIS', at, uid, kind, obj, basis, ipa].join('\x1f')).digest('hex');
      if (exp !== h || (ph || null) !== prev) chain = false; prev = h;
    }
    const kinds = rows.map((r) => r[2]);
    ok(chain && rows.length > 8, `audit: ${rows.length} entries, HMAC chain intact`);
    ok(['admin.setup', 'auth.login', 'auth.password', 'admin.user_created', 'auth.logout', 'auth.locked', 'admin.password_reset', 'admin.user_off'].every((k) => kinds.includes(k)), 'audit has setup, logins, passwords, creation, lockout, reset, switch-off');
    // server-side protections, straight against the API
    const sess = async (email, pw) => { const r = await post('/login', { email, password: pw }); const c = (r.headers.get('set-cookie') || '').split(';')[0]; return { status: r.status, c }; };
    const withC = (c) => ({ Cookie: c });
    sql("UPDATE fn_users SET active = 1, cred_ver = cred_ver + 1, locked_until = NULL, fails = 0 WHERE email = 'acc@nazorat.test'");
    const s1 = await sess('acc@nazorat.test', tmp2); ok(s1.status === 200 && s1.c.startsWith('fn_sid='), 'API sign-in gives a session cookie');
    sql("UPDATE fn_users SET cred_ver = cred_ver + 1 WHERE email = 'acc@nazorat.test'"); // what a reset or switch-off does
    ok((await post('/mfa/enroll', {}, withC(s1.c))).status === 401, 'a session begun before a reset is dead');
    const sA = await sess('acc@nazorat.test', tmp2), sB = await sess('acc@nazorat.test', tmp2);
    for (let i = 0; i < 3; i++) await post('/mfa/verify', { code: '000000' }, withC(sA.c));
    const r4 = await post('/mfa/verify', { code: '000000' }, withC(sB.c)); const r5 = await post('/mfa/verify', { code: '000000' }, withC(sB.c));
    ok(r4.status === 422 && r5.status === 429, '5 wrong 2FA codes across two sessions lock the account');
    ok((await sess('acc@nazorat.test', tmp2)).status === 429, 'locked account: even the right password waits 15 min');
    // access requests: anyone asks from the sign-in page, an administrator approves, a temporary password follows
    sql('DELETE FROM fn_attempts');
    await p.goto(BASE + '/'); await p.waitForSelector('[data-auth=request]'); await p.click('[data-auth=request]'); await p.waitForSelector('[name=phone]');
    await p.fill('[name=full_name]', 'Yangi Xodim'); await p.fill('[name=email]', 'new@nazorat.test'); await p.fill('[name=phone]', '+998 90 123 45 67');
    await p.fill('[name=org]', 'Buxoro shahar jamiyati'); await p.selectOption('[name=role]', 'acc'); if (process.env.SHOTS) await p.locator('.login-card').screenshot({ path: path.join(process.env.SHOTS, 'request-form.png') }); await submit(); await p.waitForSelector('[name=password]');
    ok(sql("SELECT CONCAT(status, '|', role, '|', phone) FROM fn_requests WHERE email = 'new@nazorat.test'").trim() === 'new|acc|+998 90 123 45 67', 'request sent from the sign-in screen is stored');
    const rq = (o) => post('/access/request', { full_name: 'Q', email: 'q@nazorat.test', phone: '+998901112233', org: 'X', role: 'acc', ...o });
    ok((await rq({ email: 'new@nazorat.test' })).status === 200 && sql("SELECT COUNT(*) FROM fn_requests WHERE email = 'new@nazorat.test'").trim() === '1', 'a second request for the same e-mail: same answer, nothing new stored');
    ok((await rq({ email: 'admin@nazorat.test' })).status === 200 && sql("SELECT COUNT(*) FROM fn_requests WHERE email = 'admin@nazorat.test'").trim() === '0', 'request for an existing account: same answer, nothing stored');
    ok((await rq({ email: 'bot@nazorat.test', website: 'http://spam' })).status === 200 && sql("SELECT COUNT(*) FROM fn_requests WHERE email = 'bot@nazorat.test'").trim() === '0', 'bot field filled: nothing stored');
    ok((await rq({ role: 'admin' })).status === 422 && (await rq({ phone: 'abc' })).status === 422 && (await rq({ email: 'x' })).status === 422, 'administrator role, bad phone, bad e-mail refused');
    ok((await rq({ email: 'r2@nazorat.test' })).status === 200 && (await rq({ email: 'r3@nazorat.test' })).status === 200 && (await rq({ email: 'r4@nazorat.test' })).status === 429, 'more than 3 requests an hour from one address refused');
    const as = await sess('admin@nazorat.test', 'Bosh-Nazorat-2026x'); const ac = as.c;
    const apost = (u, body) => post(u, body, withC(ac));
    ok((await post('/admin/requests/1/approve', { role: 'acc', scope: 'R10-S1' })).status === 401, 'approving needs an administrator session');
    const list = await (await fetch(BASE + '/api/admin/requests', { headers: withC(ac) })).json();
    const nid = list.find((r) => r.email === 'new@nazorat.test').id, rid = list.find((r) => r.email === 'r2@nazorat.test').id;
    ok(list.length === 3 && list.every((r) => r.status === 'new'), 'administrator sees the waiting requests');
    ok((await apost(`/admin/requests/${nid}/approve`, { role: 'acc', scope: 'R10-S99' })).status === 422, 'approval with an unknown society refused');
    const ap = await (await apost(`/admin/requests/${nid}/approve`, { role: 'acc', scope: 'R10-S1', full_name: 'Yangi Xodim' })).json();
    ok(/^([A-Za-z2-9]{4}-){3}[A-Za-z2-9]{4}$/.test(ap.password || '') && ap.mailed === true && fs.readdirSync(MAILDIR).some((n) => { const m = fs.readFileSync(path.join(MAILDIR, n), 'utf8'); return m.startsWith('To: new@nazorat.test') && m.includes(ap.password); }) && sql("SELECT CONCAT(role, scope_org, must_change) FROM fn_users WHERE email = 'new@nazorat.test'").trim() === 'accR10-S11', 'approved: account with the chosen role and a temporary password e-mailed to the person');
    ok((await apost(`/admin/requests/${nid}/approve`, { role: 'acc', scope: 'R10-S1' })).status === 409, 'a request is approved only once');
    ok((await apost(`/admin/requests/${rid}/reject`, { reason: 'Notanish' })).status === 200 && (await apost(`/admin/requests/${rid}/approve`, { role: 'acc', scope: 'R10-S1' })).status === 409, 'a rejected request cannot be approved');
    ok((await sess('new@nazorat.test', ap.password)).status === 200, 'the new person signs in with the temporary password');
    sql("UPDATE fn_users SET temp_until = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE email = 'new@nazorat.test'");
    const ex = await post('/login', { email: 'new@nazorat.test', password: ap.password });
    ok(ex.status === 403 && (await ex.json()).error === 'temp_expired', 'a temporary password older than 72 h no longer works');
    if (process.env.SHOTS) { // the administrator's view of the requests, for a look by eye
      await p.goto(BASE + '/'); await p.waitForSelector('[name=email]'); await creds('admin@nazorat.test', 'Bosh-Nazorat-2026x'); await p.waitForSelector('.page');
      await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#accounts .tbl'); await p.waitForTimeout(500);
      await p.locator('#accounts').screenshot({ path: path.join(process.env.SHOTS, 'requests.png') });
    }
    // sign-in journal: every attempt with address and browser, one week kept
    sql("INSERT INTO fn_logins (at, user_id, email, event, ip, ua) VALUES (DATE_SUB(UTC_TIMESTAMP(), INTERVAL 8 DAY), NULL, 'old@x.uz', 'unknown', '1.2.3.4', 'x')");
    const lgR = await fetch(BASE + '/api/admin/logins', { headers: withC(ac) }); const lg = await lgR.json();
    const evs = new Set(lg.rows.map((r) => r.event));
    ok(lgR.status === 200 && lg.keep_days === 7 && evs.has('ok') && evs.has('bad_password') && lg.rows.every((r) => r.ip && 'ua' in r), 'sign-in journal: successful and failed sign-ins with address and browser');
    ok(!lg.rows.some((r) => r.email === 'old@x.uz') && sql("SELECT COUNT(*) FROM fn_logins WHERE at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)").trim() === '0', 'sign-in journal: entries older than a week are removed');
    ok(lg.online.some((r) => r.email === 'admin@nazorat.test'), 'sign-in journal: who is in the system now');
    ok((await fetch(BASE + '/api/admin/logins')).status === 401, 'sign-in journal only for a signed-in administrator');
    const bk = await fetch(BASE + '/api/admin/backup', { headers: withC(ac) }); const bj = await bk.json();
    ok(bk.status === 200 && Array.isArray(bj.fn_rows) && bj.fn_users.length > 0 && !JSON.stringify(bj).match(/pw_hash|argon2|totp|mail_code/), 'backup: all working data, no passwords or keys');
    ok((await fetch(BASE + '/api/admin/backup')).status === 401, 'backup only for a signed-in administrator');
    // organisation directory: loaded by the administrator from a file; ids kept, nothing in use may disappear
    const inUse = sql("SELECT DISTINCT org FROM fn_rows WHERE org LIKE 'R%-S%' UNION SELECT grp FROM fn_rows WHERE grp <> '' UNION SELECT scope_org FROM fn_users WHERE scope_org IS NOT NULL").trim().split('\n').filter(Boolean);
    ok((await apost('/admin/orgs', { doc: { societies: [{ id: 'R03-S1', region: 'R03', name: 'X', account: '' }], groups: [] } })).status === 409, 'directory without a society in use refused');
    ok((await apost('/admin/orgs', { doc: { societies: [{ id: 'R10-S1', region: 'R10', name: 'X', account: '12AB' }], groups: [] } })).status === 422, 'directory with a bad account refused');
    const socIds = [...new Set(inUse.map((o) => o.split('-G')[0]))];
    const csv = 'Viloyat;Jamiyat;Hisob raqami;Guruh\n' + socIds.map((id) => { const reg = { R01: 'Qoraqalpogʻiston', R10: 'Самаркандская область' }[id.split('-')[0]] || id.split('-')[0];
      const gs = inUse.filter((o) => o.startsWith(id + '-G')).map((g) => +g.split('-G')[1]); const max = Math.max(1, ...gs);
      return Array.from({ length: max }, (_, i) => `${reg};Jamiyat ${id};2021200090000000${id.replace(/\D/g, '').padStart(4, '0').slice(-4)};${i + 1}-guruh`).join('\n'); }).join('\n')
      + '\nBuxoro viloyati;Gʻijduvon tumani;20212000900000009999;\n';
    // ids follow the order of the file: the societies in use are listed in their own order, so they get their own ids
    await p.goto(BASE + '/'); await p.waitForSelector('[name=email]'); await creds('admin@nazorat.test', 'Bosh-Nazorat-2026x'); await p.waitForSelector('.page');
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#orgsDir [data-od=choose]');
    await p.click('[data-acc=logins]'); await p.waitForSelector('#lgTbl tbody tr');
    ok((await p.locator('#drawer').innerText()).includes('Журнал входов') && await p.locator('#lgTbl tbody tr').count() > 1, 'administrator sees the sign-in journal in settings');
    await p.evaluate(() => document.querySelector('[data-acc=close], .drawer-close')?.click()); await p.keyboard.press('Escape');
    await p.setInputFiles('#odFile', { name: 'orgs.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await p.waitForSelector('#orgsDir .tbl');
    const pv = await p.locator('#orgsDir').innerText();
    ok(pv.includes('Buxoro') && pv.includes('Samarqand') && !!(await p.locator('[data-od=save]').count()), 'directory file read: regions recognised in Uzbek and Russian, preview shown');
    await Promise.all([p.waitForEvent('load'), p.click('[data-od=save]')]); await p.waitForSelector('.page');
    const od = JSON.parse(sql("SELECT doc FROM fn_state WHERE part = 'orgs'").trim());
    ok(od.societies.some((x) => x.id === 'R03-S1' && x.name === 'Gʻijduvon tumani' && x.account === '20212000900000009999') && od.groups.some((g) => g.id === 'R03-S1-G1'), 'directory stored: new society with its account and a first group');
    ok(inUse.every((o) => od.societies.some((x) => x.id === o) || od.groups.some((g) => g.id === o)), 'societies and groups in use kept their ids');
    const st2 = await p.evaluate(() => fetch('/api/state').then((r) => r.json()));
    ok(st2.orgs && st2.orgs.societies.length === od.societies.length, 'everyone receives the directory with the data');
    await p.evaluate(() => { location.hash = '#/settings'; }); await p.waitForSelector('#orgsDir');
    ok((await p.locator('#orgsDir').innerText()).includes(`обществ ${od.societies.length}`), 'settings show the loaded directory');
    const app = await p.evaluate(async () => { const d = await import('/js/data.js'); return { n: d.SOCIETIES.length, g: d.GROUPS.length, gij: d.SOCIETIES.find((x) => x.id === 'R03-S1') }; });
    ok(app.n === od.societies.length && app.g === od.groups.length && app.gij && app.gij.name === 'Gʻijduvon tumani' && app.gij.account === '20212000900000009999', 'the app works with the loaded societies and groups only (no sample ones)');
    await logoutWait();
    const kinds2 = sql('SELECT kind FROM fn_audit').split('\n');
    ok(['access.requested', 'access.rejected'].every((k) => kinds2.includes(k)), 'requests and decisions are in the audit journal');
    ok(errs.length === 0, 'no page errors ' + errs.join('; '));
    ok(!phpErr, 'no PHP warnings ' + phpErr.slice(0, 300));
    // upgrade from the single-document store (schema 3): its records become rows, its journal becomes events
    sql(`DELETE FROM fn_rows WHERE tbl = 'members' AND id = 'M-old1'`);
    sql(`REPLACE INTO fn_state (part, doc, updated_at) VALUES ('records', '{"members":[{"id":"M-old1","society":"R10-S1","region":"R10","group":"R10-S1-G1","name":"Old","doc":"OLD-1","joined":"2026-03-01T00:00:00.000Z","paid":0,"due":1,"status":"active"}],"events":[{"at":"2026-03-01T10:00:00.000Z","user":"X (acc)","kind":"member","text":"Old entry","obj":"M-old1","basis":"-"}]}', NOW())`);
    sql(`UPDATE fn_meta SET v = '3' WHERE k = 'schema'`);
    await p.evaluate(() => fetch('/api/health'));
    ok(sql("SELECT org FROM fn_rows WHERE tbl = 'members' AND id = 'M-old1'").trim() === 'R10-S1' && sql("SELECT COUNT(*) FROM fn_events WHERE text = 'Old entry'").trim() === '1'
      && sql("SELECT v FROM fn_meta WHERE k = 'schema'").trim() === '8', 'records of the earlier storage are carried over on upgrade');
  } finally { await b.close(); srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed'); process.exit(fails.length ? 1 : 0);
})();
