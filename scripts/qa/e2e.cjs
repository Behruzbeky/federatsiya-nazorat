// End-to-end rehearsal of the money flow, each step by the role responsible for it:
// accountant uploads a statement -> automatic 20/10/60/10 split -> payment orders -> region and central finance
// confirm with bank references (the accountant cannot confirm her own order) -> chair closes the month -> saved after reload.
// Run on a fresh browser profile: node scripts/qa/e2e.cjs   (app served by: python scripts/serve.py 8765)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const fs = require('fs'); const os = require('os'); const path = require('path');
const CSV = path.join(os.tmpdir(), 'fn-e2e.csv'), XLSX = path.join(os.tmpdir(), 'fn-e2e-council.xlsx');
// A month can be closed only after it ends, so the run plays 4 January 2027: December 2026 is over and still open.
const URL = (process.env.APP_URL || 'http://localhost:8765/').replace(/\?.*$/, '') + '?today=' + (process.env.E2E_TODAY || '2027-01-04');
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ bypassCSP: true, acceptDownloads: true })).newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { errs.push('dialog'); d.dismiss(); });
  const step = (n, ...a) => console.log(`[${n}]`, ...a);
  const login = async (role) => { await p.goto(URL); await p.evaluate(() => sessionStorage.clear()); await p.reload();
    await p.click(`[data-role=${role}]`); await p.click('#loginForm [type=submit]'); await p.waitForSelector('.page'); };
  const D = (fn, arg) => p.evaluate(async ([src, arg]) => { const D = await import('/js/data.js'); const L = await import('/js/local-records.js'); return eval(src)(D, L, arg); }, [fn.toString(), arg]);
  const go = async (h) => { await p.evaluate(x => location.hash = x, h); await p.waitForTimeout(350); };

  await login('acc');
  const acct = await D((D) => D.SOCIETIES.find(s => s.id === 'R10-S1').account);
  const TM = await D((D) => D.LAST_ENDED); // the month the receipt belongs to and the chair closes
  const day = await D((D, L, m) => { const t = new Date(D.YEAR, m + 1, 0); return `${String(t.getDate()).padStart(2, '0')}.${String(t.getMonth() + 1).padStart(2, '0')}.${t.getFullYear()}`; }, TM);
  fs.writeFileSync(CSV, `id;sana;summa;payer;account;purpose\nE2E-0001;${day};500000;Toshkent korxonasi;${acct};Aʼzolik badali, 25 aʼzo\n`);
  await go('#/bank'); await p.setInputFiles('#csv', CSV); await p.waitForSelector('.toast');
  step(1, 'accountant imports statement →', await p.locator('.toast').last().textContent());

  const split = await D((D, L) => { const a = L.allocations.find(x => x.ref === 'E2E-0001' && !x.voided); return a && a.rows.map(r => `${r.to}:${r.pct}%=${r.sum}`).join(' '); });
  const obs = await D((D, L, m) => D.OBLIGATIONS.filter(o => o.ref === 'E2E-0001' || (o.from === 'R10-S1' && o.month === m && o.status !== 'voided')).map(o => ({ id: o.id, to: o.to, pct: o.pct, amount: o.amount, status: o.status })), TM);
  step(2, 'automatic split:', split); step(2, 'obligations this month:', JSON.stringify(obs));

  const reg = obs.find(o => o.to === 'R10'), fed = obs.find(o => o.to === 'CENTER');
  await go('#/transfers?st=all&soc=R10-S1&q=' + reg.id);
  await p.click(`[data-ob="order:${reg.id}"]`); await p.waitForTimeout(300);
  await go('#/transfers?st=all&soc=R10-S1&q=' + fed.id);
  await p.click(`[data-ob="order:${fed.id}"]`); await p.waitForTimeout(300);
  step(3, 'accountant issues payment orders →', JSON.stringify(await D((D, L, ids) => D.OBLIGATIONS.filter(o => ids.includes(o.id)).map(o => o.id + ' ' + o.status + ' ' + o.orderNo), [reg.id, fed.id])));

  // the same accountant must NOT be able to confirm her own order
  const selfConfirm = await p.locator(`[data-ob^="confirm:${reg.id}"], [data-ob^="bank:${reg.id}"]`).count();
  step(3, 'confirm button visible to the accountant (must be 0):', selfConfirm);

  const confirm = async (role, o, ref) => {
    await login(role); await go(`#/transfers?st=all&q=${o.id}`);
    const btn = p.locator(`[data-ob$=":${o.id}"]:not([data-ob^="order"])`); const n = await btn.count();
    if (!n) return `${role}: no confirm button`;
    await btn.first().click(); await p.waitForSelector('#receipt');
    await p.fill('#receipt [name=ref]', ref); await p.fill('#receipt [name=day]', await D((D) => D.iso ? D.iso(D.TODAY) : D.TODAY.toISOString().slice(0, 10)));
    await p.fill('#receipt [name=amount]', String(o.amount)); await p.click('#receipt button[type=submit], #receipt button.primary'); await p.waitForTimeout(400);
    return `${role}: ` + JSON.stringify(await D((D, L, id) => { const x = D.OBLIGATIONS.find(o => o.id === id); return { status: x.status, paid: x.paid, bankRef: x.bankRef }; }, o.id));
  };
  step(4, 'region confirms 20% →', await confirm('region', reg, 'BNK-E2E-20'));
  step(4, 'central finance confirms 10% →', await confirm('fin', fed, 'BNK-E2E-10'));

  await login('chair'); await go(`#/reconciliation?soc=R10-S1&m=${TM}`);
  const recon = await p.evaluate(() => document.querySelector('#view .page')?.innerText.split('\n').filter(l => /\d/.test(l)).slice(0, 10).join(' | '));
  step(5, 'chair sees reconciliation:', recon.slice(0, 300));
  if (await p.locator('#periodAction').count()) {
    await p.fill('#periodAction input[name=control]', '0'); await p.dispatchEvent('#periodAction input[name=control]', 'input');
    const v = await p.evaluate(() => document.querySelector('#variance').textContent.replace(/[^0-9,.-]/g, ''));
    const total = String(-Number(v.replace(/,/g, '.').replace(/\.(?=.*\.)/g, '')));
    await p.fill('#periodAction input[name=control]', total); await p.click('#periodAction button'); await p.waitForTimeout(500);
    step(5, 'variance text', JSON.stringify(v), 'control', total, 'valid', await p.evaluate(() => document.querySelector('#periodAction').checkValidity()), 'month stats', await p.evaluate(() => document.querySelector('.kv')?.innerText.split(String.fromCharCode(10)).join(' ')));
    step(5, 'chair closes month →', await p.locator('.toast').last().textContent({ timeout: 3000 }).catch(() => 'NO TOAST'));
  } else step(5, 'NO close form for chair');

  await p.reload(); await p.waitForSelector('.page');
  const after = await D((D, L, ids) => ({ obs: D.OBLIGATIONS.filter(o => ids.includes(o.id)).map(o => o.status), receipt: !!D.BANK.find(r => r.id === 'E2E-0001'),
    closed: L.isClosed('R10-S1', D.LAST_ENDED), audit: D.AUDIT.filter(a => /E2E|BNK-E2E/.test(a.obj + a.basis + a.text) || ids.includes(a.obj)).map(a => a.kind) }), [reg.id, fed.id]);
  step(6, 'after reload (saved):', JSON.stringify(after));

  await login('overview'); await go('#/reports');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-rep=rep_council][data-fmt=xlsx]')]); await dl.saveAs(XLSX);
  step(7, 'council report downloaded', dl.suggestedFilename());
  console.log('errors:', errs); await b.close();
  if (errs.length) process.exit(1);
})();
