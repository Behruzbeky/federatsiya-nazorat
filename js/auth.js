// Real sign-in against Supabase Auth (GoTrue) and PostgREST, used only when config.js has server: true.
// Flow: e-mail + password -> TOTP second factor (enrol on first login) -> forced change of the temporary password
// -> profile (role, scope) from the database. Data access on the server requires the aal2 session this produces.
// The refresh token lives in sessionStorage (this tab only); the access token only in memory.
import { AUTH } from './config.js';

const base = location.origin; // Caddy serves the API on the app's own origin
const KEY = 'fn.auth';
const TAB = 'fn.tab'; // which tab owns the saved session

/* A duplicated browser tab copies sessionStorage, refresh token included. Two tabs using one rotating refresh token
   make the Auth server revoke the whole session in both. So each tab has an id: on load a tab asks the others
   whether the id is taken; if a live tab answers, this one is the copy and starts with the sign-in screen. */
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('fn-auth') : null;
const store = { get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }, del: (k) => { try { sessionStorage.removeItem(k); } catch (e) { /* ignore */ } } };
let tabId = store.get(KEY) ? store.get(TAB) : null; // no saved session: the id is not needed, a new one comes with the next sign-in
let checked = false; // until the duplicate check is done this tab does not answer for its id
if (channel) channel.onmessage = (e) => { if (checked && tabId && e.data && e.data.ask === tabId) channel.postMessage({ here: tabId }); };
export function isDuplicateTab() {
  if (!channel || !tabId) { checked = true; return Promise.resolve(false); }
  return new Promise((done) => {
    const ask = tabId;
    const on = (e) => { if (e.data && e.data.here === ask) finish(true); };
    const finish = (dup) => { channel.removeEventListener('message', on); clearTimeout(t); if (dup) { tabId = null; store.del(TAB); store.del(KEY); } checked = true; done(dup); };
    channel.addEventListener('message', on);
    const t = setTimeout(() => finish(false), 250);
    channel.postMessage({ ask });
  });
}
let session = null; // { access, refresh, expires, user }
let timer = null;

export class AuthError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

async function call(path, { method = 'GET', body, token } = {}) {
  let res;
  try {
    res = await fetch(base + path, { method, headers: { apikey: AUTH.anonKey, 'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined, credentials: 'omit', cache: 'no-store' });
  } catch (e) { throw new AuthError('network', 0); }
  const text = await res.text(); let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (!res.ok) {
    const code = res.status === 429 ? 'rate' : (data && (data.error_code || data.code || data.error)) || 'server';
    throw new AuthError(String(code), res.status);
  }
  return data;
}

function keep(data) {
  session = { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + (data.expires_in || 900) * 1000, user: data.user || session?.user };
  if (!tabId) { tabId = crypto.randomUUID(); store.set(TAB, tabId); }
  checked = true; // a tab holding a session owns its id
  store.set(KEY, session.refresh); // storage blocked: the session ends with the page
  clearTimeout(timer); // renew a minute before the 15-minute token runs out
  timer = setTimeout(() => refresh().catch(() => document.dispatchEvent(new CustomEvent('fn-auth-lost'))), Math.max(10e3, session.expires - Date.now() - 60e3));
}
const claims = () => { try { return JSON.parse(atob(session.access.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return {}; } };
export const aal = () => (session ? claims().aal : null);

export async function signIn(email, password) {
  keep(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
  return mfaState();
}
/** What the second factor needs: 'challenge' (has an app), 'enroll' (first login) or 'done'. */
export async function mfaState() {
  if (aal() === 'aal2') return { step: 'done' };
  const user = await call('/auth/v1/user', { token: session.access });
  session.user = user;
  const factor = (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
  return factor ? { step: 'challenge', factorId: factor.id } : { step: 'enroll' };
}
/** First login: register an authenticator app. Returns the QR code (SVG data URL) and the secret for manual entry. */
export async function enroll() {
  // an unfinished enrolment from an earlier attempt would block a new one with the same name
  for (const f of (session.user?.factors || []).filter((x) => x.status === 'unverified')) await call(`/auth/v1/factors/${f.id}`, { method: 'DELETE', token: session.access }).catch(() => {});
  const f = await call('/auth/v1/factors', { method: 'POST', token: session.access, body: { factor_type: 'totp', friendly_name: 'Federatsiya Nazorat ' + new Date().toISOString().slice(0, 10) } });
  // newer Auth servers send a data: URL, older ones the bare SVG text
  const qr = String(f.totp.qr_code || '');
  return { factorId: f.id, qr: qr.startsWith('data:image/svg+xml') ? qr : 'data:image/svg+xml;utf-8,' + encodeURIComponent(qr), secret: f.totp.secret };
}
export async function verify(factorId, code) {
  const ch = await call(`/auth/v1/factors/${factorId}/challenge`, { method: 'POST', token: session.access });
  keep(await call(`/auth/v1/factors/${factorId}/verify`, { method: 'POST', token: session.access, body: { challenge_id: ch.id, code } }));
  if (aal() !== 'aal2') throw new AuthError('mfa', 0);
}
export async function changePassword(password) {
  await call('/auth/v1/user', { method: 'PUT', token: session.access, body: { password } });
  await rpc('password_changed');
}
export async function refresh() {
  const token = session?.refresh || (() => { try { return sessionStorage.getItem(KEY); } catch (e) { return null; } })();
  if (!token) throw new AuthError('no_session', 0);
  keep(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: token } }));
}
export const hasSavedSession = () => { try { return !!sessionStorage.getItem(KEY); } catch (e) { return false; } };
/** Forget the session in this tab at once (a reload cannot bring it back), then tell the server. */
export function signOut({ logAudit = false } = {}) {
  clearTimeout(timer);
  const s = session; session = null;
  try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  if (!s) return Promise.resolve();
  const send = (path, body) => call(path, { method: 'POST', token: s.access, body }).catch(() => {});
  return (logAudit ? send('/rest/v1/rpc/audit_session', { p_kind: 'logout' }) : Promise.resolve()).then(() => send('/auth/v1/logout?scope=local')); // this device only: other devices stay signed in
}
export const rpc = (fn, args = {}) => call(`/rest/v1/rpc/${fn}`, { method: 'POST', token: session.access, body: args });
/** The signed-in person's profile: full name, role and scope. null when there is none or it is switched off. */
export async function profile() {
  const id = claims().sub;
  const rows = await call(`/rest/v1/profiles?select=full_name,role,scope_org,scope_group,active,must_change_password&user_id=eq.${encodeURIComponent(id)}`, { token: session.access });
  const p = rows && rows[0];
  return p && p.active !== false ? p : null;
}
/** Sign-in and sign-out go to the server's audit log (written by the database, never by the browser). */
export const audit = (kind) => (session ? rpc('audit_session', { p_kind: kind }).catch(() => {}) : Promise.resolve());
