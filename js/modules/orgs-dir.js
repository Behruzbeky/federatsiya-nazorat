// Organisation directory (administrator): the real societies of each region with their bank accounts, and their
// support groups, loaded from Excel/CSV. Ids stay the same on every new load (matched by region + name), so members,
// receipts and accounts already tied to a society keep it. The server refuses a list that drops a society in use.
import { t } from '../i18n.js';
import { esc, card, toast, icon } from '../ui.js';
import { REGIONS, SOCIETIES, GROUPS, CODES } from '../data.js';
import { STATE } from '../server-state.js';
import { readTable } from '../table-read.js';
import { downloadXLSX } from '../export.js';

const HEAD = {
  region: /viloyat|вилоят|област|region|hudud|ҳудуд|регион/i,
  society: /jamiyat|жамият|общест|society|tuman|туман|район|shahar|шаҳар/i,
  account: /hisob|ҳисоб|сч[её]т|account|р\/с/i,
  group: /guruh|гуруҳ|групп|group/i,
};
const norm = (x) => String(x || '').toLowerCase().replace(/[ʻʼ'`’‘]/g, '').replace(/\s+/g, ' ').trim();
const lat = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
const key = (x) => norm(x).replace(/[а-яёўқғҳ]/g, (c) => lat[c] ?? c).replace(/[^a-z0-9]/g, '');
/** A region from a cell: its code (R03, BUX) or its name in any language, also shortened ("Buxoro", "Бухарская"). */
function regionOf(cell) {
  const c = String(cell || '').trim(); if (!c) return null;
  const up = c.toUpperCase();
  if (/^R\d{2}$/.test(up) && REGIONS.some((r) => r.id === up)) return up;
  const code = Object.entries(CODES).find(([, v]) => v === up); if (code) return code[0];
  const k = key(c).replace(/(viloyati|oblast|region|respublikasi|respublika|shahri|gorod)$/, '');
  return (REGIONS.find((r) => Object.values(r.name).some((n) => { const nk = key(n); return nk === key(c) || (k.length >= 4 && (nk.startsWith(k) || nk.includes(k))); })) || {}).id || null;
}

const current = () => (STATE && STATE.orgs) || null;

/** Rows of the file -> { doc, errors, perRegion } with ids kept from the directory already loaded. */
function build(rows) {
  const head = rows[0].map((h) => String(h || ''));
  const col = Object.fromEntries(Object.entries(HEAD).map(([k, re]) => [k, head.findIndex((h) => re.test(h))]));
  if (col.region < 0 || col.society < 0) return { error: 'od_noHeader' };
  const old = current() || { societies: [], groups: [] };
  const oldSoc = new Map(old.societies.map((s) => [`${s.region}|${key(s.name)}`, s.id]));
  const oldGrp = new Map(old.groups.map((g) => [`${g.society}|${key(g.name)}`, g.id]));
  const nextS = {}; for (const s of old.societies) { const [r, n] = s.id.split('-S'); nextS[r] = Math.max(nextS[r] || 0, Number(n)); }
  const nextG = {}; for (const g of old.groups) { const [sid, n] = g.id.split('-G'); nextG[sid] = Math.max(nextG[sid] || 0, Number(n)); }
  const soc = new Map(), groups = new Map(), errors = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, cell = (k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
    if (!cell('region') && !cell('society')) return;
    const region = regionOf(cell('region'));
    if (!region) { errors.push([line, t('od_errRegion')]); return; }
    const name = cell('society').replace(/\s+/g, ' ');
    if (!name) { errors.push([line, t('od_errSociety')]); return; }
    const sk = `${region}|${key(name)}`;
    let s = soc.get(sk);
    if (!s) {
      const id = oldSoc.get(sk) || `${region}-S${(nextS[region] = (nextS[region] || 0) + 1)}`;
      s = { id, region, name, account: '' }; soc.set(sk, s);
    }
    const acc = cell('account').replace(/\s+/g, '');
    if (acc) { if (!/^\d{16,27}$/.test(acc)) errors.push([line, t('od_errAccount')]); else if (s.account && s.account !== acc) errors.push([line, t('od_errTwoAccounts')]); else s.account = acc; }
    const gname = cell('group').replace(/\s+/g, ' ');
    if (gname) {
      const gk = `${s.id}|${key(gname)}`;
      if (!groups.has(gk)) groups.set(gk, { id: oldGrp.get(gk) || `${s.id}-G${(nextG[s.id] = (nextG[s.id] || 0) + 1)}`, society: s.id, name: gname });
    }
  });
  const accs = new Map();
  for (const s of soc.values()) if (s.account) { if (accs.has(s.account)) errors.push([0, `${t('od_errAccountTwice')}: ${accs.get(s.account)} / ${s.name}`]); accs.set(s.account, s.name); }
  // every society has at least one support group (members without a group number go to the first)
  for (const s of soc.values()) if (![...groups.values()].some((g) => g.society === s.id)) {
    const gk = `${s.id}|`; groups.set(gk, { id: oldGrp.get(gk) || `${s.id}-G${(nextG[s.id] = (nextG[s.id] || 0) + 1)}`, society: s.id, name: '' });
  }
  const doc = { societies: [...soc.values()], groups: [...groups.values()] };
  const perRegion = REGIONS.map((r) => [r, doc.societies.filter((s) => s.region === r.id).length, doc.groups.filter((g) => g.id.startsWith(r.id + '-')).length]).filter((x) => x[1]);
  return { doc, errors, perRegion };
}

export function mountOrgs(box, api) {
  const cur = current();
  if (!STATE || STATE.dataset !== 'live') { box.innerHTML = card(t('od_title'), `<p class="muted small">${esc(t('od_afterLive'))}</p>`); return; }
  const draw = (preview) => {
    box.innerHTML = card(t('od_title'), `<p class="muted small">${esc(cur ? t('od_loaded', { s: cur.societies.length, g: cur.groups.length }) : t('od_builtin'))}</p>
      <p class="muted small">${esc(t('od_hint'))}</p>
      <p><button class="btn" type="button" data-od="template">${icon('download', 15)} ${esc(t(cur ? 'od_download' : 'od_template'))}</button>
        <button class="btn primary" type="button" data-od="choose">${icon('upload', 15)} ${esc(t('od_choose'))}</button><input type="file" id="odFile" accept=".xlsx,.csv" hidden></p>
      ${preview || ''}`);
  };
  draw();
  let pending = null;
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-od]'); if (!b) return;
    const act = b.dataset.od;
    if (act === 'choose') box.querySelector('#odFile').click();
    else if (act === 'template') {
      const rows = cur ? cur.groups.map((g) => { const s = cur.societies.find((x) => x.id === g.society); return [REGIONS.find((r) => r.id === s.region).name.uz, s.name, s.account, g.name]; })
        : [['Namuna viloyati', 'Namuna tumani jamiyati', '00000000000000000000', '1-guruh'], ['Namuna viloyati', 'Namuna tumani jamiyati', '00000000000000000000', '2-guruh']];
      downloadXLSX('tashkilotlar.xlsx', [{ name: 'Tashkilotlar', header: ['Viloyat', 'Jamiyat', 'Hisob raqami', 'Guruh'], rows }]);
    } else if (act === 'save' && pending) {
      b.disabled = true;
      try { await api.orgs(pending); toast(t('od_saved')); setTimeout(() => location.reload(), 1200); }
      catch (err) { b.disabled = false; toast(err.code === 'org_in_use' ? t('od_inUse') : err.code === 'account_twice' ? t('od_errAccountTwice') : t('od_bad'), 'bad'); }
    } else if (act === 'cancel') { pending = null; draw(); }
  });
  box.addEventListener('change', async (e) => {
    if (e.target.id !== 'odFile') return;
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let rows; try { rows = await readTable(f); } catch (err) { toast(t(err.message === 'xls' ? 'mOldXls' : 'mBadFile'), 'bad'); return; }
    if (!rows.length) { toast(t('mBadFile'), 'bad'); return; }
    const r = build(rows);
    if (r.error) { toast(t(r.error), 'bad'); return; }
    pending = r.errors.length ? null : r.doc;
    draw(`<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t('region'))}</th><th class="r">${esc(t('od_societies'))}</th><th class="r">${esc(t('od_groups'))}</th></tr></thead>
      <tbody>${r.perRegion.map(([reg, s, g]) => `<tr><td>${esc(reg.name.uz)}</td><td class="r">${s}</td><td class="r">${g}</td></tr>`).join('')}</tbody></table></div>
      ${r.doc.societies.filter((s) => !s.account).length ? `<p class="muted small">${esc(t('od_noAccount', { n: r.doc.societies.filter((s) => !s.account).length }))}</p>` : ''}
      ${r.errors.length ? `<div class="note" style="color:var(--bad-t)">${r.errors.slice(0, 15).map(([l, m]) => esc((l ? t('od_line', { n: l }) + ': ' : '') + m)).join('<br>')}${r.errors.length > 15 ? '<br>…' : ''}</div>`
        : `<p><button class="btn primary" type="button" data-od="save">${esc(t('od_save'))}</button> <button class="btn" type="button" data-od="cancel">${esc(t('back'))}</button></p>`}`);
  });
}
