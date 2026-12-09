import { allocations } from '../local-records.js';
import { t } from '../i18n.js';
import { table, esc, num, short, kpi, date, icon, drawer, pill, bar, pct } from '../ui.js';
import { groups, societies, members, expenses, S, orgName, regionName } from '../store.js';
import { memberRate, memberDebt, byId, AGG, MEMBERS, SOCIETIES, LIVE } from '../data.js';
// in real work a support group's account sees its own members only, not the society's receipts and other groups:
// its share is the society's calculation, so it is shown as unknown here instead of a wrong zero
const shareHidden = () => LIVE && S.role && S.role.scope[0] === 'group';
const sumOrDash = (v) => (v === null ? '—' : num(v));
import { wire, F, drillBar } from './_common.js';
import { downloadXLSX, printReport } from '../export.js';

let rows = [];
// Each society's pool for its support groups comes from money that reached the bank: the group part of every
// split actually made (auto or manual, so a manual share above 10% counts), plus 10% of dues not split yet.
// The pool is shared between the society's groups by the dues their members paid.
export function groupPools() {
  const pool = {};
  for (const s of societies()) {
    const done = allocations.filter((a) => !a.voided && a.society === s.id && a.rule === 'R-5.9');
    const splitBase = done.reduce((n, a) => n + a.amount, 0);
    const splitGroups = done.reduce((n, a) => n + (a.rows.find((r) => r.to === 'groups')?.sum || 0), 0);
    const received = AGG[s.id].received.reduce((x, y) => x + y, 0);
    pool[s.id] = Math.floor(Math.max(0, received - splitBase) * 0.1) + splitGroups;
  }
  return pool;
}
let shownRows = []; // what the table shows: Excel exports exactly that
function build() {
  const fees = {}; const cnt = {}; const socFees = {};
  const paidBy = (m) => m.paid * memberRate(m) + (m.payrollCredit || 0);
  for (const m of members()) { fees[m.group] = (fees[m.group] || 0) + paidBy(m); cnt[m.group] = (cnt[m.group] || 0) + 1; }
  const allFees = {};
  for (const m of MEMBERS) { socFees[m.society] = (socFees[m.society] || 0) + paidBy(m); allFees[m.group] = (allFees[m.group] || 0) + paidBy(m); } // weights over the WHOLE society
  const pool = groupPools();
  // largest remainder: the groups of a society always receive the whole pool, not the pool minus rounding
  const share = {};
  for (const s of SOCIETIES) {
    // in tiyin: the shares add up to the pool exactly, never more
    const P = Math.round((pool[s.id] || 0) * 100), tot = socFees[s.id] || 0;
    const parts = s.groups.map((g) => { const x = tot ? P * (allFees[g] || 0) / tot : 0; return { g, base: Math.floor(x + 1e-9), frac: x - Math.floor(x + 1e-9) }; });
    let rest = tot ? P - parts.reduce((n, p) => n + p.base, 0) : 0;
    for (const p of parts.slice().sort((a, b) => b.frac - a.frac || (a.g < b.g ? -1 : 1))) { share[p.g] = (p.base + (rest > 0 ? 1 : 0)) / 100; if (rest > 0) rest--; }
  }
  const ex = {}; const exDoc = {};
  for (const e of expenses()) { ex[e.group] = (ex[e.group] || 0) + e.amount; if (e.doc) exDoc[e.group] = (exDoc[e.group] || 0) + e.amount; }
  rows = groups().map((g) => {
    const alloc = shareHidden() ? null : share[g.id] || 0;
    const spent = ex[g.id] || 0;
    return { g, n: cnt[g.id] || 0, fees: fees[g.id] || 0, alloc, spent, bal: alloc === null ? null : alloc - spent, docs: (exDoc[g.id] || 0) / ((ex[g.id] || 0) || 1) };
  });
}

export function render() {
  build();
  const f = F('groups', { nodoc: '' });
  const shown = (shownRows = f.nodoc ? rows.filter((r) => r.docs < 1) : rows);
  const mine = new Set(societies().map((x) => x.id));
  const groupAllocs = allocations.filter((a) => !a.voided && mine.has(a.society));
  const tot = rows.reduce((o, r) => ({ a: o.a + r.alloc, s: o.s + r.spent, b: o.b + r.bal }), { a: 0, s: 0, b: 0 });
  const ex = expenses(); const noDoc = ex.filter((e) => !e.doc);
  const cols = [
    { label: t('group'), render: (r) => `<b>${esc(orgName(r.g.id))}</b><br><small>${esc(regionName(r.g.region))}</small>` },
    { label: t('head'), render: (r) => esc(r.g.head) },
    { label: t('membersN'), cls: 'r', render: (r) => num(r.n) },
    { label: t('paid'), cls: 'r', render: (r) => num(r.fees) },
    { label: t('allocated'), cls: 'r', render: (r) => `<b>${sumOrDash(r.alloc)}</b>` },
    { label: t('spent'), cls: 'r', render: (r) => num(r.spent) },
    { label: t('balance'), cls: 'r', render: (r) => sumOrDash(r.bal) },
    { label: t('k_docs'), render: (r) => `<div style="display:grid;grid-template-columns:80px 40px;gap:8px;align-items:center">${bar(r.docs, r.docs < 0.8 ? 'red' : 'ok')}<b>${pct(r.docs, 0)}</b></div>` },
  ];
  return `<div class="page-h"><div><h1>${t('groups')}</h1><p>${t('groupShare')} · ${t('to_groups')} — ${t('groupsVia')}</p></div>
    <div class="card-a"><button class="btn" id="gExport">${icon('download', 15)} Excel</button></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi({ label: t('allocated'), value: shareHidden() ? '—' : `${short(tot.a)} <small>${t('sum')}</small>`, sub: `${num(rows.length)} ${t('group').toLowerCase()}`, ic: 'groups' })}
      ${kpi({ label: t('spent'), value: `${short(tot.s)} <small>${t('sum')}</small>`, sub: pct(tot.s / (tot.a || 1)), ic: 'fees' })}
      ${kpi({ label: t('balance'), value: shareHidden() ? '—' : `${short(tot.b)} <small>${t('sum')}</small>`, sub: t('ytd'), ic: 'bank', tone: 'ok' })}
      ${kpi({ label: t('noDoc'), value: num(rows.filter((r) => r.docs < 1).length), sub: `${t('group')} · ${short(noDoc.reduce((s, e) => s + e.amount, 0))} ${t('sum')}`, ic: 'file', tone: 'bad', drill: 'groups?nodoc=1' })}
    </div>
    ${groupAllocs.length ? `<section class="card"><h3>${t('distribution')} · ${t('to_groups')}</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>TXN</th><th>${t('society')}</th><th>%</th><th>${t('allocated')}</th></tr></thead><tbody>${groupAllocs.slice(0, 50).map(a => { const part=a.rows.find(r=>r.to==='groups'); return `<tr><td>${esc(a.ref)}</td><td>${esc(orgName(a.society))}</td><td>${esc(String(part.pct))}%</td><td>${num(part.sum)}</td></tr>`; }).join('')}</tbody></table></div>${groupAllocs.length > 50 ? `<p class="muted small">50 / ${groupAllocs.length}</p>` : ''}</section>` : ''}
    ${drillBar('groups')}<section class="card">${table(shown, cols, { page: S.pages.groups || 0, id: 'groups', size: 20 })}</section>`;
}

export function mount(el, rerender) {
  wire(el, 'groups', rerender);
  el.querySelectorAll('#groups tbody tr[data-row]').forEach((tr) => tr.classList.add('click'));
  el.addEventListener('click', (e) => {
    const tr = e.target.closest('#groups tr[data-row]'); if (!tr) return;
    const r = (F('groups').nodoc ? rows.filter((x) => x.docs < 1) : rows)[+tr.dataset.row];
    const ms = members().filter((m) => m.group === r.g.id).slice(0, 40);
    const ex = expenses().filter((x) => x.group === r.g.id);
    drawer(orgName(r.g.id), `<dl class="kv"><dt>${t('society')}</dt><dd>${esc(byId[r.g.society].name)}</dd><dt>${t('head')}</dt><dd>${esc(r.g.head)}</dd>
      <dt>${t('allocated')}</dt><dd>${sumOrDash(r.alloc)} ${t('sum')}</dd><dt>${t('spent')}</dt><dd>${num(r.spent)} ${t('sum')}</dd><dt>${t('balance')}</dt><dd style="color:var(--ok)">${sumOrDash(r.bal)} ${t('sum')}</dd></dl>
      <h4 style="margin:4px 0 8px">${t('expenses')}</h4>
      <div class="tbl-wrap" style="margin-bottom:16px"><table class="tbl"><tbody>${ex.map((x) => `<tr><td class="wrap">${esc(x.title)}<br><small>${date(x.date)}</small></td><td class="r">${num(x.amount)}</td><td>${x.doc ? pill('withDoc', x.doc) : pill('noDoc')}</td></tr>`).join('')}</tbody></table></div>
      <h4 style="margin:4px 0 8px">${t('membersN')} (${r.n})</h4>
      <div class="tbl-wrap"><table class="tbl"><tbody>${ms.map((m) => `<tr><td>${esc(m.name)}<br><small class="mono">${esc(m.cardNo)}</small></td><td class="r">${m.paid}/${m.due}</td><td class="r">${memberDebt(m) ? `<span style="color:var(--bad-t)">${num(memberDebt(m))}</span>` : '✓'}</td></tr>`).join('')}</tbody></table></div>`);
  });
  el.querySelector('#gExport').addEventListener('click', () => downloadXLSX('tayanch-guruhlar', [{ name: t('groups'), header: [t('group'), t('region'), t('head'), t('h_members'), t('h_fees'), t('h_alloc'), t('spent'), t('balance')],
    rows: shownRows.map((r) => [orgName(r.g.id), regionName(r.g.region), r.g.head, r.n, Math.round(r.fees), r.alloc, r.spent, r.bal]) }]));
}
