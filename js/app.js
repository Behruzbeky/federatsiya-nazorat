// Boot, login (role + 2FA), shell, hash router, global search and event delegation.
import { t, setLang, getLang } from './i18n.js';
import { icon, esc, segmented, syncSegments, closeDrawer, themeBtn, toast } from './ui.js';
import { storageProblem, resetDemo } from './local-records.js';
import { S, ROLES, metrics, bank, members, societies, resetCache, log, orgName, regionName, can } from './store.js';
import { AUTH } from './config.js';
import { STATE } from './server-state.js';

const $ = (s) => document.querySelector(s);
const ALL_NAV = ['dashboard', 'members', 'fees', 'bank', 'distribution', 'transfers', 'groups', 'contacts', 'reconciliation', 'reports', 'alerts', 'audit', 'settings'];
const navFor = () => ALL_NAV.filter((n) => n !== 'audit' || can('audit'));
const modules = {};
const load = (name) => modules[name] || (modules[name] = import(`./modules/${name}.js`).catch((e) => { delete modules[name]; toast(t('err_network'), 'bad'); throw e; }));

function applyStatic() {
  document.documentElement.lang = getLang();
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $('#langLogin').innerHTML = langSeg();
  $('#themeLogin').innerHTML = themeBtn();
  $('#loginFlow').innerHTML = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((k, i) => `<li style="animation-delay:${0.15 + i * 0.06}s"><b>${i + 1}</b>${esc(t(k))}</li>`).join('');
  renderRoles();
  if (AUTH.server && !S.role && $('#loginForm').dataset.server) renderFlow(); // language switch redraws the current step
  requestAnimationFrame(() => syncSegments());
}
const langSeg = () => segmented('lang', [['uz', 'Oʻz'], ['ru', 'Ру'], ['en', 'En']], getLang());

/* ---------------- Login ---------------- */
let pickedRole = ROLES.find((r) => r.id === 'head');
function renderRoles() {
  if (!$('#roleList')) return; // server mode: the form holds the sign-in steps instead
  $('#roleList').innerHTML = ROLES.map((r) => `<button type="button" class="role ${r.id === pickedRole.id ? 'on' : ''}" data-role="${r.id}">${esc(t(r.key))}<small>${esc(scopeLabel(r))}</small></button>`).join('');
}
function scopeLabel(r) {
  const [type, id] = r.scope;
  if (type === 'republic') return t('republic');
  if (type === 'region') return regionName(id);
  return orgName(id);
}
function wireLogin() {
  if (AUTH.server) { serverLogin(); return; }
  $('#loginForm').addEventListener('submit', (event) => {
    event.preventDefault();
    enter(pickedRole);
  });
}

/* ---------------- Real sign-in (server mode) ----------------
   e-mail + password -> authenticator code (QR enrolment the first time) -> new password if the admin's
   temporary one is still in use -> role and scope from the profile in the database. */
let auth = null; // the auth module, loaded only in server mode
const errText = (e) => t({ invalid_credentials: 'err_invalid', invalid_grant: 'err_invalid', rate: 'err_rate', network: 'err_network',
  mfa_verification_failed: 'err_mfa', mfa: 'err_mfa', weak_password: 'pwRules', same_password: 'err_samePw', no_profile: 'err_noprofile', user_banned: 'err_noprofile', no_session: 'sessionLost', temp_expired: 'err_tempExpired', wait: 'code_wait',
  bad_email: 'acc_errEmail', bad_name: 'acc_errName', bad_phone: 'rq_errPhone', bad_org: 'rq_errOrg' }[e && e.code] || 'err_server');
function roleFromProfile(p) {
  const tpl = ROLES.find((r) => r.id === p.role && r.id !== 'overview');
  if (!tpl) return null;
  const scope = p.scope_group ? ['group', p.scope_group] : !p.scope_org || p.scope_org === 'CENTER' ? ['republic'] : /^R\d+$/.test(p.scope_org) ? ['region', p.scope_org] : ['society', p.scope_org];
  // only the central roles may be republic-wide; a regional or society role without its organisation gets nothing
  if (scope[0] === 'republic' && tpl.scope[0] !== 'republic') return null;
  return { ...tpl, scope, user: p.full_name, uid: p.id };
}
function loginStep(html) {
  const f = $('#loginForm'); f.setAttribute('autocomplete', 'on');
  f.innerHTML = `<div class="step">${html}<p class="login-err" id="lgErr" role="alert" hidden></p></div>`;
  f.querySelector('input')?.focus();
}
function showErr(e) { const el = $('#lgErr'); if (el) { el.textContent = typeof e === 'string' ? e : errText(e); el.hidden = false; } }
function busy(on) { $('#loginForm').querySelectorAll('button, input').forEach((x) => { x.disabled = on; }); }
const stepCreds = () => loginStep(`<label class="field"><span>${esc(t('email'))}</span><input name="email" type="email" autocomplete="username" required maxlength="200" spellcheck="false"></label>
  <label class="field"><span>${esc(t('password'))}</span><input name="password" type="password" autocomplete="current-password" required maxlength="200"></label>
  <button class="btn primary block" type="submit">${esc(t('signIn'))}</button>
  <button class="btn ghost block sm" type="button" data-auth="request">${esc(t('rq_link'))}</button>`);
// asking for an account: an administrator approves it and the temporary password goes to this e-mail
const stepRequest = () => loginStep(`<h3 class="lg-h">${esc(t('rq_link'))}</h3><p class="muted small">${esc(t('rq_hint'))}</p>
  <label class="field"><span>${esc(t('acc_person'))}</span><input name="full_name" autocomplete="name" required maxlength="120"></label>
  <label class="field"><span>${esc(t('email'))}</span><input name="email" type="email" autocomplete="email" required maxlength="190" spellcheck="false"></label>
  <label class="field"><span>${esc(t('rq_phone'))}</span><input name="phone" type="tel" autocomplete="tel" required maxlength="25" placeholder="+998"></label>
  <label class="field"><span>${esc(t('rq_org'))}</span><input name="org" required maxlength="200"></label>
  <label class="field"><span>${esc(t('rq_role'))}</span><select name="role">${ROLES.filter((r) => !['overview', 'admin'].includes(r.id)).map((r) => `<option value="${r.id}">${esc(t(r.key))}</option>`).join('')}</select></label>
  <label class="field"><span>${esc(t('rq_note'))}</span><textarea name="note" maxlength="500" rows="2"></textarea></label>
  <input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px">
  <button class="btn primary block" type="submit">${esc(t('rq_send'))}</button>
  <button class="btn ghost block sm" type="button" data-auth="cancel">${esc(t('back'))}</button>`);
// second step: the code sent to the e-mail (or, for whoever connected it, the code of the phone app)
function stepCode(st) {
  loginStep(`<h3 class="lg-h">${esc(t('otpTitle'))}</h3>
    <p class="muted small">${esc(st.mailed ? t('code_sent', { to: st.to }) : t('code_notSent'))}${st.app ? ' ' + esc(t('code_orApp')) : ''}</p>
    <label class="field"><span>${esc(t('mfaCode'))}</span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <label style="display:flex;gap:8px;align-items:center;margin:2px 0 10px"><input type="checkbox" name="remember" checked> <span class="small">${esc(t('code_remember'))}</span></label>
    <button class="btn primary block" type="submit">${esc(t('next'))}</button>
    <button class="btn ghost block sm" type="button" data-auth="resend">${esc(t('code_resend'))}</button>
    <button class="btn ghost block sm" type="button" data-auth="cancel">${esc(t('back'))}</button>`);
}
function stepMfa(state, extra = {}) {
  const enrol = state.step === 'enroll';
  loginStep(`<h3 class="lg-h">${esc(t(enrol ? 'mfaEnrollTitle' : 'otpTitle'))}</h3>
    <p class="muted small">${esc(t(enrol ? 'mfaEnrollHint' : 'mfaChallengeHint'))}</p>
    ${enrol ? `<img class="mfa-qr" src="${esc(extra.qr)}" alt="QR" width="180" height="180"><p class="muted small">${esc(t('mfaSecret'))}: <code class="mono">${esc(extra.secret)}</code></p>` : ''}
    <label class="field"><span>${esc(t('mfaCode'))}</span><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
    <button class="btn primary block" type="submit">${esc(t('next'))}</button>
    <button class="btn ghost block sm" type="button" data-auth="cancel">${esc(t('back'))}</button>`);
}
const stepNewPw = () => loginStep(`<h3 class="lg-h">${esc(t('newPwTitle'))}</h3><p class="muted small">${esc(t('pwRules'))}</p>
  <label class="field"><span>${esc(t('newPassword'))}</span><input name="pw1" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></label>
  <label class="field"><span>${esc(t('repeatPassword'))}</span><input name="pw2" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></label>
  <button class="btn primary block" type="submit">${esc(t('save'))}</button>`);

async function finishLogin(restored) {
  idleAt = Date.now();
  const p = await auth.profile();
  const role = p && roleFromProfile(p);
  if (!role) { await Promise.resolve(auth.signOut()).catch(() => {}); throw Object.assign(new Error(), { code: 'no_profile' }); }
  if (p.must_change_password) { flow = { step: 'pw', role }; stepNewPw(); return; }
  if (!restored) auth.audit('login');
  enter(role, restored);
}
let flow = { step: 'creds' };
const renderFlow = () => (flow.step === 'pw' ? stepNewPw() : flow.step === 'creds' ? stepCreds() : flow.step === 'request' ? stepRequest() : flow.step === 'code' ? stepCode(flow) : stepMfa(flow, flow));
function serverLogin() {
  const f = $('#loginForm'); f.dataset.server = '1';
  stepCreds();
  f.addEventListener('click', (e) => {
    if (e.target.closest('[data-auth=request]')) { flow = { step: 'request' }; stepRequest(); return; }
    const rs = e.target.closest('[data-auth=resend]');
    if (rs && !rs.disabled) { rs.disabled = true; auth.resend().then((r) => toast(t(r.mailed ? 'code_sent' : 'code_notSent', { to: r.to }))).catch((err) => showErr(err)).finally(() => setTimeout(() => { rs.disabled = false; }, 60e3)); return; }
    if (e.target.closest('[data-auth=cancel]')) { if (flow.step !== 'request') Promise.resolve(auth?.signOut()).catch(() => {}); flow = { step: 'creds' }; stepCreds(); }
  });
  f.addEventListener('submit', async (event) => {
    event.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    if ($('#lgErr')) $('#lgErr').hidden = true; // an old message must not stand in for the new answer
    busy(true);
    try {
      auth ||= await import('./auth.js');
      if (flow.step === 'request') {
        await auth.requestAccess({ full_name: v.full_name.trim(), email: v.email.trim(), phone: v.phone.trim(), org: v.org.trim(), role: v.role, note: v.note.trim(), website: v.website });
        flow = { step: 'creds' }; stepCreds(); toast(t('rq_sent'));
      } else if (flow.step === 'creds') {
        const st = await auth.signIn(v.email.trim(), v.password);
        if (st.step === 'done') return await finishLogin(false);
        flow = st; stepCode(flow);
      } else if (flow.step === 'code') {
        await auth.verify(v.code.trim(), !!v.remember);
        await finishLogin(false);
      } else if (flow.step === 'pw') {
        if (v.pw1 !== v.pw2) { busy(false); return showErr(t('pwMismatch')); }
        await auth.changePassword(v.pw1);
        auth.audit('login'); // the password change itself is logged by password_changed()
        enter(flow.role);
      }
    } catch (e) {
      busy(false);
      if (e.code === 'no_profile' || (flow.step === 'creds' && e.status === 403)) { flow = { step: 'creds' }; stepCreds(); }
      showErr(e);
      return;
    }
    busy(false);
  });
}
async function restoreServerSession() {
  try {
    auth = await import('./auth.js');
    await auth.refresh(); if (auth.aal() !== 'aal2') throw new Error(); await finishLogin(true); }
  catch (e) { if (e?.status !== 401) await Promise.resolve(auth?.signOut()).catch(() => {}); $('#login').hidden = false; if (e && e.code === 'no_profile') showErr(e); }
  if (!S.role) $('#login').hidden = false;
}
// sign out after 30 minutes without keyboard, mouse or touch activity
let idleAt = Date.now();
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => addEventListener(ev, () => { idleAt = Date.now(); }, { passive: true }));
// (also part-way through signing in: an MFA-verified session waiting on the new-password step must not stay open)
setInterval(() => {
  if (!AUTH.server || Date.now() - idleAt <= 30 * 60e3 || (!S.role && flow.step === 'creds')) return;
  try { sessionStorage.setItem('fn.idle', '1'); } catch (e) { /* ignore */ }
  logout(); stepCreds(); toast(t('idleOut'), 'warn');
}, 30e3);
document.addEventListener('fn-auth-lost', () => { if (S.role || flow.step !== 'creds') { logout(); stepCreds(); toast(t('sessionLost'), 'bad'); } });

function enter(role, restored = false) {
  // the shared data is loaded with the page; right after signing in it was not available yet, so load the page again
  if (AUTH.server && !STATE) {
    let tried = true; try { tried = sessionStorage.getItem('fn.reloaded') === '1'; sessionStorage.setItem('fn.reloaded', '1'); } catch (e) { tried = true; /* no guard possible: no reload */ }
    if (!tried) { location.reload(); return; }
    try { sessionStorage.removeItem('fn.reloaded'); } catch (e) { /* ignore */ }
    $('#login').hidden = false; showErr(t('dataNotLoaded')); return;
  }
  try { sessionStorage.removeItem('fn.reloaded'); } catch (e) { /* ignore */ }
  S.role = role; resetCache(); idleAt = Date.now();
  // demo: the picked role is remembered for this tab; server: the refresh token restores the session instead
  if (!AUTH.server) try { sessionStorage.setItem('fn.role', role.id); } catch (e) { /* ignore */ }
  if (!restored && !AUTH.server) log('login', 'Tizimga kirish', role.id); // server: the database logs sign-ins // reopening the tab keeps the session: not a new sign-in
  $('#login').hidden = true; $('#app').hidden = false; document.body.classList.add('in-app');
  if (!location.hash) location.hash = '#/dashboard';
  route();
}
function logout() {
  if (AUTH.server && auth) {
    // the page is loaded again after the server ends the session, so no data stays in memory; until then nothing is shown
    const signedIn = !!S.role; S.role = null; S.filters = {}; S.pages = {}; flow = { step: 'creds' };
    $('#app').hidden = true; closeDrawer(); document.body.classList.remove('in-app');
    if (signedIn) { history.replaceState(null, '', location.pathname); Promise.resolve(auth.signOut()).then(() => location.reload(), () => { $('#login').hidden = false; applyStatic(); toast(t('logoutFailed'), 'bad'); }); return; }
    Promise.resolve(auth.signOut()).catch(() => {});
  }
  S.role = null; S.filters = {}; S.pages = {}; try { sessionStorage.removeItem('fn.role'); } catch (e) { /* ignore */ }
  $('#app').hidden = true; $('#login').hidden = false; document.body.classList.remove('in-app');
  closeDrawer(); applyStatic(); history.replaceState(null, '', location.pathname);
}

/* ---------------- Shell ---------------- */
function renderShell() {
  const m = metrics();
  const alertsN = m.overdue.length + bank().filter((b) => b.status === 'unclear').length;
  $('#rail').innerHTML = `<img class="logo" src="assets/logo-256.webp" alt="" width="44" height="44">${navFor().map((n, i) =>
    `${n === 'reports' ? '<span class="div"></span>' : ''}<a href="#/${n}" class="${S.page === n ? 'on' : ''}" aria-current="${S.page === n ? 'page' : 'false'}" data-label="${esc(t(n))}" aria-label="${esc(t(n))}">${icon(n, 19)}<span class="nav-name">${esc(t(n))}</span>${n === 'alerts' && alertsN ? `<span class="badge">${alertsN > 99 ? '99+' : alertsN}</span>` : ''}</a>`).join('')}
    <span class="sep"></span><a href="#" data-action="logout" data-label="${esc(t('logout'))}" aria-label="${esc(t('logout'))}">${icon('logout', 19)}<span class="nav-name">${esc(t('logout'))}</span></a>`;
  const initials = S.role.user.split(/[ .]+/).filter(Boolean).map((p) => p[0]).join('').slice(0, 2);
  $('#top').innerHTML = `<div class="crumbs"><b>${esc(t(S.page))}</b><span>${esc(scopeLabel(S.role))}</span></div>
    <label class="searchbox">${icon('search', 16)}<input id="q" placeholder="${esc(t('search'))}" autocomplete="off"><kbd>Ctrl K</kbd><div class="results" id="qr" hidden></div></label>
    <div id="langTop">${langSeg()}</div>${themeBtn()}
    <a class="icon-btn" href="#/alerts" aria-label="${esc(t('alerts'))}">${icon('alerts', 17)}${alertsN ? `<span class="badge">${alertsN > 99 ? '99+' : alertsN}</span>` : ''}</a>
    <div class="user"><div class="meta"><b>${esc(S.role.user)}</b><span>${esc(t(S.role.key))}</span></div><div class="av">${esc(initials)}</div></div>`;
}

let routeSeq = 0;
async function route() {
  if (!S.role) return;
  closeDrawer();
  const name = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
  S.page = navFor().includes(name) ? name : 'dashboard';
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  // a link with filters (#/page?key=value) opens the page filtered exactly like clicking a number does
  const selected = Object.fromEntries([...params].filter(([key]) => /^[a-zA-Z]{1,20}$/.test(key)).map(([key, v]) => [key, v.slice(0, 200)]));
  if (Object.keys(selected).length) { S.filters[S.page] = selected; S.pages[S.page]=0; }
  renderShell();
  const view = $('#view');
  const seq = ++routeSeq;
  const mod = await load(S.page);
  if (seq !== routeSeq) return; // a newer navigation already won
  view.innerHTML = `<div class="page">${mod.render()}</div>`;
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  view.querySelectorAll('.card').forEach((c, i) => c.style.setProperty('--i', Math.min(i, 14)));
  if (mod.mount) mod.mount(view.firstElementChild, rerender);
  syncSegments();
  window.scrollTo({ top: 0 });
  // entrance is over after ~1 s; drop it so a throttled or stalled animation can never leave cards faded
  const page = view.firstElementChild; setTimeout(() => page.classList.add('in'), 1100);
}
async function rerender() {
  const seq = routeSeq;
  const mod = await load(S.page);
  if (!S.role || seq !== routeSeq) return;
  const view = $('#view');
  view.innerHTML = `<div class="page settled">${mod.render()}</div>`; // no entrance replay on filter/page changes
  if (mod.mount) mod.mount(view.firstElementChild, rerender);
  syncSegments();
}

/* ---------------- Global search ---------------- */
function search(q) {
  q = q.trim().toLowerCase(); const box = $('#qr');
  if (q.length < 2) { box.hidden = true; return; }
  const res = [];
  // results are limited to the signed-in role's scope
  for (const m of members()) { if (res.length >= 6) break; if (m.name.toLowerCase().includes(q) || m.cardNo.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)) res.push({ l: m.name, s: m.cardNo, go: `#/members?id=${m.id}` }); }
  for (const s of societies()) { if (res.length >= 10) break; if (s.name.toLowerCase().includes(q)) res.push({ l: s.name, s: regionName(s.region), go: `#/contacts?soc=${encodeURIComponent(s.id)}` }); }
  for (const b of bank()) { if (res.length >= 13) break; if (b.id.toLowerCase().includes(q)) res.push({ l: b.id, s: b.payer, go: `#/bank?q=${encodeURIComponent(b.id)}` }); }
  box.innerHTML = res.length ? res.map((r, i) => `<a data-go="${esc(r.go)}" class="${i ? '' : 'hl'}">${esc(r.l)}<small>${esc(r.s)}</small></a>`).join('') : `<a>${esc(t('noData'))}</a>`;
  box.hidden = false;
}

/* ---------------- Events ---------------- */
function wire() {
  // Check the panel before page handlers can open it or replace its contents.
  document.addEventListener('click', (event) => {
    const panel = document.getElementById('drawer');
    if (panel.classList.contains('open') && !event.composedPath().includes(panel)) closeDrawer();
  }, true);
  document.addEventListener('click', (e) => {
    const seg = e.target.closest('[data-seg-v]');
    if (seg) {
      const name = seg.parentElement.dataset.seg;
      if (name === 'lang') { setLang(seg.dataset.segV); resetCache(); applyStatic(); if (S.role) route(); return; }
      seg.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === seg)); syncSegments(seg.parentElement.parentElement);
      document.dispatchEvent(new CustomEvent('seg', { detail: { name, value: seg.dataset.segV } }));
      return;
    }
    // drill-down: "page?key=value&…" → open that page filtered to the records behind the number
    const dr = e.target.closest('[data-drill]');
    if (dr && !e.target.closest('button:not([data-drill]), a[href]:not([data-drill]), input, select')) {
      const [page, qs = ''] = dr.dataset.drill.split('?');
      const params = Object.fromEntries(new URLSearchParams(qs));
      if (dr.dataset.drillLabel) params._via = dr.dataset.drillLabel;
      S.filters[page] = params; S.pages[page] = 0;
      if (S.page === page) rerender(); else location.hash = `#/${page}`;
      return;
    }
    const role = e.target.closest('[data-role]');
    if (role) { pickedRole = ROLES.find((r) => r.id === role.dataset.role); renderRoles(); return; }
    const a = e.target.closest('[data-action]');
    if (a) {
      if (a.dataset.action === 'logout') { e.preventDefault(); logout(); }
      if (a.dataset.action === 'closeDrawer') closeDrawer();
      if (a.dataset.action === 'resetDemo') {
        // two clicks, no browser dialog: the first arms the button for 4 seconds, the second resets and reloads
        if (a.dataset.armed) { resetDemo(); try { sessionStorage.setItem('fn.reset', '1'); } catch (err) { /* ignore */ } location.reload(); return; }
        const label = a.querySelector('span') || a; const was = label.textContent;
        a.dataset.armed = '1'; a.classList.add('danger'); label.textContent = t('resetConfirm');
        setTimeout(() => { delete a.dataset.armed; a.classList.remove('danger'); label.textContent = was; }, 4000);
      }
      if (a.dataset.action === 'theme') {
        const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        document.querySelector('meta[name="theme-color"]').content = next === 'dark' ? '#050a18' : '#eef3fa';
        try { localStorage.setItem('fn.theme', next); } catch (err) { /* ignore */ }
      }
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) { location.hash = go.dataset.go; $('#qr').hidden = true; $('#q').value = ''; return; }
  });
  document.addEventListener('input', (e) => { if (e.target.id === 'q') search(e.target.value); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && S.role) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape') { closeDrawer(); if ($('#qr')) $('#qr').hidden = true; }
    if (e.key === 'Enter' && e.target.id === 'q') { const f = $('#qr a[data-go]'); if (f) f.click(); }
    // Enter or Space on a focused drill-down number or clickable row acts like a click
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-drill], tr.click')) { e.preventDefault(); e.target.click(); }
  });
  // chart tooltips
  const tip = $('#tip');
  document.addEventListener('mouseover', (e) => { const el = e.target.closest('[data-tip]'); if (!el) { tip.hidden = true; return; } tip.textContent = el.dataset.tip; tip.hidden = false; });
  // glass glare follows the pointer over the hovered card (one rect read per frame)
  let glareCard = null, glareRaf = 0, gx = 0, gy = 0;
  document.addEventListener('pointermove', (e) => {
    glareCard = e.target.closest && e.target.closest('.card'); gx = e.clientX; gy = e.clientY;
    if (glareCard && !glareRaf) glareRaf = requestAnimationFrame(() => { glareRaf = 0; if (!glareCard) return; const r = glareCard.getBoundingClientRect(); glareCard.style.setProperty('--mx', `${gx - r.left}px`); glareCard.style.setProperty('--my', `${gy - r.top}px`); });
  }, { passive: true });
  document.addEventListener('mousemove', (e) => { if (!tip.hidden) { tip.style.left = `${e.clientX + 12}px`; tip.style.top = `${e.clientY - 34}px`; } }, { passive: true });
  window.addEventListener('hashchange', route);
  let rz; window.addEventListener('resize', () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => syncSegments()); });
}

applyStatic(); wireLogin(); wire();
if (storageProblem === 'corrupt' && !AUTH.server) toast(t('storageCorrupt'), 'bad');
if (storageProblem === 'server') toast(t('serverRowsBad'), 'bad');
try { if (sessionStorage.getItem('fn.idle')) { sessionStorage.removeItem('fn.idle'); toast(t('idleOut'), 'warn'); } } catch (e) { /* ignore */ }
try { if (sessionStorage.getItem('fn.reset')) { sessionStorage.removeItem('fn.reset'); toast(t('resetDone')); } } catch (e) { /* ignore */ }
document.addEventListener('fn-storage', (e) => {
  if (e.detail === 'conflict') { toast(t('dataConflict'), 'warn'); setTimeout(() => location.reload(), 4000); }
  else if (e.detail === 'rejected') { toast(t('dataRejected'), 'bad'); setTimeout(() => location.reload(), 4000); }
  else toast(t(e.detail === 'server' ? 'saveFailed' : 'storageFull'), 'bad');
});
// segment indicators are measured in px — re-measure once Poppins has loaded
if (document.fonts) document.fonts.ready.then(() => syncSegments());
let saved = null;
try { saved = sessionStorage.getItem('fn.role'); } catch (e) { /* ignore */ }
if (AUTH.server) restoreServerSession(); // the session cookie is invisible to the page: ask the server
else if (saved && ROLES.find((r) => r.id === saved)) enter(ROLES.find((r) => r.id === saved), true);
else $('#login').hidden = false;
// warm the dashboard module while the user is on the login screen
setTimeout(() => load('dashboard'), 300);
