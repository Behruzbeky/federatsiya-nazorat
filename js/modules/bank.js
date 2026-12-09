import {receiptActions,mountReceiptActions} from './receipt-work.js';
import {isClosed, autoAllocate, DUES_RE, DEDUCTION_RE, bulk, addFront} from '../local-records.js';
import { t, mon } from '../i18n.js';
import { table, pill, esc, num, short, kpi, date, icon, drawer, closeDrawer, toast, segmented, downloadCSV } from '../ui.js';
import { bank, S, can, log, resetCache, regionName, societies, scopeType, scopeId, importOwner } from '../store.js';
import { BANK, SOCIETIES, REGIONS, AGG, MONTHS, byId, YEAR, TODAY, iso } from '../data.js';
import { F, wire, opt, drillBar } from './_common.js';
import { downloadXLSX, printReport } from '../export.js';

let rows = [];
const directRegions = () => scopeType() === 'republic' ? REGIONS : scopeType() === 'region' ? REGIONS.filter((r) => r.id === scopeId()) : [];
export function render() {
  const f = F('bank', { st: 'all', q: '', m: '', region: '', soc: '', kind: '' });
  const q = f.q.trim().toLowerCase();
  // scope = role + period/region/society filters; KPIs and the table use the same set, so totals always match
  const base = bank().filter((b) => (f.m === '' || b.month === +f.m) && (!f.region || b.region === f.region) && (!f.soc || b.society === f.soc) && (f.kind !== 'dues' || (b.kind ?? 'memberDues') === 'memberDues'));
  rows = base.filter((b) => (f.st === 'all' || b.status === f.st) && (!q || b.id.toLowerCase().includes(q) || b.payer.toLowerCase().includes(q) || (byId[b.society]?.name || t("unclear")).toLowerCase().includes(q)));
  const sum = (st) => base.filter((b) => b.status === st).reduce((s, b) => s + b.amount, 0);
  const cnt = (st) => base.filter((b) => b.status === st).length;
  const period = f.m === '' ? t('ytd') : `${mon(+f.m)} ${YEAR}`;
  // a selected month is compared with the month before it
  const prevRc = f.m === '' || +f.m === 0 ? null : bank().filter((b) => b.month === +f.m - 1 && b.status === 'matched' && (!f.region || b.region === f.region) && (!f.soc || b.society === f.soc)).reduce((s, b) => s + b.amount, 0);
  const total = rows.filter((b) => b.status !== 'duplicate').reduce((s, b) => s + b.amount, 0);
  const cols = [
    { label: 'TXN', render: (b) => `<span class="mono">${esc(b.id)}</span>` },
    { label: t('date'), render: (b) => date(b.date) },
    { label: t('payer'), cls: 'wrap', render: (b) => `${esc(b.payer)}<br><small>${esc(b.purpose)}${b.kind ? ' · ' + esc(t(b.kind)) : ''}</small>` },
    { label: `${t('account')} / ${t('society')}`, render: (b) => `<span class="mono">${esc(b.account.slice(0, 5))}…${esc(b.account.slice(-4))}</span><br><small>${esc(byId[b.society]?.name || (b.status === 'matched' && b.region ? t('to_region') : t('unclear')))} · ${esc(regionName(b.region))}</small>` },
    { label: t('amount'), cls: 'r', render: (b) => `<b>${num(b.amount)}</b>` },
    { label: t('status'), render: (b) => pill(b.status) + (b.dupOf ? `<br><small>= ${esc(b.dupOf)}</small>` : '') + (b.suspect && b.status === 'unclear' ? `<br><small class="warn-text">${esc(t('suspect', { id: b.suspect }))}</small>` : '') + (b.deduction && b.status === 'unclear' ? `<br><small class="warn-text">${esc(t('deductionLine'))}</small>` : '') },
    { label: '', cls: 'r', render: (b) => (b.status === 'unclear' && can('edit') ? `<button class="btn sm" data-assign="${esc(b.id)}">${t('assign')}</button>` : b.kind === 'memberDues' ? `<a class="btn sm" href="#/distribution?rule=${b.society ? 'R-5.9' : 'R-5.10'}&ref=${encodeURIComponent(b.id)}">${t('distribution')}</a>` : '') + receiptActions(b) },
  ];
  const keep = `m=${f.m}&region=${f.region}&soc=${f.soc}`;
  return `<div class="page-h"><div><h1>${t('bank')}</h1><p>${t('bankOnly')}</p></div><div class="card-a">${can("edit") ? `<button class="btn primary" id="chooseStatement">${icon("upload", 15)} ${t("uploadStatement")}</button>` : ""}<button class="btn" id="bExport">${icon('download', 15)} Excel</button></div></div>
    ${drillBar('bank')}
    <div class="grid g3" style="margin-bottom:14px">
      ${kpi({ label: `${t('received')} · ${period}`, value: `${short(sum('matched'))} <small>${t('sum')}</small>`, sub: `${num(cnt('matched'))} TXN`, ic: 'bank', tone: 'ok', drill: `bank?st=matched&${keep}`, d: prevRc == null ? null : { now: sum('matched'), prev: prevRc } })}
      ${kpi({ label: t('unclear'), value: num(cnt('unclear')), sub: `${short(sum('unclear'))} ${t('sum')}`, ic: 'alert', tone: 'warn', drill: `bank?st=unclear&${keep}` })}
      ${kpi({ label: t('duplicate'), value: num(cnt('duplicate')), sub: `${short(sum('duplicate'))} ${t('sum')}`, ic: 'x', tone: 'bad', drill: `bank?st=duplicate&${keep}` })}
    </div>
    <div class="grid g-main bank-grid">
      <section class="card"><div class="toolbar">${segmented('bankSt', [['all', t('all')], ['matched', t('matched')], ['unclear', t('unclear')], ['duplicate', t('duplicate')]], f.st)}
        <select class="inp" data-f="m">${opt('', `${t('period')}: ${t('ytd')}`, f.m)}${Array.from({ length: MONTHS }, (_, i) => opt(i, `${mon(i)} 2026`, f.m)).join('')}</select>
        ${scopeType() === 'republic' ? `<select class="inp" data-f="region">${opt('', `${t('region')}: ${t('all')}`, f.region)}${REGIONS.map((r) => opt(r.id, regionName(r.id), f.region)).join('')}</select>` : ''}
        <select class="inp" data-f="soc">${opt('', `${t('society')}: ${t('all')}`, f.soc)}${societies().filter((s) => !f.region || s.region === f.region).map((s) => opt(s.id, s.name, f.soc)).join('')}</select>
        <input class="inp grow" data-f="q" value="${esc(f.q)}" placeholder="TXN, ${esc(t('payer').toLowerCase())}…"></div>
        ${table(rows, cols, { page: S.pages.bank || 0, id: 'bank', size: 20 })}
        <div class="sumline"><span>${t('count')}: <b>${num(rows.length)}</b></span><span>${t('total')}: <b>${num(total)} ${t('sum')}</b></span></div></section>
      <section class="card"><header class="card-h"><h3>${t('uploadStatement')}</h3></header>
        ${can('edit') ? `<button class="drop" id="drop" type="button">${icon('upload', 22)}<span>${esc(t('dropHint'))}</span></button><input type="file" accept=".csv,text/csv" id="csv" hidden>
        <button class="btn sm" id="sample" style="margin-top:10px">${icon('file', 14)} ${t('sampleCsv')}</button>` : `<div class="note">${icon('lock', 16)}<span>${t('readOnly')}</span></div>`}
        <div class="note">${icon('audit', 16)}<span>${esc(t('bankDedup', { u: t('unclear') }))}</span></div>
        <div class="note warn">${icon('clock', 16)}<span>${esc(t('bankApi'))}</span></div>
      </section></div>`;
}

// ; or , separated, double-quoted fields may contain separators and "" escapes
function splitCSV(line, delimiter) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === delimiter) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim()); return out;
}

function importCSV(text) {
  if (!can('edit')) return;
  const known = new Set(BANK.map((b) => b.id));
  // the same payment can come back in another statement under a different operation number:
  // same day, amount, account and payer => held for a person to check, never split automatically
  const sig = (when, amount, acc, payer) => [iso(when), amount, acc, String(payer).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')].join('|');
  const seen = new Map(BANK.filter((b) => b.status !== 'duplicate').map((b) => [sig(b.date, b.amount, b.account, b.payer), b.id]));
  let suspects = 0;
  const byAcc = new Map(SOCIETIES.map((s) => [s.account, s]));
  let n = 0, d = 0, bad = 0, auto = 0;
  const rejected = []; // [line number, id, reason key] so the accountant sees what to fix
  const reject = (no, id, why) => { bad++; rejected.push([no, id || '', why]); };
  if (text.length > 5e6) { toast('CSV > 5 MB', 'bad'); return; }
  const delimiter = text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.length > 20001) { toast('CSV > 20 000', 'bad'); return; }
  const first = splitCSV(lines[0] || '', delimiter);
  const hasHeader = !(first.length >= 3 && /^[A-Za-z0-9_-]{1,40}$/.test(first[0]) && /\d{2}[./-]\d{2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}/.test(first[1] || '') && /\d/.test(first[2] || ''));
  const skip = hasHeader ? 1 : 0;
  bulk(() => lines.slice(skip).forEach((line, i) => {
    const no = i + 1 + skip;
    const c = splitCSV(line, delimiter);
    if (!line.trim()) return;
    if (c.length < 3 || !c[0]) return reject(no, c[0], 'rj_cols');
    let [id, dt, amt, payer = '—', acc = '', purpose = '—'] = c;
    // validate at the boundary: strict ids/accounts/amounts, clipped free text (also escaped on render)
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return reject(no, id, 'rj_id');
    if (acc && !/^[A-Z0-9]{20}$/.test(acc)) return reject(no, id, 'rj_acc');
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(amt.replace(/\s/g,''))) return reject(no, id, 'rj_amt');
    if (!/^(?:\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.test(dt)) return reject(no, id, 'rj_date');
    payer = payer.slice(0, 200); purpose = purpose.slice(0, 200);
    const soc = byAcc.get(acc);
    if (soc && !societies().includes(soc)) return reject(no, id, 'rj_scope');
    if (known.has(id)) { d++; return; }
    const amount = Number(amt.replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) return reject(no, id, 'rj_amt');
    const [dd, mm, yy] = dt.includes('.') ? dt.split('.') : [dt.slice(8, 10), dt.slice(5, 7), dt.slice(0, 4)];
    const when = new Date(+yy || YEAR, (+mm || 10) - 1, +dd || 1);
    if (when.getMonth() !== +mm - 1 || when.getDate() !== +dd) return reject(no, id, 'rj_date');
    if (+yy !== YEAR || +mm > MONTHS || when > TODAY) return reject(no, id, 'rj_period'); // other year or future-dated
    if (soc && isClosed(soc.id, when.getMonth())) return reject(no, id, 'rj_closed');
    const row = { id, date: when, month: Math.min(MONTHS - 1, Math.max(0, when.getMonth())), amount: amount, payer, account: acc,
      society: soc?.id || '', region: soc?.region || '', importedBy: importOwner(), purpose, status: 'unclear' };
    n++;
    known.add(id); addFront(BANK, row);
    const twin = seen.get(sig(when, amount, acc, payer));
    if (twin) { row.suspect = twin; suspects++; return; }
    seen.set(sig(when, amount, acc, payer), id);
    // a known society account + "badal" in the purpose = membership dues: confirm and split at once
    // a deduction line ("Yuqori tashkilotga ajratmalar (badallardan 20%)") is already split money: never split it again
    if (DEDUCTION_RE.test(purpose)) { row.deduction = true; return; }
    if (soc && DUES_RE.test(purpose)) {
      row.status = 'matched'; row.kind = 'memberDues'; row.autoMatched = true;
      AGG[soc.id].received[row.month] += row.amount;
      if (autoAllocate(row, S.role.user)) auto++;
    }
  }));
  log('import', `Bank koʻchirmasi yuklandi: ${n} ta, takroriy ${d}, rad etilgan ${bad}, avtomatik taqsimlangan ${auto}${suspects ? `, ehtimoliy takror ${suspects}` : ''}`, 'CSV');
  resetCache(); toast(t('importedN', { n, d }) + (auto ? ' · ' + t('autoSplitN', { n: auto }) : '') + (suspects ? ' · ' + t('suspectN', { n: suspects }) : '') + (bad ? ' · ' + t('rejectedN', { n: bad }) : ''), bad || suspects ? 'warn' : 'ok');
  if (rejected.length) setTimeout(() => showRejected(rejected), 0);
}

/** Which rows were not loaded and why, with a file to fix and load again. */
function showRejected(rej) {
  const why = {}; rej.forEach((r) => { why[r[2]] = (why[r[2]] || 0) + 1; });
  drawer(t('rejectedN', { n: rej.length }), `<dl class="kv" style="grid-template-columns:1fr auto">${Object.entries(why).map(([k, c]) => `<dt>${esc(t(k))}</dt><dd class="r"><b>${num(c)}</b></dd>`).join('')}</dl>
    <div class="tbl-wrap" style="margin:12px 0"><table class="tbl"><thead><tr><th>${t('h_line')}</th><th>ID</th><th>${t('h_reason')}</th></tr></thead><tbody>
    ${rej.slice(0, 100).map(([no, id, k]) => `<tr><td class="r">${no}</td><td class="mono">${esc(id)}</td><td>${esc(t(k))}</td></tr>`).join('')}</tbody></table></div>
    ${rej.length > 100 ? `<p class="muted small">… +${num(rej.length - 100)}</p>` : ''}
    <button class="btn" id="rejX">${icon('download', 14)} Excel</button>`);
  document.getElementById('rejX').addEventListener('click', () => downloadXLSX('rad-etilgan-satrlar', [{ name: t('h_reason'), header: [t('h_line'), 'ID', t('h_reason')], rows: rej.map(([no, id, k]) => [no, id, t(k)]) }]));
}

export function mount(el, rerender) {
  mountReceiptActions(el,rerender);
  wire(el, 'bank', rerender, ({ name, value }) => { if (name === 'bankSt') { F('bank').st = value; S.pages.bank = 0; rerender(); } });
  el.querySelector('#bExport').addEventListener('click', () => downloadXLSX('bank-tushumlari', [{ name: t('bank'), header: [t('h_txn'), t('date'), t('payer'), t('account'), `${t('society')} / ${t('region')}`, t('amount'), t('status')],
    rows: rows.map((b) => [b.id, date(b.date), b.payer, b.account, byId[b.society]?.name || (b.region ? regionName(b.region) : t('unclear')), b.amount, t(b.status)]) }]));
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-assign]'); if (!a || !can('edit')) return;
    const b = bank().find((x) => x.id === a.dataset.assign && x.status === 'unclear');
    drawer(`${t('assign')} · ${b.id}`, `<dl class="kv"><dt>${t('payer')}</dt><dd>${esc(b.payer)}</dd><dt>${t('amount')}</dt><dd>${num(b.amount)} ${t('sum')}</dd><dt>${t('purpose')}</dt><dd>${esc(b.purpose)}</dd></dl>
      ${DEDUCTION_RE.test(b.purpose || '') ? `<div class="note warn">${icon('alert', 16)}<span>${esc(t('deductionHint'))}</span></div>` : ''}
      ${b.suspect ? `<div class="note">${icon('alert', 16)}<span>${esc(t('suspect', { id: b.suspect }))}</span></div><button class="btn block" id="asDup">${t('markDup')}</button>` : ''}
      <label class="field"><span>${t('society')}</span><select id="asSoc">${societies().map((s) => opt(s.id, `${s.name} — ${regionName(s.region)}`, b.society)).join('')}${directRegions().map((r) => opt(r.id, `${t('to_region')} — ${regionName(r.id)} (36%)`, '')).join('')}</select></label>
      <label class="field"><span>${t("kind")}</span><select id="receiptKind" required><option value="">—</option>${["memberDues","sponsor","grant","aid","loanAid","otherReceipt"].map(k => opt(k,t(k),"")).join("")}</select></label><label class="field"><span>${t('basis')}</span><input id="asBasis" placeholder="Toʻlovchi bilan aniqlashtirildi, xat №…"></label>
      <button class="btn primary block" id="asOk">${icon('check', 16)} ${t('save')}</button>`);
    const dup = document.getElementById('asDup');
    if (dup) dup.onclick = () => {
      if (!can('edit')) return;
      b.status = 'duplicate'; b.dupOf = b.suspect;
      log('confirm', `Tushum takroriy deb belgilandi: ${b.suspect}`, b.id, '—');
      resetCache(); closeDrawer(); toast(t('actionLogged')); rerender();
    };
    document.getElementById('asOk').onclick = () => {
      if (!can('edit')) return;
      const field = document.getElementById('receiptKind'), basis = document.getElementById('asBasis');
      basis.required = true; basis.minLength = 5;
      if (!field.reportValidity() || !basis.reportValidity()) return;
      if(isClosed(document.getElementById('asSoc').value,b.month)){toast(t('periodLocked'),'bad');return;}
      const org = byId[document.getElementById('asSoc').value];
      if (DEDUCTION_RE.test(b.purpose || '') && field.value === 'memberDues') { toast(t('deductionNoSplit'), 'bad'); return; }
      b.kind = field.value; b.status = 'matched';
      if (org.societies) { b.society = ''; b.region = org.id; } // collected directly by the regional association
      else { b.society = org.id; b.region = org.region; }
      if (b.kind === 'memberDues' && b.society) AGG[b.society].received[b.month ?? MONTHS - 1] += b.amount;
      const split = autoAllocate(b, S.role.user);
      log('confirm', `Tushum aʼzo/jamiyatga biriktirildi: ${b.kind}`, b.id, basis.value.trim());
      if (split) log('rule', `Ajratma avtomatik hisoblandi (${split.rule})`, b.id, split.basis);
      resetCache(); closeDrawer(); toast(t('actionLogged')); rerender();
    };
  });
  const csv = el.querySelector('#csv');
  if (csv) {
    el.querySelector('#chooseStatement').onclick = () => csv.click();
    const drop = el.querySelector('#drop');
    csv.addEventListener('change', () => { const f = csv.files[0]; if (f) f.text().then((x) => { importCSV(x); rerender(); }); });
    drop.onclick = () => csv.click();
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) f.text().then((x) => { importCSV(x); rerender(); }); });
    el.querySelector('#sample').onclick = () => {
      const society = societies()[0];
      const p2 = (n) => String(n).padStart(2, '0'), tag = p2(TODAY.getMonth() + 1) + p2(TODAY.getDate());
      const dmy = `${p2(TODAY.getDate())}.${p2(TODAY.getMonth() + 1)}.${TODAY.getFullYear()}`;
      downloadCSV('bank-example.csv', ['id','sana','summa','payer','account','purpose'], [
        [`SHOW-${tag}-01`,dmy,'108800','Korxona',society.account,'Aʼzolik badali'],
        [`SHOW-${tag}-02`,dmy,'500000','Homiy',society.account,'Homiylik']
      ]);
    };
  }
}
