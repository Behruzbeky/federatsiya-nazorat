import { saveLocal, setMayEnter } from './local-records.js';
// Session state, role-based scope and derived metrics.
import { REGIONS, SOCIETIES, GROUPS, MEMBERS, AGG, OBLIGATIONS, BANK, REGISTERS, EXPENSES, AUDIT, MONTHS, YEAR, TODAY, byId, workdaysBetween, isProblem, memberRate } from './data.js';
import { getLang } from './i18n.js';
import { AUTH } from './config.js';

// perms: view, edit (enter financial data), approve, audit, admin
export const ROLES = [
  { id: 'overview', key: 'r_overview', scope: ['republic'], perms: ['view', 'edit', 'approve', 'audit', 'admin'], user: 'Local' },
  { id: 'head', key: 'r_head', scope: ['republic'], perms: ['view', 'approve'], user: 'B. Toshmatov' },
  { id: 'fin', key: 'r_fin', scope: ['republic'], perms: ['view', 'approve', 'edit'], user: 'A. Karimov' },
  { id: 'region', key: 'r_region', scope: ['region', 'R10'], perms: ['view', 'approve'], user: 'J. Nazarov' },
  { id: 'chair', key: 'r_chair', scope: ['society', 'R10-S1'], perms: ['view', 'approve'], user: 'S. Yusupov' },
  { id: 'acc', key: 'r_acc', scope: ['society', 'R10-S1'], perms: ['view', 'edit'], user: 'D. Rahimova' },
  { id: 'group', key: 'r_group', scope: ['group', 'R10-S1-G1'], perms: ['view'], user: 'M. Qodirova' },
  { id: 'auditor', key: 'r_auditor', scope: ['republic'], perms: ['view', 'audit'], user: 'N. Saidova' },
  { id: 'admin', key: 'r_admin', scope: ['republic'], perms: ['view', 'admin'], user: 'T. Ergashev' },
];

export const S = { role: null, page: 'dashboard', pages: {}, filters: {}, tasks: null };
export const can = (p) => !!S.role && S.role.perms.includes(p);
export const scopeType = () => (S.role ? S.role.scope[0] : 'republic');
export const scopeId = () => (S.role ? S.role.scope[1] : null);
// Re-opening a closed month is done one level above the society that closed it (region or republic).
export const canReopen = () => can('approve') && ['republic', 'region'].includes(scopeType());
// Tasks are closed by people who act on them: data entry or approval roles, not support group heads.
export const canCloseTask = () => can('edit') || can('approve');
setMayEnter(() => can('edit'));

export function inScope(o) {
  const [type, id] = S.role ? S.role.scope : ['republic'];
  if (type === 'republic') return true;
  if (type === 'region') return o.region === id || o.from === id || o.id === id;
  if (type === 'society') return o.society === id || o.from === id || o.org === id || o.id === id;
  if (type === 'group') return o.group === id || o.id === id || (o.society === byId[id].society && !('group' in o));
  return true;
}
export const regionName = (id) => (byId[id] ? byId[id].name[getLang()] || byId[id].name.uz : id);
export function orgName(id) {
  if (id === 'CENTER') return getLang() === 'ru' ? 'Центральный аппарат' : getLang() === 'en' ? 'Central office' : 'Markaziy apparat';
  const o = byId[id]; if (!o) return id;
  if (o.societies) return regionName(id);
  if (o.groups) return o.name;
  return o.name ? `${byId[o.society].name} · ${o.name}` : `${byId[o.society].name} · №${o.n}`;
}

const memo = new Map();
const cached = (k, fn) => { const key = `${S.role && S.role.id}:${k}`; if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
export const resetCache = () => memo.clear();

export const members = () => cached('m', () => MEMBERS.filter(inScope));
export const societies = () => cached('s', () => SOCIETIES.filter((s) => inScope({ region: s.region, society: s.id, id: s.id })));
export const obligations = () => cached('o', () => OBLIGATIONS.filter((o) => {
  const t = scopeType(); const id = scopeId();
  if (t === 'republic') return true;
  if (t === 'region') return o.from === id || (o.kind === 'society' && byId[o.from].region === id);
  if (t === 'group') return false; // transfers are the society's, not a group's
  return o.from === id;
}));
/** Who owns a receipt that is not assigned yet: the role AND its organisation. */
export const importOwner = () => `${S.role.id}:${S.role.scope[1] || 'republic'}`;
export const bank = () => cached('b', () => BANK.filter((b) => { const t = scopeType(); if (t === 'group') return false; return (!b.society && b.importedBy === importOwner()) || t === 'republic' || (t === 'region' ? b.region === scopeId() : b.society === (t === 'group' ? byId[scopeId()].society : scopeId())); }));
export const groups = () => cached('g', () => GROUPS.filter((g) => inScope({ region: g.region, society: g.society, group: g.id, id: g.id })));
export const expenses = () => cached('e', () => EXPENSES.filter((e) => inScope({ region: e.region, society: e.society, group: e.group })));
export const registers = () => cached('r', () => REGISTERS.filter((r) => { const t = scopeType(); return t === 'republic' || (t === 'region' ? r.region === scopeId() : r.org === (t === 'group' ? byId[scopeId()].society : scopeId())); }));

/** Compare confirmed member dues with the register for each society and month. */
export function reconciliationRows() {
  return cached('reconciliation', () => {
    const amounts = new Map();
    for (const row of bank()) {
      if (row.status !== 'matched' || (row.kind && row.kind !== 'memberDues')) continue;
      const key = row.society + ':' + row.month;
      amounts.set(key, (amounts.get(key) || 0) + row.amount);
    }
    return societies().flatMap(s => AGG[s.id].received.map((register, month) => {
      const statement = amounts.get(s.id + ':' + month) || 0;
      return { society:s, month, register, statement, difference:Math.round((statement-register)*100)/100 };
    }));
  });
}

/** Monthly charged/received series for the current scope. */
/** Unpaid dues of a society for January..month `k`: what was charged minus what reached the bank (never below 0).
 *  The ONE debt formula: dashboard, fees page and reports all use it, so their totals agree. */
export function societyDebt(id, k = MONTHS - 1) {
  const a = AGG[id]; let ch = 0, rc = 0;
  for (let i = 0; i <= k; i++) { ch += a.charged[i]; rc += a.received[i]; }
  return Math.max(0, ch - rc);
}
/** A support group's own figures, from its members: what each was charged and paid, month by month. */
function memberSeries(ms) {
  const ch = Array(MONTHS).fill(0), rc = Array(MONTHS).fill(0);
  for (const m of ms) {
    const rate = memberRate(m);
    for (let k = 0; k < m.due; k++) if (m.startM + k < MONTHS) ch[m.startM + k] += rate;
    for (let k = 0; k < m.paid; k++) { const mm = m.startM + Math.floor(((k + (m.ph ?? 0.5)) * m.due) / m.paid); if (mm < MONTHS) rc[mm] += rate; }
    if (m.payrollCredit) rc[MONTHS - 1] += m.payrollCredit;
  }
  return { charged: ch, received: rc };
}
export const totalDebt = (k = MONTHS - 1) => (scopeType() === 'group'
  ? (() => { const g = memberSeries(members()); let d = 0; for (let i = 0; i <= k; i++) d += g.charged[i] - g.received[i]; return Math.max(0, d); })()
  : societies().reduce((s, x) => s + societyDebt(x.id, k), 0));

export function series() {
  return cached('series', () => {
    if (scopeType() === 'group') return memberSeries(members());
    const ch = Array(MONTHS).fill(0), rc = Array(MONTHS).fill(0);
    for (const s of societies()) { const a = AGG[s.id]; for (let i = 0; i < MONTHS; i++) { ch[i] += a.charged[i]; rc[i] += a.received[i]; } }
    return { charged: ch, received: rc };
  });
}

export function metrics() {
  return cached('metrics', () => {
    const ms = members();
    const active = ms.filter((m) => m.status === 'active').length;
    const { charged, received } = series();
    const ch = charged.reduce((a, b) => a + b, 0), rc = received.reduce((a, b) => a + b, 0);
    const debt = totalDebt();
    const obs = obligations().filter((o) => o.dueDate < TODAY && o.status !== 'voided');
    const onTime = obs.filter((o) => o.status === 'done').length;
    const overdue = obligations().filter(isProblem);
    const overdueSum = overdue.reduce((s, o) => s + (o.amount - o.paid), 0);
    const regs = registers().filter((r) => r.due < TODAY);
    const regOk = regs.filter((r) => r.submitted && r.submitted <= r.due).length;
    const ex = expenses(); const exDoc = ex.filter((e) => e.doc).reduce((s, e) => s + e.amount, 0); const exAll = ex.reduce((s, e) => s + e.amount, 0);
    // the same indicators as they stood at the end of the previous month, for the change badges
    const L = received.length - 1, cut = new Date(YEAR, L, 1);
    const pch = ch - charged[L], prc = rc - received[L];
    const pobs = obs.filter((o) => o.dueDate < cut);
    // balances as they stood at the cut-off: payments made since do not rewrite last month's overdue figure
    const paidAt = (o) => (o.receipts ? o.receipts.filter((r) => new Date(r.date) < cut && !(r.reversed && new Date(r.reversed.at) < cut)).reduce((s, r) => s + r.amount, 0)
      : o.bankDate && o.bankDate < cut ? o.paid : 0);
    const pover = obligations().filter((o) => o.status !== 'voided' && o.dueDate < cut && paidAt(o) < o.amount - 0.005);
    const pregs = regs.filter((r) => r.due < cut);
    const pex = ex.filter((e) => e.date < cut);
    const prev = {
      total: ms.filter((m) => m.joined < cut).length, active: ms.filter((m) => m.status === 'active' && m.joined < cut).length,
      ch: pch, rc: prc, collect: prc / (pch || 1), debt: L > 0 ? totalDebt(L - 1) : 0,
      timely: pobs.filter((o) => o.status === 'done').length / (pobs.length || 1),
      overdueN: pover.length, overdueSum: pover.reduce((s, o) => s + (o.amount - paidAt(o)), 0),
      registers: pregs.filter((r) => r.submitted && r.submitted <= r.due).length / (pregs.length || 1),
      docs: pex.filter((e) => e.doc).reduce((s, e) => s + e.amount, 0) / (pex.reduce((s, e) => s + e.amount, 0) || 1),
      month: received[L - 1],
    };
    return { total: ms.length, active, ch, rc, collect: rc / (ch || 1), debt, timely: onTime / (obs.length || 1), overdue, overdueSum,
      registers: regOk / (regs.length || 1), docs: exDoc / (exAll || 1), received, charged, prev };
  });
}

/** Payment discipline per region (or per society inside a region). */
export function ranking() {
  return cached('rank', () => {
    const t = scopeType();
    const units = t === 'republic' ? REGIONS.map((r) => ({ id: r.id, name: regionName(r.id), socs: r.societies }))
      : societies().map((s) => ({ id: s.id, name: s.name, socs: [s.id] }));
    return units.map((u) => {
      let ch = 0, rc = 0; u.socs.forEach((sid) => { const a = AGG[sid]; ch += a.charged.reduce((x, y) => x + y, 0); rc += a.received.reduce((x, y) => x + y, 0); });
      const obs = OBLIGATIONS.filter((o) => (u.socs.includes(o.from) || o.from === u.id) && o.dueDate < TODAY && o.status !== 'voided');
      const ok = obs.filter((o) => o.status === 'done').length;
      return { ...u, collect: rc / (ch || 1), timely: ok / (obs.length || 1), rc };
    }).sort((a, b) => b.timely + b.collect - (a.timely + a.collect));
  });
}

export function log(kind, text, obj, basis = '—') {
  AUDIT.unshift({ at: new Date(), user: `${S.role.user} (${S.role.id})`, kind, text, obj, basis, ip: AUTH.server ? '' : '10.12.0.1' }); // the server records the real address
  saveLocal(AUDIT[0]);
}
export const overdueDaysNow = (o) => workdaysBetween(o.dueDate, TODAY);
