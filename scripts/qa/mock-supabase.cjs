// A stand-in for the Supabase Auth (GoTrue) and PostgREST endpoints the app uses, for testing real sign-in without
// a server: password grant, TOTP enrolment/challenge/verify (real RFC 6238 codes), refresh, logout, password change,
// profiles readable only with aal2 (as row-level security does), and the two sign-in RPCs. Serves the app too, with
// js/config.js switched to server mode. Test hooks: GET /__test/state, POST /__test/reset.
//   node scripts/qa/mock-supabase.cjs [port]
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..'), PORT = +process.argv[2] || 8790, ANON = 'test-anon-key', SERVICE = 'test-service-key';
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (buf) => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]; return out; };
const unb32 = (s) => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };
const totp = (secret, t = Date.now()) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(t / 30000))); const h = crypto.createHmac('sha1', unb32(secret)).update(c).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let st;
function reset(opts = {}) {
  st = { expiresIn: opts.expiresIn || 900, users: {
    u1: { email: 'new@fn.uz', password: 'Temp-Password-1', factors: [], profile: { full_name: 'D. Rahimova', role: 'acc', scope_org: 'R10-S1', scope_group: null, active: true, must_change_password: true } },
    u2: { email: 'head@fn.uz', password: 'Head-Password-12', factors: [{ id: 'f-head', factor_type: 'totp', status: 'verified', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }], profile: { full_name: 'B. Toshmatov', role: 'head', scope_org: null, scope_group: null, active: true, must_change_password: false } },
    u3: { email: 'off@fn.uz', password: 'Off-Password-123', factors: [{ id: 'f-off', factor_type: 'totp', status: 'verified', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }], profile: { full_name: 'Left', role: 'acc', scope_org: 'R10-S1', active: false, must_change_password: false } },
    u4: { email: 'noscope@fn.uz', password: 'NoScope-Pass-12', factors: [{ id: 'f-ns', factor_type: 'totp', status: 'verified', secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP' }], profile: { full_name: 'No Scope', role: 'acc', scope_org: null, scope_group: null, active: true, must_change_password: false } },
  }, refresh: {}, challenges: {}, fails: {}, audit: [], calls: [] };
}
reset();
const token = (uid, aal) => { const r = crypto.randomBytes(12).toString('hex'); st.refresh[r] = { uid, aal };
  return { access_token: `${b64u({ alg: 'none' })}.${b64u({ sub: uid, aal, exp: Math.floor(Date.now() / 1000) + st.expiresIn })}.sig`, refresh_token: r, expires_in: st.expiresIn, token_type: 'bearer' }; };
const who = (req) => { try { const p = JSON.parse(Buffer.from((req.headers.authorization || '').split(' ')[1].split('.')[1], 'base64url')); return p.exp * 1000 > Date.now() ? p : null; } catch (e) { return null; } };
const pubUser = (uid) => { const u = st.users[uid]; return { id: uid, email: u.email, factors: u.factors.map(({ secret, ...f }) => f) }; };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.csv': 'text/csv' };

http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    const url = new URL(req.url, 'http://x'), p = url.pathname, j = body ? JSON.parse(body) : {};
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(obj === undefined ? '' : JSON.stringify(obj)); };
    if (p === '/__test/state') return send(200, { audit: st.audit, calls: st.calls, users: Object.fromEntries(Object.entries(st.users).map(([k, u]) => [k, { factors: u.factors, profile: u.profile, password: u.password }])) });
    if (p === '/__test/reset') { reset(j); return send(200, {}); }
    if (p === '/__test/totp') return send(200, { code: totp(url.searchParams.get('secret')) });
    if (p.startsWith('/auth/v1/') || p.startsWith('/rest/v1/')) {
      st.calls.push(req.method + ' ' + p + (url.searchParams.get('grant_type') ? '?' + url.searchParams.get('grant_type') : ''));
      if (req.headers.apikey !== ANON && req.headers.apikey !== SERVICE) return send(401, { message: 'no apikey' });
      // administrator calls with the service_role key (scripts/users.py)
      if (req.headers.authorization === 'Bearer ' + SERVICE) {
        let m; const pubA = (id) => { const u = st.users[id]; return { id, email: u.email, banned_until: u.banned || null, factors: u.factors.map(({ secret, ...f }) => f) }; };
        if (p === '/auth/v1/admin/users' && req.method === 'GET') return send(200, { users: Object.keys(st.users).map(pubA) });
        if (p === '/auth/v1/admin/users' && req.method === 'POST') {
          if (Object.values(st.users).some((u) => u.email === j.email)) return send(422, { error_code: 'email_exists' });
          const id = 'n' + crypto.randomBytes(4).toString('hex'); st.users[id] = { email: j.email, password: j.password, factors: [], profile: null }; return send(200, pubA(id));
        }
        if ((m = p.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/))) {
          const u = st.users[m[1]]; if (!u) return send(404, {});
          if (req.method === 'DELETE') { delete st.users[m[1]]; return send(200, {}); }
          if (j.password) { u.password = j.password; u.pwChanged = false; }
          if (j.ban_duration) u.banned = j.ban_duration !== 'none';
          return send(200, pubA(m[1]));
        }
        if ((m = p.match(/^\/auth\/v1\/admin\/users\/([^/]+)\/factors$/))) return send(200, st.users[m[1]].factors.map(({ secret, ...f }) => f));
        if ((m = p.match(/^\/auth\/v1\/admin\/users\/([^/]+)\/factors\/([^/]+)$/))) { const u = st.users[m[1]]; u.factors = u.factors.filter((f) => f.id !== m[2]); return send(200, {}); }
        if (p === '/rest/v1/profiles' && req.method === 'POST') {
          if (!/^(head|fin|region|chair|acc|group|auditor|admin)$/.test(j.role)) return send(400, { message: 'invalid input value for enum app_role' });
          const { user_id, ...prof } = j; st.users[user_id].profile = prof; return send(201);
        }
        if (p === '/rest/v1/profiles' && req.method === 'PATCH') { Object.assign(st.users[url.searchParams.get('user_id').slice(3)].profile, j); return send(204); }
        if (p === '/rest/v1/profiles') return send(200, Object.entries(st.users).filter(([, u]) => u.profile).map(([id, u]) => ({ user_id: id, ...u.profile })));
        if (p === '/rest/v1/rpc/admin_issue_temp') { const u = st.users[j.p_user]; u.profile.must_change_password = true; u.pwChanged = false; st.audit.push(['admin.temp_password', j.p_user]); return send(204); }
        return send(404, { message: 'not in mock (admin)' });
      }
      const me = who(req);
      if (p === '/auth/v1/token') {
        if (url.searchParams.get('grant_type') === 'password') {
          const ip = 'one'; st.fails[ip] = st.fails[ip] || 0;
          if (st.fails[ip] >= 5) return send(429, { error_code: 'over_request_rate_limit' });
          const uid = Object.keys(st.users).find((k) => st.users[k].email === j.email && st.users[k].password === j.password);
          if (!uid) { st.fails[ip]++; return send(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }); }
          if (st.users[uid].banned) return send(400, { error_code: 'user_banned' });
          return send(200, { ...token(uid, 'aal1'), user: pubUser(uid) });
        }
        const r = st.refresh[j.refresh_token]; if (!r || st.users[r.uid].banned) return send(400, { error_code: 'refresh_token_not_found' });
        delete st.refresh[j.refresh_token]; return send(200, { ...token(r.uid, r.aal), user: pubUser(r.uid) });
      }
      if (!me) return send(401, { error_code: 'bad_jwt' });
      const u = st.users[me.sub];
      if (p === '/auth/v1/user' && req.method === 'GET') return send(200, pubUser(me.sub));
      if (p === '/auth/v1/user' && req.method === 'PUT') {
        if (u.factors.some((f) => f.status === 'verified') && me.aal !== 'aal2') return send(401, { error_code: 'insufficient_aal' });
        if (!j.password || j.password.length < 12) return send(422, { error_code: 'weak_password' });
        if (j.password === u.password) return send(422, { error_code: 'same_password' });
        u.password = j.password; u.pwChanged = true; return send(200, pubUser(me.sub));
      }
      if (p === '/auth/v1/logout') { if (url.searchParams.get('scope') !== 'local') st.calls.push('GLOBAL LOGOUT'); for (const k of Object.keys(st.refresh)) if (st.refresh[k].uid === me.sub) delete st.refresh[k]; return send(204); }
      if (p === '/auth/v1/factors' && req.method === 'POST') {
        if (u.factors.some((f) => f.friendly_name === j.friendly_name)) return send(422, { error_code: 'mfa_factor_name_conflict' });
        const f = { id: 'f-' + crypto.randomBytes(4).toString('hex'), factor_type: 'totp', status: 'unverified', friendly_name: j.friendly_name, secret: b32(crypto.randomBytes(20)) };
        u.factors.push(f);
        return send(200, { id: f.id, type: 'totp', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', secret: f.secret, uri: 'otpauth://totp/x' } });
      }
      let m;
      if ((m = p.match(/^\/auth\/v1\/factors\/([^/]+)$/)) && req.method === 'DELETE') { u.factors = u.factors.filter((f) => f.id !== m[1]); return send(200, {}); }
      if ((m = p.match(/^\/auth\/v1\/factors\/([^/]+)\/challenge$/))) { const id = 'c-' + crypto.randomBytes(4).toString('hex'); st.challenges[id] = m[1]; return send(200, { id }); }
      if ((m = p.match(/^\/auth\/v1\/factors\/([^/]+)\/verify$/))) {
        const f = u.factors.find((x) => x.id === m[1]);
        if (!f || st.challenges[j.challenge_id] !== m[1]) return send(422, { error_code: 'mfa_challenge_expired' });
        delete st.challenges[j.challenge_id];
        const ok = [-30000, 0, 30000].some((d) => totp(f.secret, Date.now() + d) === j.code);
        if (!ok) return send(422, { error_code: 'mfa_verification_failed' });
        f.status = 'verified'; return send(200, { ...token(me.sub, 'aal2'), user: pubUser(me.sub) });
      }
      // PostgREST: everything needs aal2, like mfa_ok() in the row-level security policies
      if (p === '/rest/v1/profiles') return send(200, me.aal === 'aal2' && url.searchParams.get('user_id') === 'eq.' + me.sub ? [u.profile] : []);
      if (p === '/rest/v1/rpc/password_changed') { if (me.aal !== 'aal2') return send(400, { message: 'two-factor sign-in required' }); if (!u.pwChanged) return send(400, { message: 'password not changed' }); u.profile.must_change_password = false; st.audit.push(['auth.password', me.sub]); return send(204); }
      if (p === '/rest/v1/rpc/audit_session') { if (!['login', 'logout'].includes(j.p_kind) || me.aal !== 'aal2') return send(400, { message: 'not allowed' }); st.audit.push(['auth.' + j.p_kind, me.sub]); return send(204); }
      return send(404, { message: 'not in mock' });
    }
    // static app files; config.js switched to server mode
    if (p === '/js/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(`export const AUTH = { server: true, anonKey: '${ANON}' };`); }
    const file = path.join(ROOT, path.normalize(p === '/' ? '/index.html' : p));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); fs.createReadStream(file).pipe(res);
  });
}).listen(PORT, '127.0.0.1', () => console.log('mock supabase + app on http://127.0.0.1:' + PORT));
