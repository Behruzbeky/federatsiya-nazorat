import { t, mon } from '../i18n.js';
import { esc, num, icon, card, toast, date } from '../ui.js';
import { ROLES, can, log } from '../store.js';
import { AUTH } from '../config.js';
import { flush } from '../server-state.js';
import { RULES, TARIFFS, YEAR, MONTHS, isWorkday, nthWorkday, HOLIDAY_INFO, HOLIDAY_EDITS, saveHolidayEdits } from '../data.js';

const PERMS = ['view', 'edit', 'approve', 'audit', 'admin'];
const PL = { view: 'perm_view', edit: 'perm_edit', approve: 'perm_approve', audit: 'audit', admin: 'perm_admin' };

function calendar(m) {
  const first = new Date(YEAR, m, 1); const days = new Date(YEAR, m + 1, 0).getDate();
  const off = (first.getDay() + 6) % 7; const d5 = nthWorkday(m - 1, 5).getDate(); const d3 = nthWorkday(m - 1, 3).getDate();
  let cells = '<div></div>'.repeat(off);
  for (let d = 1; d <= days; d++) {
    const wd = isWorkday(new Date(YEAR, m, d));
    const mark = d === d5 ? 'background:var(--blue);color:#fff' : d === d3 ? 'background:var(--red);color:#fff' : wd ? '' : 'color:var(--dim);background:var(--glass)';
    cells += `<div style="padding:7px 0;text-align:center;border-radius:9px;font-size:12px;font-weight:600;border:1px solid var(--line);${mark}">${d}</div>`;
  }
  return `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px">${['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'].map((x) => `<div style="text-align:center;font-size:11px;color:var(--mute)">${x}</div>`).join('')}${cells}</div>
    <div class="chips" style="margin-top:10px"><span class="pill info">3-ish kuni · 36%</span><span class="pill info">5-ish kuni · 20/10</span></div>`;
}

export function render() {
  const rules = card(t('rulesTitle'), `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t('ruleVer')}</th><th>${t('basis')}</th><th>${t('period')}</th><th>%</th></tr></thead><tbody>
    ${RULES.map((r) => `<tr><td class="mono">${esc(r.id)}</td><td class="mono">${esc(r.ver)}</td><td>${esc(r.basis)}</td><td>${r.from || '—'} → …</td><td>${r.parts ? r.parts.map(([key,pct]) => key === 'groups' ? '≥10' : key === (r.id === 'R-5.9' ? 'society' : 'region') ? '≤'+pct : pct).join('/') : r.blocked === 'redistribution' ? '⛔' : '∅'}</td></tr>`).join('')}</tbody></table></div>
    <div class="note">${icon('lock', 16)}<span>${t('ruleVerNote')}</span></div>`);
  const tariffs = card(t('tariffsTitle'), `<div class="tbl-wrap"><table class="tbl"><tbody>${TARIFFS.map((x) => `<tr><td class="mono">${esc(x.id)}</td><td>${esc(x.from)} → ${esc(x.to || '…')}</td><td class="r">${num(x.monthly)}</td><td class="r">${num(x.entry)}</td><td>${esc(x.decision)}</td></tr>`).join('')}</tbody></table></div>
    `);
  const roles = card(t('rolesTitle'), `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('role')}</th>${PERMS.map((p) => `<th class="perm">${esc(t(PL[p]))}</th>`).join('')}</tr></thead><tbody>
    ${ROLES.map((r) => `<tr><td>${esc(t(r.key))}</td>${PERMS.map((p) => `<td class="perm">${r.perms.includes(p) ? '<span class="y">●</span>' : '<span class="n">○</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="note">${icon('audit', 16)}<span>${t('leastPriv')} ${t('sod')}.</span></div>`);
  const cal = card(`${t('calendar')} · ${mon(MONTHS - 1)} ${YEAR}`, calendar(MONTHS - 1));
  const years = [YEAR, YEAR + 1];
  const hol = [...HOLIDAY_INFO].filter(([d]) => years.includes(+d.slice(0, 4))).sort(([a], [b]) => (a < b ? -1 : 1));
  const dt = (d) => date(new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)));
  const kindLabel = (h) => h.kind === 'transfer' ? `${t('hol_transfer')} ${dt(h.of)}` : t('hol_' + h.kind);
  const holidays = card(`${t('holidays')} · ${years.join('–')}`, `<div class="tbl-wrap" style="max-height:330px;overflow:auto"><table class="tbl"><tbody>
    ${hol.map(([d, h]) => `<tr><td class="mono">${dt(d)}</td><td>${h.kind === 'provisional' ? `<span class="pill warn">${esc(kindLabel(h))}</span>` : esc(kindLabel(h))}</td>
      <td class="r">${can('admin') && h.kind !== 'transfer' ? `<button class="btn sm" type="button" data-hol-del="${d}">${icon('x', 13)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${can('admin') ? `<form id="holAdd" class="toolbar" style="margin-top:10px"><input class="inp" type="date" name="d" required min="${YEAR}-01-01" max="${YEAR + 1}-12-31"><button class="btn primary">${icon('plus', 14)} ${t('add')}</button></form>` : ''}
    <div class="note">${icon('clock', 16)}<span>${esc(t('holidaysNote'))}</span></div>`);
  return `<div class="page-h"><div><h1>${t('settings')}</h1></div></div>
    <div class="grid g2" style="margin-bottom:14px">${rules}${roles}</div><div class="grid g2" style="margin-bottom:14px">${tariffs}${cal}</div><div class="grid g2">${holidays}</div>
    ${AUTH.server ? (can('admin') ? '<div id="accounts" style="margin-top:14px"></div>' : '') : `${card(t('resetDemo'), `<p class="muted small">${esc(t('resetNote'))}</p><button class="btn" type="button" data-action="resetDemo"><span>${esc(t('resetDemo'))}</span></button>`, { cls: "reset-card" })}`}`;
}

export function mount(el) {
  const acc = el.querySelector('#accounts'); if (acc) import('./accounts.js').then((m) => m.mount(acc));
  const apply = (edits, text) => {
    if (!can('admin')) return;
    saveHolidayEdits(edits).then(async (saved) => {
      if (!saved) { toast(t('storageBlocked'), 'bad'); return; }
      log('register', text, 'calendar', '—');
      await flush();
      location.reload(); // due dates and overdue days are recomputed from the new calendar
    });
  };
  el.querySelector('#holAdd')?.addEventListener('submit', (e) => {
    e.preventDefault(); const d = e.target.elements.d.value; if (!d) return;
    apply({ add: [...new Set([...HOLIDAY_EDITS.add, d])], remove: HOLIDAY_EDITS.remove.filter((x) => x !== d) }, `${t('holidays')}: + ${d}`);
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hol-del]'); if (!b) return;
    const d = b.dataset.holDel;
    apply({ add: HOLIDAY_EDITS.add.filter((x) => x !== d), remove: [...new Set([...HOLIDAY_EDITS.remove, d])] }, `${t('holidays')}: − ${d}`);
  });
}
