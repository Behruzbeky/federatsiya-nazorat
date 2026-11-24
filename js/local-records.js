import { MEMBERS, BANK, AGG, OBLIGATIONS, AUDIT } from './data.js';

export const allocations = [];
const tables = { members: MEMBERS, bank: BANK, obligations: OBLIGATIONS, allocations };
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
  Object.assign(AGG, state.agg);
  events.push(...state.events);
  AUDIT.unshift(...events);
}

export function saveLocal(event) {
  events.unshift(event);
  const changes = {};
  for (const [name, rows] of Object.entries(tables)) {
    changes[name] = rows.filter(row => baseline[name].get(rowKey(name,row)) !== JSON.stringify(row));
  }
  localStorage.setItem(key, JSON.stringify({ ...changes, agg: AGG, events }));
}
