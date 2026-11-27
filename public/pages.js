import { api,avatar,badge,btn,cash,day,desk,director,e,empty,field,form,formatDay,formatTime,heading,icon,initials,kv,move,nf,query,section,state,surface,t,table,verifiedCash } from './ui.js';
import { dataImport } from './data-import.js';

const sources=['walk_in',['phone',null],'website','booking','etg','bnovo','other'];
export const sourceList=()=>sources.map(x=>Array.isArray(x)?['phone',t('phoneBooking')]:x);
export const sourceLabel=x=>t(x==='phone'?'phoneBooking':x);
export const formatRoom=x=>x.room_name+(x.bed_label?' · '+t('bed')+' '+x.bed_label:'');
const statuses=['pending','confirmed','checked_in','checked_out','cancelled','no_show'];
const channels=['cash','terminal','transfer','partner'];
const filters=()=>state.filters[state.page]??{};
const edit=(action,id)=>btn('edit',action,{id,style:'flat limit',glyph:'doc'});
const detail=(id,label='detail')=>btn(label,'reservation',{id,style:'flat limit'});
const route=(page,label=page,glyph='')=>btn(label,'go',{value:page,style:'flat',glyph});
const add=(label,action)=>btn(label,action,{style:'primary',glyph:'plus'});
const filterClick=(label,value,active=false)=>'<button type="button" class="'+(active?'current':'')+
  '" aria-pressed="'+active+'" data-action="filterClick" data-value="'+e(JSON.stringify(value))+'">'+e(t(label))+'</button>';
const currencyOptions=['UZS','USD','EUR','RUB'];
async function calendarReservations(params){
  const items=[];
  for(let offset=0;;offset+=100){
    const result=await api('reservations'+query({...params,offset}));
    items.push(...result.items);
    if(!result.more) return items;
  }
}
export function menuGroups(){
  const role=state.session?.role;
  if(role==='cook') return {workspace:['dashboard']};
  if(role==='housekeeping') return {workspace:['dashboard','housekeeping']};
  return {workspace:['dashboard','calendar','reservations','guests','rooms'],operations:['housekeeping','shifts','finance','debts','contacts','messages'],
    ...(role==='director'?{management:['employees','schedules','reviews','insights','integrations','settings','audit']}:{management:['schedules']})};
}
export async function loadPage(){
  const f=filters(), today=day();
  switch(state.page){
    case 'dashboard':
      if(state.session.role==='cook') return api('kitchen');
      if(state.session.role==='housekeeping') return api('cleaning');
      return Promise.all([api('dashboard'+query({from:f.from,to:f.to})),api('rates').catch(()=>({items:[]}))])
        .then(([data,rates])=>({...data,rates}));
    case 'kitchen': return api('kitchen');
    case 'housekeeping': return api('cleaning');
    case 'rooms': return api('rooms');
    case 'guests': return api('guests'+query(f));
    case 'reservations': return api('reservations'+query(f));
    case 'calendar': {
      const span=f.span==='1'?1:f.span==='7'?7:30;
      const start=f.start||(span===1?today:move(today,-3));
      const end=move(start,span-1);
      const params={start,end,calendar:'1'};
      const [inventory,reservations,matches]=await Promise.all([
        api('rooms'),calendarReservations(params),f.q?.trim()?calendarReservations({...params,q:f.q.trim()}):null
      ]);
      return {rooms:inventory.items,reservations,matchIds:matches&&new Set(matches.map(r=>r.id)),start,end,span,today};
    }
    case 'finance': return api('ledger'+query(f));
    case 'debts': return api('debts');
    case 'shifts': return api('shifts');
    case 'employees': return api('employees');
    case 'schedules': {
      const start=f.start||today.slice(0,8)+'01';
      const end=f.end||new Date(Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7)),0)).toISOString().slice(0,10);
      return {...await api('schedules'+query({start,end})),start,end};
    }
    case 'contacts': return api('contacts');
    case 'settings': return Promise.all([api('settings'),api('levies'),api('data-import')])
      .then(([settings,levies,imports])=>({...settings,levies,imports}));
    case 'audit': return api('audit'+query(f));
    case 'notifications': return api('notifications');
    case 'integrations': return Promise.all([api('integrations'),api('rates'),api('integrations/bnovo')]).then(([data,rates,staged])=>({...data,rates,staged}));
    case 'messages': return api('messages');
    case 'reviews': return api('reviews');
    case 'insights': return api('insights'+query(f));
    default: return {};
  }
}
const subtitleDate=instant=>formatDay(instant,{weekday:'long',day:'numeric',month:'long'});
const stat=(title,value,description,glyph,color='')=>'<article class="surface stat"><div class="stat-top"><span class="well-icon '+e(color)+'">'+
  icon(glyph)+'</span>'+e(t(title))+'</div><strong class="num">'+e(value)+'</strong>'+(description?'<small>'+e(description)+'</small>':'')+'</article>';
const stats=items=>'<div class="grid-stats">'+items.join('')+'</div>';
const person=(name,i)=>'<div class="guest-icon">'+avatar(name,i)+'<strong>'+e(name)+'</strong></div>';
const stateOfRoom=r=>r.maintenance||!r.active?'blocked':r.cleaning!=='clean'?r.cleaning:r.occupancy;
const statRoomCell=r=>'<button class="room-cell '+e(stateOfRoom(r))+'" data-action="roomInfo" data-id="'+e(r.id)+'"><strong>'+
  e(r.name)+'</strong><small>'+e(t(stateOfRoom(r)))+'</small></button>';
function shiftCard(shift,handover){
  if(!shift) return empty().replace(e(t('empty')),e(t('noShift')))+
    (handover?.closing_notes?'<p class="notice">'+e(handover.closing_notes)+'</p>':'')+
    (handover?.handover?Object.entries(handover.handover).filter(([,value])=>value).map(([key,value])=>kv(key,value)).join(''):'')+
    '<div class="shift-actions">'+add('openShift','shiftStart')+'</div>';
  return '<div class="shift-summary">'+avatar(shift.employee_name)+'<div class="grow"><h3>'+e(shift.employee_name)+'</h3><p>'+
    e(t(shift.kind))+' · '+e(formatTime(shift.start_at))+'</p></div>'+badge('shiftOpen')+'</div>'+
    kv('opening',cash(shift.opening))+kv('cash',cash(shift.totals.cash))+kv('terminal',cash(shift.totals.terminal))+
    kv('transfer',cash(shift.totals.transfer))+kv('cashExpected',cash(shift.totals.expected),true)+
    '<div class="shift-actions">'+btn('closeShift','shiftClose',{id:shift.id,glyph:'clock'})+'</div>';
}
function dashboardRates(rates){
  const lookup=new Map((rates?.items??[]).map(row=>[row.currency,row]));
  const values=['USD','EUR','RUB'].map(code=>lookup.get(code)).filter(Boolean);
  return '<div class="dashboard-rates" role="group" aria-label="'+e(t('dashboardRates'))+'"><span class="dashboard-rates-label">'+
    icon('trend')+'<span>'+e(t('dashboardRates'))+'</span></span>'+
    (values.length?values.map(row=>'<span class="dashboard-rate" title="'+e(t('exchangeRates')+' · '+formatDay(row.rate_date))+
      '"><span>'+row.currency+'</span><strong>'+e(nf(row.rate))+'</strong></span>').join('')+'<span class="dashboard-rate-unit">UZS</span>':
      '<span class="dashboard-rate-empty">'+e(t('ratesUnavailable'))+'</span>')+
    (values.length&&rates?.stale?'<span class="dashboard-rate-stale">'+e(t('stale'))+'</span>':'')+
    btn('currencyConverter','currencyConverter',{style:'flat limit',glyph:'calculator',iconOnly:true})+'</div>';
}
function dashboard(d){
  if(state.session.role==='cook') return kitchen(d);
  if(state.session.role==='housekeeping') return cleaning(d);
  const s=d.stats, view=state.activity;
  const activity=d.arrivals.filter(x=>(x.status==='checked_in')===(view==='departures'));
  const period=filters().period||'today';
  const filtersBar='<div class="segmented">'+[
    ['today',d.day,d.day],['yesterday',move(d.day,-1),move(d.day,-1)],['week',move(d.day,-((new Date(d.day+'T00:00Z').getUTCDay()+6)%7)),d.day],
    ['month',d.day.slice(0,8)+'01',d.day]
  ].map(([name,from,to])=>filterClick(name,{from,to,period:name},period===name)).join('')+
    btn('range','dashboardRange',{style:'flat limit'})+'</div>';
  const tableActivity=table(['guest','room','status',''],activity.slice(0,6).map((x,i)=>[
    person(x.guest_name,i),e(x.room_name),badge(x.status),detail(x.id)
  ]),{compact:true});
  const localMoney=director()?'<div class="alerts">'+[
    stat('verifiedIncome',cash(s.revenue),e(d.from)+' · '+e(d.to),'trend'),
    stat('expenses',cash(s.expenses),e(d.from)+' · '+e(d.to),'wallet','yellow'),
    stat('debt',cash(s.debt),'','list','blue')
  ].join('')+'</div>':'';
  const headerTools='<div class="dashboard-tools">'+dashboardRates(d.rates)+'<div class="row">'+filtersBar+add('newBooking','bookingNew')+'</div></div>';
  return heading('greeting',subtitleDate(d.day),'greetingSub',headerTools)+
    stats([stat('staying',nf(s.guests),t('activeGuests'),'users'),stat('available',nf(s.available),nf(s.rooms)+' '+t('roomsTotal').toLowerCase(),'bed','blue'),
      stat('expectedArrivals',nf(s.arrivals),formatDay(d.from),'in','yellow'),stat('expectedDepartures',nf(s.departures),formatDay(d.to),'exit','lilac')])+
    '<div class="dashboard-grid"><section class="surface activity">'+section('dailyActivity',route('reservations','viewAll'))+
    '<div class="segmented">'+['arrivals','departures'].map(x=>'<button type="button" data-action="activity" data-value="'+x+
      '" class="'+(view===x?'current':'')+'">'+e(t(x))+'</button>').join('')+'</div>'+tableActivity+'</section>'+
    surface(section('currentShift',d.shift?btn('shiftDetails','shiftDetails',{id:d.shift.id,style:'flat',glyph:'list'}):
      route('shifts','shifts','clock'))+shiftCard(d.shift,d.handover))+'</div>'+
    surface(section('roomStatus',route('calendar','openCalendar','calendar'),'roomStatusSub')+
      '<div class="rooms-grid">'+d.inventory.filter(x=>x.active).map(statRoomCell).join('')+'</div>')+
    (s.unknownOccupancy?'<p class="notice">'+e(t('unknownOccupancy'))+'</p>':'')+localMoney+
    '<div class="alerts dashboard-followup">'+[
      surface(section('housekeeping',route('housekeeping','viewAll'))+
        kv('dirty',nf(s.dirty))+kv('maintenance',nf(s.maintenance))+kv('occupied',nf(s.occupied))),
      surface(section('debts',route('debts','viewAll'))+
        kv('confirmed',nf(s.confirmed))+kv('unknownPayments',nf(s.unverified))+
        (d.debt.length?d.debt.slice(0,3).map(x=>kv(x.guest_name,cash(x.due))).join(''):empty()))
    ].join('')+'</div>';
}
const tool=(body)=>'<form class="toolbar" data-form="filters">'+body+btn('filter','',{style:'quiet',type:'submit'})+'</form>';
const pageMore=(more)=>more?'<div class="pagination">'+btn('more','filterClick',{value:JSON.stringify({offset:Number(filters().offset??0)+100})})+'</div>':'';
function reservationList(d){
  const f=filters();
  return heading('reservations','','',add('newBooking','bookingNew'))+surface(
    tool(field('q','search',f.q,{placeholder:'search'})+field('status','status',f.status??'',{list:[['',t('all')],...statuses]})+
      field('source','source',f.source??'',{list:[['',t('all')],...sourceList()]})+
      field('start','from',f.start,{type:'date'})+field('end','to',f.end,{type:'date'}))+
    table(['reference','guest','room','arrival','departure','source','status','due',''],d.items.map((r,i)=>[
      e(r.reference),person(r.guest_name,i),e(formatRoom(r)),formatDay(r.arrival),formatDay(r.departure),e(sourceLabel(r.source)),badge(r.status),
      e(verifiedCash(r.balance.due)),detail(r.id)]))+pageMore(d.more));
}
const calendarStatuses=['confirmed','checked_in','pending','checked_out'];
const calendarLegend=[['pending','pending'],['prearrival','confirmed'],['inhouse','checked_in'],
  ['departed','checked_out'],['cancelled','cancelled']];
const calendarUnitKey=(roomId,bedId)=>bedId??roomId;
function calendarDays({start,span,today}){
  return Array.from({length:span},(_,index)=>{
    const date=move(start,index);
    const weekday=new Date(date+'T00:00:00Z').getUTCDay();
    return {date,month:date.slice(0,7),className:date===today?'is-today':weekday===0||weekday===6?'is-weekend':''};
  });
}
function calendarBookings(d){
  const byUnit=new Map();
  for(const r of d.reservations){
    if(!calendarStatuses.includes(r.status)) continue;
    const key=calendarUnitKey(r.room_id,r.bed_id);
    let end=r.departure;
    if(r.status==='checked_out'&&r.checked_out_at) end=[end,day(r.checked_out_at)].sort()[0];
    if(r.status==='checked_in'&&end<d.today) end=move(d.today,1);
    if(!byUnit.has(key)) byUnit.set(key,[]);
    const entries=byUnit.get(key);
    const stay={...r,end};
    if(r.status==='checked_out') entries.push(stay);
    else entries.unshift(stay);
  }
  return byUnit;
}
function calendarGroups(d,dates,f){
  const bookings=calendarBookings(d), groups=new Map();
  const cancelled=new Map();
  if(f.calendarStatus==='cancelled'){
    for(const r of d.reservations.filter(r=>['cancelled','no_show'].includes(r.status))){
      const key=calendarUnitKey(r.room_id,r.bed_id);
      if(!cancelled.has(key)) cancelled.set(key,[]);
      cancelled.get(key).push(r);
    }
  }
  const inventory=d.rooms.filter(r=>r.active);
  const categorySizes=new Map();
  for(const r of inventory.filter(r=>!r.dorm)) categorySizes.set(r.category,(categorySizes.get(r.category)??0)+1);
  for(const room of inventory){
    if(f.category&&f.category!==room.category) continue;
    const name=room.dorm?room.name:categorySizes.get(room.category)>1?room.category:t('privateRooms');
    const groupKey=room.dorm?'dorm:'+room.id:categorySizes.get(room.category)>1?'category:'+room.category:'private';
    const beds=room.dorm?room.beds.filter(b=>b.active):[null];
    for(const bed of beds){
      const stays=bookings.get(calendarUnitKey(room.id,bed?.id))??[];
      const nights=dates.map(({date})=>stays.find(r=>r.arrival<=date&&date<r.end));
      const available=!room.maintenance&&room.cleaning==='clean'&&nights.some(r=>!r);
      if(f.availability==='available'&&!available) continue;
      if(!groups.has(groupKey)) groups.set(groupKey,{name,units:[]});
      const label=bed?t('bed')+' '+bed.label:room.name;
      groups.get(groupKey).units.push({room,bed,label,fullLabel:bed?room.name+' · '+label:label,nights,
        cancelled:cancelled.get(calendarUnitKey(room.id,bed?.id))??[]});
    }
  }
  return groups;
}
export const paymentStatus=balance=>balance.due===null?'paymentUnverified':
  Number(balance.due)<0?'refundDue':Number(balance.due)===0?'paid':Number(balance.paid)>0?'partiallyPaid':'debt';
function calendarBookingMatches(r,f,matchIds){
  const statusMatch=!f.calendarStatus||f.calendarStatus===r.status||
    (f.calendarStatus==='cancelled'&&r.status==='no_show');
  return statusMatch&&(!f.source||r.source===f.source)&&(!f.pay||f.pay===paymentStatus(r.balance))&&
    (!matchIds||matchIds.has(r.id));
}
function calendarBar(r,length){
  const payment=paymentStatus(r.balance);
  const tone={checked_out:'departed',checked_in:'inhouse',confirmed:'prearrival',pending:'pending',
    cancelled:'cancelled',no_show:'cancelled'}[r.status];
  const paymentLabel=['debt','partiallyPaid','refundDue'].includes(payment)
    ?t(payment)+' '+cash(Math.abs(r.balance.due)):t(payment);
  const label=[r.guest_name,t(r.status),sourceLabel(r.source),formatDay(r.arrival)+' – '+formatDay(r.departure),paymentLabel].join(' · ');
  return '<button type="button" class="calendar-booking '+tone+(length===1?' one-night':'')+'" data-action="reservation" data-id="'+e(r.id)+
    '" aria-label="'+e(label)+'" title="'+e(label)+'"><span class="calendar-guest">'+e(length===1?initials(r.guest_name):r.guest_name)+'</span>'+
    '<span class="calendar-payment '+payment+'" title="'+e(paymentLabel)+'">'+
    e(length===1?t('paymentMarker_'+payment):paymentLabel)+'</span></button>';
}
function calendarUnit(unit,dates,f,collapsed,matchIds){
  let cells='';
  for(let i=0;i<dates.length;){
    const r=unit.nights[i];
    if(r){
      let end=i+1;
      while(end<dates.length&&unit.nights[end]?.id===r.id) end++;
      const length=end-i;
      const visible=calendarBookingMatches(r,f,matchIds);
      cells+='<td class="calendar-stay'+(visible?'':' calendar-muted-stay')+'" colspan="'+length+'">'+
        (visible?calendarBar(r,length):'<span aria-label="'+e(t('occupied'))+'">·</span>')+'</td>';
      i=end;
      continue;
    }
    const {date,className}=dates[i++];
    const label=t('calendarSelectNight')+' · '+unit.fullLabel+' · '+formatDay(date,{day:'numeric',month:'long',year:'numeric'});
    cells+='<td class="calendar-night '+className+(unit.room.maintenance?' calendar-blocked':'')+'">'+
      (unit.room.maintenance||unit.archived?'<span title="'+e(t('blocked'))+'" aria-label="'+e(t('blocked'))+'">—</span>':
        '<button type="button" class="calendar-free" data-calendar-night="'+date+'" aria-label="'+e(label)+'" aria-pressed="false"></button>')+'</td>';
  }
  return '<tr '+(unit.archived?'data-calendar-archived':'data-calendar-unit')+' data-room-id="'+e(unit.room.id)+'" data-bed-id="'+e(unit.bed?.id)+'"'+(collapsed?' hidden':'')+
    '><th scope="row" class="calendar-label calendar-unit" title="'+e(unit.fullLabel)+'">'+
    '<span>'+e(unit.label)+'</span>'+(unit.room.maintenance?icon('warning'):'')+'</th>'+cells+'</tr>';
}
function calendarGrid(d,dates,f){
  const months=new Map();
  for(const date of dates) months.set(date.month,(months.get(date.month)??0)+1);
  const groups=calendarGroups(d,dates,f);
  if(!groups.size) return empty();
  const monthHeaders=[...months].map(([month,count])=>'<th scope="colgroup" colspan="'+count+'">'+
    e(formatDay(month+'-01',{month:'long',year:'numeric'}))+'</th>').join('');
  const dateHeaders=dates.map(({date,className})=>'<th scope="col" class="'+className+'" data-date="'+date+
    '" title="'+e(formatDay(date,{day:'numeric',month:'long',year:'numeric'}))+'"'+(date===d.today?' aria-current="date"':'')+
    '><strong>'+e(nf(Number(date.slice(-2))))+'</strong><small>'+e(formatDay(date,{weekday:'short'}))+'</small></th>').join('');
  const rows=[...groups].map(([key,group])=>{
    const collapsed=state.calendarCollapsed.has(key);
    const counts=dates.map((date,i)=>{
      const free=group.units.filter(u=>!u.room.maintenance&&!u.nights[i]).length;
      return '<td class="calendar-count '+date.className+(free===0?' zero':'')+'" aria-label="'+e(t('calendarFree')+' '+nf(free))+'">'+e(nf(free))+'</td>';
    }).join('');
    return '<tbody data-calendar-group><tr class="calendar-group"><th scope="rowgroup" class="calendar-label">'+
      '<button type="button" class="calendar-group-toggle" data-action="calendarGroup" data-value="'+e(key)+'" aria-expanded="'+!collapsed+
      '">'+icon('chevron')+'<span>'+e(group.name)+'</span></button></th>'+counts+'</tr>'+
      group.units.map(unit=>{
        const active=calendarUnit(unit,dates,f,collapsed,d.matchIds);
        if(f.calendarStatus!=='cancelled') return active;
        const archived=unit.cancelled.filter(r=>r.departure>d.start&&r.arrival<=d.end&&calendarBookingMatches(r,f,d.matchIds));
        return active+archived.map(r=>calendarUnit({...unit,archived:true,
          nights:dates.map(({date})=>r.arrival<=date&&date<r.departure?r:null)},dates,f,collapsed,d.matchIds)).join('');
      }).join('')+'</tbody>';
  }).join('');
  return '<div class="calendar-scroll" role="region" aria-label="'+e(t('calendar'))+'" tabindex="0">'+
    '<table class="calendar-table span-'+d.span+'" aria-label="'+e(t('calendar'))+'"><colgroup><col class="calendar-room-column"></colgroup>'+
    [...months.values()].map(count=>'<colgroup span="'+count+'"></colgroup>').join('')+
    '<thead><tr class="calendar-months"><th class="calendar-label" scope="col" rowspan="2">'+e(t('calendarRoomsBeds'))+'</th>'+
    monthHeaders+'</tr><tr class="calendar-dates">'+dateHeaders+'</tr></thead>'+rows+'</table></div>';
}
function calendar(d){
  const f=filters(), dates=calendarDays(d);
  const change=(label,start)=>btn(label,'filterClick',{value:JSON.stringify({start})});
  const filterActive=['category','availability','source','pay','q','calendarStatus'].some(key=>f[key]);
  return '<section class="surface calendar-panel"><header class="calendar-toolbar"><h1>'+e(t('calendar'))+'</h1>'+
    '<div class="segmented" role="group" aria-label="'+e(t('range'))+'">'+
    filterClick('calendarDay',{span:'1',start:f.start||d.today},d.span===1)+
    filterClick('calendarWeek',{span:'7'},d.span===7)+filterClick('calendarMonth',{span:'30'},d.span===30)+'</div>'+
    '<span class="date-range">'+e(formatDay(d.start)+' – '+formatDay(d.end,{day:'numeric',month:'short',year:'numeric'}))+'</span>'+
    '<div class="calendar-navigation">'+change('previous',move(d.start,-d.span))+change('today',d.span===1?d.today:move(d.today,-3))+change('next',move(d.start,d.span))+
    '</div><div class="calendar-create">'+btn('newBooking','bookingNew',{style:'primary'})+'</div></header>'+
    '<div class="calendar-options"><details class="calendar-filters"'+(filterActive?' open':'')+'><summary>'+e(t('calendarFilters'))+'</summary>'+
    tool('<input type="hidden" name="span" value="'+d.span+'">'+field('start','start',d.start,{type:'date',required:true})+
      field('category','category',f.category??'',{list:[['',t('all')],...new Set(d.rooms.map(r=>r.category))]})+
      field('availability','available',f.availability??'',{list:[['',t('all')],['available',t('available')]]})+
      field('source','source',f.source??'',{list:[['',t('all')],...sourceList()]})+
      field('calendarStatus','status',f.calendarStatus??'',{list:[['',t('all')],...calendarStatuses,'cancelled']})+
      field('pay','payments',f.pay??'',{list:[['',t('all')],'paid','partiallyPaid','debt','refundDue','paymentUnverified']})+
      field('q','calendarGuestOrId',f.q))+
    '</details><p class="calendar-selection" data-calendar-selection role="status">'+e(t('calendarSelectHint'))+'</p></div>'+calendarGrid(d,dates,f)+
    '<div class="calendar-legend" aria-label="'+e(t('status'))+'">'+calendarLegend.map(([tone,label])=>
      '<span><i class="'+tone+'" aria-hidden="true"></i>'+e(t(label))+'</span>').join('')+
    ['paid','partiallyPaid','debt','refundDue','paymentUnverified'].map(value=>
      '<span class="calendar-payment '+value+'">'+e(t('paymentMarker_'+value)+' '+t(value))+'</span>').join('')+
    '<span class="calendar-key">'+e(t('calendarFree'))+'</span></div></section>';
}
function roomList(d){
  return heading('rooms','','',director()?add('add','roomNew'):'')+surface(table(['room','category','capacity','price','status','housekeeping','maintenance',''],
    d.items.map(r=>[e(r.name),e(r.category),e(r.capacity),e(r.prices.map(p=>'$'+(p.usdCents/100).toFixed(2)).join(' / ')),badge(r.occupancy),
      badge(r.cleaning),r.maintenance?badge('blocked'):'—',director()?edit('roomEdit',r.id):btn('detail','roomInfo',{id:r.id,style:'flat'})])));
}
function guests(d){
  const f=filters();
  return heading('guests','','',add('add','guestNew'))+surface(tool(field('q','search',f.q))+table(['guest','phone','email','notes',''],d.items.map((g,i)=>[person(g.name,i),
    g.phone?'<a href="tel:'+e(g.phone.replace(/[^+0-9]/g,''))+'">'+e(g.phone)+'</a>':'—',
    e(g.email||'—'),e(g.notes||'—'),edit('guestEdit',g.id)]))+pageMore(d.items.length===100));
}
function cleaning(d){
  const f=filters(),view=f.state??'';
  const counts=Object.fromEntries(['dirty','cleaning','inspection','clean'].map(key=>[key,d.items.filter(x=>x.state===key).length]));
  const tasks=d.items.filter(x=>!view||x.state===view);
  return heading(state.session.role==='housekeeping'?'housekeepingTitle':'housekeeping',subtitleDate(day()),'',desk()?add('newTask','taskNew'):'')+
    stats([stat('dirty',counts.dirty,'','spark','yellow'),stat('cleaning',counts.cleaning,'','clock','blue'),
      stat('inspection',counts.inspection,'','list','lilac'),stat('clean',counts.clean,'','check')])+
    '<div class="toolbar"><div class="segmented">'+['','dirty','cleaning','inspection','clean'].map(x=>filterClick(x||'all',{state:x},view===x)).join('')+'</div></div>'+
    (tasks.length?'<div class="cards">'+tasks.map(x=>surface('<div class="task-card"><div class="row between"><h2>'+e(formatRoom(x))+'</h2>'+
       badge(x.state)+'</div><div class="pill-line">'+badge(x.priority)+(x.maintenance?badge('blocked'):'')+
       (x.departed?'<span class="tiny">'+e(t('departed'))+'</span>':'')+'</div>'+
       '<div class="stack">'+kv('assigned',x.assignee_name||t('unassigned'))+kv('estimate',nf(x.estimate))+
       (x.next_arrival?kv('nextArrival',formatDay(x.next_arrival)):'')+'</div>'+
       (x.notes?'<p class="notes">'+e(x.notes)+'</p>':'')+(x.problem?'<p class="notes problem">'+e(x.problem)+'</p>':'')+
       '<div class="row">'+(x.state==='dirty'?btn('startCleaning','taskTransition',{id:x.id,value:'cleaning',style:'primary'}):
       x.state==='cleaning'?btn('finishCleaning','taskFinish',{id:x.id,style:'primary'}):
       x.state==='inspection'&&(director()||state.session.role==='admin'&&state.session.canInspect)?btn('approve','taskTransition',{id:x.id,value:'clean',style:'primary'})+btn('returnTask','taskReturn',{id:x.id}):'')+
       (x.state!=='clean'?btn('reportProblem','taskProblem',{id:x.id}):'')+
       (x.has_photo?'<a class="btn" href="/api/cleaning/'+e(x.id)+'/photo" target="_blank" rel="noopener">'+e(t('photo'))+'</a>':'')+'</div></div>')).join('')+'</div>':empty());
}
function kitchen(d){
  const service=d.service?.state??'planned';
  return heading('breakfastToday',subtitleDate(d.day),'',badge(service))+
    '<div class="breakfast-banner"><div><p>'+e(t('breakfast'))+'</p><strong>'+nf(d.portions)+' '+e(t('portions').toLowerCase())+'</strong></div>'+
    '<span class="well-icon">'+icon('coffee')+'</span></div>'+
    stats([stat('staying',nf(d.total),'','users'),stat('adults',nf(d.adults),'','user','blue'),stat('children',nf(d.children),'','user','lilac'),
      stat('early',nf(d.early),'','exit','yellow')])+
    '<div class="dashboard-grid">'+surface(section('service')+form('kitchen',field('state','status',service,{list:['planned','preparing','complete']})+
      field('notes','notes',d.service?.notes??'',{type:'textarea',wide:true})))+
      '<div class="stack">'+surface(section('forecast')+kv('staying',nf(d.forecast?.guests))+kv('portions',nf(d.forecast?.portions)))+
      surface(section('dietary')+(d.dietary.length?'<ul class="note-list">'+d.dietary.map(x=>'<li>'+e(x)+'</li>').join('')+'</ul>':empty()))+'</div></div>';
}
function ledger(d){
  const f=filters();
  return heading('finance','','',btn('download','csv',{value:'ledger',glyph:'doc'})+add('add','ledgerNew'))+
    surface(tool(field('channel','channel',f.channel??'',{list:[['',t('all')],...channels]})+
      field('from','from',f.from,{type:'date'})+field('to','to',f.to,{type:'date'}))+
      table(['date','status','channel','amount','currency','reference','employee','notes',''],
        d.items.map(l=>[e(formatDay(l.at)+' '+formatTime(l.at)),badge(l.kind),e(t(l.channel)),e(cash(l.signed_amount)),e(l.currency),
          l.reservation_id?detail(l.reservation_id,l.booking_ref):e(l.reference??'—'),e(l.employee_name),e(l.notes??'—'),
          director()&&l.kind!=='reversal'?btn('reversal','reverse',{id:l.id,style:'flat limit'}):'']))+pageMore(d.more));
}
function debts(d){
  const dayValue=day(),f=filters();
  const items=d.items.filter(r=> !f.status||r.status===f.status).filter(r=> !f.due||f.due==='today'&&r.departure===dayValue||f.due==='late'&&r.departure<dayValue)
    .filter(r=> !f.source||r.source===f.source).filter(r=> !f.room||r.room_name===f.room);
  const fn=Object.fromEntries([...new Set(d.items.map(x=>x.room_name))].map(x=>[x,x]));
  return heading('debts','','',btn('download','csv',{value:'debt',glyph:'doc'}))+surface(
    tool(field('status','status',f.status??'',{list:[['',t('all')],...statuses]})+
      field('due','due',f.due??'',{list:[['',t('all')],'today',['late',t('yesterday')+' / '+t('previous')]]})+
      field('source','source',f.source??'',{list:[['',t('all')],...sourceList()]})+
      field('room','room',f.room??'',{list:[['',t('all')],...Object.entries(fn)]}))+
    table(['guest','room','due','departure','status',''],items.map((r,i)=>[person(r.guest_name,i),e(r.room_name),e(cash(r.due)),
      formatDay(r.departure),badge(r.status),detail(r.id)])));
}
function shifts(d){
  const s=d.current;
  return heading('shifts',subtitleDate(day()),'',s?btn('closeShift','shiftClose',{id:s.id,style:'primary',glyph:'clock'}):add('openShift','shiftStart'))+
    (s?stats([stat('cashExpected',cash(s.totals.expected),s.employee_name,'wallet'),stat('terminal',cash(s.totals.terminal),'','wallet','blue'),
      stat('transfer',cash(s.totals.transfer),'','wallet','lilac'),stat('expenses',cash(s.totals.expenses),'','wallet','yellow')]):'')+
    surface(table(['employee','status','start','end','opening','cashExpected','cashCounted','discrepancy','handover',''],
      d.items.map(x=>[e(x.employee_name),badge(x.end_at?'settled':'shiftOpen'),e(formatDay(x.start_at)+' '+formatTime(x.start_at)),
        x.end_at?e(formatDay(x.end_at)+' '+formatTime(x.end_at)):'—',e(cash(x.opening)),e(cash(x.expected??s?.totals?.expected)),
        x.counted===null?'—':e(cash(x.counted)),x.discrepancy===null?'—':e(cash(x.discrepancy)),
        e(x.closing_notes??x.opening_notes??'—'),director()&&x.end_at&&!x.reviewed_at?btn('reviewShift','shiftReview',{id:x.id,style:'flat'}):
        x.reviewed_at?badge('reviewed'):''])));
}
function employees(d){
  return heading('employees','','',add('add','employeeNew'))+surface(table(['employee','username','role','phone','status',''],d.items.map((x,i)=>[
    person(x.name,i),e(x.username),e(t(x.role)),e(x.phone??'—'),badge(x.active?'active':'inactive'),edit('employeeEdit',x.id)])));
}
function schedules(d){
  return heading('schedules','','',btn('download','csv',{value:'schedule',glyph:'doc'})+btn('print','print')+(director()?add('add','scheduleNew'):''))+
    '<div class="stack">'+surface(tool(field('start','from',d.start,{type:'date'})+field('end','to',d.end,{type:'date'}))+
    section('plannedShifts')+table(['date','employee','role','start','end','status',''],
      d.items.map(x=>[formatDay(x.work_date),e(x.name),e(t(x.role)),e(x.start_time.slice(0,5)),e(x.end_time.slice(0,5)),badge(x.state),
        director()?edit('scheduleEdit',x.id):''])))+
    surface(section('actualShifts')+table(['employee','status','start','end'],d.actual.map(x=>[e(x.name),badge(x.end_at?'settled':'shiftOpen'),
      e(formatDay(x.start_at)+' '+formatTime(x.start_at)),x.end_at?e(formatDay(x.end_at)+' '+formatTime(x.end_at)):'—'])))+'</div>';
}
function contacts(d){
  return heading('contacts','','',director()?add('add','contactNew'):'')+
    (d.items.length?'<div class="cards">'+d.items.map(x=>surface('<div class="task-card"><div class="row between"><h2>'+e(x.name)+'</h2>'+
      (x.priority?badge('urgent'):'')+'</div><p class="muted">'+e(x.position??t(x.category))+'</p>'+
      '<a class="btn" href="tel:'+e(x.phone.replace(/[^+0-9]/g,''))+'">'+icon('phone')+e(x.phone)+'</a>'+
      (x.email?'<p class="tiny">'+e(x.email)+'</p>':'')+(x.notes?'<p class="hint">'+e(x.notes)+'</p>':'')+(director()?edit('contactEdit',x.id):'')+'</div>')).join('')+'</div>':empty());
}
function settings(d){
  const p=d.property, discount=d.discount;
  return heading('settings','','','<a class="btn" href="#data-import">'+e(t('dataImport'))+'</a>')+
    dataImport(d.imports)+'<div class="dashboard-grid">'+surface(section('property')+form('property',
    field('name','name',p.name,{required:true,wide:true})+field('checkIn','checkIn',p.checkIn,{type:'time',required:true})+
    field('checkOut','checkOut',p.checkOut,{type:'time',required:true})))+
    surface(section('discount')+form('discount',field('enabled','active',discount.enabled,{type:'checkbox'})+
      field('allNights','allNights',discount.allNights,{type:'checkbox'})+
      field('end','discountEnd',discount.end??360,{type:'number',min:181,max:720})+
      field('maximum','maximum',discount.maximum??20000,{type:'number',min:0})+
      field('categories','discountCategories',(discount.categories??[]).join(', '),{wide:true})+
      ['walk_in','phone','website'].map(x=>field('source_'+x,x==='phone'?'phoneBooking':x,discount.sources?.includes(x),{type:'checkbox'})).join('')))+
    '</div>'+surface(section('statutoryLevy',add('add','levyRule'))+
      table(['name','from','to','amount','reference'],d.levies.rules.map(x=>[
        e(x.label),formatDay(x.starts_on),formatDay(x.ends_on),e(cash(x.per_person_night)),e(x.authority_reference)
      ])));
}
function auditLog(d){
  return heading('audit')+surface(table(['date','employee','status','category','reference','detail'],d.items.map(x=>[
    e(formatDay(x.at)+' '+formatTime(x.at)),e(x.actor_name??'—'),e(t(x.action)),e(t(x.entity)),e(x.entity_id??'—'),
    '<details><summary>'+e(t('detail'))+'</summary><p class="tiny">'+e(JSON.stringify(x.details))+'</p></details>']))+
    (d.items.length===100?btn('more','filterClick',{value:JSON.stringify({before:d.items.at(-1).id})}):''));
}
function notifications(d){
  return heading('notifications','','',d.items.some(x=>!x.read)?btn('markRead','read',{glyph:'check'}):'')+
    surface(table(['category','reference','status',''],d.items.map(x=>[badge(x.kind),e(x.label),x.read?badge('reviewed'):'—',
      x.page==='reservations'||x.page==='debts'?detail(x.id):route(x.page,'detail')])));
}
function profile(){
  const u=state.session;
  return heading('profile')+'<div class="dashboard-grid">'+surface(section('employee')+kv('fullName',u.name)+kv('username',u.username)+
    kv('role',t(u.role))+kv('language',t('language'+u.language.toUpperCase()))+btn('assistant','assistant',{glyph:'chat'}))+
    surface(section('changePassword')+form('initialPassword',field('current','currentPassword','',{type:'password',required:true,wide:true})+
      field('password','newPassword','',{type:'password',required:true,wide:true}),'changePassword'))+'</div>';
}
function integrations(d){
  const bnovo=d.items.find(x=>x.key==='bnovo');
  const booking=d.items.find(x=>x.key==='booking');
  return heading('integrations','','',(booking?.configured?btn('fetchReviews','bookingFetch',{glyph:'star'}):'')+
    btn('sync','syncRates',{glyph:'clock',style:'primary'}))+
    '<div class="stack">'+surface(section('exchangeRates',d.rates.stale?badge('stale'):'')+
      (d.rates.lastSuccess?'<p class="hint">'+e(formatDay(d.rates.lastSuccess)+' '+formatTime(d.rates.lastSuccess))+'</p>':'')+
      table(['currency','rate','date'],d.rates.items.slice(0,12).map(x=>[e(x.currency),e(nf(x.rate)),e(formatDay(x.rate_date))])))+
    surface(table(['name','status','date','total','notes'],d.items.map(x=>[e(x.name),badge(x.status),
      x.last_success?e(formatDay(x.last_success)+' '+formatTime(x.last_success)):'—',x.records??'—',e(t(x.error_code??x.note??''))])))+
    surface(section('bnovoStaging',bnovo?.configured?btn('fetchBookings','bnovoFetch',{style:'primary'}):badge('notConnected'))+
      table(['reference','external','room','arrival','departure','status','source',''],d.staged.items.map(({summary:x,external_id,reservation_id})=>
       [e(x.reference??external_id),e(x.partnerReference??'—'),e(x.room??'—'),e(x.arrival??'—'),e(x.departure??'—'),e(x.status??'—'),e(x.source??'—'),
         reservation_id?detail(reservation_id):x.arrival&&x.departure&&!x.cancelled?btn('importBooking','bnovoApply',{id:external_id,style:'flat'}):''
       ])))+'</div>';
}
function messages(d){
  return heading('messages','','',add('add','messageNew'))+surface(table(['reference','category','language','status','date',''],
    d.items.map(x=>[e(x.booking_ref),e(t(x.category)),e(t('language'+x.language.toUpperCase())),badge(x.state),formatDay(x.updated_at),
      edit('messageEdit',x.id)])));
}
function reviews(d){
  return heading('reviews','','',btn('importReviews','reviewImport',{glyph:'doc'})+add('add','reviewNew'))+surface(table(['source','date','rating','guest','notes','status',''],
    d.items.map(x=>[e(x.source),formatDay(x.review_date),e(x.rating),e(x.display_name||'—'),e(x.body??''),
      x.reply_state?badge(x.reply_state):'—',btn('reply','reviewReply',{id:x.id,style:'flat'})])));
}
function insights(d){
  return heading('insights','','',btn('print','print'))+
    surface(tool(field('from','from',d.from,{type:'date'})+field('to','to',d.to,{type:'date'})))+
    stats([stat('reviews',nf(d.reviewCount),'','star'),stat('rating',d.average??'—',d.ratingChange===null?'':String(d.ratingChange>0?'+':'')+d.ratingChange,'star','yellow'),
      stat('housekeeping',nf(d.cleaned),'','spark','blue'),stat('revenue',cash(d.receipts),'','trend','lilac')])+
    '<div class="stack">'+surface(section('reviews')+(d.themes.length?table(['category','total'],d.themes.map(x=>[e(t(x.theme)),nf(x.count)])):
      '<p class="notice">'+e(t('insufficient'))+'</p>'))+
    surface(section('insights')+(d.recommendations.length?d.recommendations.map(x=>'<p class="notice">'+e(t(x.theme))+' · '+e(t(x.action))+
      ' ('+nf(x.count)+')</p>').join(''):'<p class="notice">'+e(t('insufficient'))+'</p>'))+'</div>';
}
const renders={dashboard,reservations:reservationList,calendar,rooms:roomList,guests,housekeeping:cleaning,kitchen,finance:ledger,debts,
  shifts,employees,schedules,contacts,settings,audit:auditLog,notifications,profile,integrations,messages,reviews,insights};
export function renderPage(data){return renders[state.page](data);}

