// QA sweep: every role x every page it can open x uz/ru/en. Fails on JS errors, browser dialogs, 'undefined'/'NaN' on screen,
// untranslated keys, tables wider than the screen, and numbers that link to a page the role cannot open.
// node scripts/qa/qa.cjs [--mobile]
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const MOBILE = process.argv.includes('--mobile');
const ROLES = ['overview','head','fin','region','chair','acc','group','auditor','admin'];
(async () => {
  const b = await chromium.launch(); const issues = [];
  for (const lang of ['uz', 'ru', 'en']) for (const role of ROLES) {
    const ctx = await b.newContext({ ...(MOBILE ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1400, height: 900 } }) }); const p = await ctx.newPage(); let cur = '';
    p.on('pageerror', e => issues.push([lang, role, cur, 'JS ERROR ' + e.message]));
    p.on('console', m => m.type() === 'error' && issues.push([lang, role, cur, 'CONSOLE ' + m.text().slice(0, 120)]));
    p.on('dialog', d => { issues.push([lang, role, cur, 'DIALOG']); d.dismiss(); });
    await p.goto((process.env.APP_URL || 'http://localhost:8765/')); await p.evaluate(l => localStorage.setItem('fn.lang', l), lang); await p.reload();
    await p.click(`[data-role=${role}]`); await p.click('#loginForm [type=submit]'); await p.waitForSelector('.page');
    const nav = await p.evaluate(() => [...document.querySelectorAll('#rail a[href^="#/"]')].map(a => a.getAttribute('href').slice(2)));
    for (const pg of nav) {
      cur = pg; await p.evaluate(x => location.hash = '#/' + x, pg); await p.waitForTimeout(220);
      const r = await p.evaluate(() => {
        const txt = document.querySelector('#view').innerText;
        const bad = (txt.match(/.{0,30}\b(undefined|NaN|null|Infinity)\b.{0,20}|\[object \w+\]|\{[a-z]+\}/g) || []).slice(0, 3);
        const keys = (txt.match(/\b(?:[a-z]+_[a-zA-Z_]+|[a-z]+[A-Z][a-zA-Z]+)\b/g) || []).filter(k => !/^(e\.g|i\.e)/.test(k)).slice(0, 5); // untranslated keys like rep_council or groupShare
        const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const tbl = [...document.querySelectorAll('#view .tbl-wrap')].filter(t => t.scrollWidth - t.clientWidth > 2 && t.querySelector('.tbl.cards')).length;
        const drills = [...document.querySelectorAll('#view [data-drill]')].map(d => d.dataset.drill.split('?')[0]);
        return { bad, keys, over, tbl, drills };
      });
      const allowed = nav.concat(['dashboard']);
      const dead = [...new Set(r.drills.filter(d => !allowed.includes(d)))];
      if (r.bad.length) issues.push([lang, role, pg, 'TEXT ' + JSON.stringify(r.bad)]);
      if (r.keys.length) issues.push([lang, role, pg, 'KEYS ' + JSON.stringify([...new Set(r.keys)])]);
      if (r.over > 0 || r.tbl) issues.push([lang, role, pg, `OVERFLOW page ${r.over} tables ${r.tbl}`]);
      if (dead.length) issues.push([lang, role, pg, 'DRILL TO HIDDEN PAGE ' + dead.join(',')]);
    }
    await ctx.close();
  }
  const seen = new Set();
  for (const i of issues) { const k = i.slice(1).join('|').replace(/\d+/g, '#'); if (seen.has(k + i[3])) continue; seen.add(k + i[3]); console.log(i.join('  ')); }
  console.log('issues:', issues.length); await b.close();
  if (issues.length) process.exit(1);
})();
