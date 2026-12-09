import { t } from '../i18n.js';
import { drawer, closeDrawer, esc, num, toast } from '../ui.js';
import { bank, members, societies, S, log, resetCache, can, scopeType, scopeId, regionName } from '../store.js';
import { AGG, OBLIGATIONS, MEMBERS, REGIONS, byId, memberDebt } from '../data.js';
import { allocations, isClosed, autoAllocate, DEDUCTION_RE } from '../local-records.js';
import { opt } from './_common.js';

const categories = ['memberDues','sponsor','grant','aid','loanAid','otherReceipt'];
const directRegions = () => scopeType() === 'republic' ? REGIONS : scopeType() === 'region' ? REGIONS.filter(g => g.id === scopeId()) : [];
const balance = r => Math.round((r.amount - (r.payroll || []).reduce((s,l)=>s+l.amount,0))*100)/100;
export function receiptActions(r) {
  if (!can('edit') || !r.kind || r.status !== 'matched' || isClosed(r.society,r.month)) return '';
  return (r.kind === 'memberDues' && r.society ? '<button class="btn sm" data-pay="'+esc(r.id)+'">'+t('payroll')+'</button>' : '') +
    '<button class="btn sm" data-fix="'+esc(r.id)+'">'+t('correct')+'</button>';
}

function payroll(r, rerender) {
  const selected = members().filter(m=>m.society === r.society);
  const period = r.date.getFullYear()+'-'+String(r.month+1).padStart(2,'0');
  const lines = r.payroll || [];
  drawer(t('payroll')+' · '+r.id,`<p>${esc(r.payer)} · ${period} · ${num(r.amount)} ${t('sum')}</p>
    <p><strong>${t('unassigned')}: ${num(balance(r))}</strong></p>
    <ul>${lines.map(l=>'<li>'+esc(l.card)+' · '+esc(l.name)+' · '+num(l.amount)+' · '+esc(l.period)+' · '+esc(l.consent)+' ('+esc(l.from)+' – '+esc(l.to||'…')+') <button class="btn sm" data-remove="'+esc(l.member)+'" data-period="'+esc(l.period)+'">'+t('removeLine')+'</button></li>').join('')}</ul>
    <form id="payrollLine"><label class="field">${t('cardNo')}<input name="card" list="payrollMembers" required><datalist id="payrollMembers">${selected.map(m=>'<option value="'+esc(m.cardNo)+'">'+esc(m.name)+'</option>').join('')}</datalist></label>
    <label class="field">${t('period')}<input type="month" name="period" value="${period}" required></label>
    <label class="field">${t('amount')}<input name="amount" type="number" step="0.01" min="0.01" max="${balance(r)}" required></label>
    <label class="field">${t('consent')}<input name="consent" required maxlength="160"></label>
    <label class="field">${t('validFrom')}<input name="from" type="date" required></label>
    <label class="field">${t('validTo')}<input name="to" type="date"></label>
    <button class="btn primary" ${balance(r)<=0?'disabled':''}>${t('add')}</button></form>`);
  document.querySelectorAll('.dr-body [data-remove]').forEach(button=>button.onclick=()=>{
    const index=lines.findIndex(l=>l.member===button.dataset.remove && l.period===button.dataset.period);
    if(index<0 || isClosed(r.society,r.month))return;
    const reason=window.prompt(t('reason'))?.trim();if(!reason)return;
    const [line]=lines.splice(index,1), m=MEMBERS.find(m=>m.id===line.member);
    if(m)m.payrollCredit=Math.max(0,Math.round(((m.payrollCredit||0)-line.amount)*100)/100);
    (r.payrollHistory ||= []).push({line,reason,user:S.role.user,at:new Date()});
    log('register',t('removeLine'),r.id,line.card+' · '+line.amount+' · '+reason);
    resetCache();rerender();payroll(r,rerender);
  });
  const form=document.querySelector('#payrollLine');
  form.onsubmit=e=>{
    e.preventDefault();
    const f=Object.fromEntries(new FormData(form)), m=selected.find(m=>m.cardNo===f.card.trim().toUpperCase());
    const amount=Number(f.amount);
    if (!m || !f.consent.trim() || amount<=0 || amount>balance(r) || f.from.slice(0,7)>f.period || (f.to && (f.to<f.from || f.to.slice(0,7)<f.period)) || lines.some(l=>l.member===m.id && l.period===f.period)) {toast(t('invalidRow'),'bad');return;}
    const entry={member:m.id,card:m.cardNo,name:m.name,amount,period:f.period,consent:f.consent.trim(),from:f.from,to:f.to};
    const owed=memberDebt(m), extra=Math.round((amount-owed)*100)/100;
    (r.payroll ||= []).push(entry);
    m.payrollCredit=Math.round(((m.payrollCredit||0)+amount)*100)/100;
    log('register',t('payroll'),r.id,m.cardNo+' · '+amount+' · '+entry.consent);
    resetCache();rerender();payroll(r,rerender);
    if(extra>0) toast(t('advanceKept',{n:num(extra)}),'warn'); // more than owed: kept as the member's advance, not lost
  };
}

function correction(r, rerender) {
  const a=allocations.find(a=>a.ref===r.id && !a.voided);
  const obligations=a ? OBLIGATIONS.filter(o=>o.allocationId===a.id || (!o.allocationId && a.id===r.id && ['region','center'].some(k=>o.id===r.id+'-'+k))) : [];
  drawer(t('correct')+' · '+r.id,`<p>${esc(r.payer)} · ${num(r.amount)} · ${esc(t(r.kind))}</p>
    <p>${t('reversalHint')} ${t('paid')}: ${num(obligations.reduce((s,o)=>s+o.paid,0))}</p>
    <form id="fixReceipt"><label class="field">${t('society')}<select name="society">${societies().map(s=>opt(s.id,s.name,r.society)).join('')}${directRegions().map(g=>opt(g.id,t('to_region')+' — '+regionName(g.id)+' (36%)',r.society?'':r.region)).join('')}</select></label>
    <label class="field">${t('kind')}<select name="kind">${categories.map(k=>opt(k,t(k),r.kind)).join('')}</select></label>
    <label class="field">${t('reason')}<input name="reason" required maxlength="200"></label><button class="btn primary">${t('save')}</button></form>
    <ul>${(r.corrections||[]).map(c=>'<li>'+esc(c.at.toLocaleDateString())+' · '+esc(c.user)+' · '+esc(c.reason)+'</li>').join('')}</ul>`);
  document.querySelector('#fixReceipt').onsubmit=e=>{
    e.preventDefault(); const f=Object.fromEntries(new FormData(e.currentTarget));
    // 1) validate everything first: nothing is changed unless the whole correction can be applied
    const org=byId[f.society];
    const allowed=org && (org.societies ? directRegions().includes(org) : societies().includes(org));
    if(!allowed || !categories.includes(f.kind) || !f.reason.trim()){toast(t('invalidRow'),'bad');return;}
    if(f.kind==='memberDues' && DEDUCTION_RE.test(r.purpose||'')){toast(t('deductionNoSplit'),'bad');return;}
    const target=org.societies ? {society:'',region:org.id} : {society:org.id,region:org.region};
    if(target.society===r.society && target.region===r.region && f.kind===r.kind) return;
    if((target.society && isClosed(target.society,r.month)) || (r.society && isClosed(r.society,r.month))){toast(t('periodLocked'),'bad');return;}
    // money already transferred under the current split must not be demanded twice: correct the transfer first
    if(obligations.some(o=>o.paid>0)){toast(t('resplitPaid'),'bad');return;}
    // 2) apply
    // the earlier payroll lines are summed up, not copied: they name another society's members
    const old={society:r.society,region:r.region,kind:r.kind,payroll:r.payroll||[]};
    const oldShown={society:old.society,region:old.region,kind:old.kind,payrollLines:old.payroll.length,payrollSum:Math.round(old.payroll.reduce((n,l)=>n+l.amount,0)*100)/100};
    for(const l of old.payroll){const m=MEMBERS.find(m=>m.id===l.member);if(m)m.payrollCredit=Math.max(0,Math.round(((m.payrollCredit||0)-l.amount)*100)/100);}
    r.payroll=[];
    if(a){a.voided=true; a.voidReason=f.reason; for(const o of obligations){o.originalAmount=o.amount;o.amount=0;o.status='voided';o.overdueDays=0;}}
    if(old.kind==='memberDues' && old.society) AGG[old.society].received[r.month]-=r.amount;
    r.society=target.society;r.region=target.region;r.kind=f.kind;
    if(r.kind==='memberDues' && r.society) AGG[r.society].received[r.month]+=r.amount;
    (r.corrections ||= []).push({at:new Date(),user:S.role.user,reason:f.reason,old:oldShown,society:r.society,region:r.region,kind:r.kind});
    log('confirm',t('correct')+' · '+t(old.kind)+' → '+t(r.kind),r.id,(old.society||old.region)+' → '+(r.society||r.region)+' · '+f.reason);
    const split=autoAllocate(r,S.role.user);
    if(split) log('rule',`Ajratma avtomatik hisoblandi (${split.rule})`,r.id,split.basis);
    resetCache();closeDrawer();rerender();
  };
}

export function mountReceiptActions(el,rerender) {
  el.addEventListener('click',e=>{
    const b=e.target.closest('[data-pay],[data-fix]');if(!b || !can('edit')) return;
    const r=bank().find(r=>r.id===(b.dataset.pay||b.dataset.fix) && r.status==='matched');
    if(!r || isClosed(r.society,r.month))return;
    if(b.dataset.pay) payroll(r,rerender);else correction(r,rerender);
  });
}
