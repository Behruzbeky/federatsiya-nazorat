import {t,mon} from '../i18n.js';
import {societies,bank,obligations,can,canReopen,S,log} from '../store.js';
import {MONTHS,YEAR,AGG,monthEnded,LAST_ENDED} from '../data.js';
import {closings, closingFor} from '../local-records.js';
import {F,opt,wire} from './_common.js';
import {esc,num,card,toast} from '../ui.js';

function selection(){
  const orgs=societies();
  const f=F('reconciliation',{soc:orgs[0]?.id,m:String(Math.max(0,LAST_ENDED))});
  const org=orgs.find(o=>o.id===f.soc)||orgs[0], month=Number(f.m);
  if(!org)return {};
  // rows on this account that were assigned to the association (region set, no society) are not this society's
  // the financial year shown: a receipt of the same month a year earlier is not this month's
  const rows=bank().filter(r=>r.month===month && (!(r.date instanceof Date) || r.date.getFullYear()===YEAR) && r.status!=='duplicate' && (r.society===org.id || !r.society && !r.region && r.account===org.account));
  const sum=rs=>rs.reduce((s,r)=>s+r.amount,0);
  const dues=sum(rows.filter(r=>r.status==='matched' && (!r.kind || r.kind==='memberDues')));
  const unclear=rows.filter(r=>r.status==='unclear');
  const obs=obligations().filter(o=>o.from===org.id && o.month===month);
  const stats={total:sum(rows),dues,unclear:sum(unclear),other:sum(rows)-dues-sum(unclear),allocated:sum(obs),paid:obs.reduce((s,o)=>s+o.paid,0)};
  const closed=closingFor(org.id, month);
  return {org,month,rows,stats,closed,unclear};
}
export function render(){
  const {org,month,rows,stats,closed}=selection();
  if(!org)return t('noData');
  const s=closed?.stats||stats;
  const fields=[['total',s.total],['memberDues',s.dues],['otherReceipt',s.other],['unclear',s.unclear],['obligation',s.allocated],['paid',s.paid],['left',s.allocated-s.paid]];
  return `<div class="page-h"><h1>${t('reconciliation')}</h1></div><div class="toolbar">
  <select class="inp" data-f="soc">${societies().map(o=>opt(o.id,o.name,org.id)).join('')}</select>
  <select class="inp" data-f="m">${Array.from({length:MONTHS},(_,i)=>opt(i,mon(i)+' '+YEAR,month)).join('')}</select>
  <span>${t('account')}: ${esc(org.account)}</span></div>
  ${card(t('reconciliation'),`<dl class="kv">${fields.map(([k,v])=>'<dt>'+t(k)+'</dt><dd>'+num(v)+'</dd>').join('')}</dl>
    <a class="btn" href="#/bank?soc=${encodeURIComponent(org.id)}&m=${month}">${t('bankRows')} (${rows.length})</a>
    <a class="btn" href="#/transfers?st=all&soc=${encodeURIComponent(org.id)}&m=${month}">${t('transfers')}</a>
    ${!closed&&!monthEnded(month)?'<div class="note warn"><span>'+esc(t('monthOpen',{m:mon(month)}))+'</span></div>':`<form id="periodAction"><p>${closed?t('periodLocked')+' · '+esc(closed.user)+' · '+closed.at.toLocaleDateString():t('noClosure')}</p>
    <label class="field">${t('controlTotal')}<input name="control" type="number" min="0" step="0.01" required value="${closed?.control??''}" ${closed?'readonly':''}></label>
    <p id="variance" aria-live="polite"></p>${closed?'<label class="field">'+t('reason')+'<input name="reason" required></label>':''}
    ${(closed?canReopen():can('approve'))?'<button class="btn primary">'+t(closed?'reopenPeriod':'closePeriod')+'</button>':''}</form>`}`)}`;
}
export function mount(el,rerender){
  wire(el,'reconciliation',rerender);const form=el.querySelector('#periodAction');if(!form)return;
  const {org,month,stats,closed,unclear}=selection();
  form.elements.control.oninput=()=>{el.querySelector('#variance').textContent=t('k_discrep')+': '+num(Number(form.elements.control.value)-stats.total);};
  form.onsubmit=e=>{
    e.preventDefault();if(closed?!canReopen():!can('approve'))return;
    const control=form.elements.control.valueAsNumber;
    if(closed){const reason=form.elements.reason.value.trim();if(!reason)return;closed.reopened={at:new Date(),user:S.role.user,reason};log('register',t('reopenPeriod'),closed.id,reason);}
    else{
      if(!monthEnded(month)){toast(t('monthOpen',{m:mon(month)}),'bad');return;}
      const incomplete=selection().rows.some(r=>r.payroll?.length && Math.abs(r.amount-r.payroll.reduce((n,l)=>n+l.amount,0))>=0.005);
      if(incomplete || unclear.length || Math.abs(control-stats.total)>=0.005 || Math.abs(AGG[org.id].received[month]-stats.dues)>=0.005){toast(t('resolveFirst'),'bad');return;}
      const c={id:crypto.randomUUID(),society:org.id,account:org.account,year:YEAR,month,control,stats,at:new Date(),user:S.role.user};
      closings.unshift(c);log('register',t('closePeriod'),c.id,org.name+' · '+mon(month)+' · '+control);
    }
    rerender();toast(t(closed?'periodReopened':'periodClosedOk',{m:mon(month),o:org.name}));
  };
}
