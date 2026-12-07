// Boot, login (role + 2FA), shell, hash router, global search and event delegation.
import { t, setLang, getLang } from './i18n.js';
import { icon, esc, segmented, syncSegments, closeDrawer, themeBtn, toast } from './ui.js';
import { storageProblem, resetDemo } from './local-records.js';
import { S, ROLES, metrics, bank, members, societies, resetCache, log, orgName, regionName, can } from './store.js';

const $ = (s) => document.querySelector(s);
const ALL_NAV = ['dashboard', 'members', 'fees', 'bank', 'distribution', 'transfers', 'groups', 'contacts', 'reconciliation', 'reports', 'alerts', 'audit', 'settings'];
const navFor = () => ALL_NAV.filter((n) => n !== 'audit' || can('audit'));
const modules = {};
const load = (name) => modules[name] || (modules[name] = import(`./modules/${name}.js`));

function applyStatic() {
  document.documentElement.lang = getLang();
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  $('#langLogin').innerHTML = langSeg();
  $('#themeLogin').innerHTML = themeBtn();
  $('#loginFlow').innerHTML = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map((k, i) => `<li style="animation-delay:${0.15 + i * 0.06}s"><b>${i + 1}</b>${esc(t(k))}</li>`).join('');
  renderRoles();
  requestAnimationFrame(() => syncSegments());
}
const langSeg = () => segmented('lang', [['uz', 'Oʻz'], ['ru', 'Ру'], ['en', 'En']], getLang());

/* ---------------- Login ---------------- */
let pickedRole = ROLES.find((r) => r.id === 'head');
function renderRoles() {
  $('#roleList').innerHTML = ROLES.map((r) => `<button type="button" class="role ${r.id === pickedRole.id ? 'on' : ''}" data-role="${r.id}">${esc(t(r.key))}<small>${esc(scopeLabel(r))}</small></button>`).join('');
}
function scopeLabel(r) {
  const [type, id] = r.scope;
  if (type === 'republic') return t('republic');
  if (type === 'region') return regionName(id);
  return orgName(id);
}
function wireLogin() {
  $('#loginForm').addEventListener('submit', (event) => {
    event.preventDefault();
    enter(pickedRole);
  });
}

function enter(role, restored = false) {
  S.role = role; resetCache();
  try { sessionStorage.setItem('fn.role', role.id); } catch (e) { /* ignore */ }
  if (!restored) log('login', 'Tizimga kirish', role.id); // reopening the tab keeps the session: not a new sign-in
  $('#login').hidden = true; $('#app').hidden = false; document.body.classList.add('in-app');
  if (!location.hash) location.hash = '#/dashboard';
  route();
}
function logout() {
  S.role = null; try { sessionStorage.removeItem('fn.role'); } catch (e) { /* ignore */ }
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
if (storageProblem === 'corrupt') toast(t('storageCorrupt'), 'bad');
try { if (sessionStorage.getItem('fn.reset')) { sessionStorage.removeItem('fn.reset'); toast(t('resetDone')); } } catch (e) { /* ignore */ }
document.addEventListener('fn-storage', () => toast(t('storageFull'), 'bad'));
// segment indicators are measured in px — re-measure once Poppins has loaded
if (document.fonts) document.fonts.ready.then(() => syncSegments());
let saved = null;
try { saved = sessionStorage.getItem('fn.role'); } catch (e) { /* ignore */ }
if (saved && ROLES.find((r) => r.id === saved)) enter(ROLES.find((r) => r.id === saved), true);
else $('#login').hidden = false;
// warm the dashboard module while the user is on the login screen
setTimeout(() => load('dashboard'), 300);
