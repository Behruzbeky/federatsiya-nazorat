// Accounts (administrator, real sign-in on the PHP server): create people with a temporary password,
// reset the password (optionally the phone app too), switch people off and on, see the sign-in journal.
import { t } from '../i18n.js';
import { esc, card, toast, drawer, closeDrawer, icon } from '../ui.js';
import { ROLES, orgName } from '../store.js';
import { REGIONS, SOCIETIES, GROUPS, LIVE } from '../data.js';

// browser and system in plain words, from what the browser said about itself
function device(ua) {
  ua = String(ua || ''); if (!ua) return '—';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /YaBrowser\//.test(ua) ? 'Yandex' : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' · ') || ua.slice(0, 60);
}

const KIND = { head: 'republic', fin: 'republic', auditor: 'republic', admin: 'republic', region: 'region', chair: 'society', acc: 'society', group: 'group' };
const roleName = (id) => t((ROLES.find((r) => r.id === id) || {}).key || id);
const scopeOptions = (kind) => (kind === 'region' ? REGIONS : kind === 'society' ? SOCIETIES : kind === 'group' ? GROUPS : [])
  .map((o) => `<option value="${esc(o.id)}">${esc(o.id)} · ${esc(orgName(o.id))}</option>`).join('');
const errKey = { email_exists: 'acc_errExists', bad_email: 'acc_errEmail', bad_name: 'acc_errName', bad_scope: 'acc_errScope', not_self: 'acc_errSelf', last_admin: 'acc_errLastAdmin', mfa_required: 'err_mfa', already_live: 'ds_live', already_decided: 'rq_errDecided', bad_role: 'acc_errScope' };
function askCode(run) { // the administrator has no second step: the action runs at once
  return Promise.resolve(run('')).catch((err) => toast(t(errKey[err.code] || 'err_server'), 'bad'));
}

let api = null;
export async function mount(box) {
  const authMod = await import('../auth.js'); api ||= { ...authMod.admin, sendCode: authMod.sendCode };
  let reqs = [];
  const draw = async () => {
    let users;
    try { [users, reqs] = await Promise.all([api.users(), api.requests()]); } catch (e) { box.innerHTML = card(t('acc_title'), `<p class="bad-text">${esc(t('err_server'))}</p>`); return; }
    const rows = users.map((u) => `<tr><td>${esc(u.full_name)}<div class="muted small mono">${esc(u.email)}</div></td><td>${esc(roleName(u.role))}</td>
      <td>${u.scope ? esc(orgName(u.scope)) : esc(t('republic'))}</td>
      <td>${!u.active ? `<span class="pill bad"><i></i>${esc(t('acc_off'))}</span>` : u.temp_expired ? `<span class="pill bad"><i></i>${esc(t('acc_tempExp'))}</span>` : u.must_change ? `<span class="pill warn"><i></i>${esc(t('acc_temp'))}</span>` : `<span class="pill ok"><i></i>${esc(t('acc_ok'))}</span>`}
        ${u.has_2fa ? '' : `<span class="pill mute"><i></i>${esc(t('acc_no2fa'))}</span>`}</td>
      <td class="mono small">${u.last_login ? esc(u.last_login.slice(0, 16).replace('T', ' ')) + ' UTC' : '—'}</td>
      <td class="r"><button class="btn sm" type="button" data-acc="reset:${u.id}">${esc(t('acc_reset'))}</button>
        <button class="btn sm" type="button" data-acc="reset2:${u.id}">${esc(t('acc_reset2fa'))}</button>
        <button class="btn sm" type="button" data-acc="${u.active ? 'off' : 'on'}:${u.id}">${esc(t(u.active ? 'acc_turnOff' : 'acc_turnOn'))}</button></td></tr>`).join('');
    const roleOpts = ROLES.filter((r) => r.id !== 'overview').map((r) => `<option value="${r.id}">${esc(t(r.key))}</option>`).join('');
    const st = { new: ['warn', 'rq_new'], approved: ['ok', 'rq_approved'], rejected: ['mute', 'rq_rejected'] };
    const reqRows = reqs.map((r) => `<tr><td class="mono small">${esc(r.at.slice(0, 16))}</td>
      <td>${esc(r.full_name)}<div class="muted small mono">${esc(r.email)} · ${esc(r.phone)}</div></td>
      <td>${esc(r.org)}<div class="muted small">${esc(t('rq_wants'))}: ${esc(roleName(r.role))}</div>${r.note ? `<div class="muted small">${esc(r.note)}</div>` : ''}</td>
      <td><span class="pill ${st[r.status][0]}"><i></i>${esc(t(st[r.status][1]))}</span>${r.decided_by ? `<div class="muted small">${esc(r.decided_by)}</div>` : ''}${r.reason ? `<div class="muted small">${esc(r.reason)}</div>` : ''}</td>
      <td class="r">${r.status === 'new' ? `<button class="btn sm primary" type="button" data-acc="approve:${r.id}">${esc(t('rq_approve'))}</button>
        <button class="btn sm" type="button" data-acc="reject:${r.id}">${esc(t('rq_reject'))}</button>` : ''}</td></tr>`).join('');
    const reqCard = card(t('rq_title'), reqs.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${reqRows}</tbody></table></div>` : `<p class="muted">${esc(t('rq_none'))}</p>`);
    box.innerHTML = reqCard + '<div id="orgsDir"></div>' + card(t('acc_title'), `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('acc_person'))}</th><th>${esc(t('role'))}</th><th>${esc(t('acc_scope'))}</th><th>${esc(t('status'))}</th><th>${esc(t('acc_last'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <form id="accNew" class="acc-form" autocomplete="off">
        <label class="field"><span>${esc(t('acc_person'))}</span><input name="full_name" required maxlength="120"></label>
        <label class="field"><span>${esc(t('email'))}</span><input name="email" type="email" required maxlength="190" spellcheck="false"></label>
        <label class="field"><span>${esc(t('role'))}</span><select name="role">${roleOpts}</select></label>
        <label class="field" id="accScope"><span>${esc(t('acc_scope'))}</span><select name="scope"></select></label>
        <label style="display:flex;gap:8px;align-items:center;align-self:end;padding-bottom:10px"><input type="checkbox" name="mail" checked> ${esc(t('acc_mail'))}</label>
        <button class="btn primary" type="submit">${icon('plus', 15)}<span>${esc(t('acc_create'))}</span></button>
      </form>
      <div class="note">${icon('lock', 16)}<span>${esc(t('acc_note'))}</span></div>
      <p><button class="btn ghost sm" type="button" data-acc="logins">${esc(t('lg_title'))}</button> <button class="btn ghost sm" type="button" data-acc="journal">${esc(t('acc_actions'))}</button> <a class="btn ghost sm" href="/api/admin/backup" download>${icon('download', 14)} ${esc(t('acc_backup'))}</a></p>`)
      + card(t('ds_title'), LIVE ? `<p><span class="pill ok"><i></i>${esc(t('ds_live'))}</span></p>` : `<p>${esc(t('ds_demo'))}</p>
        <form id="goLive" class="acc-form" autocomplete="off"><label class="field"><span>${esc(t('ds_type', { w: t('ds_word') }))}</span><input name="w" required spellcheck="false"></label>
        <button class="btn danger" type="submit">${esc(t('ds_go'))}</button></form>`);
    const od = box.querySelector('#orgsDir'); if (od) (await import('./orgs-dir.js')).mountOrgs(od, api);
    const gl = box.querySelector('#goLive');
    if (gl) gl.onsubmit = async (e) => {
      e.preventDefault();
      if (gl.elements.w.value.trim().toUpperCase() !== t('ds_word').toUpperCase()) { gl.elements.w.focus(); return; }
      askCode(async (code) => { await api.goLive(code); toast(t('ds_done')); setTimeout(() => location.reload(), 1500); });
    };
    const f = box.querySelector('#accNew');
    const syncScope = () => { const kind = KIND[f.elements.role.value]; const wrap = box.querySelector('#accScope');
      wrap.hidden = kind === 'republic'; f.elements.scope.innerHTML = kind === 'republic' ? '<option value=""></option>' : scopeOptions(kind); };
    f.elements.role.addEventListener('change', syncScope); syncScope();
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const v = Object.fromEntries(new FormData(f)); v.mail = !!v.mail;
      try { const r = await api.create(v); showPassword(r); draw(); } catch (err) { toast(t(errKey[err.code] || 'err_server'), 'bad'); }
    });
  };
  const showPassword = (r) => drawer(t('acc_tempTitle'), `<p>${esc(r.email)}</p><p class="acc-pw mono">${esc(r.password)}</p>
    ${r.mailed ? `<p style="color:var(--ok);font-weight:600">${esc(t('rq_mailed', { email: r.email }))}</p>` : r.mailed === false ? `<p style="color:var(--bad-t);font-weight:600">${esc(t('rq_notMailed'))}</p>` : ''}
    <p class="muted small">${esc(t('acc_tempHint'))}</p><button class="btn primary" type="button" data-acc="close">${esc(t('acc_done'))}</button>`);
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const [act, id] = b.dataset.acc.split(':');
    if (b.dataset.busy) return;
    try {
      if (b.dataset.sure === '1' || !['reset', 'reset2'].includes(act)) b.dataset.busy = '1';
      if (act === 'reset' || act === 'reset2') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('acc_sure'); setTimeout(() => { delete b.dataset.sure; draw(); }, 4000); return; }
        if (act === 'reset2') { askCode((code) => api.reset(id, true, code, true).then((r) => { showPassword(r); draw(); })); return; }
        showPassword(await api.reset(id, false, null, true)); draw();
      } else if (act === 'approve') {
        const r = reqs.find((x) => String(x.id) === id); if (!r) return;
        drawer(t('rq_approveTitle'), `<form id="rqOk" autocomplete="off"><p class="mono small">${esc(r.email)} · ${esc(r.phone)}</p><p class="muted small">${esc(r.org)}</p>
          <label class="field"><span>${esc(t('acc_person'))}</span><input name="full_name" required maxlength="120" value="${esc(r.full_name)}"></label>
          <label class="field"><span>${esc(t('role'))}</span><select name="role">${ROLES.filter((x) => x.id !== 'overview').map((x) => `<option value="${x.id}"${x.id === r.role ? ' selected' : ''}>${esc(t(x.key))}</option>`).join('')}</select></label>
          <label class="field" data-scope><span>${esc(t('acc_scope'))}</span><select name="scope"></select></label>
          <button class="btn primary" type="submit">${esc(t('rq_approve'))}</button></form>`);
        const g = document.getElementById('rqOk');
        const sync = () => { const kind = KIND[g.elements.role.value]; g.querySelector('[data-scope]').hidden = kind === 'republic'; g.elements.scope.innerHTML = kind === 'republic' ? '<option value=""></option>' : scopeOptions(kind); };
        g.elements.role.addEventListener('change', sync); sync();
        g.onsubmit = async (ev) => {
          ev.preventDefault(); const btn = g.querySelector('button'); if (btn.disabled) return; btn.disabled = true;
          try { showPassword(await api.approve(id, Object.fromEntries(new FormData(g)))); draw(); } catch (err) { btn.disabled = false; toast(t(errKey[err.code] || 'err_server'), 'bad'); }
        };
      } else if (act === 'reject') {
        drawer(t('rq_reject'), `<form id="rqNo" autocomplete="off"><label class="field"><span>${esc(t('rq_reason'))}</span><input name="reason" maxlength="300"></label>
          <button class="btn danger" type="submit">${esc(t('rq_reject'))}</button></form>`);
        const g = document.getElementById('rqNo');
        g.onsubmit = async (ev) => {
          ev.preventDefault(); const btn = g.querySelector('button'); if (btn.disabled) return; btn.disabled = true;
          try { await api.reject(id, g.elements.reason.value.trim()); closeDrawer(); draw(); } catch (err) { btn.disabled = false; toast(t(errKey[err.code] || 'err_server'), 'bad'); }
        };
      } else if (act === 'off' || act === 'on') { await api.active(id, act === 'on'); draw(); }
      else if (act === 'logins') {
        const d = await api.logins();
        const when = (at) => { const x = new Date(String(at).replace(' ', 'T') + 'Z'); return isNaN(x) ? String(at) : x.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
        const bad = new Set(['bad_password', 'bad_code', 'unknown', 'blocked', 'locked', 'off', 'temp_expired']);
        const who = (r) => r.full_name ? `${esc(r.full_name)}<div class="muted small mono">${esc(r.email)}</div>` : `<span class="mono small">${esc(r.email || '—')}</span>`;
        const ev = (e) => `<span style="font-weight:600;color:var(${bad.has(e) ? '--bad-t' : e === 'ok' || e === 'ok_code' ? '--ok' : '--muted, inherit'})">${esc(t('lg_' + e) === 'lg_' + e ? e : t('lg_' + e))}</span>`;
        const fails = d.rows.filter((r) => bad.has(r.event)).length;
        const online = d.online.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('acc_person'))}</th><th>${esc(t('lg_since'))}</th><th>${esc(t('lg_from'))}</th></tr></thead><tbody>${d.online.map((r) => `<tr><td>${who(r)}</td><td class="mono small">${esc(when(r.created_at))}<div class="muted">${esc(t('lg_seen'))} ${esc(when(r.last_seen))}</div></td><td class="mono small">${esc(r.ip)}<div class="muted">${esc(device(r.ua))}</div></td></tr>`).join('')}</tbody></table></div>` : `<p class="muted small">—</p>`;
        drawer(t('lg_title'), `<p class="muted small">${esc(t('lg_keep', { n: d.keep_days }))}</p>
          <h4>${esc(t('lg_online', { n: d.online.length }))}</h4>${online}
          <h4>${esc(t('lg_week', { n: d.rows.length, f: fails }))}</h4>
          <label class="field"><input id="lgFind" type="search" placeholder="${esc(t('lg_find'))}" autocomplete="off"></label>
          <div class="tbl-wrap"><table class="tbl" id="lgTbl"><thead><tr><th>${esc(t('lg_when'))}</th><th>${esc(t('acc_person'))}</th><th>${esc(t('lg_result'))}</th><th>${esc(t('lg_from'))}</th></tr></thead><tbody>${d.rows.map((r) => `<tr><td class="mono small">${esc(when(r.at))}</td><td>${who(r)}</td><td>${ev(r.event)}</td><td class="mono small">${esc(r.ip)}<div class="muted">${esc(device(r.ua))}</div></td></tr>`).join('') || `<tr><td colspan="4" class="muted">—</td></tr>`}</tbody></table></div>`);
        const f = document.getElementById('lgFind');
        f.oninput = () => { const v = f.value.trim().toLowerCase(); for (const tr of document.querySelectorAll('#lgTbl tbody tr')) tr.hidden = !!v && !tr.textContent.toLowerCase().includes(v); };
      }
      else if (act === 'journal') {
        const rows = await api.audit();
        const chk = await api.verify().catch(() => null);
        const seal = chk ? `<p style="color:var(${chk.ok ? '--ok' : '--bad-t'});font-weight:600">${esc(chk.ok ? t('acc_chainOk', { n: chk.checked }) : t('acc_chainBad', { id: chk.first_bad }))}</p>` : '';
        drawer(t('acc_actions'), `${seal}<div class="tbl-wrap"><table class="tbl"><tbody>${rows.map((a) => `<tr><td class="mono small">${esc(a.at.slice(0, 19))}</td><td>${esc(a.full_name || '—')}</td><td class="mono small">${esc(a.kind)}</td><td>${esc(a.object || '')}${a.basis ? ' · ' + esc(a.basis) : ''}</td></tr>`).join('')}</tbody></table></div>`);
      }
    } catch (err) { toast(t(errKey[err.code] || 'err_server'), 'bad'); } finally { delete b.dataset.busy; }
  });
  document.getElementById('drawer').addEventListener('click', (e) => { if (e.target.closest('[data-acc=close]')) closeDrawer(); });
  draw();
}
