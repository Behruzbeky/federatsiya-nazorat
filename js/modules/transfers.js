import { t, mon } from '../i18n.js';
import { table, pill, esc, num, short, kpi, date, icon, segmented, drawer, closeDrawer, toast, card, pct } from '../ui.js';
import { obligations, S, can, log, orgName, resetCache, metrics, scopeType, scopeId } from '../store.js';
import { MONTHS, TODAY, OBLIGATIONS, workdaysBetween, isProblem, refreshDeadline } from '../data.js';
import { isClosed } from '../local-records.js';
import { F, wire, opt, drillBar } from './_common.js';
import { downloadXLSX, printReport } from '../export.js';


/** Still within its deadline: not paid yet, ordered, or partly paid before the due date. */
const isOpen = (o) => ['pending', 'ordered'].includes(o.status) || (o.status === 'partial' && o.dueDate >= TODAY);
let rows = [];
export function render() {
  const f = F('transfers', { st: 'problem', m: '', kind: '', q: '' });
  const q = (f.q || '').trim().toLowerCase();
  const all = obligations();
  rows = all.filter((o) => (!f.soc || o.from === f.soc) && (f.st === 'all' || (f.st === 'problem' ? isProblem(o) : f.st === 'open' ? isOpen(o) : f.st === 'withOrder' ? !!o.orderDate : f.st === 'withBank' ? !!o.bankDate : o.status === f.st))
    && (f.m === '' || o.month === +f.m) && (!f.kind || o.kind === f.kind) && (!q || o.id.toLowerCase().includes(q) || orgName(o.from).toLowerCase().includes(q)))
    .sort((a, b) => b.overdueDays - a.overdueDays || b.month - a.month);
  const due = all.filter((o) => o.dueDate < TODAY && o.status !== 'voided');
  const ok = due.filter((o) => o.status === 'done').length;
  const bad = all.filter((o) => isProblem(o));
  const mp = metrics().prev;
  const cols = [
    { label: t('obligation'), render: (o) => `<span class="mono">${esc(o.id)}</span><br><small>${mon(o.month)} · ${o.rule} · ${o.pct}%</small>` },
    { label: `${t('from')} → ${t('to')}`, cls: 'wrap', render: (o) => `<b>${esc(orgName(o.from))}</b><br><small>→ ${esc(orgName(o.to))}</small>` },
    { label: t('amount'), cls: 'r', render: (o) => num(o.amount) },
    { label: t('due'), render: (o) => `${date(o.dueDate)}<br><small>${o.kind === 'society' ? '5' : '3'}-${t('days').split(' ')[0]}</small>` },
    { label: t('orderNo'), render: (o) => (o.orderNo ? `<span class="mono">${esc(o.orderNo)}</span><br><small>${date(o.orderDate)}</small>` : '<span class="muted">—</span>') },
    { label: t('bankConf'), render: (o) => (o.bankRef ? `<span class="mono">${esc(o.bankRef)}</span><br><small>${date(o.bankDate)}</small>` : '<span class="muted">—</span>') },
    { label: t('left'), cls: 'r', render: (o) => (o.amount - o.paid > 0 ? `<b style="color:var(--bad-t)">${num(o.amount - o.paid)}</b>` : o.paid>o.amount ? esc(t('credit'))+' '+num(o.paid-o.amount) : '0') },
    { label: t('overdueDays'), cls: 'r', render: (o) => (o.overdueDays ? `${o.overdueDays} <small>${t('days')}</small>` : '—') },
    { label: t('status'), render: (o) => pill(o.status) },
    { label: '', cls: 'r', render: (o) => action(o) },
  ];
  const esc4 = `<div class="esc">${['e1', 'e2', 'e3', 'e4'].map((k, i) => `<div><b>${i + 1}</b>${esc(t(k))}</div>`).join('')}</div>
    <div class="note">${icon('lock', 16)}<span>${t('sod')}. ${t('bankOnly')}.</span></div>`;
  return `<div class="page-h"><div><h1>${t('transfers')}</h1><p>${t('obligation')} → ${t('orderNo')} → ${t('bankConf')} → ${t('left')}</p></div>
    <div class="card-a"><button class="btn" id="tExport">${icon('download', 15)} Excel</button></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi({ label: t('k_timely'), value: pct(ok / (due.length || 1)), sub: `${num(ok)} / ${num(due.length)}`, ic: 'transfers', tone: 'ok', drill: 'transfers?st=done', d: { now: ok / (due.length || 1), prev: mp.timely, pp: true } })}
      ${kpi({ label: t('k_overdue'), value: num(bad.length), sub: `${short(bad.reduce((s, o) => s + o.amount - o.paid, 0))} ${t('sum')}`, ic: 'clock', tone: 'bad', drill: 'transfers?st=problem', d: { now: bad.length, prev: mp.overdueN, good: 'down' } })}
      ${kpi({ label: t('unconfirmed'), value: num(all.filter((o) => o.status === 'unconfirmed').length), sub: t('bankOnly'), ic: 'bank', tone: 'warn', drill: 'transfers?st=unconfirmed' })}
      ${kpi({ label: `${t('pending')} · ${mon(MONTHS - 1)}`, value: num(all.filter((o) => isOpen(o)).length), sub: `${t('due')}: ${date(all.find((o) => o.month === MONTHS - 1)?.dueDate)}`, ic: 'calendar', drill: 'transfers?st=open' })}
    </div>
    ${card(t('escalation'), esc4, { cls: '' })}
    <section class="card" style="margin-top:14px">${drillBar('transfers')}<div class="toolbar">
      <input class="inp" data-f="q" value="${esc(f.q || '')}" placeholder="OB-…, ${esc(t('society').toLowerCase())}" style="width:180px">${segmented('trSt', [['problem', `⚠ ${t('k_overdue')}`], ['open', t('pending')], ['done', t('done')], ['doneLate', t('doneLate')], ['all', t('all')]], f.st)}
      <select class="inp" data-f="m">${opt('', `${t('period')}: ${t('all')}`, f.m)}${Array.from({ length: MONTHS }, (_, i) => opt(i, mon(i), f.m)).join('')}</select>
      <select class="inp" data-f="kind">${opt('', `${t('source')}: ${t('all')}`, f.kind)}${opt('society', '20/10 · ' + t('society'), f.kind)}${opt('region', '36% · ' + t('region'), f.kind)}</select>
    </div>${table(rows, cols, { page: S.pages.transfers || 0, id: 'transfers', size: 20 })}</section>`;
}

// a closed month is frozen: nothing is ordered, confirmed or reversed in it until it is reopened
const canOrder = (o) => ['pending', 'overdue'].includes(o.status) && can('edit') && !isClosed(o.from, o.month);
/** Who issued the order: the account, not the display name (two people may share a name). */
const issuedByMe = (o) => (o.createdById != null && S.role.uid != null ? o.createdById === S.role.uid : !!o.createdBy && o.createdBy === S.role.user);
/** A transfer is confirmed by the side that RECEIVES the money (or the central office), never by the payer
 *  and never by the person who issued the payment order. */
function canConfirm(o) {
  if (!['ordered', 'unconfirmed', 'partial'].includes(o.status) || !can('approve') || isClosed(o.from, o.month)) return false;
  if (issuedByMe(o)) return false;
  const type = scopeType();
  if (type === 'republic') return true;
  if (type === 'region') return o.to === scopeId() && o.from !== scopeId();
  return false;
}
/** The bank confirmation still in force, newest last. Reversed ones stay in o.receipts as history. */
// rows from before receipts were itemised carry one bank reference for the whole paid amount
const receiptsOf = (o) => o.receipts || (o.bankRef && o.paid > 0 ? [{ reference: o.bankRef, amount: o.paid, date: o.bankDate }] : []);
const activeReceipts = (o) => receiptsOf(o).filter((r) => !r.reversed);
/** Paid amount, bank reference and status follow from the confirmations in force, in bank-date order: the transfer is
 *  settled on the day the running total first reached the amount, whatever order they were entered in. */
function settle(o) {
  const left = activeReceipts(o).slice().sort((a, b) => new Date(a.date) - new Date(b.date));
  let sum = 0, reached = null;
  for (const r of left) { sum = Math.round((sum + r.amount) * 100) / 100; if (!reached && sum >= o.amount - 0.005) reached = r; }
  o.paid = sum;
  const at = reached || left.at(-1);
  o.bankRef = at ? at.reference : null; o.bankDate = at ? new Date(at.date) : null;
  if (reached) { o.status = o.bankDate <= o.dueDate ? 'done' : 'doneLate'; o.overdueDays = o.status === 'done' ? 0 : workdaysBetween(o.dueDate, o.bankDate); }
  else { o.status = 'pending'; refreshDeadline(o); }
}
/** A confirmation entered by mistake is reversed, never deleted: by the receiving side that may confirm it,
 *  or by the central office; with a reason; not in a closed month of the paying society. */
function canReverse(o) {
  // only confirmations entered in this system can be reversed here; the starting data has no itemised receipts
  if (!o.receipts || !activeReceipts(o).length || !can('approve') || o.status === 'voided') return false;
  const type = scopeType();
  return type === 'republic' || (type === 'region' && o.to === scopeId() && o.from !== scopeId());
}
function action(o) {
  if (canOrder(o)) return `<button class="btn sm" data-ob="order:${esc(o.id)}">${t('createOrder')}</button>`;
  const undo = canReverse(o) ? ` <button class="btn sm" data-ob="undo:${esc(o.id)}" title="${esc(t('reverseHint'))}">${t('reverseConf')}</button>` : '';
  if (['ordered', 'unconfirmed', 'partial'].includes(o.status) && can('approve')) {
    return (canConfirm(o) ? `<button class="btn sm primary" data-ob="bank:${esc(o.id)}">${t('attachBank')}</button>`
      : `<button class="btn sm primary" disabled title="${esc(t('sod'))}">${t('attachBank')}</button>`) + undo;
  }
  return undo;
}
// a reference reversed as a mistake may be entered again correctly
const usedRefs = () => new Set(OBLIGATIONS.flatMap((x) => x.receipts ? activeReceipts(x).map((r) => r.reference) : [x.bankRef]).filter(Boolean));

export function mount(el, rerender) {
  wire(el, 'transfers', rerender, ({ name, value }) => { if (name === 'trSt') { F('transfers').st = value; S.pages.transfers = 0; rerender(); } });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ob]'); if (!b) return;
    const [act, id] = b.dataset.ob.split(':');
    const o = obligations().find((x) => x.id === id);
    if (!o) return;
    if (act === 'order') {
      if (!canOrder(o)) { if (isClosed(o.from, o.month)) toast(t('periodLocked'), 'bad'); return; }
      o.orderNo = `PT-${Math.floor(1000 + Math.random() * 8999)}`; o.orderDate = new Date(); o.createdBy = S.role.user; o.createdById = S.role.uid ?? null;
      o.status = o.dueDate < TODAY ? 'unconfirmed' : 'ordered';
      log('order', 'Toʻlov topshiriqnomasi yaratildi', o.id, o.orderNo);
    } else if (act === 'undo') {
      if (!canReverse(o)) return;
      if (isClosed(o.from, o.month)) { toast(t('periodLocked'), 'bad'); return; }
      const last = activeReceipts(o).at(-1);
      drawer(t('reverseConf'), `<dl class="kv"><dt>${t('bankConf')}</dt><dd>${esc(last.reference)}</dd><dt>${t('date')}</dt><dd>${date(last.date)}</dd><dt>${t('amount')}</dt><dd>${num(last.amount)} ${t('sum')}</dd></dl>
        <p class="muted small">${t('reverseHint')}</p><form id="reverse"><label class="field">${t('reason')}<input name="why" required minlength="5" maxlength="200"></label><button class="btn primary" type="submit">${t('reverseConf')}</button></form>`);
      const form = document.getElementById('reverse');
      form.elements.why.focus();
      form.onsubmit = (event) => {
        event.preventDefault();
        const why = form.elements.why.value.trim();
        if (!canReverse(o) || why.length < 5) return;
        if (isClosed(o.from, o.month)) { toast(t('periodLocked'), 'bad'); return; }
        last.reversed = { at: new Date(), by: S.role.user, reason: why };
        settle(o);
        log('confirm', `Bank tasdigʻi bekor qilindi: ${last.reference}, ${num(last.amount)}`, o.id, why);
        closeDrawer(); resetCache(); toast(t('actionLogged')); rerender();
      };
      return;
    } else {
      if (isClosed(o.from, o.month)) { toast(t('periodLocked'), 'bad'); return; }
      if (!canConfirm(o)) { toast(t('sod'), 'bad'); return; }
      const left = Math.round((o.amount - o.paid) * 100) / 100;
      drawer(t('attachBank'), `<form id="receipt"><label class="field">${t('bank')} · №<input name="ref" required maxlength="80"></label><label class="field">${t('date')}<input type="date" name="day" required></label><label class="field">${t('amount')} · ${t('sum')}<input type="number" min="0.01" max="${left}" step="0.01" name="amount" value="${left}" required></label><button class="btn primary" type="submit">${t('save')}</button></form>`);
      const form = document.getElementById('receipt');
      form.elements.ref.focus();
      form.onsubmit = event => {
        event.preventDefault();
        const reference = form.elements.ref.value.trim();
        // one bank operation confirms one obligation only
        if (!reference || usedRefs().has(reference)) { toast(t('duplicate'), 'bad'); return; }
        const amount = form.elements.amount.valueAsNumber;
        if (!canConfirm(o) || !(amount > 0) || amount > o.amount - o.paid + 0.005) { toast(t('badConfirm'), 'bad'); return; }
        const day = new Date(form.elements.day.value + 'T00:00:00');
        if (Number.isNaN(+day) || day > TODAY) { toast(t('badConfirm'), 'bad'); return; }
        // itemise the earlier payment with ITS OWN date before anything changes
        o.receipts = receiptsOf(o).slice(); o.receipts.push({ reference, amount, date: day });
        settle(o);
        log('confirm', String(amount), o.id, reference);
        closeDrawer(); resetCache(); toast(t('actionLogged')); rerender();
      };
      return;
    }
    resetCache(); toast(t('actionLogged')); rerender();
  });
  el.querySelector('#tExport').addEventListener('click', () => downloadXLSX('otkazmalar-nazorati', [{ name: t('transfers'), header: ['ID', t('period'), t('from'), t('to'), t('h_pct'), t('amount'), t('due'), t('h_order'), t('bankConf'), t('left'), t('h_late'), t('status')],
    rows: rows.map((o) => [o.id, mon(o.month), orgName(o.from), orgName(o.to), o.pct, o.amount, date(o.dueDate), o.orderNo || '', o.bankRef || '', o.amount - o.paid, o.overdueDays, t(o.status)]) }]));
}
