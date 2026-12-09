// Accounts (administrator, real sign-in on the PHP server): create people with a temporary password,
// reset the password (optionally the phone app too), switch people off and on, see the sign-in journal.
import { t } from '../i18n.js';
import { esc, card, toast, drawer, closeDrawer, icon } from '../ui.js';
import { ROLES, orgName } from '../store.js';
import { REGIONS, SOCIETIES, GROUPS, LIVE } from '../data.js';

const KIND = { head: 'republic', fin: 'republic', auditor: 'republic', admin: 'republic', region: 'region', chair: 'society', acc: 'society', group: 'group' };
const roleName = (id) => t((ROLES.find((r) => r.id === id) || {}).key || id);
const scopeOptions = (kind) => (kind === 'region' ? REGIONS : kind === 'society' ? SOCIETIES : kind === 'group' ? GROUPS : [])
  .map((o) => `<option value="${esc(o.id)}">${esc(o.id)} · ${esc(orgName(o.id))}</option>`).join('');
const errKey = { email_exists: 'acc_errExists', bad_email: 'acc_errEmail', bad_name: 'acc_errName', bad_scope: 'acc_errScope', not_self: 'acc_errSelf', last_admin: 'acc_errLastAdmin', mfa_required: 'err_mfa', already_live: 'ds_live' };
/** A dangerous action asks for a fresh code from the administrator's own phone app. */
function askCode(run) {
  drawer(t('acc_codeTitle'), `<form id="accCode" autocomplete="off"><label class="field"><span>${esc(t('acc_code'))}</span><input name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>
    <button class="btn primary" type="submit">${esc(t('save'))}</button></form>`);
  const f = document.getElementById('accCode'); f.elements.code.focus();
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector('button'); if (b.disabled) return; b.disabled = true;
    try { await run(f.elements.code.value.trim()); } catch (err) { b.disabled = false; toast(t(errKey[err.code] || 'err_server'), 'bad'); }
  };
}

let api = null;
export async function mount(box) {
  api ||= (await import('../auth.js')).admin;
  const draw = async () => {
    let users;
    try { users = await api.users(); } catch (e) { box.innerHTML = card(t('acc_title'), `<p class="bad-text">${esc(t('err_server'))}</p>`); return; }
    const rows = users.map((u) => `<tr><td>${esc(u.full_name)}<div class="muted small mono">${esc(u.email)}</div></td><td>${esc(roleName(u.role))}</td>
      <td>${u.scope ? esc(orgName(u.scope)) : esc(t('republic'))}</td>
      <td>${!u.active ? `<span class="pill bad"><i></i>${esc(t('acc_off'))}</span>` : u.must_change ? `<span class="pill warn"><i></i>${esc(t('acc_temp'))}</span>` : `<span class="pill ok"><i></i>${esc(t('acc_ok'))}</span>`}
        ${u.has_2fa ? '' : `<span class="pill mute"><i></i>${esc(t('acc_no2fa'))}</span>`}</td>
      <td class="mono small">${u.last_login ? esc(u.last_login.slice(0, 16).replace('T', ' ')) + ' UTC' : '—'}</td>
      <td class="r"><button class="btn sm" type="button" data-acc="reset:${u.id}">${esc(t('acc_reset'))}</button>
        <button class="btn sm" type="button" data-acc="reset2:${u.id}">${esc(t('acc_reset2fa'))}</button>
        <button class="btn sm" type="button" data-acc="${u.active ? 'off' : 'on'}:${u.id}">${esc(t(u.active ? 'acc_turnOff' : 'acc_turnOn'))}</button></td></tr>`).join('');
    const roleOpts = ROLES.filter((r) => r.id !== 'overview').map((r) => `<option value="${r.id}">${esc(t(r.key))}</option>`).join('');
    box.innerHTML = card(t('acc_title'), `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('acc_person'))}</th><th>${esc(t('role'))}</th><th>${esc(t('acc_scope'))}</th><th>${esc(t('status'))}</th><th>${esc(t('acc_last'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <form id="accNew" class="acc-form" autocomplete="off">
        <label class="field"><span>${esc(t('acc_person'))}</span><input name="full_name" required maxlength="120"></label>
        <label class="field"><span>${esc(t('email'))}</span><input name="email" type="email" required maxlength="190" spellcheck="false"></label>
        <label class="field"><span>${esc(t('role'))}</span><select name="role">${roleOpts}</select></label>
        <label class="field" id="accScope"><span>${esc(t('acc_scope'))}</span><select name="scope"></select></label>
        <button class="btn primary" type="submit">${icon('plus', 15)}<span>${esc(t('acc_create'))}</span></button>
      </form>
      <div class="note">${icon('lock', 16)}<span>${esc(t('acc_note'))}</span></div>
      <p><button class="btn ghost sm" type="button" data-acc="journal">${esc(t('acc_journal'))}</button></p>`)
      + card(t('ds_title'), LIVE ? `<p><span class="pill ok"><i></i>${esc(t('ds_live'))}</span></p>` : `<p>${esc(t('ds_demo'))}</p>
        <form id="goLive" class="acc-form" autocomplete="off"><label class="field"><span>${esc(t('ds_type', { w: t('ds_word') }))}</span><input name="w" required spellcheck="false"></label>
        <label class="field"><span>${esc(t('acc_code'))}</span><input name="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label>
        <button class="btn danger" type="submit">${esc(t('ds_go'))}</button></form>`);
    const gl = box.querySelector('#goLive');
    if (gl) gl.onsubmit = async (e) => {
      e.preventDefault();
      if (gl.elements.w.value.trim().toUpperCase() !== t('ds_word').toUpperCase()) { gl.elements.w.focus(); return; }
      gl.querySelector('button').disabled = true;
      try { await api.goLive(gl.elements.code.value.trim()); toast(t('ds_done')); setTimeout(() => location.reload(), 1500); } catch (err) { gl.querySelector('button').disabled = false; toast(t(errKey[err.code] || 'err_server'), 'bad'); }
    };
    const f = box.querySelector('#accNew');
    const syncScope = () => { const kind = KIND[f.elements.role.value]; const wrap = box.querySelector('#accScope');
      wrap.hidden = kind === 'republic'; f.elements.scope.innerHTML = kind === 'republic' ? '<option value=""></option>' : scopeOptions(kind); };
    f.elements.role.addEventListener('change', syncScope); syncScope();
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const v = Object.fromEntries(new FormData(f));
      try { const r = await api.create(v); showPassword(r); draw(); } catch (err) { toast(t(errKey[err.code] || 'err_server'), 'bad'); }
    });
  };
  const showPassword = (r) => drawer(t('acc_tempTitle'), `<p>${esc(r.email)}</p><p class="acc-pw mono">${esc(r.password)}</p>
    <p class="muted small">${esc(t('acc_tempHint'))}</p><button class="btn primary" type="button" data-acc="close">${esc(t('acc_done'))}</button>`);
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const [act, id] = b.dataset.acc.split(':');
    if (b.dataset.busy) return;
    try {
      if (b.dataset.sure === '1' || !['reset', 'reset2'].includes(act)) b.dataset.busy = '1';
      if (act === 'reset' || act === 'reset2') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('acc_sure'); setTimeout(() => { delete b.dataset.sure; draw(); }, 4000); return; }
        if (act === 'reset2') { askCode((code) => api.reset(id, true, code).then((r) => { showPassword(r); draw(); })); return; }
        showPassword(await api.reset(id, false)); draw();
      } else if (act === 'off' || act === 'on') { await api.active(id, act === 'on'); draw(); }
      else if (act === 'journal') {
        const rows = await api.audit();
        const chk = await api.verify().catch(() => null);
        const seal = chk ? `<p style="color:var(${chk.ok ? '--ok' : '--bad-t'});font-weight:600">${esc(chk.ok ? t('acc_chainOk', { n: chk.checked }) : t('acc_chainBad', { id: chk.first_bad }))}</p>` : '';
        drawer(t('acc_journal'), `${seal}<div class="tbl-wrap"><table class="tbl"><tbody>${rows.map((a) => `<tr><td class="mono small">${esc(a.at.slice(0, 19))}</td><td>${esc(a.full_name || '—')}</td><td class="mono small">${esc(a.kind)}</td><td>${esc(a.object || '')}${a.basis ? ' · ' + esc(a.basis) : ''}</td></tr>`).join('')}</tbody></table></div>`);
      }
    } catch (err) { toast(t(errKey[err.code] || 'err_server'), 'bad'); } finally { delete b.dataset.busy; }
  });
  document.getElementById('drawer').addEventListener('click', (e) => { if (e.target.closest('[data-acc=close]')) closeDrawer(); });
  draw();
}
