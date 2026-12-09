// The working data on the server (server/php/app.php, MySQL): one row per record, each checked by the server against
// the person's organisation, plus the holiday calendar. Loaded once when the page opens (only with a signed-in session).
// In local development (config.js server: false) STATE is null and the app shows the sample data only.
import { AUTH } from './config.js';

let hver = 0; // version of the holiday calendar
async function load() {
  try {
    const r = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json(); hver = d.version; return d;
  } catch (e) { return null; }
}
/** { dataset: 'demo'|'live', version, holidays: string|null, rows: { table: [{ id, ver, doc }] }, events: [...] } or null */
export const STATE = AUTH.server ? await load() : null;
/** Server version of every stored record, 'table:id' -> ver: each save says which version it was based on. */
export const rowVer = new Map();
if (STATE) for (const [tbl, rows] of Object.entries(STATE.rows || {})) for (const r of rows) rowVer.set(`${tbl}:${r.id}`, r.ver);

let queue = Promise.resolve(true);
let blocked = false; // after a conflict or a refusal nothing more is sent: the page reloads with the server's data
const tell = (detail) => document.dispatchEvent(new CustomEvent('fn-storage', { detail }));
const send = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify(body) });
/** Common handling of a save answer; returns the parsed body, or null after reporting the problem. */
async function answer(r) {
  if (r.status === 409) { blocked = true; tell('conflict'); return null; } // also 'dataset_changed': the page reloads with the current data
  if (r.status === 401) { tell('server'); document.dispatchEvent(new CustomEvent('fn-auth-lost')); return null; }
  if (r.status === 403 || r.status === 422) { blocked = true; tell('rejected'); return null; } // the server refused: show its truth
  if (!r.ok) { tell('server'); return null; }
  try { return await r.json(); } catch (e) { blocked = true; tell('conflict'); return null; }
}
const enqueue = (job) => (queue = queue.then(() => (blocked ? false : job())).catch(() => { tell('server'); return false; }));

/** Save the holiday calendar (administrator). */
export function saveServer(part, doc, note = '') {
  return enqueue(async () => {
    const d = await answer(await send('/api/state', { part, doc, base: hver, note: String(note).slice(0, 250) }));
    if (!d) return false;
    hver = d.version; return true;
  });
}
/** Save changed records ({ tbl, id, doc }) and the journal entries of the action, all in one request:
 *  the server keeps all of it or none (a receipt never without its split). */
export function saveRows(rows, events, note = '') {
  return enqueue(async () => {
    const part = rows.map((r) => ({ ...r, base: rowVer.get(`${r.tbl}:${r.id}`) ?? 0 }));
    const d = await answer(await send('/api/rows', { dataset: STATE.dataset, rows: part, events, note: String(note).slice(0, 250) }));
    if (!d) return false;
    for (const [k, v] of Object.entries(d.vers || {})) rowVer.set(k, v);
    return true;
  });
}
/** Resolves when everything sent so far is saved (true) or failed (false). */
export const flush = () => queue;
