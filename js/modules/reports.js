import { t, mon, monFull } from '../i18n.js';
import { table, pill, esc, icon, date, downloadCSV, pct, toast } from '../ui.js';
import { registers, members, metrics, reconciliationRows, obligations, societies, groups, S, orgName, regionName, societyDebt, series, totalDebt } from '../store.js';
// a support group reports its own members' figures, never its society's totals under the group's name
const isGroup = () => S.role && S.role.scope[0] === 'group';
const aggOf = (id) => (isGroup() ? series() : AGG[id]);
import { AGG, MONTHS, memberDebt, byId, TODAY, YEAR, isProblem } from '../data.js';
import { downloadXLSX, printReport } from '../export.js';
import { F, wire, opt } from './_common.js';

const REPORTS = [
  ['rep_council', 'up'], ['rep_monthly', 'fees'], ['rep_recon', 'bank'], ['rep_registry', 'members'], ['rep_transfers', 'transfers'], ['rep_groups', 'groups'], ['rep_kpi', 'up'],
];
const ST = { active: 'active', suspended: 'suspended', transferred: 'transferred', left: 'leftM' };
const sumOf = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const pc = (a, b) => Math.round((a / (b || 1)) * 1000) / 10;

/** Annual council report: totals by region, by society, and transfers to the Federation by month. */
function councilSheets() {
  const socs = societies(); const obs = obligations().filter((o) => o.status !== 'voided');
  const fed = (o) => o.to === 'CENTER';
  const ms = members();
  const socRow = (s) => {
    const a = aggOf(s.id); const ch = sumOf(a.charged, (x) => x); const rc = sumOf(a.received, (x) => x);
    const o = obs.filter((x) => x.from === s.id); const toReg = o.filter((x) => !fed(x)); const toFed = o.filter(fed);
    return { s, n: ms.filter((m) => m.society === s.id && m.status === 'active').length, ch, rc, debt: isGroup() ? totalDebt() : societyDebt(s.id),
      reg: sumOf(toReg, (x) => x.amount), regPaid: sumOf(toReg, (x) => x.paid), fed: sumOf(toFed, (x) => x.amount), fedPaid: sumOf(toFed, (x) => x.paid),
      late: o.filter(isProblem).length };
  };
  const sr = socs.map(socRow);
  const regionIds = [...new Set(socs.map((s) => s.region))];
  const regionRows = regionIds.map((rid) => {
    const xs = sr.filter((x) => x.s.region === rid); const own = obs.filter((o) => o.from === rid && fed(o)); // the association's own 36%
    const ch = sumOf(xs, (x) => x.ch), rc = sumOf(xs, (x) => x.rc);
    return [regionName(rid), xs.length, sumOf(xs, (x) => x.n), Math.round(ch), Math.round(rc), pc(rc, ch), Math.round(sumOf(xs, (x) => x.debt)),
      Math.round(sumOf(xs, (x) => x.reg)), Math.round(sumOf(xs, (x) => x.regPaid)),
      Math.round(sumOf(xs, (x) => x.fed) + sumOf(own, (o) => o.amount)), Math.round(sumOf(xs, (x) => x.fedPaid) + sumOf(own, (o) => o.paid)),
      sumOf(xs, (x) => x.late) + own.filter(isProblem).length];
  });
  const tot = regionRows[0].map((_, i) => (i === 0 ? t('total') : i === 5 ? pc(sumOf(regionRows, (r) => r[4]), sumOf(regionRows, (r) => r[3])) : sumOf(regionRows, (r) => r[i])));
  const fedObs = obs.filter(fed);
  const months = Array.from({ length: MONTHS }, (_, m) => {
    const o = fedObs.filter((x) => x.month === m); const due = o.filter((x) => x.dueDate < TODAY);
    const f10 = sumOf(o.filter((x) => x.rule === 'R-5.9'), (x) => x.amount), f36 = sumOf(o.filter((x) => x.rule !== 'R-5.9'), (x) => x.amount), paid = sumOf(o, (x) => x.paid);
    return [`${monFull(m)} ${YEAR}`, Math.round(f10), Math.round(f36), Math.round(paid), Math.round(f10 + f36 - paid), due.length ? pc(due.filter((x) => x.status === 'done').length, due.length) : ''];
  });
  const mt = [t('total'), 1, 2, 3, 4].map((v, i) => (i === 0 ? v : sumOf(months, (r) => r[i])));
  return [
    { name: t('sh_regions'), header: [t('region'), t('h_societies'), t('h_members'), t('charged'), t('received'), t('h_collect'), t('h_debt'), t('h_toReg'), t('h_toRegPaid'), t('h_toFed'), t('h_toFedPaid'), t('h_overdueN')], rows: [...regionRows, tot] },
    { name: t('sh_societies'), header: [t('society'), t('region'), t('h_members'), t('charged'), t('received'), t('h_collect'), t('h_debt'), t('h_toReg'), t('h_toRegPaid'), t('h_fed10'), t('h_toFedPaid'), t('h_overdueN')],
      rows: sr.map((x) => [x.s.name, regionName(x.s.region), x.n, Math.round(x.ch), Math.round(x.rc), pc(x.rc, x.ch), Math.round(x.debt), Math.round(x.reg), Math.round(x.regPaid), Math.round(x.fed), Math.round(x.fedPaid), x.late]) },
    { name: t('sh_fed'), header: [t('h_month'), t('h_fed10'), t('h_fed36'), t('paid'), t('left'), t('h_onTime')], rows: [...months, [...mt, '']] },
  ];
}

/** Every report as sheets: one source for Excel, CSV and PDF. */
function reportSheets(k) {
  const m = metrics();
  if (k === 'rep_council') return councilSheets();
  if (k === 'rep_registry') return [{ name: t(k), header: [t('cardNo'), t('name'), t('society'), t('status'), t('h_debt')], rows: members().map((x) => [x.cardNo, x.name, byId[x.society].name, t(ST[x.status]), memberDebt(x)]) }];
  if (k === 'rep_transfers') return [{ name: t(k), header: ['ID', t('period'), t('from'), t('to'), t('amount'), t('paid'), t('status')], rows: obligations().map((o) => [o.id, mon(o.month), orgName(o.from), orgName(o.to), o.amount, o.paid, t(o.status)]) }];
  if (k === 'rep_recon') return [{ name: t(k), header: [t('society'), t('period'), t('registers'), t('bank'), t('k_discrep')], rows: reconciliationRows().map((row) => [row.society.name, mon(row.month), row.register, row.statement, row.difference]) }];
  if (k === 'rep_kpi') return [{ name: t(k), header: [t('h_indicator'), t('h_value')], rows: [[t('k_collect'), pct(m.collect)], [t('k_timely'), pct(m.timely)], [t('k_debt'), Math.round(m.debt)], [t('k_discrep'), reconciliationRows().reduce((sum, row) => sum + Math.abs(row.difference), 0)], [t('k_registers'), pct(m.registers)], [t('k_docs'), pct(m.docs)]] }];
  if (k === 'rep_groups') return [{ name: t(k), header: [t('group'), t('head')], rows: groups().map((g) => [orgName(g.id), g.head]) }];
  return [{ name: t(k), header: [t('society'), t('region'), ...Array.from({ length: MONTHS }, (_, i) => mon(i)), t('total')],
    rows: societies().map((s) => [isGroup() ? orgName(S.role.scope[1]) : s.name, regionName(s.region), ...aggOf(s.id).received.map(r2), r2(aggOf(s.id).received.reduce((a, b) => a + b, 0))]) }];
}
const r2 = (v) => Math.round(v * 100) / 100;
const FILES = { rep_council: 'kengash-yillik-hisobot', rep_monthly: 'oylik-hisobot', rep_recon: 'solishtirma', rep_registry: 'reyestr', rep_transfers: 'ajratmalar', rep_groups: 'guruhlar', rep_kpi: 'kpi' };
const scopeLabel = () => (S.role && S.role.scope[1] ? orgName(S.role.scope[1]) : t('republic'));
function exportReport(k, fmt) {
  const sheets = reportSheets(k);
  if (fmt === 'csv') return downloadCSV(FILES[k] + '.csv', [sheets[0].name], sheets.flatMap((s, i) => [...(i ? [[], [s.name]] : []), s.header, ...s.rows]));
  if (fmt === 'pdf') return printReport(t(k), `${scopeLabel()} · ${t('period')}: ${YEAR} · ${t('generated')}: ${date(new Date())}`, sheets);
  return downloadXLSX(FILES[k], sheets);
}

let rows = [];
export function render() {
  const f = F('reports', { m: String(MONTHS - 2) });
  rows = registers().filter((r) => r.month === +f.m).sort((a, b) => (a.submitted ? 1 : 0) - (b.submitted ? 1 : 0));
  const cards = `<div class="grid g3">${REPORTS.map(([k, ic]) => `<section class="card"><div class="kpi-top"><span class="kpi-ic">${icon(ic, 16)}</span><b style="color:var(--text);font-size:13.5px">${esc(t(k))}</b></div>
    <p class="muted small" style="min-height:36px">${t('period')}: ${YEAR} · ${esc(scopeLabel())}</p>
    <div class="card-a"><button class="btn sm" data-rep="${k}" data-fmt="xlsx">${icon('download', 14)} Excel</button><button class="btn sm ghost" data-rep="${k}" data-fmt="csv">CSV</button><button class="btn sm ghost" data-rep="${k}" data-fmt="pdf">${icon('printer', 14)} PDF</button></div></section>`).join('')}</div>`;
  const cols = [
    { label: `${t('society')} / ${t('region')}`, render: (r) => `<b>${esc(orgName(r.org))}</b><br><small>${r.kind === 'region' ? t('region') : esc(regionName(r.region))}</small>` },
    { label: t('due'), render: (r) => date(r.due) },
    { label: t('submitted'), render: (r) => date(r.submitted) },
    { label: t('version'), cls: 'r', render: (r) => (r.ver ? `v${r.ver}` : '—') },
    { label: t('status'), render: (r) => (!r.submitted ? pill(r.due < TODAY ? 'notSubmitted' : 'pending') : r.submitted <= r.due ? pill('onTime') : pill('late')) },
  ];
  return `<div class="page-h"><div><h1>${t('reports')}</h1><p>${esc(t('repFormats'))}</p></div></div>
    ${cards}
    <section class="card" style="margin-top:14px"><header class="card-h"><h3>${t('registers')}</h3><div class="card-a">
      <select class="inp" data-f="m">${Array.from({ length: MONTHS }, (_, i) => opt(i, `${mon(i)} ${YEAR}`, f.m)).join('')}</select></div></header>
      <p class="muted small" style="margin-top:-6px">${t('reportDays')}</p>
      ${table(rows, cols, { page: S.pages.reports || 0, id: 'reports', size: 15 })}</section>`;
}

export function mount(el, rerender) {
  wire(el, 'reports', rerender);
  el.addEventListener('click', (e) => {
    const r = e.target.closest('[data-rep]'); if (r) exportReport(r.dataset.rep, r.dataset.fmt);
  });
}
