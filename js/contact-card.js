import {t} from './i18n.js';
import {esc} from './ui.js';

function channels(person) {
  const raw=(person.phone||'').trim();
  const phone=/^\+?[\d\s()-]+$/.test(raw) ? raw.replace(/[\s()-]/g,'') : '';
  const email=(person.email||'').trim();
  return {phone:/^\+?\d{7,15}$/.test(phone)?phone:'',email:/^[^\s@<>?&#]+@[^\s@<>?&#]+\.[^\s@<>?&#]+$/.test(email)?email:''};
}
export function actions(person) {
  const {phone,email}=channels(person);
  if(!phone&&!email)return '<p class="muted small">'+esc(t('noContacts'))+'</p>';
  return '<div class="card-a">'+
    (phone?'<a class="btn" href="tel:'+esc(phone)+'">'+esc(t('call'))+' · '+esc(phone)+'</a>':'')+
    (email?'<a class="btn" href="mailto:'+esc(encodeURIComponent(email).replace('%40','@'))+'">'+esc(t('mail'))+'</a>':'')+
    '<button type="button" class="btn" data-vcard>'+esc(t('vcard'))+'</button></div>';
}
export function wireCard(root,person,name,org) {
  const button=root?.querySelector('[data-vcard]');if(!button)return;
  button.onclick=()=>{
    const {phone,email}=channels(person);
    const clean=v=>String(v||'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[,;]/g,c=>'\\'+c);
    const lines=['BEGIN:VCARD','VERSION:3.0','FN:'+clean(name),'N:'+clean(name)+';;;;','ORG:'+clean(org)];
    if(phone)lines.push('TEL;TYPE=WORK:'+clean(phone));
    if(email)lines.push('EMAIL:'+clean(email));
    lines.push('END:VCARD','');
    const url=URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/vcard;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='contact.vcf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
