// Sign-in against the PHP API on this same site (/api/...): server/php/app.php with its MySQL database.
// The session is an HttpOnly cookie the page cannot read; nothing about it is kept in browser storage.
import qrcode from './vendor/qrcode.js';
export class AuthError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

let full = false; // past the second factor in this page

async function call(path, body) {
  let res;
  try {
    res = await fetch('/api' + path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-FN': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { throw new AuthError('network', 0); }
  let data = null; try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) { if (res.status === 401) full = false; throw new AuthError(res.status === 429 ? 'rate' : (data && data.error) || 'server', res.status); }
  return data;
}

export const aal = () => (full ? 'aal2' : 'aal1');
/** { step: 'done' } on a remembered device, else { step: 'code', mailed, app, to }: the code went to the e-mail (or comes from the phone app). */
export async function signIn(email, password) { full = false; const r = await call('/login', { email, password }); if (r.step === 'done') full = true; return r; }
export const resend = () => call('/mfa/resend', {});
/** A code by e-mail to confirm a dangerous action (full session). */
export const sendCode = () => call('/mfa/send', {});
export async function enroll() {
  const { secret, uri } = await call('/mfa/enroll', {});
  const q = qrcode(0, 'M'); q.addData(uri); q.make();
  return { factorId: 'totp', secret, qr: 'data:image/svg+xml;utf-8,' + encodeURIComponent(q.createSvgTag({ cellSize: 4, margin: 2, scalable: true })) };
}
export async function verify(code) { await call('/mfa/verify', { code }); full = true; }
export async function changePassword(password) { await call('/password', { password }); }
/** Reopening the page: the cookie may still hold a full session. */
export async function refresh() { await call('/me'); full = true; }
export async function profile() { const p = await call('/me'); return p && p.active ? p : null; }
/** Anyone may ask for an account; the answer is the same whether or not the e-mail is known. */
export const requestAccess = (form) => call('/access/request', form);
export const audit = () => Promise.resolve(); // the server logs sign-in, sign-out and password changes itself
/** Ends the session on the server. Rejects if the server could not be reached: the cookie may still be valid. */
export async function signOut() {
  full = false;
  for (let i = 0; i < 3; i++) {
    try { await call('/logout', {}); return; } catch (e) { if (e.status === 401) return; } // 401: there was no session
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new AuthError('network', 0); // the server did not confirm: the cookie may still be valid
}

/* administration (admin role) */
export const admin = {
  users: () => call('/admin/users'),
  audit: () => call('/admin/audit'),
  logins: () => call('/admin/logins'),
  verify: () => call('/admin/audit/verify'),
  goLive: (code) => call('/admin/dataset', { mode: 'live', confirm: 'LIVE', code }),
  create: (form) => call('/admin/users', form),
  reset: (id, mfa, code, mail) => call(`/admin/users/${id}/reset`, mfa ? { mfa: true, code, mail: !!mail } : { mfa: false, mail: !!mail }),
  requests: () => call('/admin/requests'),
  orgs: (doc) => call('/admin/orgs', { doc }),
  approve: (id, form) => call(`/admin/requests/${id}/approve`, form),
  reject: (id, reason) => call(`/admin/requests/${id}/reject`, { reason }),
  active: (id, on) => call(`/admin/users/${id}/active`, { active: !!on }),
};
