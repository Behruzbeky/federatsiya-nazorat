import { t } from '../i18n.js';
import { esc,card,drawer,closeDrawer } from '../ui.js';
import { societies,regionName,can,log } from '../store.js';
import { districtContacts } from '../local-records.js';
import {actions,wireCard} from '../contact-card.js';
import { F,opt,wire } from './_common.js';

function selection(){
  const orgs=societies(), f=F('contacts',{soc:orgs[0]?.id});
  const org=orgs.find(o=>o.id===f.soc)||orgs[0];
  return {org,orgs,person:districtContacts.find(x=>x.id===org?.id)||{}};
}
export function render(){
  const {org,orgs,person}=selection();
  if(!org)return t('noData');
  return `<div class="page-h"><h1>${t('contacts')}</h1></div>
  <label class="field">${t('society')}<select data-f="soc">${orgs.map(o=>opt(o.id,o.name+' · '+regionName(o.region),org.id)).join('')}</select></label>
  ${card(org.name,`<dl class="kv">${['officer','phone','email','workAddress'].map(k=>'<dt>'+t(k)+'</dt><dd>'+esc(person[k]||'—')+'</dd>').join('')}</dl>
    ${actions(person)}${can('edit')?'<button class="btn" id="orgEdit">'+t('contactInfo')+'</button>':''}`)}`;
}
export function mount(el,rerender){
  wire(el,'contacts',rerender);
  const {org,person}=selection();if(!org)return;
  wireCard(el,person,person.officer||org.name,org.name);
  const edit=el.querySelector('#orgEdit');if(!edit)return;
  edit.onclick=()=>{
    drawer(org.name,`<form id="orgContactForm">${['officer','phone','email','workAddress'].map(k=>'<label class="field">'+t(k)+'<input name="'+k+'" maxlength="180" type="'+(k==='email'?'email':k==='phone'?'tel':'text')+'" value="'+esc(person[k]||'')+'"></label>').join('')}<button class="btn primary">${t('save')}</button></form>`);
    document.querySelector('#orgContactForm').onsubmit=e=>{
      e.preventDefault();if(!can('edit'))return;const values=Object.fromEntries(new FormData(e.currentTarget));
      if(!person.id){person.id=org.id;districtContacts.push(person);}
      for(const [k,v] of Object.entries(values))person[k]=v.trim();
      log('register',t('contactInfo'),org.id);closeDrawer();rerender();
    };
  };
}
