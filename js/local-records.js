import { nextCardNumber, distribute, MEMBERS, BANK, AGG, OBLIGATIONS, AUDIT } from './data.js';

export const allocations = [];
export const closings = [];
export const isClosed = (society, month) => closings.some(c => c.society === society && c.month === month && !c.reopened);
export const districtContacts = [];
const tables = { districtContacts, members: MEMBERS, bank: BANK, obligations: OBLIGATIONS, allocations, closings };
const rowKey = (name, row) => name === 'bank' && row.dupOf ? row.id + ':duplicate' : row.id;
const baseline = Object.fromEntries(Object.entries(tables).map(([name, rows]) =>
  [name, new Map(rows.map(row => [rowKey(name,row), JSON.stringify(row)]))]));
const key = 'federatsiya.presentation.v1';
const events = [];
const revive = (_, value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ? new Date(value) : value;
const state = JSON.parse(localStorage.getItem(key) || 'null', revive);
if (state) {
  for (const [name, rows] of Object.entries(tables)) {
    const existing = new Map(rows.map(row => [rowKey(name,row), row]));
    const added = [];
    for (const row of state[name] || []) {
      if (existing.has(rowKey(name,row))) Object.assign(existing.get(rowKey(name,row)), row);
      else added.push(row);
    }
    rows.unshift(...added);
  }
  for (const m of MEMBERS) if (!m.cardNo) m.cardNo = nextCardNumber(m.region);
  Object.assign(AGG, state.agg);
  events.push(...state.events);
  AUDIT.unshift(...events);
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

export function saveLocal(event) {
  events.unshift(event);
  const changes = {};
  for (const [name, rows] of Object.entries(tables)) {
    changes[name] = rows.filter(row => baseline[name].get(rowKey(name,row)) !== JSON.stringify(row));
  }
  localStorage.setItem(key, JSON.stringify({ ...changes, agg: AGG, events }));
}
