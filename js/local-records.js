import { STATE, saveRows } from './server-state.js';
import { AUTH } from './config.js';
import { nextCardNumber, distribute, MEMBERS, BANK, AGG, OBLIGATIONS, AUDIT, nthWorkday, iso, refreshDeadline, YEAR, MONTHS, TODAY, memberRate, accrue, LIVE } from './data.js';

export const allocations = [];
// ref -> its allocations (incl. voided). Built on first use, kept in step by addAllocation; replaces full scans per receipt.
let refIndex = null;
export const allocationsFor = (ref) => {
  if (!refIndex) { refIndex = new Map(); for (const a of allocations) (refIndex.get(a.ref) || refIndex.set(a.ref, []).get(a.ref)).push(a); }
  return refIndex.get(ref) || [];
};
// During a bulk import new rows are collected and prepended once (unshift per row is O(n) each, O(n^2) per file).
let pending = null;
export function prepend(arr, items) { if (!items.length) return; const all = items.reverse().concat(arr); arr.length = 0; for (const x of all) arr.push(x); }
export const addFront = (arr, x) => { if (pending) (pending.get(arr) || pending.set(arr, []).get(arr)).push(x); else arr.unshift(x); };
export function bulk(fn) { pending = new Map(); try { return fn(); } finally { const p = pending; pending = null; for (const [arr, items] of p) prepend(arr, items); } }
export function addAllocation(a) { if (refIndex) (refIndex.get(a.ref) || refIndex.set(a.ref, []).get(a.ref)).push(a); addFront(allocations, a); }
export const addObligation = (o) => addFront(OBLIGATIONS, o);
export const closings = [];
// a closing belongs to one financial year: January 2027 never inherits the lock of January 2026
const closingYear = (c) => c.year ?? (c.month === 11 && c.at instanceof Date && c.at.getMonth() === 0 ? c.at.getFullYear() - 1 : 2026);
export const closingFor = (society, month) => closings.find(c => c.society === society && c.month === month && !c.reopened && closingYear(c) === YEAR);
export const isClosed = (society, month) => !!closingFor(society, month);
export const districtContacts = [];
const tables = { districtContacts, members: MEMBERS, bank: BANK, obligations: OBLIGATIONS, allocations, closings };
const rowKey = (name, row) => name === 'bank' && row.dupOf ? row.id + ':duplicate' : row.id;
const baseline = Object.fromEntries(Object.entries(tables).map(([name, rows]) =>
  [name, new Map(rows.map(row => [rowKey(name,row), JSON.stringify(row)]))]));
const key = 'federatsiya.presentation.v1';
/** Forget everything saved in this browser; the next load starts from the sample data. */
export function resetDemo() { try { localStorage.removeItem(key); localStorage.removeItem(key + '.broken'); localStorage.removeItem('fn.holidays'); } catch (e) { /* storage blocked */ } }
const events = [];
const revive = (_, value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ? new Date(value) : value;
/** What went wrong with the saved browser copy, if anything: 'corrupt' (unreadable, set aside) or 'full' (not saved). */
export let storageProblem = null;
const isRow = (row) => row && typeof row === 'object' && typeof row.id === 'string';
const isSeries = (a) => Array.isArray(a) && a.every(Number.isFinite);
/** Accept a saved copy only if every part has the expected shape; a bad copy must never stop the app from opening. */
function valid(state) {
  if (!state || typeof state !== 'object') return false;
  for (const name of Object.keys(tables)) if (state[name] !== undefined && !(Array.isArray(state[name]) && state[name].every(isRow))) return false;
  if (state.events !== undefined && !(Array.isArray(state.events) && state.events.every(e => e && e.at instanceof Date))) return false;
  if (state.agg !== undefined) {
    if (typeof state.agg !== 'object' || !state.agg) return false;
    for (const [id, a] of Object.entries(state.agg)) if (!AGG[id] || !isSeries(a?.charged) || !isSeries(a?.received)) return false;
  }
  return true;
}
function setAside(raw) {
  if (AUTH.server) { storageProblem = 'server'; noSave = true; return; } // never overwrite the server copy with sample data
  try { localStorage.setItem(key + '.broken', raw); localStorage.removeItem(key); } catch (e) { /* storage unavailable */ }
  storageProblem = 'corrupt';
}
/** The records the server sent, in the shape of a saved copy. A record that cannot be read is left out (and reported),
 *  never allowed to stop the app; the server itself refuses wrongly typed records. */
// the fields every page relies on: a record without them is left out rather than breaking a page for everyone
const SHAPE = {
  members: (d) => d.joined instanceof Date && typeof d.society === 'string' && typeof d.name === 'string' && typeof d.doc === 'string' && typeof d.group === 'string' && Number.isFinite(d.due) && Number.isFinite(d.paid),
  bank: (d) => d.date instanceof Date && Number.isFinite(d.amount) && typeof d.payer === 'string',
  obligations: (d) => d.dueDate instanceof Date && Number.isFinite(d.amount) && Number.isFinite(d.paid),
  allocations: (d) => Number.isFinite(d.amount) && Array.isArray(d.rows),
  closings: (d) => Number.isFinite(d.month),
};
function serverState() {
  const st = { agg: {}, aggYear: YEAR, events: [] };
  for (const name of Object.keys(tables)) st[name] = [];
  let bad = 0;
  for (const [tbl, rows] of Object.entries(STATE.rows || {})) for (const r of rows) {
    let doc; try { doc = JSON.parse(r.doc, revive); } catch (e) { bad++; continue; }
    if (tbl === 'agg') { if (doc && doc.year === YEAR && AGG[r.id] && isSeries(doc.charged) && isSeries(doc.received)) st.agg[r.id] = doc; else if (!doc || doc.year === YEAR) bad++; continue; }
    if (!tables[tbl] || !isRow(doc) || !(SHAPE[tbl] || (() => true))(doc)) { bad++; continue; }
    st[tbl].push(doc);
  }
  st.events = (STATE.events || []).map((e) => ({ at: new Date(String(e.at).replace(' ', 'T') + 'Z'), user: e.user, kind: e.kind, text: e.text, obj: e.obj, basis: e.basis, ip: '' }));
  if (bad) storageProblem = 'server'; // some records from the server could not be read: they are left out
  return st;
}
let raw = null, state = null, noSave = false;
if (AUTH.server) { if (STATE) state = serverState(); else noSave = true; } // no server data: show, never save
else try { raw = localStorage.getItem(key); } catch (e) { /* storage blocked */ }
if (raw) {
  try { state = JSON.parse(raw, revive); } catch (e) { state = null; }
  if (!valid(state)) { setAside(raw); state = null; }
}
if (state) {
  try {
    for (const [name, rows] of Object.entries(tables)) {
      const existing = new Map(rows.map(row => [rowKey(name,row), row]));
      const added = [];
      for (const row of state[name] || []) {
        if (existing.has(rowKey(name,row))) Object.assign(existing.get(rowKey(name,row)), row);
        else added.push(row);
      }
      const all = added.concat(rows); rows.length = 0; for (const row of all) rows.push(row); // no spread: thousands of rows
    }
    for (const m of MEMBERS) if (!m.cardNo) m.cardNo = nextCardNumber(m.region);
    // saved totals cover the months open when they were saved, of THEIR financial year; months opened since keep the
    // fresh values, and totals of another year are not carried over at all
    const fit = (saved, fresh) => fresh.map((v, i) => i < saved.length ? saved[i] : v);
    const savedLen = {};
    if ((state.aggYear ?? 2026) === YEAR) for (const [id, a] of Object.entries(state.agg || {})) { AGG[id] = { charged: fit(a.charged, AGG[id].charged), received: fit(a.received, AGG[id].received) }; savedLen[id] = a.charged.length; }
    if (LIVE) recompute();
    // members entered in the system keep accruing dues every month: charge the months opened since the last save
    else for (const m of MEMBERS) {
      if (m.startYear === undefined) continue;
      accrue(m);
      if (m.status !== 'active' || !AGG[m.society]) continue;
      for (let k = Math.max(m.startM, savedLen[m.society] ?? 0); k < MONTHS; k++) AGG[m.society].charged[k] += memberRate(m);
    }
    // deadlines of unpaid saved transfers follow the current calendar (a day off added by decree moves them)
    for (const o of OBLIGATIONS) if (o.allocationId && !['done', 'doneLate', 'voided'].includes(o.status)) o.dueDate = nthWorkday(o.month, o.kind === 'region' ? 3 : 5, o.dueDate.getFullYear() - (o.month === 11 ? 1 : 0)); // in the year the transfer belongs to
    for (const o of OBLIGATIONS) refreshDeadline(o); // saved rows carry the overdue days of the day they were saved
    events.push(...(state.events || []));
    AUDIT.unshift(...events);
  } catch (e) {
    // half-applied copy: set it aside and start again from the clean demo data
    setAside(raw);
    if (!AUTH.server) location.reload();
  }
}

/** Real work (no sample data): charges come from the members, receipts from the matched dues lines of the bank. */
function recompute() {
  for (const id of Object.keys(AGG)) AGG[id] = { charged: Array(MONTHS).fill(0), received: Array(MONTHS).fill(0) };
  for (const m of MEMBERS) {
    if (m.startYear !== undefined) accrue(m);
    if (m.status === 'active' && AGG[m.society]) for (let k = m.startM; k < MONTHS; k++) AGG[m.society].charged[k] += memberRate(m);
  }
  for (const b of BANK) if (b.status === 'matched' && (b.kind ?? 'memberDues') === 'memberDues' && b.society && AGG[b.society]
    && b.date instanceof Date && b.date.getFullYear() === YEAR && b.month >= 0 && b.month < MONTHS) AGG[b.society].received[b.month] += b.amount;
}
if (AUTH.server && STATE && LIVE && !state) recompute();
/** What the server holds of each record ('table:id' -> JSON): a save sends only the records that differ. */
const sent = new Map();
const aggDoc = (id) => JSON.stringify({ year: YEAR, charged: AGG[id].charged, received: AGG[id].received });
if (AUTH.server) {
  for (const [name, rows] of Object.entries(tables)) for (const row of rows) sent.set(`${name}:${rowKey(name, row)}`, JSON.stringify(row));
  for (const id of Object.keys(AGG)) sent.set(`agg:${id}`, aggDoc(id));
}

export function districtSplit(amount, societyIds, month) {
  const ids = new Set(societyIds);
  const recorded = allocations.filter(a => !a.voided && a.rule === 'R-5.9' && ids.has(a.society) && a.month === month);
  const pending = amount - recorded.reduce((sum, a) => sum + a.amount, 0);
  const rows = distribute(pending, 'R-5.9').rows;
  for (const row of rows) {
    for (const a of recorded) row.sum += a.rows.find(r => r.to === row.to).sum;
    if (amount) row.pct = Math.round(row.sum / amount * 10000) / 100;
  }
  return rows;
}

const AUTO_BASIS = { 'R-5.9': 'Avtomatik · Ustav 5.9 · Tartib 2.4', 'R-5.10': 'Avtomatik · Ustav 5.10 · Tartib 3.4' };
/** Purpose text that marks a bank line as membership dues (uz latin/cyrillic, ru). */
export const DUES_RE = /badal|a[ʼ'`’]?zolik|бадал|аъзолик|взнос/i;
/** Purpose text of a deduction passed up the chain (society → association → Federation). Such a line also mentions
 *  "badal" ("badallardan 20%"), but it is money already split once: splitting it again is forbidden (Ustav 5.9). */
export const DEDUCTION_RE = /ajratm|ажратм|отчисл|yuqori\s+tashkilot|юқори\s+ташкилот|вышестоящ/i;
export const isDuesPurpose = (p) => DUES_RE.test(p) && !DEDUCTION_RE.test(p);

/**
 * Split a confirmed membership-dues receipt as soon as it is matched and create the transfer obligations:
 * society receipt (R-5.9): 20% to the regional association, 10% to the Federation, due on the 5th working day;
 * receipt collected directly by the association (R-5.10, no society): 36% to the Federation, due on the 3rd working day.
 * Support groups keep the default 10%; a different share can be set later on the Distribution page.
 */
export function autoAllocate(r, user) {
  if (!r || r.status !== 'matched' || r.kind !== 'memberDues' || !r.region) return null;
  if (DEDUCTION_RE.test(r.purpose || '')) return null; // already-split money is never split again
  const prior = allocationsFor(r.id);
  if (prior.some(a => !a.voided)) return null;
  const direct = !r.society, rule = direct ? 'R-5.10' : 'R-5.9';
  if (!direct && isClosed(r.society, r.month)) return null;
  const rows = distribute(r.amount, rule).rows;
  if (!rows.length) return null;
  const n = prior.length;
  const id = n ? r.id + '~' + (n + 1) : r.id;
  const a = { id, auto: true, basis: AUTO_BASIS[rule], effective: iso(r.date), ref: r.id, society: r.society, region: r.region,
    month: r.month, amount: r.amount, rule, rows, at: new Date(), user };
  addAllocation(a);
  const dueDate = nthWorkday(r.month, direct ? 3 : 5, r.date instanceof Date ? r.date.getFullYear() : YEAR);
  for (const p of rows.filter(p => p.sum > 0 && (direct ? p.to === 'center' : p.to === 'region' || p.to === 'center'))) {
    addObligation(refreshDeadline({ allocationId: id, id: id + '-' + p.to, from: direct ? r.region : r.society, to: p.to === 'center' ? 'CENTER' : r.region,
      kind: direct ? 'region' : 'society', month: r.month, rule, amount: p.sum, pct: p.pct, base: r.amount, dueDate, paid: 0,
      orderDate: null, status: 'pending' }));
  }
  return a;
}

/** Void an allocation and its unpaid obligations (used when an automatic split is replaced by hand). */
export function voidAllocation(a, reason) {
  const obs = OBLIGATIONS.filter(o => o.allocationId === a.id);
  if (obs.some(o => o.paid > 0)) return false;
  a.voided = true; a.voidReason = reason;
  for (const o of obs) { o.originalAmount = o.amount; o.amount = 0; o.status = 'voided'; o.overdueDays = 0; }
  return true;
}

function changed() {
  const changes = {};
  for (const [name, rows] of Object.entries(tables)) changes[name] = rows.filter(row => baseline[name].get(rowKey(name,row)) !== JSON.stringify(row));
  return changes;
}
let queued = null;
const unsent = [];
/** Whether the signed-in role enters financial data (set by store.js). An approver's save never carries records that
 *  only changed by recalculation (members' months, sums): the server accepts those from data-entry roles only. */
let mayEnter = () => true;
export const setMayEnter = (f) => { mayEnter = f; };
const ENTRY_ONLY = new Set(['members', 'bank', 'allocations', 'districtContacts', 'agg']);
function flushQueued() {
  const notes = queued; queued = null;
  if (noSave) return;
  const out = [];
  const entry = mayEnter();
  for (const [name, rows] of Object.entries(tables)) for (const row of rows) {
    if (!entry && ENTRY_ONLY.has(name)) continue;
    const id = rowKey(name, row), doc = JSON.stringify(row);
    if (sent.get(`${name}:${id}`) !== doc) out.push({ tbl: name, id, doc });
  }
  if (!LIVE && entry) for (const id of Object.keys(AGG)) { const doc = aggDoc(id); if (sent.get(`agg:${id}`) !== doc) out.push({ tbl: 'agg', id, doc }); }
  const ev = unsent.splice(0).reverse().map((e) => ({ kind: e.kind, text: String(e.text ?? ''), obj: String(e.obj ?? ''), basis: String(e.basis ?? '') }));
  // what failed stays different from 'sent' and goes again with the next action
  saveRows(out, ev, notes.reverse().join(' · ').slice(0, 250)).then((ok) => { if (ok) for (const r of out) sent.set(`${r.tbl}:${r.id}`, r.doc); else unsent.unshift(...ev.reverse()); });
}
export function saveLocal(event) {
  events.unshift(event);
  if (AUTH.server) { // on the server: everyone sees it; a failed save is reported through 'fn-storage'
    // every log() of the same click is gathered and sent once, after the click's code has finished
    if (!queued) { queued = []; queueMicrotask(flushQueued); }
    queued.push(event && event.text || '');
    if (event) unsent.unshift(event);
    return true;
  }
  const changes = changed();
  try {
    localStorage.setItem(key, JSON.stringify({ ...changes, agg: AGG, aggYear: YEAR, events }));
    if (storageProblem === 'full') storageProblem = null;
    return true;
  } catch (e) {
    // quota exceeded or storage blocked: the change stays on screen but is NOT saved; say so instead of failing silently
    storageProblem = 'full';
    document.dispatchEvent(new CustomEvent('fn-storage', { detail: 'full' }));
    return false;
  }
}
