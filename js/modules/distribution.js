import { isClosed, districtSplit, voidAllocation, allocations as saved, allocationsFor, addAllocation, addObligation } from '../local-records.js';
import { t, mon } from '../i18n.js';
import { esc, num, icon, card, table, donut, short, date, toast, segmented } from '../ui.js';
import { S, can, log, bank, resetCache, societies, orgName, scopeType, scopeId } from '../store.js';
import { nthWorkday, distribute, RULES, AGG, MONTHS, TODAY, refreshDeadline } from '../data.js';
import { F, wire, opt } from './_common.js';

const HISTORY_MAX = 50; // newest first; the full list is in the transfers CSV export
const SRC = [['R-5.9', 's_society'], ['R-5.10', 's_regionDirect'], ['R-OTH', 's_regionOther'], ['R-NO', 's_regionFromSocieties'], ['R-SEP', 's_restricted']];
const COLORS = { region: '#2f8cff', center: '#e11d2a', society: '#1597e5', groups: '#c99a3e' };

export function render() {
  const f = F('distribution', { rule: 'R-5.9', amount: '10000000', ref: '' });
  if (!RULES.some(rule => rule.id === f.rule)) f.rule = 'R-5.9';
  const eligible = bank().filter(row => row.kind === "memberDues" && row.status === "matched");
  const receipt = eligible.find(row => row.id === f.ref);
  if (receipt) f.rule = receipt.society ? 'R-5.9' : 'R-5.10'; // a real receipt always shows the rule it was split by
  const amount = receipt?.amount ?? Math.max(0, Math.round(+String(f.amount).replace(/\D/g, '')) || 0);
  const prior = saved.find(a => a.ref === f.ref && !a.voided);
  const manual = prior && !prior.auto; // an automatic split may still be replaced by hand
  const rate = manual ? prior.rows.find(p => p.to === 'groups')?.pct : Number(f.groupRate ?? prior?.rows.find(p => p.to === 'groups')?.pct ?? 10);
  const res = distribute(amount, f.rule, rate);
  const rule = RULES.find((r) => r.id === f.rule);
  const already = manual ? prior : null;

  const result = res.blocked
    ? `<div class="note bad">${icon('alert', 16)}<span>${esc(t('blocked_' + res.blocked))}</span></div>`
    : `<div style="display:grid;grid-template-columns:auto 1fr;gap:20px;align-items:center">${donut(res.rows.map((r) => ({ v: r.sum, color: COLORS[r.to] })), { value: short(amount), label: t('total') })}
      <div>${res.rows.map((r) => `<div class="dist-row"><span><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${COLORS[r.to]};margin-right:10px"></i>${esc(t('to_' + r.to))}</span><span class="pc">${r.pct}%</span><span class="s">${num(r.sum)}</span></div>`).join('')}
      <div class="dist-row" style="border:0"><b>${t('total')}</b><span class="pc">100%</span><span class="s" style="color:${res.total === amount ? 'var(--ok)' : 'var(--red)'}">${num(res.total)} ${res.total === amount ? '✓' : '✗'}</span></div></div></div>
      ${rule.clarify ? `<div class="note warn">${icon('alert', 16)}<span>${t('clarify')}</span></div>` : ''}
      <div class="note">${icon('scale', 16)}<span>${t('check100')}. ${t('rounding')}. ${t('ruleVer')}: <b>${rule.ver}</b> · ${esc(rule.basis)} · ${date(TODAY)}</span></div>`;

  const calc = card(t('distribution'), `<div class="note ok" style="margin-top:-4px">${icon('check', 16)}<span>${esc(t('autoNote'))}${prior?.auto ? ' <b>' + esc(f.ref) + ': ' + esc(t('autoDone')) + ' · ' + date(prior.at) + '</b>' : ''}</span></div>
    <p class="muted small">${t('source')}</p>
    <div style="overflow-x:auto;margin-bottom:6px">${segmented('distRule', SRC.map(([id, k]) => [id, id === 'R-5.9' ? t('society') : id === 'R-5.10' ? t('region') : id === 'R-OTH' ? '10/90' : id === 'R-NO' ? '⛔ ' + t('obligation') : 'Grant']), f.rule)}</div>
    <p style="font-weight:600;margin:8px 0 12px">${esc(t(SRC.find((s) => s[0] === f.rule)[1]))}</p>
    <div class="grid g2"><label class="field"><span>${t('bank')} · TXN</span><select data-f="ref">${opt('', '—', f.ref)}${eligible.map(row => opt(row.id,row.id+' · '+row.payer+' · '+num(row.amount), f.ref)).join('')}</select></label><label class="field"><span>${t('amount')}</span><input data-f="amount" value="${esc(String(amount))}" ${receipt?'readonly':''}></label></div>
    ${rule.parts ? `<label class="field"><span>${esc(t("groupShare"))}</span><input id="groupRate" type="number" min="10" max="${f.rule === "R-5.9" ? 70 : 64}" step="any" value="${esc(String(rate))}" ${manual ? "readonly" : ""}></label>` : ""}
    ${receipt && rule.parts ? `<label class="field">${t('basis')}<input id="rateBasis" maxlength="180" value="${esc(manual ? prior.basis : f.rateBasis || '')}" ${manual?'readonly':''} required></label><label class="field">${t('validFrom')}<input id="rateDate" type="date" value="${esc(manual ? prior.effective : f.rateDate || '')}" ${manual?'readonly':''} required></label>` : ''}
    ${result}
    ${!res.blocked ? `<div class="card-a" style="margin-top:14px">${already ? `<div class="note bad" style="margin:0;flex:1">${icon('lock', 16)}<span>${esc(f.ref)}: ${t('blocked_redistribution').split(':')[0]} — ${date(already.at)}</span></div>`
    : can('edit') ? `<button class="btn primary" id="dSave" ${receipt && receipt.society && !isClosed(receipt.society,receipt.month) && f.rule === "R-5.9" ? "" : "disabled"}>${icon('check', 15)} ${t(prior?.auto ? 'resplit' : 'save')}</button>` : `<span class="muted small">${t('readOnly')}</span>`}</div>` : ''}`);

  const examples = card('Ustav · Tartib', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t('source')}</th><th>${t('ruleVer')}</th><th>${t('basis')}</th><th>%</th></tr></thead><tbody>
    ${RULES.map((r) => `<tr><td class="wrap">${esc(t(SRC.find((s) => s[0] === r.id)[1]))}</td><td class="mono">${r.ver}</td><td>${esc(r.basis)}</td><td>${r.parts ? r.parts.map(([key,pct]) => key === 'groups' ? '≥10' : key === (r.id === 'R-5.9' ? 'society' : 'region') ? '≤'+pct : pct).join('/') : '—'}</td></tr>`).join('')}</tbody></table></div>
    <div class="note">${icon('clock', 16)}<span>Soliqqa tortiladigan faoliyat daromadlari taqsimlashdan oldin soliqlar toʻlangan boʻlishi shart. Qoidalar oʻzgarsa, yangi versiya faqat kuchga kirgan sanadan qoʻllaniladi.</span></div>`);

  const last = MONTHS - 1;
  const rows = societies().map((s) => ({ s, base: Math.round(AGG[s.id].received[last]) })).map((r) => ({ ...r, d: districtSplit(r.base,[r.s.id],last) }));
  const tbl = card(`${t('distShare')} · ${mon(last)}`, table(rows, [
    { label: t('society'), render: (r) => `<b>${esc(r.s.name)}</b><br><small>${esc(orgName(r.s.region))}</small>` },
    { label: t('received'), cls: 'r', render: (r) => num(r.base) },
    ...['region', 'center', 'society', 'groups'].map((k, i) => ({ label: `${t('to_' + k).split(' ')[0]} ${['20%', '10%', '≤60%', '≥10%'][i]}`, cls: 'r', render: (r) => num(r.d[i].sum) })),
    { label: '∑', cls: 'r', render: (r) => (r.d.reduce((a, b) => a + b.sum, 0) === r.base ? '<span style="color:var(--ok)">✓</span>' : '✗') },
  ], { page: S.pages.dist || 0, id: 'dist', size: 12, rowDrill: (r) => [`bank?st=matched&soc=${r.s.id}&m=${last}`, `${r.s.name} · ${mon(last)}`] }));

  const mine = new Set(societies().map(soc => soc.id));
  const history = saved.filter(a => mine.has(a.society) || (!a.society && (scopeType() === 'republic' || scopeId() === a.region)));
  return `<div class="page-h"><div><h1>${t('distribution')}</h1><p>${t('rounding')}</p></div></div>
    <div class="grid g-main" style="margin-bottom:14px">${calc}${examples}</div>${tbl}
    ${history.length ? card(t('history'), `<ul class="timeline">${history.slice(0, HISTORY_MAX).map((s) => `<li>${esc(s.ref)} — ${num(s.amount)} ${t('sum')} · ${s.rule}${s.auto ? ' · ' + esc(t('auto')) : ''}<span>${date(s.at)} · ${esc(s.user)} · ${esc(s.basis||'—')} · ${esc(s.effective||'—')} · ${s.rows.find(p=>p.to==='groups')?.pct ?? '—'}% ${s.voided?esc(t('voided')):''}</span><a href="#/transfers?st=all&q=${encodeURIComponent(s.ref)}">${t("transfers")}</a></li>`).join('')}</ul>${history.length > HISTORY_MAX ? `<p class="muted small">${HISTORY_MAX} / ${history.length}</p>` : ''}`, { cls: '' }) : ''}`;
}

export function mount(el, rerender) {
  wire(el, 'distribution', rerender, ({ name, value }) => { if (name === 'distRule') { F('distribution').rule = value; rerender(); } });
  for(const [id,key] of [['rateBasis','rateBasis'],['rateDate','rateDate']]){const field=el.querySelector('#'+id);if(field)field.oninput=()=>{F('distribution')[key]=field.value;};}
  const rateField = el.querySelector('#groupRate');
  if (rateField) rateField.onchange = () => { F('distribution').groupRate = rateField.value; rerender(); };
  const b = el.querySelector('#dSave');
  if (b) b.addEventListener('click', () => {
    if (!can('edit')) return;
    const f = F('distribution');
    const receipt = bank().find(row => row.id === f.ref && row.kind === 'memberDues' && row.status === 'matched');
    const current = saved.find(a => a.ref === receipt?.id && !a.voided);
    if (!receipt || !receipt.society || f.rule !== 'R-5.9' || (current && !current.auto) || isClosed(receipt.society,receipt.month)) return;
    const basis=el.querySelector('#rateBasis'),dateField=el.querySelector('#rateDate');
    if(!basis?.reportValidity()||!dateField?.reportValidity()||!basis.value.trim())return;
    if(new Date(dateField.value+'T00:00:00')>receipt.date){toast(t('validFrom'),'bad');return;}
    const priorCount=allocationsFor(receipt.id).length;
    const allocationId=priorCount?receipt.id+'-v'+(priorCount+1):receipt.id;
    const split = distribute(receipt.amount, f.rule, Number(f.groupRate ?? 10)).rows;
    if (!split.length) return;
    if (current && !voidAllocation(current, basis.value.trim())) { toast(t('resplitPaid'), 'bad'); return; }
    addAllocation({ id: allocationId, basis:basis.value.trim(), effective:dateField.value, ref: receipt.id, society:receipt.society, month:receipt.month, amount:receipt.amount, rule:f.rule, rows:split, at:new Date(), user:S.role.user });
    const dueDate = nthWorkday(receipt.month, 5);
    for (const part of split.filter(p => ['region','center'].includes(p.to) && p.sum > 0)) {
      addObligation(refreshDeadline({allocationId,id:allocationId+'-'+part.to, from:receipt.society, to:part.to === 'center' ? 'CENTER' : receipt.region,
        kind:'society', month:receipt.month, rule:f.rule, amount:part.sum, pct:part.pct, base:receipt.amount, dueDate, paid:0, orderDate:null, status:'pending'}));
    }
    resetCache();
    log('rule', `Ajratma hisoblandi (${f.rule})`, f.ref, f.rule);
    toast(t('actionLogged')); rerender();
  });
}
