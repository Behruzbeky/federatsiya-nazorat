// The working data on the server (server/php/app.php, MySQL): entries made in the system and holiday edits.
// Loaded once when the page opens (only with a signed-in session), saved after every change. Without a session,
// or in local development (config.js server: false), STATE is null and the app shows the sample data only.
import { AUTH } from './config.js';

let version = 0;
async function load() {
  try {
    const r = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json(); version = d.version; return d;
  } catch (e) { return null; }
}
/** { version, records: string|null, holidays: string|null } or null */
export const STATE = AUTH.server ? await load() : null;

let queue = Promise.resolve(true);
let blocked = false; // after a conflict nothing more is sent: the page reloads with the newer data
const tell = (detail) => document.dispatchEvent(new CustomEvent('fn-storage', { detail }));
/** Save one part; saves go out one after another, each on top of the version the previous one produced. */
export function saveServer(part, doc, note = '') {
  queue = queue.then(async () => {
    if (blocked) return false;
    let r;
    try {
      r = await fetch('/api/state', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-FN': '1' }, body: JSON.stringify({ part, doc, base: version, note: String(note).slice(0, 250) }) });
    } catch (e) { tell('server'); return false; }
    if (r.status === 409) { blocked = true; tell('conflict'); return false; }
    if (r.status === 401) { tell('server'); document.dispatchEvent(new CustomEvent('fn-auth-lost')); return false; }
    if (!r.ok) { tell('server'); return false; }
    try { version = (await r.json()).version; return true; } catch (e) { blocked = true; tell('conflict'); return false; } // unknown version: reload
  }).catch(() => { tell('server'); return false; }); // one failure never stops later saves
  return queue;
}
/** Resolves when everything sent so far is saved (true) or failed (false). */
export const flush = () => queue;
