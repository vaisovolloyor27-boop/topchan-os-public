import { translate,hasTranslation } from './i18n.js';
export const state={lang:'ru',session:null,page:'dashboard',filters:{},activity:'arrivals',bookingTab:'detail',
  compact:false,menu:false,data:null,calendarCollapsed:new Set()};
export const t=key=>translate(key,state.lang);
export const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export const loc=()=>({ru:'ru-RU',en:'en-GB',uz:'uz-Latn-UZ'})[state.lang];
export const nf=value=>Number(value??0).toLocaleString(loc());
export const cash=value=>nf(value)+' UZS';
export const verifiedCash=value=>value===null?t('importFinanceUnknown'):cash(value);
export const day=(stamp=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(stamp));
export const move=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
export const formatDay=(value,options={day:'numeric',month:'short'})=>value ? new Intl.DateTimeFormat(loc(),{...options,timeZone:'Asia/Tashkent'}).format(new Date(value)) : '—';
export const formatTime=value=>value?formatDay(value,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
export const desk=()=>['director','admin'].includes(state.session?.role);
export const director=()=>state.session?.role==='director';
const icons={
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  calculator:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h1m3 0h1m3 0h.01M8 16h1m3 0h1m3 0h.01"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  bookmark:'<path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-4M16 3a4 4 0 0 1 0 8"/><circle cx="9.5" cy="7" r="4"/>',
  bed:'<path d="M3 6v14M21 14v6M3 17h18v-3a3 3 0 0 0-3-3H3"/><rect x="5" y="7" width="5" height="4" rx="1"/>',
  spark:'<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15v6m-3-3h6M4 3v4M2 5h4"/>',
  kitchen:'<path d="M6 3v6a3 3 0 0 0 6 0V3M9 3v18m9 0V3c-3 2-4 5-4 8h4"/>',
  wallet:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M21 11h-5a2 2 0 0 0 0 4h5M5 5l12-2"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  phone:'<path d="M6 3H3v3a15 15 0 0 0 15 15h3v-4l-4-2-2 3a12 12 0 0 1-9-9l3-2-2-4Z"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3 3-3Z"/>',
  list:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10m-8 13h4"/>',
  exit:'<path d="M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4"/>',
  in:'<path d="M14 4h6v16h-6M3 12h12m-4-4 4 4-4 4"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><ellipse cx="12" cy="12" rx="4" ry="9"/>',
  house:'<path d="m3 11 9-8 9 8m-2-1v11H5V10m5 11v-6h4v6"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
  circle:'<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  trend:'<path d="M3 19V5m0 14h18M7 15l4-5 4 3 5-7"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  eye:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  doc:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/>',
  pin:'<path d="M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0Z"/><circle cx="12" cy="9" r="2"/>',
  warning:'<path d="M12 3 2 21h20L12 3Zm0 7v4m0 3h.01"/>',
  coffee:'<path d="M4 8h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm13 1h2a2 2 0 0 1 0 4h-2M3 21h16M8 5V3m5 2V3"/>',
  plug:'<path d="M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-7 7v3m0-3a7 7 0 0 1-7-7Z"/>',
  chat:'<path d="M3 5h18v13H8l-5 3zM7 9h10M7 13h7"/>',
  star:'<path d="m12 3 2.7 5.7 6.3.8-4.6 4.5 1.2 6.3-5.6-3-5.6 3 1.2-6.3L3 9.5l6.3-.8L12 3Z"/>'
};
export const icon=name=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(icons[name]??icons.circle)+'</svg>';
export const initials=name=>(name??'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join('');
export const avatar=(name,i=0)=>'<span class="avatar c'+(i%4)+'">'+e(initials(name))+'</span>';
export const badge=value=>'<span class="badge '+e(value)+'">'+e(t(value))+'</span>';
export const empty=()=>'<div class="empty">'+e(t('empty'))+'</div>';
export const textBlock=value=>'<p class="muted">'+e(value??'—')+'</p>';
export const kv=(label,value,em=false)=>'<div class="kv'+(em?' emphasis':'')+'"><span>'+e(t(label))+'</span><strong class="num">'+e(value)+'</strong></div>';
export const btn=(label,action,{id='',style='',glyph='',value='',type='button',title='',iconOnly=false}={})=>
  '<button type="'+type+'" class="btn '+e(style)+(iconOnly?' icon':'')+'"'+(action?' data-action="'+e(action)+'"':'')+
  (id?' data-id="'+e(id)+'"':'')+(value!==''?' data-value="'+e(value)+'"':'')+
  (title||iconOnly?' aria-label="'+e(t(title||label))+'" title="'+e(t(title||label))+'"':'')+'>'+
  (glyph?icon(glyph):'')+(iconOnly?'':e(t(label)))+'</button>';
export function field(name,label,value='',opts={}){
  const {type='text',wide=false,required=false,min,max,step,placeholder='',auto='',inputMode,list,disabled=false}=opts;
  const attrs=(required?' required':'')+(disabled?' disabled':'')+(min!==undefined?' min="'+e(min)+'"':'')+(max!==undefined?' max="'+e(max)+'"':'')+
    (step?' step="'+e(step)+'"':'')+(placeholder?' placeholder="'+e(t(placeholder))+'"':'')+(auto?' autocomplete="'+auto+'"':'')+
    (inputMode?' inputmode="'+e(inputMode)+'"':'');
  const caption=e(t(label));
  if(type==='checkbox') return '<label class="field check'+(wide?' wide':'')+'"><input type="checkbox" name="'+e(name)+'"'+(value?' checked':'')+attrs+'>'+caption+'</label>';
  let input;
  if(list) input='<select aria-label="'+caption+'" name="'+e(name)+'"'+attrs+'>'+list.map(x=>{
    const [key,description]=Array.isArray(x)?x:[x,t(x)];
    return '<option value="'+e(key)+'"'+(String(key)===String(value)?' selected':'')+'>'+e(description)+'</option>';
  }).join('')+'</select>';
  else if(type==='textarea') input='<textarea name="'+e(name)+'"'+attrs+'>'+e(value)+'</textarea>';
  else input='<input name="'+e(name)+'" type="'+type+'"'+(type==='file'?' accept="image/png,image/jpeg"':' value="'+e(value)+'"')+attrs+'>';
  return '<label class="field'+(wide?' wide':'')+'"><span>'+caption+'</span>'+input+'</label>';
}
export function table(headers,rows,{compact=false,classes=''}={}){
  if(!rows.length) return empty();
  return '<div class="table-wrap '+(compact?'':'dense ') +e(classes)+'"><table><thead><tr>'+headers.map(key=>'<th scope="col">'+e(t(key))+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((cell,i)=>'<td'+(headers[i]?' data-label="'+e(t(headers[i]))+'"':'')+'>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export const heading=(title,eyebrow='',desc='',actions='')=>'<header class="page-header"><div>'+
  (eyebrow?'<div class="eyebrow">'+icon('calendar')+e(eyebrow)+'</div>':'')+'<h1>'+e(t(title))+'</h1>'+
  (desc?'<p>'+e(t(desc))+'</p>':'')+'</div>'+(actions?'<div class="row">'+actions+'</div>':'')+'</header>';
export const section=(title,actions='',sub='')=>'<div class="section-head"><div><h2>'+e(t(title))+'</h2>'+
  (sub?'<p>'+e(t(sub))+'</p>':'')+'</div>'+(actions?'<div class="row">'+actions+'</div>':'')+'</div>';
export const surface=body=>'<section class="surface">'+body+'</section>';
export const form=(name,content,label='save',extra='')=>'<form data-form="'+name+'" '+extra+' class="stack"><div class="form-grid">'+content+
  '</div><div class="form-error" role="alert"></div><div class="dialog-actions sticky-mobile">'+btn(label,'',{style:'primary',type:'submit'})+'</div></form>';
export const query=params=>{
  const record=Object.entries(params).filter(([,value])=>value!==''&&value!==null&&value!==undefined);
  return record.length?'?'+new URLSearchParams(record):'';
};
export async function api(path,method='GET',body) {
  const headers={'x-topchan-request':'1'};
  if(method!=='GET') headers['Content-Type']='application/json';
  const response=await fetch('/api/'+path,{method,headers,body:method==='GET'?undefined:JSON.stringify(body??{}),cache:'no-store'});
  const data=await response.json();
  if(!response.ok) throw Object.assign(new Error(data.error??'error'),{status:response.status,details:data.details});
  return data;
}
export function errorText(error) {
  const code=error.message;
  const prefix=hasTranslation(code)?t(code):t('error');
  const details=typeof error.details==='string'?error.details:Array.isArray(error.details)?error.details.map(x=>x.field).filter(Boolean).join(', '):'';
  return prefix+(details?' · '+details:'');
}
let timer;
export function toast(message,bad=false){
  const box=document.querySelector('#toast');
  box.textContent=message;box.className='visible'+(bad?' bad':'');
  clearTimeout(timer);timer=setTimeout(()=>{box.className='';},4700);
}
export const dialog=()=>document.querySelector('#dialog');
export function modal(title,content,{variant=''}={}){
  const d=dialog();
  d.classList.toggle('booking-drawer',variant==='booking-drawer');
  d.innerHTML='<div class="dialog-head row between"><h2 id="dialog-title">'+e(t(title))+'</h2>'+
    btn('close','closeModal',{glyph:'x',iconOnly:true,style:'flat'})+'</div><div class="dialog-body">'+content+'</div>';
  if(!d.open) d.showModal();
  d.scrollTop=0;
}

