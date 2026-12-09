import {actions,wireCard} from '../contact-card.js';
import { isClosed, prepend } from '../local-records.js';
import { readTable, cellDate } from '../table-read.js';
import { t, mon } from '../i18n.js';
import { table, pill, esc, money, date, num, short, icon, drawer, closeDrawer, toast, kpi, pct } from '../ui.js';
import { members, S, orgName, regionName, scopeType, groups, societies, log, resetCache, can } from '../store.js';
import { nextCardNumber, AGG, MEMBERS, TODAY, REGIONS, memberDebt, memberAdvance, memberRate, TARIFFS, TARIFF, byId, MONTHS, YEAR, CODES, accrue, entryMonth } from '../data.js';
import { F, wire, opt, drillBar } from './_common.js';
import { downloadXLSX, printReport } from '../export.js';

const ST = { active: 'active', suspended: 'suspended', transferred: 'transferred', left: 'leftM' };
let filtered = [];

function apply() {
  const f = F('members', { q: '', status: '', benefit: '', region: '', debt: '', joined: '' });
  const q = f.q.trim().toLowerCase();
  filtered = members().filter((m) => (!q || m.name.toLowerCase().includes(q) || m.cardNo.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.doc.toLowerCase().includes(q))
    && (!f.status || m.status === f.status) && (!f.region || m.region === f.region)
    && (!f.benefit || (f.benefit === 'none' ? !m.benefit : f.benefit === 'any' ? !!m.benefit : m.benefit === f.benefit)) && (!f.debt || memberDebt(m) > 0)
    && (!f.joined || m.joined.getFullYear() === +f.joined));
  return f;
}

export function render() {
  const f = apply();
  const all = members();
  const debtors = all.filter((m) => memberDebt(m) > 0).length;
  const fresh = all.filter((m) => m.joined.getFullYear() === YEAR).length;
  const cut = new Date(YEAR, MONTHS - 1, 1); // end of the previous month
  const prevAll = all.filter((m) => m.joined < cut).length, prevFresh = all.filter((m) => m.joined.getFullYear() === YEAR && m.joined < cut).length;
  const cols = [
    { label: t('cardNo'), render: (m) => `<span class="mono">${esc(m.cardNo)}</span>` },
    { label: t('name'), render: (m) => `<b>${esc(m.name)}</b><br><small>${esc(m.doc)} · ${esc(m.phone)}</small>` },
    { label: `${t('society')} / ${t('group')}`, render: (m) => `${esc(byId[m.society].name)}<br><small>${esc(regionName(m.region))} · №${byId[m.group].n}</small>` },
    { label: t('joined'), render: (m) => `${date(m.joined)}<br><small>${t('order')} ${esc(m.order)}</small>` },
    { label: t('status'), render: (m) => pill(ST[m.status]) },
    { label: t('benefit'), render: (m) => (m.benefit ? `<span class="pill info">${esc(t(m.benefit))}</span>` : '<span class="muted">—</span>') },
    { label: t('paid'), cls: 'r', render: (m) => `${num(paidMonths(m))}/${num(m.due)} <small>${t('months')}</small>` },
    { label: t('debtM'), cls: 'r', render: (m) => { const d = memberDebt(m), adv = memberAdvance(m); return d > 0 ? `<b style="color:#ff7b83">${num(d)}</b>` : adv > 0 ? `<b style="color:var(--ok)" title="${esc(t('advance'))}">+${num(adv)}</b><br><small>${t('advance')}</small>` : '<span class="muted">0</span>'; } },
  ];
  return `<div class="page-h"><div><h1>${t('members')}</h1></div>
    <div class="card-a"><button class="btn" id="mExport">${icon('download', 15)} Excel</button>${can('edit') ? `<button class="btn" id="mImport">${icon('upload', 15)} ${t('mImport')}</button><input type="file" id="mFile" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden><button class="btn primary" id="mAdd">${icon('plus', 15)} ${t('add')}</button>` : ''}</div></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi({ label: t('k_members'), value: num(all.length), sub: `${t('active')}: ${num(all.filter((m) => m.status === 'active').length)}`, ic: 'members', drill: 'members', d: { now: all.length, prev: prevAll } })}
      ${kpi({ label: String(YEAR), value: `+${num(fresh)}`, sub: t('joined'), ic: 'up', tone: 'ok', drill: `members?joined=${YEAR}`, d: { now: fresh, prev: prevFresh } })}
      ${kpi({ label: t('debtM'), value: num(debtors), sub: pct(debtors / (all.length || 1)), ic: 'alert', tone: 'bad', drill: 'members?debt=1' })}
      ${kpi({ label: t('benefit'), value: num(all.filter((m) => m.benefit).length), sub: `${t('pensioner').split(' ')[0]}, ${t('student').split(' ')[0]}…`, ic: 'scale', drill: 'members?benefit=any' })}
    </div>
    ${drillBar('members')}<section class="card"><div class="toolbar">
      <input class="inp grow" data-f="q" value="${esc(f.q)}" placeholder="${esc(t('search'))}">
      <select class="inp" data-f="status">${opt('', `${t('status')}: ${t('all')}`, f.status)}${Object.entries(ST).map(([k, v]) => opt(k, t(v), f.status)).join('')}</select>
      <select class="inp" data-f="benefit">${opt('', `${t('benefit')}: ${t('all')}`, f.benefit)}${opt('none', t('noBenefit'), f.benefit)}${['pensioner', 'disabled', 'student'].map((b) => opt(b, t(b), f.benefit)).join('')}</select>
      ${scopeType() === 'republic' ? `<select class="inp" data-f="region">${opt('', `${t('region')}: ${t('all')}`, f.region)}${REGIONS.map((r) => opt(r.id, regionName(r.id), f.region)).join('')}</select>` : ''}
      <select class="inp" data-f="debt">${opt('', `${t('debtM')}: ${t('all')}`, f.debt)}${opt('1', `${t('debtM')} > 0`, f.debt)}</select>
    </div>${table(filtered, cols, { page: S.pages.members || 0, id: 'members' })}</section>`;
}

/** Months covered: paid months plus whole months paid through payroll (the rest of a payroll payment is an advance). */
const paidMonths = (m) => Math.min(m.due, m.paid + Math.floor(((m.payrollCredit || 0) + 1e-6) / (memberRate(m) || Infinity)));
function open(m, rerender) {
  const T = TARIFF;
  const months = Array.from({ length: m.due }, (_, k) => m.startM + k);
  const paidSet = new Set(Array.from({ length: m.paid }, (_, k) => m.startM + Math.floor(((k + m.ph) * m.due) / m.paid)));
  // payroll payments settle the earliest unpaid months
  for (let extra = paidMonths(m) - m.paid, k = 0; extra > 0 && k < months.length; k++) if (!paidSet.has(months[k])) { paidSet.add(months[k]); extra--; }
  drawer(m.name, `<div class="chips" style="margin-bottom:10px">${pill({ active: 'active', suspended: 'suspended', transferred: 'transferred', left: 'leftM' }[m.status])}${m.benefit ? `<span class="pill info">${esc(t(m.benefit))}</span>` : ''}</div>
    <dl class="kv"><dt>${t('cardNo')}</dt><dd class="mono">${esc(m.cardNo)}</dd><dt>${t('doc')}</dt><dd>${esc(m.doc)}</dd><dt>${t('joined')}</dt><dd>${date(m.joined)} · ${t('order')} ${esc(m.order)}</dd>
      <dt>${t('region')}</dt><dd>${esc(regionName(m.region))}</dd><dt>${t('society')}</dt><dd>${esc(byId[m.society].name)}</dd><dt>${t('group')}</dt><dd>${esc(orgName(m.group))}</dd>
      <dt>${t('employer')}</dt><dd>${esc(m.employer || '—')}</dd><dt>${t('workAddress')}</dt><dd>${esc(m.workAddress || '—')}</dd><dt>${t('address')}</dt><dd>${esc(m.address || '—')}</dd><dt>${t('phone')}</dt><dd>${esc(m.phone)}</dd><dt>${t('email')}</dt><dd>${esc(m.email || '—')}</dd><dt>${t('tariff')}</dt><dd>${money(memberRate(m))} / ${t('months')} · ${esc(T.decision)}</dd>
      <dt>${t('debtM')}</dt><dd style="color:${memberDebt(m) ? '#ff7b83' : 'var(--ok)'}">${money(memberDebt(m))}</dd>${memberAdvance(m) ? `<dt>${t('advance')}</dt><dd style="color:var(--ok)">${money(memberAdvance(m))}</dd>` : ''}</dl>
    <h4 style="margin:6px 0 10px">${t('fees')} · ${YEAR}</h4>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:18px">${months.map((mm) => `<div style="padding:8px 4px;text-align:center;border-radius:10px;font-size:11.5px;font-weight:600;border:1px solid ${paidSet.has(mm) ? 'rgba(52,211,153,.3)' : 'rgba(239,59,69,.35)'};background:${paidSet.has(mm) ? 'rgba(52,211,153,.08)' : 'rgba(239,59,69,.08)'}">${mon(mm)}<br><small>${paidSet.has(mm) ? '✓' : short(memberRate(m))}</small></div>`).join('')}</div>
    <h4 style="margin:6px 0 10px">${t('history')}</h4>
    <ul class="timeline"><li>${t('joined')} — ${esc(byId[m.society].name)}<span>${date(m.joined)} · ${t('order')} ${esc(m.order)}</span></li>
      ${m.benefit ? `<li>${t('benefit')}: ${esc(t(m.benefit))}<span>${date(new Date(YEAR, 0, 10))} · Ariza №${m.id.slice(-2)}</span></li>` : ''}
      ${m.status !== 'active' ? `<li>${t('status')}: ${esc(t({ suspended: 'suspended', transferred: 'transferred', left: 'leftM' }[m.status]))}<span>${date(new Date(YEAR, Math.min(6, MONTHS - 1), 3))}</span></li>` : ''}
      <li>${t('tariff')}: ${esc(T.decision)}<span>${date(new Date(YEAR, 0, 1))}</span></li></ul>${actions(m)}<a class="btn" href="#/contacts?soc=${encodeURIComponent(m.society)}" data-action="closeDrawer">${t('contacts')} · ${esc(byId[m.society].name)}</a>${can('edit') ? `<button class="btn" id="memberContacts">${t('contactInfo')}</button>` : ''}`);
  wireCard(document.querySelector('.dr-body'),m,m.name,m.employer);
  const contacts = document.querySelector('#memberContacts');
  if (contacts) contacts.onclick = () => editContacts(m, rerender);
}

function editContacts(member, rerender) {
  drawer(member.name, `<form id="contactsForm"><p class="muted small">${esc(t('memberContactHint'))}</p>${['employer','workAddress','address','phone','email'].map(k => `<label class="field"><span>${t(k)}</span><input name="${k}" maxlength="180" type="${k==='phone'?'tel':k==='email'?'email':'text'}" value="${esc(member[k] || '')}"></label>`).join('')}<button class="btn primary">${t('save')}</button></form>`);
  const form = document.querySelector('#contactsForm');
  form.onsubmit = event => {
    event.preventDefault();
    if (!can('edit')) return;
    for (const field of ['employer','workAddress','address','phone','email']) member[field] = form.elements[field].value.trim();
    log('member',t('contactInfo'),member.id,member.cardNo);
    resetCache(); rerender(); open(member,rerender);
  };
}

export function mount(el, rerender) {
  wire(el, 'members', rerender);
  el.querySelectorAll('#members tbody tr[data-row]').forEach((tr) => { tr.classList.add('click'); tr.tabIndex = 0; });
  el.addEventListener('click', (e) => { const tr = e.target.closest('#members tr[data-row]'); if (tr) open(filtered[+tr.dataset.row], rerender); });
  el.querySelector('#mExport').addEventListener('click', () => downloadXLSX('azolar-reyestri', [{ name: t('members'),
    header: [t('cardNo'), t('name'), t('h_doc'), t('region'), t('society'), t('group'), t('joined'), t('status'), t('benefit'), t('h_paidM'), t('h_debt'), t('advance')],
    rows: filtered.map((m) => [m.cardNo, m.name, m.doc, regionName(m.region), byId[m.society].name, byId[m.group].n, date(m.joined), t(ST[m.status]), m.benefit ? t(m.benefit) : '', `${paidMonths(m)}/${m.due}`, memberDebt(m), memberAdvance(m)]) }]));
  const add = el.querySelector('#mAdd');
  if (add) add.onclick = () => {
    const choices = groups();
    drawer(t('add'), `<form id="newMember">
      ${['name','doc','order'].map(k => `<label class="field"><span>${t(k)}</span><input name="${k}" maxlength="120" required></label>`).join('')}
      <label class="field"><span>${t('group')}</span><select name="group">${choices.map(g => opt(g.id,orgName(g.id),'')).join('')}</select></label>
      <p class="muted small">${esc(t('memberContactHint'))}</p>
      ${['employer','workAddress','address','phone','email'].map(k => `<label class="field"><span>${t(k)}</span><input name="${k}" type="${k==='phone'?'tel':k==='email'?'email':'text'}" maxlength="180"></label>`).join('')}
      <button class="btn primary block">${t('save')}</button></form>`);
    const form = document.querySelector('#newMember');
    form.onsubmit = event => {
      event.preventDefault();
      if (!can('edit')) return;
      const values = Object.fromEntries(new FormData(form));
      for (const k of ['name','doc','order']) values[k] = values[k].trim();
      if (!values.name || !values.doc || !values.order) return;
      if (MEMBERS.some(m => m.doc.toLowerCase() === values.doc.toLowerCase())) { toast(t('duplicate'),'bad'); return; }
      const group = choices.find(g => g.id === values.group);
      if (!group) return;
      const em = entryMonth();
      if (em !== null && isClosed(group.society, em)) { toast(t('periodLocked'), 'bad'); return; } // closed month: its figures must not change
      const member = accrue({...values, cardNo:nextCardNumber(group.region), id: 'M-' + crypto.randomUUID(), society: group.society, region: group.region,
        joined: new Date(TODAY), startYear: TODAY.getFullYear(), startMonth: TODAY.getMonth(), paid: 0, status:'active', benefit:'', phone:values.phone.trim() || '—', ph:0.5});
      MEMBERS.unshift(member);
      for (let k = member.startM; k < MONTHS; k++) AGG[member.society].charged[k] += memberRate(member);
      log('member', member.name, member.id, member.order);
      S.filters.members = {q:member.doc}; S.pages.members=0;
      resetCache(); closeDrawer(); rerender(); toast(t('saved'));
    };
  };
  const imp = el.querySelector('#mImport'), file = el.querySelector('#mFile');
  if (imp && file) {
    imp.onclick = () => drawer(t('mImport'), `<p>${esc(t('mImportHint'))}</p>
      <ul class="small">${IMPORT_COLS.map(([k, req]) => `<li><b>${esc(t(k))}</b>${req ? ' *' : ''}</li>`).join('')}</ul>
      <p class="muted small">${esc(t('mImportNote'))}</p>
      <button class="btn block" id="mTpl">${icon('download', 14)} ${t('mTemplate')}</button>
      <button class="btn primary block" id="mPick">${icon('upload', 14)} ${t('mChoose')}</button>`);
    imp.addEventListener('click', () => {
      document.getElementById('mTpl').onclick = () => downloadXLSX('azolar-royxati-namuna', [{ name: t('members'), header: IMPORT_COLS.map(([k]) => t(k)), rows: sampleRows() }]);
      document.getElementById('mPick').onclick = () => { closeDrawer(); file.click(); };
    });
    file.onchange = async () => {
      const f = file.files[0]; file.value = ''; if (!f || !can('edit')) return;
      if (f.size > 10e6) { toast('> 10 MB', 'bad'); return; }
      let rows;
      try { rows = await readTable(f); } catch (e) { toast(t(e.message === 'xls' ? 'mOldXls' : 'mBadFile'), 'bad'); return; }
      importMembers(rows, rerender);
    };
  }
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
  if (id) { const m = members().find((x) => x.id === id); if (m) open(m, rerender); }
}

/* ---------- Member list import (.xlsx / .csv) ---------- */
// [label key, required]; headers are recognised in Uzbek (Latin/Cyrillic), Russian and English
const IMPORT_COLS = [['name', true], ['doc', true], ['society', false], ['group', false], ['joined', false], ['order', false], ['benefit', false], ['phone', false], ['employer', false]];
const HEAD = {
  name: /f\.?\s*i\.?\s*(sh|o)|ф\.?\s*и\.?\s*(о|ш)|full\s*name|^ism|исм|familiya|фамили/i,
  doc: /hujjat|ҳужжат|pasport|паспорт|passport|jshshir|пинфл|жшшир|документ|card/i,
  society: /jamiyat|жамият|общество|society/i,
  group: /guruh|гуруҳ|групп|group/i,
  joined: /qabul|қабул|прием|приём|вступ|joined|sana|сана|дата/i,
  order: /buyruq|буйруқ|приказ|order/i,
  benefit: /imtiyoz|имтиёз|льгот|benefit/i,
  phone: /telefon|телефон|phone/i,
  employer: /ish\s*joyi|иш\s*жойи|работ|employer/i,
};
const norm = (x) => String(x || '').toLowerCase().replace(/[ʻʼ'`’‘]/g, '').replace(/\s+/g, ' ').replace(/\bsh\.?$|\bшаҳри?$|\bшахри?$/, 'sh').trim();
const BENEFIT = [['pensioner', /pens|пенс|nafaqa|нафақа/i], ['disabled', /nogiron|ногирон|инвалид|disab/i], ['student', /talaba|талаба|студ|student/i]];

function sampleRows() {
  const s = societies()[0], g = s && byId[s.groups[0]];
  const d = `${String(TODAY.getDate()).padStart(2, '0')}.${String(TODAY.getMonth() + 1).padStart(2, '0')}.${TODAY.getFullYear()}`;
  return [['Karimov Aziz Bahodir oʻgʻli', 'AB1234567', s?.name || '', g?.n || 1, d, '№12-B', '', '+998 90 123 45 67', 'MChJ «Namuna»'],
    ['Saidova Madina Karim qizi', 'AC7654321', s?.name || '', g?.n || 1, d, '№12-B', t('pensioner').split(' ')[0], '', '']];
}

function importMembers(rows, rerender) {
  const head = (rows[0] || []).map((h) => String(h || ''));
  const col = {};
  for (const [k] of IMPORT_COLS) { const i = head.findIndex((h, j) => HEAD[k].test(h) && !Object.values(col).includes(j)); if (i >= 0) col[k] = i; }
  if (col.name === undefined || col.doc === undefined) { toast(t('mNoHeader'), 'bad'); return; }
  const scope = societies();
  if (col.society === undefined && scope.length !== 1) { toast(t('mNeedSociety'), 'bad'); return; }
  const bySoc = new Map(); for (const s of scope) { bySoc.set(norm(s.name), s); bySoc.set(norm(s.id), s); }
  const docs = new Set(MEMBERS.map((m) => m.doc.toLowerCase()));
  const seqs = {}; const card = (r) => { seqs[r] = (seqs[r] ?? (+nextCardNumber(r).split('-')[1] - 1)) + 1; return `${CODES[r]}-${String(seqs[r]).padStart(6, '0')}`; };
  const added = [], rejected = [];
  const get = (r, k) => (col[k] === undefined ? '' : String(r[col[k]] ?? '').trim());
  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    if (!r.some((c) => String(c || '').trim())) return; // empty line
    const name = get(r, 'name').slice(0, 120), doc = get(r, 'doc').slice(0, 40);
    if (!name || !doc) return rejected.push([line, name || doc, 'mr_missing']);
    if (docs.has(doc.toLowerCase())) return rejected.push([line, name, 'mr_dup']);
    const soc = col.society === undefined ? scope[0] : bySoc.get(norm(get(r, 'society')));
    if (!soc) return rejected.push([line, name, 'mr_society']);
    const em = entryMonth();
    if (em !== null && isClosed(soc.id, em)) return rejected.push([line, name, 'periodLocked']);
    // an empty group goes to the first group; a group number that does not exist is an error, never a silent default
    const gt = get(r, 'group'), gn = /^\d+$/.test(gt) ? +gt : NaN;
    const gid = gt ? soc.groups.find((g) => byId[g].n === gn) : soc.groups[0];
    if (!gid) return rejected.push([line, name, 'mr_group']);
    const group = byId[gid];
    const jt = get(r, 'joined');
    const joined = jt ? cellDate(jt) : new Date(TODAY);
    if (!joined || joined > TODAY) return rejected.push([line, name, 'mr_date']);
    const bt = get(r, 'benefit');
    const benefit = bt ? (BENEFIT.find(([, re]) => re.test(bt)) || [null])[0] : null;
    if (bt && !benefit) return rejected.push([line, name, 'mr_benefit']);
    docs.add(doc.toLowerCase());
    // charging in the system starts with the month of the import; balances from before come with the opening-balance step
    added.push({ id: 'M-' + crypto.randomUUID(), cardNo: card(soc.region), name, doc, order: get(r, 'order').slice(0, 40) || '—',
      society: soc.id, region: soc.region, group: group.id, joined, startYear: TODAY.getFullYear(), startMonth: TODAY.getMonth(), paid: 0, status: 'active', benefit,
      phone: get(r, 'phone').slice(0, 40) || '—', employer: get(r, 'employer').slice(0, 180), ph: 0.5, imported: true });
  });
  if (added.length) {
    for (const m of added) accrue(m);
    prepend(MEMBERS, added.slice());
    for (const m of added) for (let k = m.startM; k < MONTHS; k++) AGG[m.society].charged[k] += memberRate(m);
    log('member', t('mImported', { n: added.length }), added[0].id, `${added.length} / ${rows.length - 1}`);
    S.filters.members = {}; S.pages.members = 0; resetCache();
  }
  toast(t('mImported', { n: added.length }) + (rejected.length ? ' · ' + t('rejectedN', { n: rejected.length }) : ''), rejected.length ? 'warn' : 'ok');
  rerender();
  if (rejected.length) setTimeout(() => drawer(t('rejectedN', { n: rejected.length }), `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('h_line')}</th><th>${t('name')}</th><th>${t('h_reason')}</th></tr></thead><tbody>
    ${rejected.slice(0, 200).map(([no, n, k]) => `<tr><td class="r">${no}</td><td>${esc(n)}</td><td>${esc(t(k))}</td></tr>`).join('')}</tbody></table></div>
    <button class="btn" id="mRejX">${icon('download', 14)} Excel</button>`), 0);
  setTimeout(() => { const b = document.getElementById('mRejX'); if (b) b.onclick = () => downloadXLSX('rad-etilgan-azolar', [{ name: t('h_reason'), header: [t('h_line'), t('name'), t('h_reason')], rows: rejected.map(([no, n, k]) => [no, n, t(k)]) }]); }, 50);
}
