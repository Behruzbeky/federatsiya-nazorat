import { districtSplit } from '../local-records.js';
import { t, mon, monFull } from '../i18n.js';
import { kpi, card, donut, gauge, setGauge, short, num, pct, esc, pill, date, icon, segmented, drillAttr, delta, setDelta } from '../ui.js';
import { areaChart, mountCharts, updateChart, capsules, updateCapsule, countUp } from '../charts.js';
import { bank, reconciliationRows, metrics, ranking, obligations, registers, societies, S, orgName, scopeType, resetCache, regionName, can } from '../store.js';
import { CODES, MONTHS, TODAY, AUDIT, AGG, BANK, nthWorkday, byId, YEAR } from '../data.js';
import { F, wire } from './_common.js';

const COLORS = { region: '#2f8cff', center: '#ef3b45', society: '#4fc3ff', groups: '#e8c27a' };


const capItems = (rk) => rk.slice(0, 14).map((r) => ({ id: r.id, name: r.name, label: CODES[r.id] || r.name.slice(0,3).toUpperCase(), v: r.collect, text: `${r.name}: ${pct(r.collect, 1)}`, tone: r.collect < 0.72 ? 'bad' : '' }));
const feedRow = (f) => `<div class="drill"${drillAttr(`bank?q=${f.id}`, f.id)}><span class="fi">${icon('bank', 15)}</span><div><b>${esc(f.soc)}</b><small>${esc(f.id)} · ${esc(f.time)}</small></div><b>+${num(f.amount)}</b></div>`;

export function render() {
  const f = F('dashboard', { range: 'year' });
  const m = metrics();
  const discrepancy = reconciliationRows().reduce((sum,row)=>sum+Math.abs(row.difference),0);
  const obs = obligations();
  const last = m.received[MONTHS - 1];
  const split = districtSplit(Math.round(last), societies().map(s => s.id), MONTHS-1);
  const regs = registers();
  const from = Math.max(0, f.range === 'q' ? MONTHS - 3 : f.range === 'h' ? MONTHS - 6 : 0);
  const labels = Array.from({ length: MONTHS - from }, (_, i) => mon(from + i));

  const top = `<div class="grid g4">
    ${kpi({ label: t('k_members'), value: `<span data-k="active">${num(m.active)}</span>`, sub: `${t('total')}: ${num(m.total)}`, ic: 'members', tone: 'hl', spark: [3, 4, 4, 5, 5, 6, 6, 7, 7, 8], drill: 'members?status=active', d: { now: m.active, prev: m.prev.active } })}
    ${kpi({ label: t('k_collect'), value: `<span data-k="collect" data-v="${m.collect}">${pct(m.collect)}</span>`, sub: `${short(m.rc)} / ${short(m.ch)}`, ic: 'fees', tone: m.collect > 0.85 ? 'ok' : 'warn', spark: m.received, hint: t('hint_collect'), drill: 'fees', d: { now: m.collect, prev: m.prev.collect, pp: true, id: 'collect' } })}
    ${kpi({ label: t('k_debt'), value: `<span data-k="debt" data-v="${m.debt}">${short(m.debt)}</span> <small>${t('sum')}</small>`, sub: t('ytd'), ic: 'alert', tone: 'bad', spark: m.charged.map((c, i) => c - m.received[i]), hint: t('hint_debt'), drill: 'fees', d: { now: m.debt, prev: m.prev.debt, good: 'down', id: 'debt' } })}
    ${kpi({ label: t('k_timely'), value: pct(m.timely), sub: `${t('k_overdue')}: ${num(m.overdue.length)} · ${short(m.overdueSum)}`, ic: 'transfers', tone: m.timely > 0.8 ? 'ok' : 'warn', hint: t('hint_timely'), drill: 'transfers?st=problem', d: { now: m.timely, prev: m.prev.timely, pp: true } })}
  </div>`;
  // KPI set from section 11 of the concept, each with its change vs the end of last month
  const low = `<div class="grid g4">
    ${kpi({ label: t('k_registers'), value: pct(m.registers), sub: t('ytd'), ic: 'reports', tone: m.registers > 0.85 ? 'ok' : 'warn', drill: 'reports', d: { now: m.registers, prev: m.prev.registers, pp: true } })}
    ${kpi({ label: t('k_discrep'), value: `${num(discrepancy)} <small>${t('sum')}</small>`, sub: t('reconciliation'), ic: 'scale', tone: discrepancy ? 'warn' : 'ok', drill: 'reconciliation' })}
    ${kpi({ label: t('k_docs'), value: pct(m.docs), sub: t('groups'), ic: 'file', tone: m.docs > 0.9 ? 'ok' : 'warn', drill: 'groups?nodoc=1', d: { now: m.docs, prev: m.prev.docs, pp: true } })}
    ${kpi({ label: t('k_overdue'), value: `${short(m.overdueSum)} <small>${t('sum')}</small>`, sub: `${num(m.overdue.length)} ${t('obligation').toLowerCase()}`, ic: 'clock', tone: 'bad', drill: 'transfers?st=problem', d: { now: m.overdueSum, prev: m.prev.overdueSum, good: 'down' } })}
  </div>`;

  const chart = card(t('receiptsByMonth'), `<p class="muted small" style="margin:-8px 0 6px">${t('plan')} / ${t('fact')} · <span class="num drill"${drillAttr(`bank?st=matched&kind=dues&m=${MONTHS - 1}`, `${t('received')} · ${mon(MONTHS - 1)}`)}><span data-k="rcMonth" data-v="${last}">${short(last)}</span> ${t('sum')} — ${mon(MONTHS - 1)}</span> ${delta({ now: last, prev: m.prev.month, id: 'month' })}</p>
      ${areaChart('rcpt', m.charged.slice(from), m.received.slice(from), labels, { unit: t('sum'), planLabel: t('plan'), drill: (i) => [`bank?st=matched&kind=dues&m=${from + i}`, `${t('received')} · ${mon(from + i)} ${YEAR}`] })}`,
  { actions: segmented('dashRange', [['q', t('m3')], ['h', t('m6')], ['year', String(YEAR)]], f.range) });

  const side = card(t('distShare', { m: monFull(MONTHS - 1) }), `<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <div id="dDonut" class="drill"${drillAttr('distribution', t('distShare', { m: monFull(MONTHS - 1) }))}>${donut(split.map((r) => ({ v: r.sum, color: COLORS[r.to], tip: `${t('to_' + r.to)}: ${num(r.sum)}` })), { value: short(last), label: `${monFull(MONTHS - 1)} ${YEAR}` })}</div>
      <div style="flex:1;min-width:150px;display:grid;gap:10px">${split.map((r) => `<div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${COLORS[r.to]};margin-right:8px"></i>${esc(t('to_' + r.to))}</span><b>${r.pct}%</b></div>`).join('')}</div>
    </div><div class="drill" style="display:flex;justify-content:center;margin-top:8px"${drillAttr('fees', t('k_collect'))}>${gauge(m.collect, t('k_collect'), 'dGauge')}</div>`);

  const caps = card(scopeType() === 'republic' ? t('regionsCollect') : t('k_collect'), capsules(capItems(ranking())),
    { actions: `<span class="muted small">${t('k_collect')} · ${t('ytd')}</span>` });

  const recent = bank().filter(b => b.status === "matched").sort((a, b) => b.date - a.date).slice(0, 6);
  const live = card(t("bank"), `<div class="feed">${recent.map(b => feedRow({ id: b.id, soc: orgName(b.society), amount: b.amount, time: date(b.date) })).join("")}</div>`);

  const od = m.overdue.slice().sort((a, b) => (b.amount - b.paid) - (a.amount - a.paid)).slice(0, 6);
  const odCard = card(t('overdueList'), od.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${od.map((o) => `<tr class="drill"${drillAttr(`transfers?st=all&q=${o.id}`, o.id)}><td>${esc(orgName(o.from))}<br><small>→ ${esc(orgName(o.to))} · ${mon(o.month)} · ${o.pct}%</small></td>
      <td>${pill(o.status)}</td><td class="r"><b>${short(o.amount - o.paid)}</b><br><small>${o.overdueDays} ${t('days')}</small></td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${t('noData')}</p>`,
  { actions: `<a class="btn sm" href="#/transfers">${t('details')} ${icon('chevron', 14)}</a>` });

  const dl = [[`${t('registers')} (${t('society')})`, new Date(YEAR, MONTHS, 5)], [`${t('registers')} (${t('region')})`, new Date(YEAR, MONTHS, 7)],
    [`20/10 → ${t('to_region')}`, nthWorkday(MONTHS - 1, 5)], [`36% → ${t('to_center')}`, nthWorkday(MONTHS - 1, 3)], [t('rep_monthly'), new Date(YEAR, MONTHS, 10)]].sort((a, b) => a[1] - b[1]);
  const dlTo = (l) => (l.includes('→') ? 'transfers?st=open' : 'reports');
  const dlCard = card(t('deadlines'), `<div style="display:grid;gap:10px">${dl.map(([l, d]) => `<div class="drill"${drillAttr(dlTo(l), l)} style="display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:12.8px">
      <span style="display:flex;gap:10px;align-items:center">${icon('calendar', 15)}${esc(l)}</span><b>${date(d)}</b></div>`).join('')}</div>`);

  const confirmed = obs.filter((o) => o.bankDate).length, ordered = obs.filter((o) => o.orderDate).length;
  const steps = [[t('p1'), num(m.total)], [t('p2'), short(m.ch)], [t('p3'), `<span data-k="rc" data-v="${m.rc}">${short(m.rc)}</span>`], [t('p4'), num(obs.length)],
    [t('p5'), num(ordered)], [t('p6'), num(confirmed)], [t('p7'), num(regs.filter((r) => r.submitted).length)], [t('p8'), num(AUDIT.length)]];
  const DR = ['members', 'fees', 'bank?st=matched&kind=dues', 'transfers?st=all', 'transfers?st=withOrder', 'transfers?st=withBank', 'reports', 'audit'];
  const pipeline = card(t('pipeline'), `<div class="pipeline">${steps.map(([a, b], i) => (DR[i] === 'audit' && !can('audit') ? `<div>${esc(a)}<b>${b}</b></div>` : `<div class="drill"${drillAttr(DR[i], a)}>${esc(a)}<b>${b}</b></div>`)).join('')}</div>`);

  return `<div class="page-h"><div><h1>${t('dashboard')}</h1><p>${esc(S.role.user)} · ${esc(t(S.role.key))} · ${date(TODAY)}</p></div>
      <div class="card-a"><a class="btn" href="#/reports">${icon('download', 15)} ${t('export')}</a><a class="btn primary" href="#/bank">${icon('upload', 15)} ${t('uploadStatement')}</a></div></div>
    <div class="grid" style="gap:14px">${top}
      <div class="grid g-main">${chart}${side}</div>
      <div class="grid g-main">${caps}${live}</div>
      ${low}
      ${pipeline}
      <div class="grid g-main">${odCard}${dlCard}</div></div>`;
}

let labelObserver;
export function mount(el, rerender) {
  labelObserver?.disconnect();
  const chart = el.querySelector('.caps');
  if (chart) {
    const ctx = document.createElement('canvas').getContext('2d');
    const fit = () => chart.querySelectorAll('.cap em').forEach(label => {
      ctx.font = getComputedStyle(label).font;
      label.classList.toggle('full', ctx.measureText(label.title).width + 2 <= label.parentElement.clientWidth);
    });
    labelObserver = new ResizeObserver(fit);
    labelObserver.observe(chart);
    fit(); document.fonts.ready.then(fit);
  }
  wire(el, 'dashboard', rerender, ({ name, value }) => { if (name === 'dashRange') { F('dashboard').range = value; rerender(); } });
  mountCharts(el);
  el.addEventListener('click', (e) => { const c = e.target.closest('[data-cap]'); if (c && byId[c.dataset.cap]) { S.filters.fees = scopeType() === 'republic' ? { region: c.dataset.cap, _via: regionName(c.dataset.cap) } : { soc: c.dataset.cap, _via: byId[c.dataset.cap].name }; location.hash = '#/fees'; } });
}
