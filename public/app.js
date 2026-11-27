import { languages } from './i18n.js';
import { api,avatar,badge,btn,day,desk,dialog,director,e,errorText,field,form,icon,modal,query,state,t,toast } from './ui.js';
import { loadPage,renderPage,menuGroups } from './pages.js';
import { openAction,submitOperation } from './forms.js';
import { openCurrencyConverter } from './currency.js';
import { attachCalendarSelection } from './calendar-selection.js';
import { attachDataImport } from './data-import.js';

const app=document.querySelector('#app');
attachDataImport(app);
const calendarSelection=attachCalendarSelection(value=>{
  openAction('bookingNew',{value:JSON.stringify(value)}).catch(error=>toast(errorText(error),true));
});
const prefix={director:'director',admin:'admin',cook:'kitchen',housekeeping:'housekeeping'};
const brand='<span><img src="/logo.svg" alt=""></span>';
const navIcons={dashboard:'grid',calendar:'calendar',reservations:'bookmark',guests:'users',rooms:'bed',housekeeping:'spark',
  kitchen:'kitchen',finance:'wallet',debts:'list',shifts:'clock',employees:'users',schedules:'calendar',contacts:'phone',
  settings:'gear',audit:'doc',notifications:'bell',profile:'user',insights:'trend',reviews:'star',messages:'chat',integrations:'plug'};
export const pathFor=page=>['profile','notifications'].includes(page)?'/'+page:'/'+prefix[state.session?.role]+'/'+page;
function nav(page,mobile=false){
  const label=mobile&&page==='reservations'?'reservations':page;
  return '<a class="nav-item'+(page===state.page?' current':'')+'" href="'+pathFor(page)+'" data-nav="'+page+'" title="'+e(t(page))+'"'+
    (page===state.page?' aria-current="page"':'')+'>'+icon(navIcons[page]??'grid')+'<span>'+e(t(label))+'</span></a>';
}
function language(full=false){
  const options={ru:'RU',en:'EN',uz:'UZ'};
  return '<label class="lang-pick">'+icon('globe')+'<select aria-label="'+e(t('language'))+'" data-language>'+
    languages.map(x=>'<option value="'+x+'"'+(state.lang===x?' selected':'')+'>'+e(full?t('language'+x.toUpperCase()):options[x])+'</option>').join('')+'</select></label>';
}
function branding({address=false}={}){
  return '<a href="/" class="brand">'+brand+'<div>TOPCHAN OS<small>'+e(t('subtitle'))+'</small>'+
    (address?'<small class="brand-address">Mirobod, 8 mart, <span>104 uy</span></small>':'')+'</div></a>';
}
function login(){
  const must=state.session?.mustChange;
  const demo=state.demo?'<div class="demo-login"><div class="row">'+badge('demo')+'<span class="hint">'+e(t('demoExplain'))+'</span></div><div class="row">'+
    [['director','director'],['admin','frontdesk'],['cook','kitchen'],['housekeeping','cleaning']].map(([label,user])=>btn(label,'fillDemo',{value:user,style:'quiet'})).join('')+'</div></div>':'';
  const passwordInput='<label class="field"><span>'+e(t('password'))+'</span><span class="password-wrap">'+
    '<input type="password" name="password" autocomplete="current-password" required>'+btn('password','showPassword',{iconOnly:true,glyph:'eye'})+'</span></label>';
  app.innerHTML='<div class="login-layout"><aside class="login-side">'+branding()+'<div class="logo-display"><img src="/logo.svg" alt=""><h1>Topchan Hostel</h1><p>'+e(t('subtitle'))+
    '</p></div><div class="row login-location">'+icon('pin')+'Tashkent, Uzbekistan</div></aside><main class="login-pane">'+language(true)+'<div class="login-card">'+branding()+
    '<div><h1>'+e(t(must?'changePassword':'welcome'))+'</h1><p class="muted">'+e(t(must?state.session.name:'signInHint'))+'</p></div>'+
    (must?form('initialPassword',field('current','currentPassword','',{type:'password',required:true,wide:true})+
      field('password','newPassword','',{type:'password',required:true,wide:true}),'changePassword')+btn('logout','logout',{glyph:'exit'})
      :'<form data-form="login">'+field('username','username','',{required:true,auto:'username'})+passwordInput+
       '<div class="row between">'+field('remember','remember',false,{type:'checkbox'})+btn('forgot','forgot',{style:'flat limit'})+'</div><div class="form-error" role="alert"></div>'+
       btn('signIn','',{style:'primary full',type:'submit',glyph:'in'})+'</form>'+demo)+'</div></main></div>';
}
function shell(content){
  const u=state.session;
  const groups=menuGroups();
  const main=desk()?['dashboard','calendar','reservations','housekeeping']:u.role==='cook'?['dashboard','notifications']:['dashboard','housekeeping','notifications'];
  const search=desk()?'<form class="searchbox" data-form="globalSearch">'+icon('search')+
    '<input type="search" name="q" placeholder="'+e(t('search'))+'" aria-label="'+e(t('search'))+'"><span class="keycap">/</span></form>':'';
  const sidebar='<aside class="sidebar" aria-label="'+e(t('menu'))+'">'+branding({address:true})+'<div class="property-tag">'+icon('house')+
    '<span>Topchan Hostel<small>Tashkent, UZ</small></span></div>'+
    Object.entries(groups).map(([label,pages])=>'<nav class="nav-group" aria-label="'+e(t(label))+'"><div class="nav-label">'+e(t(label))+'</div>'+
       pages.map(p=>nav(p)).join('')+'</nav>').join('')+'<div class="sidebar-foot">'+
    (state.demo?'<div class="demo-badge" title="'+e(t('demoExplain'))+'">'+icon('circle')+e(t('demo'))+'</div>':'')+
    nav('profile')+'<button class="nav-item btn flat full" data-action="logout" title="'+e(t('logout'))+'">'+icon('exit')+'<span>'+e(t('logout'))+'</span></button></div></aside>';
  app.innerHTML='<div class="frame'+(state.compact?' compact':'')+(state.menu?' nav-open':'')+'">'+sidebar+
    '<div class="workspace"><header class="topbar"><div class="header-left">'+
    btn('collapse','collapse',{glyph:'panel',iconOnly:true,style:'flat desktop-only'})+
    '<a class="mobile-brand" href="'+pathFor('dashboard')+'" data-nav="dashboard" aria-label="'+e(t('dashboard'))+'"><img src="/logo.svg" alt=""></a>'+search+
    '</div><div class="header-right">'+language()+btn('assistant','assistant',{glyph:'chat',iconOnly:true,style:'flat desktop-only'})+btn('notifications','notifications',{glyph:'bell',iconOnly:true,style:'flat'})+
    '<div class="header-divider"></div><a class="identity" href="/profile" data-nav="profile">'+avatar(u.name)+
    '<span>'+e(u.name)+'<small>'+e(t(u.role))+'</small></span></a></div></header><div id="connectivity"></div>'+
    (state.demo?'<div class="environment">'+e(t('demo'))+' <span>'+e(t('demoExplain'))+'</span></div>':
      '<div class="environment operating">'+e(t('operatingMode'))+'</div>')+
    '<main class="page'+(state.page==='calendar'?' page-calendar':'')+'" id="main">'+content+'</main></div><nav class="mobile-nav" aria-label="'+e(t('menu'))+'">'+
    main.map(p=>nav(p,true)).join('')+'<button class="nav-item btn flat" data-action="menu">'+icon('menu')+
    '<span>'+e(t('menu'))+'</span></button></nav></div>';
  connectivity();
}
function connectivity(){
  const el=document.querySelector('#connectivity');
  if(el) el.textContent=navigator.onLine?'':t('offline');
}
function route(){
  const parts=location.pathname.split('/').filter(Boolean);
  if(!state.session || state.session.mustChange){
    if(location.pathname!=='/login') history.replaceState({},'','/login');
    return;
  }
  const allowed=[...Object.values(menuGroups()).flat(),'profile','notifications'];
  let page=parts.length===1&&['profile','notifications'].includes(parts[0])?parts[0]:parts[0]===prefix[state.session.role]?parts[1]:'dashboard';
  if(!allowed.includes(page)) page='dashboard';
  state.page=page;
  if(location.pathname!==pathFor(page)) history.replaceState({},'',pathFor(page));
}
let serial=0;
async function refresh({preserve=false}={}) {
  calendarSelection.cancel();
  document.documentElement.lang=state.lang;
  if(!state.session||state.session.mustChange){login();return;}
  const seq=++serial;
  if(!preserve) shell('<div class="empty" role="status">'+e(t('loading'))+'</div>');
  try{
    const d=await loadPage();
    if(seq!==serial) return;
    const viewport=document.querySelector('.calendar-scroll');
    const keepCalendarPosition=state.page==='calendar'&&viewport&&state.data?.start===d.start&&state.data?.span===d.span;
    const scroll=keepCalendarPosition?{left:viewport.scrollLeft,top:viewport.scrollTop}:null;
    state.data=d;
    const content=renderPage(d);
    const main=document.querySelector('#main');
    if(main) main.innerHTML=content; else shell(content);
    if(scroll) document.querySelector('.calendar-scroll')?.scrollTo(scroll);
  }catch(error){
    if(seq!==serial) return;
    if(error.status===401){state.session=null;route();login();return;}
    const content='<div class="inline-error" role="alert">'+e(errorText(error))+'</div><p>'+btn('retry','retry')+'</p>';
    const main=document.querySelector('#main');
    if(main) main.innerHTML=content;else shell(content);
  }
}
export function go(page,filters){
  if(dialog().open) dialog().close();
  state.menu=false;
  if(filters) state.filters[page]=filters;
  if(location.pathname!==pathFor(page)) history.pushState({},'',pathFor(page));
  route();
  window.scrollTo(0,0);
  return refresh();
}
function saveLanguage(languageValue){
  state.lang=languageValue;
  localStorage.setItem('topchan-language',state.lang);
}
async function boot(){
  try{
    const result=await api('session');
    state.session=result.user;
    state.demo=result.demo;
    const preference=localStorage.getItem('topchan-language');
    state.lang=state.session?.language??(languages.includes(preference)?preference:'ru');
    route();
    await refresh();
  }catch(error){
    app.innerHTML='<main class="boot"><img src="/logo.svg" width="48" height="48" alt=""><div class="inline-error">'+e(errorText(error))+'</div>'+btn('retry','boot')+'</main>';
  }
}
window.addEventListener('popstate',()=>{state.menu=false;route();refresh();});
window.addEventListener('online',connectivity);
window.addEventListener('offline',connectivity);
setInterval(()=>{
  if(!state.session||state.session.mustChange||document.hidden||dialog().open||!navigator.onLine) return;
  const actionable=document.activeElement?.matches('input,select,textarea');
  if(!actionable&&(state.page==='integrations'||state.page==='housekeeping'||state.session.role==='cook'&&state.page==='dashboard'||
    state.session.role==='housekeeping'&&state.page==='dashboard')) refresh({preserve:true});
},20000);
document.addEventListener('keydown',event=>{
  if(event.key==='/'&&!dialog().open&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){
    const input=document.querySelector('.searchbox input');if(input){event.preventDefault();input.focus();}
  }
  if(event.key==='Escape'&&state.menu){state.menu=false;document.querySelector('.frame')?.classList.remove('nav-open');}
});
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-nav],[data-action]');
  if(!target||target.disabled) return;
  if(event.ctrlKey||event.metaKey||event.shiftKey) {if(target.tagName==='A') return;}
  if(target.dataset.nav){event.preventDefault();return go(target.dataset.nav);}
  const {action,id,value}=target.dataset;
  if(target.tagName==='BUTTON') event.preventDefault();
  try{
    if(action==='retry') return refresh();
    if(action==='boot') return boot();
    if(action==='closeModal') return dialog().close();
    if(action==='logout'){
      await api('logout','POST');state.session=null;state.filters={};state.data=null;route();return refresh();
    }
    if(action==='fillDemo'){
      if(!state.demo) return;
      const loginForm=document.querySelector('[data-form=login]');
      loginForm.elements.username.value=value;
      loginForm.elements.password.value='Topchan-demo-2026!';
      loginForm.elements.username.focus();
      return;
    }
    if(action==='showPassword'){
      const input=target.closest('.password-wrap').querySelector('input');
      input.type=input.type==='password'?'text':'password';return;
    }
    if(action==='forgot') return modal('forgot','<p>'+e(t('forgotHint'))+'</p>');
    if(action==='collapse'||action==='menu'){
      const key=action==='collapse'?'compact':'menu';
      state[key]=!state[key];document.querySelector('.frame')?.classList.toggle(action==='collapse'?'compact':'nav-open',state[key]);return;
    }
    if(action==='notifications') return go('notifications');
    if(action==='currencyConverter') return await openCurrencyConverter();
    if(action==='activity'){state.activity=value;return refresh({preserve:true});}
    if(action==='go') return go(value);
    if(action==='calendarGroup'){
      calendarSelection.cancel();
      const expanded=target.getAttribute('aria-expanded')==='true';
      if(expanded) state.calendarCollapsed.add(value);
      else state.calendarCollapsed.delete(value);
      target.setAttribute('aria-expanded',String(!expanded));
      for(const row of target.closest('[data-calendar-group]').querySelectorAll('[data-calendar-unit],[data-calendar-archived]')) row.hidden=expanded;
      return;
    }
    if(action==='filterClick'){
      state.filters[state.page]={...state.filters[state.page],...JSON.parse(value)};
      return refresh({preserve:true});
    }
    if(action==='print') return print();
    if(action==='read'){
      await api('notifications/read','POST',{keys:state.data.items.map(x=>x.key)});return refresh({preserve:true});
    }
    await openAction(action,{id,value,refresh,go});
  }catch(error){toast(errorText(error),true);}
});
document.addEventListener('change',async event=>{
  if(event.target.matches('[data-language]')){
    const value=event.target.value;
    try{if(state.session) state.session=(await api('profile','PATCH',{language:value})).user;saveLanguage(value);await refresh();}
    catch(error){toast(errorText(error),true);}
  }
});
document.addEventListener('submit',async event=>{
  const f=event.target;
  if(!f.matches('[data-form]')) return;
  event.preventDefault();
  const type=f.dataset.form;
  const values=Object.fromEntries(new FormData(f));
  const errorBox=f.querySelector('.form-error');
  const submit=f.querySelector('[type=submit]');
  if(submit?.disabled) return;
  if(errorBox) errorBox.innerHTML='';
  if(submit) submit.disabled=true;
  try{
    if(type==='login'){
      const signed=await api('login','POST',{...values,remember:!!values.remember});
      state.session=signed.user;state.demo=signed.demo;saveLanguage(signed.user.language);route();return refresh();
    }
    if(type==='initialPassword'){
      state.session=(await api('password','POST',values)).user;route();return refresh();
    }
    if(type==='globalSearch') return go('reservations',{q:values.q});
    if(type==='filters'){
      state.filters[state.page]=values;
      return refresh({preserve:true});
    }
    await submitOperation(type,f,values,{refresh,go});
  }catch(error){
    if(errorBox) errorBox.innerHTML='<div class="inline-error">'+e(errorText(error))+'</div>';else toast(errorText(error),true);
  }finally{if(submit) submit.disabled=false;}
});
navigator.serviceWorker?.register('/sw.js').catch(()=>{});
boot();


