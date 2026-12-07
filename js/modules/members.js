import {actions,wireCard} from '../contact-card.js';
import { isClosed } from '../local-records.js';
import { t, mon } from '../i18n.js';
import { table, pill, esc, money, date, num, short, icon, drawer, closeDrawer, toast, kpi, pct } from '../ui.js';
import { members, S, orgName, regionName, scopeType, groups, log, resetCache, can } from '../store.js';
import { nextCardNumber, AGG, MEMBERS, TODAY, REGIONS, memberDebt, memberAdvance, memberRate, TARIFFS, byId, MONTHS, YEAR } from '../data.js';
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
    { label: t('paid'), cls: 'r', render: (m) => `${m.paid}/${m.due} <small>${t('months')}</small>` },
    { label: t('debtM'), cls: 'r', render: (m) => { const d = memberDebt(m), adv = memberAdvance(m); return d > 0 ? `<b style="color:#ff7b83">${num(d)}</b>` : adv > 0 ? `<b style="color:var(--ok)" title="${esc(t('advance'))}">+${num(adv)}</b><br><small>${t('advance')}</small>` : '<span class="muted">0</span>'; } },
  ];
  return `<div class="page-h"><div><h1>${t('members')}</h1></div>
    <div class="card-a"><button class="btn" id="mExport">${icon('download', 15)} Excel</button>${can('edit') ? `<button class="btn primary" id="mAdd">${icon('plus', 15)} ${t('add')}</button>` : ''}</div></div>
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

function open(m, rerender) {
  const T = TARIFFS[1];
  const months = Array.from({ length: m.due }, (_, k) => m.startM + k);
  const paidSet = new Set(Array.from({ length: m.paid }, (_, k) => m.startM + Math.floor(((k + m.ph) * m.due) / m.paid)));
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
  el.querySelectorAll('#members tbody tr[data-row]').forEach((tr) => tr.classList.add('click'));
  el.addEventListener('click', (e) => { const tr = e.target.closest('#members tr[data-row]'); if (tr) open(filtered[+tr.dataset.row], rerender); });
  el.querySelector('#mExport').addEventListener('click', () => downloadXLSX('azolar-reyestri', [{ name: t('members'),
    header: [t('cardNo'), t('name'), t('h_doc'), t('region'), t('society'), t('group'), t('joined'), t('status'), t('benefit'), t('h_paidM'), t('h_debt'), t('advance')],
    rows: filtered.map((m) => [m.cardNo, m.name, m.doc, regionName(m.region), byId[m.society].name, byId[m.group].n, date(m.joined), t(ST[m.status]), m.benefit ? t(m.benefit) : '', `${m.paid}/${m.due}`, memberDebt(m), memberAdvance(m)]) }]));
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
      if (isClosed(group.society, MONTHS - 1)) { toast(t('periodLocked'), 'bad'); return; } // closed month: its figures must not change
      const member = {...values, cardNo:nextCardNumber(group.region), id: 'M-' + crypto.randomUUID(), society: group.society, region: group.region,
        joined: new Date(TODAY), startM: MONTHS-1, paid: 0, due: 1, status:'active', benefit:'', phone:values.phone.trim() || '—', ph:0.5};
      MEMBERS.unshift(member);
      AGG[member.society].charged[member.startM] += memberRate(member);
      log('member', member.name, member.id, member.order);
      S.filters.members = {q:member.doc}; S.pages.members=0;
      resetCache(); closeDrawer(); rerender(); toast(t('saved'));
    };
  };
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
  if (id) { const m = members().find((x) => x.id === id); if (m) open(m, rerender); }
}
