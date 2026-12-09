import { t } from '../i18n.js';
import { table, esc, dtime, icon, kpi, num, date } from '../ui.js';
import { S, can } from '../store.js';
import { AUDIT, TODAY } from '../data.js';
// seeded journal texts are stored in Uzbek; show them in the chosen language
const AU = { 'Bank tasdigʻi bekor qilindi': 'au_reverse', 'Tushum takroriy deb belgilandi': 'au_markdup', 'Bank koʻchirmasi yuklandi': 'au_import', 'Toʻlov bank tomonidan tasdiqlandi': 'au_confirm', 'Aʼzo maʼlumoti oʻzgartirildi': 'au_member',
  'Toʻlov topshiriqnomasi yaratildi': 'au_order', 'Qoida versiyasi koʻrib chiqildi': 'au_rule', 'Tizimga kirish': 'au_login', 'Reyestr yuborildi': 'au_register',
  'Tushum aʼzo/jamiyatga biriktirildi': 'au_assign', 'Ajratma avtomatik hisoblandi': 'au_autosplit', 'Tushum manbasi tuzatildi': 'au_fix',
  'Ajratma hisoblandi': 'au_split', 'Topshiriq yopildi': 'au_task' };
const shown = (text) => { if (/^\d+(?:\.\d+)?$/.test(text)) return `${t('amount')}: ${num(+text)}`; // bank confirmations store the amount
   const k = Object.keys(AU).find((u) => text === u || text.startsWith(u + ':') || text.startsWith(u + ' (')); if (!k) return text;
   const rest = text.slice(k.length), word = rest.match(/^: (\w+)$/)?.[1]; // a stored key such as the source of income
   return t(AU[k]) + (word && t(word) !== word ? ': ' + t(word) : rest); };
import { F, wire, opt } from './_common.js';
import { downloadXLSX, printReport } from '../export.js';

/** A transfer confirmed by the bank: the system stores the amount; the starting data its fixed wording. */
const isBankConfirmation = (a) => a.kind === 'confirm' && (/^\d+(?:\.\d+)?$/.test(a.text) || a.text === 'Toʻlov bank tomonidan tasdiqlandi');
const KINDS = ['login', 'import', 'confirm', 'order', 'member', 'rule', 'register', 'task'];
let rows = [];
export function render() {
  if (!can('audit')) return `<div class="page-h"><div><h1>${t('audit')}</h1></div></div><div class="note">${icon('lock', 16)}<span>${t('readOnly')}</span></div>`;
  const f = F('audit', { q: '', kind: '' });
  const q = f.q.trim().toLowerCase();
  rows = AUDIT.filter((a) => (!f.kind || a.kind === f.kind) && (!q || `${a.user} ${a.text} ${shown(a.text)} ${t('ak_' + a.kind)} ${a.obj} ${a.basis}`.toLowerCase().includes(q)));
  const cols = [
    { label: t('date'), render: (a) => `<span class="mono">${dtime(a.at)}</span>` },
    { label: t('user'), render: (a) => esc(a.user === 'tizim' ? t('au_system') : a.user) },
    { label: t('actions'), cls: 'wrap', render: (a) => `<b>${esc(shown(a.text))}</b><br><small>${esc(t('ak_' + a.kind) === 'ak_' + a.kind ? a.kind : t('ak_' + a.kind))}</small>` },
    { label: t('object'), render: (a) => `<span class="mono">${esc(a.obj)}</span>` },
    { label: t('basis'), render: (a) => `<span class="mono">${esc(a.basis)}</span>` },
    { label: 'IP', render: (a) => `<span class="mono">${esc(a.ip)}</span>` },
  ];
  const today = AUDIT.filter((a) => a.at.getFullYear() === TODAY.getFullYear() && a.at.getMonth() === TODAY.getMonth()).length;
  return `<div class="page-h"><div><h1>${t('audit')}</h1><p>${esc(t('auditIntro'))}</p></div>
    <div class="card-a"><button class="btn" id="aExport">${icon('download', 15)} Excel</button></div></div>
    <div class="grid g4" style="margin-bottom:14px">
      ${kpi({ label: t('total'), value: num(AUDIT.length), sub: t('audit'), ic: 'audit', drill: 'audit' })}
      ${kpi({ label: t('thisMonth'), value: num(today), sub: date(TODAY), ic: 'clock' })}
      ${kpi({ label: t('bankConf'), value: num(AUDIT.filter(isBankConfirmation).length), sub: 'TXN', ic: 'bank', tone: 'ok', drill: 'audit?kind=confirm' })}
      ${kpi({ label: t('login'), value: num(AUDIT.filter((a) => a.kind === 'login').length), sub: t('login'), ic: 'lock', drill: 'audit?kind=login' })}
    </div>
    <section class="card"><div class="toolbar"><input class="inp grow" data-f="q" value="${esc(f.q)}" placeholder="${esc(t('search'))}">
      <select class="inp" data-f="kind">${opt('', t('all'), f.kind)}${KINDS.map((k) => opt(k, t('ak_' + k), f.kind)).join('')}</select></div>
      ${table(rows, cols, { page: S.pages.audit || 0, id: 'audit', size: 25 })}</section>`;
}
export function mount(el, rerender) {
  if (!can('audit')) return;
  wire(el, 'audit', rerender);
  el.querySelector('#aExport').addEventListener('click', () => downloadXLSX('audit-jurnali', [{ name: t('audit'), header: [t('h_time'), t('user'), t('actions'), t('h_kind'), t('object'), t('basis'), t('h_ip')], rows: rows.map((a) => [dtime(a.at), a.user === 'tizim' ? t('au_system') : a.user, shown(a.text), a.kind, a.obj, a.basis, a.ip]) }]));
}
