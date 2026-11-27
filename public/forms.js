import { api,badge,btn,cash,day,desk,dialog,director,e,empty,errorText,field,form,formatDay,formatTime,icon,kv,modal,move,nf,query,section,state,t,table,toast,verifiedCash } from './ui.js';
import { formatRoom,paymentStatus,sourceLabel } from './pages.js';
import { bookingForm } from './booking-form.js';

const input=(name,label,value='',options={})=>field(name,label,value,options);
const memo=(name,label,value='')=>field(name,label,value,{type:'textarea',wide:true});
const check=(name,label,value=false)=>field(name,label,value,{type:'checkbox'});
const num=(name,label,value=0,min=0)=>field(name,label,value,{type:'number',required:true,min});
const select=(name,label,value,list)=>field(name,label,value,{list,required:true});
const idOptions=(items,display=x=>x.name)=>items.map(x=>[x.id,display(x)]);
const roles=['director','admin','cook','housekeeping'];
const currencies=['UZS','USD','EUR','RUB'];
const bucket=['accommodation','city','other'];
const checklist=['linen','towels','bathroom','trash','floor','furniture','supplies'];
const attribute=id=>'data-id="'+e(id??'')+'"';
const posted=values=>({name:values.name,phone:values.phone,email:values.email,notes:values.notes});
const item=(id)=>state.data?.items?.find(x=>x.id===id);
const options=['','normal','high','urgent'].slice(1);
const operation=()=>crypto.randomUUID();

async function reservation(id,tab='detail'){
  const d=await api('reservations/'+id),r=d.reservation,b=d.balance;
  const evidenceStatus=paymentStatus(b);
  const tabs=['detail','guests','payments','messages','registration','history'];
  const header='<div class="row between"><div><h2>'+e(r.guest_name)+'</h2><p class="muted">'+e(r.reference)+' · '+e(formatRoom(r))+'</p></div>'+
    badge(r.status)+'</div><div class="segmented">'+tabs.map(x=>'<button type="button" class="'+(tab===x?'current':'')+
      '" data-action="reservation" data-id="'+e(id)+'" data-value="'+x+'">'+e(t(x))+'</button>').join('')+'</div>';
  let content='';
  if(tab==='detail'){
    const financial=d.bnovoReport&&b.due===null
      ?'<p class="notice">'+e(t('paymentExportRequired'))+'</p>'+
        kv('accommodation','—')+kv('city','—')+kv('paid','—')+kv('due','—')+
        kv('importReportedTotal',d.bnovoReport.reportedTotal??'—')+
        kv('importReportedBalance',d.bnovoReport.reportedBalance??'—')+
        kv('currency',d.bnovoReport.currency??'—')
      :kv('accommodation',cash(r.base_uzs))+kv('discount',cash(r.discount_uzs))+kv('city',cash(r.city_uzs))+
        kv('other',cash(r.other_uzs))+(r.rate_uzs===null?'':kv(r.rate_origin==='cbu'?'officialRate':'manualRate',nf(r.rate_uzs)))+
        kv('paid',cash(b.paid))+
        kv('due',verifiedCash(b.due),true);
    content='<div class="form-grid"><div>'+kv('arrival',formatDay(r.arrival))+kv('departure',formatDay(r.departure))+
      kv('nights',nf((Date.parse(r.departure)-Date.parse(r.arrival))/86400000))+kv('payments',t(evidenceStatus))+
      kv('source',sourceLabel(r.source))+kv('external',r.external_id??'—')+
      (d.externalLinks??[]).map(x=>kv(x.provider,x.external_id)).join('')+'</div><div>'+
      financial+'</div></div>'+
      (r.special?'<p class="notice">'+e(r.special)+'</p>':'')+(r.notes?'<p class="hint">'+e(r.notes)+'</p>':'')+
      (r.source==='etg'?(d.payments.some(x=>x.kind==='partner')&&b.accommodation===0?badge('partner'):'<p class="notice warning">'+e(t('manualVerify'))+'</p>'):'')+
      '<div class="dialog-actions">'+
      (r.rate_uzs!==null&&['pending','confirmed','checked_in'].includes(r.status)?btn('edit','bookingEdit',{id,glyph:'doc'}):'')+
      (director()&&d.bnovoReport&&b.due===null?btn('verifyOpening','verifyOpening',{id,glyph:'doc'}):'')+
      (r.status==='pending'?btn('confirm','bookingTransition',{id,value:'confirmed'}):'')+
      (r.status==='confirmed'?btn('checkIn','bookingTransition',{id,value:'checked_in',style:'primary',glyph:'in'}):'')+
      (r.status==='checked_in'?btn('checkOut','bookingCheckout',{id,style:'primary',glyph:'exit'}):'')+
      (['pending','confirmed'].includes(r.status)?btn('cancelBooking','bookingCancel',{id,value:'cancelled',style:'danger'})+
      btn('markNoShow','bookingCancel',{id,value:'no_show'}):'')+'</div>';
  }
  if(tab==='guests') content=kv('fullName',r.guest_name)+kv('phone',r.phone??'—')+kv('email',r.email??'—')+
    table(['guest','adults','breakfast','dietary'],d.guests.map((x,i)=>[e(x.name??t('guest')+' '+(i+1)),e(t(x.child?'children':'adults')),
      x.breakfast?icon('check'):'—',e(x.dietary??'—')]));
  if(tab==='payments') {
    const evidence=r.source==='etg'?await api('reservations/'+id+'/mail-search').catch(()=>null):null;
    const mail=evidence?'<div class="notice">'+e(t('mailCandidates'))+
      (evidence.enabled?btn('searchMail','mailSearch',{id,style:'flat',glyph:'search'}):'')+
      (evidence.status?badge(evidence.status.state):'')+
      (evidence.status?.last_error?'<p>'+e(t(evidence.status.last_error))+'</p>':'')+
      (evidence.items.length?table(['email','reference','date'],evidence.items.map(x=>[e(x.sender),e(x.message_id),e(formatDay(x.received_at))])):'')+'</div>':'';
    const verified=b.due!==null;
    content=(verified?'<div class="form-grid"><div>'+kv('accommodation',cash(b.accommodation))+kv('city',cash(b.city))+kv('other',cash(b.other))+
    '</div><div>'+kv('total',cash(b.total))+kv('paid',cash(b.paid))+kv('due',cash(b.due),true)+'</div></div>'+
    '<div class="row">'+btn('payment','paymentNew',{id,style:'primary',glyph:'plus'})+btn('refund','paymentNew',{id,value:'refund'})+
    (r.source==='etg'?btn('partner','paymentNew',{id,value:'partner'}):'')+btn('debtNote','debtNote',{id})+'</div>':
    '<p class="notice">'+e(t('paymentExportRequired'))+'</p>'+
      (director()&&d.bnovoReport?btn('verifyOpening','verifyOpening',{id,glyph:'doc'}):''))+
    table(['date','status','channel','amount','reference'],d.payments.map(p=>[e(formatDay(p.at)+' '+formatTime(p.at)),badge(p.kind),
      e(t(p.channel)),e(cash(p.amount_uzs)),e(p.reference??'—')]))+
    (d.debtNotes.length?table(['date','status','notes'],d.debtNotes.map(n=>[formatDay(n.at),badge(n.state),e(n.note)])):'')+mail; }
  if(tab==='registration') {
    const reg=d.registration??{};
    const levies=await api('levies'+query({reservation:id})).catch(()=>({assessments:[]}));
    content='<p class="notice">'+e(t('manualReg'))+' · '+e(t('manualVerify'))+'</p>'+
      '<p><a href="https://emehmon.uz/" target="_blank" rel="noopener">E-Mehmon</a></p>'+
      form('registration',select('state','status',reg.state??'required',['required','pending','submitted','confirmed','failed','not_applicable'])+
        input('reference','reference',reg.reference??'')+memo('evidence','evidence',reg.evidence??''),'save',attribute(id))+
        section('statutoryLevy',btn('add','levyAssessment',{id,style:'flat'}))+
        table(['date','assessed','collected','remitted','evidence'],levies.assessments.map(x=>[
          formatDay(x.assessment_at),e(cash(x.assessed)),e(cash(x.collected)),e(cash(x.remitted)),e(x.evidence)
        ]));
  }
  if(tab==='history') content=table(['date','employee','status'],d.history.map(x=>[e(formatDay(x.at)+' '+formatTime(x.at)),e(x.actor_name??'—'),e(t(x.action))]))+
    (d.bnovoHistory?.length?section('bnovo_import')+
      table(['date','importReportedTotal','importReportedBalance','currency'],d.bnovoHistory.map(x=>[
        e(formatDay(x.created_at)+' '+formatTime(x.created_at)),e(x.total??'—'),e(x.balance??'—'),e(x.currency??'—')
      ])):'');
  if(tab==='messages'){
    const messages=await api('messages'+query({reservation:id})).catch(()=>({items:[]}));
    content=btn('add','messageNew',{id,style:'primary'})+
      table(['date','category','status',''],messages.items.map(x=>[formatDay(x.updated_at),e(t(x.category)),badge(x.state),
        btn('edit','messageEdit',{id:x.id,style:'flat'})]));
  }
  modal(r.reference,header+content);
}
const ledgerChannels=['cash','terminal','transfer'];
const paymentChannels=()=>ledgerChannels.map(channel=>[channel,t(channel==='terminal'?'cardTerminal':channel)]);
const paymentBucket=(balance,kind)=>kind==='refund'||kind==='partner'?'accommodation':
  bucket.find(key=>balance?.[key]>0)??'accommodation';
const shiftInput=shiftId=>shiftId?'<input type="hidden" name="shiftId" value="'+e(shiftId)+'">':'';
const shiftBack=shiftId=>btn('shiftDetails','shiftDetails',{id:shiftId,style:'flat',glyph:'list'});
async function paymentForm(reservationId,kind='payment',shiftId=null){
  const picking=!reservationId&&Boolean(shiftId);
  const d=reservationId?await api('reservations/'+reservationId):null;
  const candidates=picking?(await api('debts')).items:[];
  if(picking&&!candidates.length) return modal('addPayment','<p class="notice">'+e(t('noPaymentsDue'))+'</p>'+shiftBack(shiftId));
  const title=picking?'addPayment':kind;
  const currency=currencies[0];
  const linked=Boolean(reservationId)||picking;
  const guestField=reservationId?'<input type="hidden" name="reservationId" value="'+e(reservationId)+'">':
    picking?field('reservationId','guest','',{required:true,wide:true,list:[['',t('choosePaymentGuest')],
      ...idOptions(candidates,r=>r.guest_name+' · '+formatRoom(r)+' · '+r.reference+' · '+cash(r.due))]}):'';
  const chooseKind=linked?'<input type="hidden" name="kind" value="'+e(kind)+'">':
    select('kind','status','expense',['expense','cash_in','cash_out']);
  const chooseChannel=kind==='partner'?'<input type="hidden" name="channel" value="partner">':select('channel','channel','cash',paymentChannels());
  const body=shiftInput(shiftId)+guestField+chooseKind+chooseChannel+select('currency','currency',currency,currencies)+
    (linked?select('bucket','fees',paymentBucket(d?.balance,kind),bucket):
    select('category','category','other',['salary','food','cleaning supplies','maintenance','transport','shopping','utilities','other']))+
    field('displayAmount','amount','',{type:'number',step:'0.01',min:'0.01',required:true})+
    input('rate','rate',kind==='partner'?String(d.reservation.rate_uzs):'')+
    input('reference','reference','',{required:kind==='partner',wide:true})+memo('notes',kind==='partner'?'evidence':'notes')+
    '<input type="hidden" name="operation" value="'+operation()+'">';
  modal(title,(d?'<p class="notice">'+e(d.reservation.reference+' · '+d.reservation.guest_name)+' · '+e(t('due')+' '+verifiedCash(d.balance.due))+'</p>':'')+
    form('ledger',body,'save',attribute(reservationId))+(shiftId?shiftBack(shiftId):''));
  if(picking){
    const f=dialog().querySelector('[data-form="ledger"]');
    const chooser=f.elements.reservationId;
    const submit=f.querySelector('[type=submit]');
    const message=f.querySelector('.form-error');
    submit.disabled=true;
    chooser.addEventListener('change',async ()=>{
      const selected=chooser.value;
      submit.disabled=true;
      message.textContent='';
      if(!selected) return;
      try{
        const data=await api('reservations/'+selected);
        if(chooser.value!==selected||!f.isConnected) return;
        f.elements.bucket.value=paymentBucket(data.balance,kind);
        submit.disabled=false;
      }catch(error){
        if(chooser.value===selected&&f.isConnected) message.textContent=errorText(error);
      }
    });
  }
}
function shiftEntry(entry,shiftId,canCorrect){
  const signed=Number(entry.signed_amount);
  const name=entry.guest_name??(entry.category?t(entry.category):t(entry.kind));
  const room=entry.room_name?'<span>'+e(formatRoom(entry))+'</span>':'';
  const meta=[t(entry.kind),t(entry.channel),formatDay(entry.at)+' '+formatTime(entry.at)];
  return '<li class="shift-entry"><div class="shift-entry-person"><strong>'+e(name)+'</strong>'+room+
    '<small>'+e(meta.join(' · '))+'</small>'+(entry.notes?'<small>'+e(entry.notes)+'</small>':'')+
    '</div><div class="shift-entry-amount"><strong class="'+(signed>0?'incoming':'')+'">'+
    e((signed>0?'+':'')+cash(signed))+'</strong>'+
    (entry.reversed?badge('ledgerReversed'):canCorrect&&entry.kind==='payment'?
      btn('correctPayment','shiftCorrect',{id:entry.id,value:shiftId,style:'flat limit'}):'')+'</div></li>';
}
async function shiftDetails(id,offset=0){
  const [shifts,records]=await Promise.all([api('shifts'),api('ledger'+query({shift:id,offset}))]);
  const shift=shifts.items.find(item=>item.id===id);
  if(!shift) throw new Error('shiftChanged');
  const canAdd=!shift.end_at&&(director()||shift.employee_id===state.session.id);
  const canCorrect=canAdd&&director();
  const pagination='<div class="row">'+(offset?btn('previous','shiftDetails',{id,value:String(Math.max(0,offset-100))}):'')+
    (records.more?btn('next','shiftDetails',{id,value:String(offset+100)}):'')+'</div>';
  modal('currentShift',
    '<div class="shift-summary"><div class="grow"><h3>'+e(shift.employee_name)+'</h3><p>'+
    e(t(shift.kind)+' · '+formatDay(shift.start_at)+' '+formatTime(shift.start_at))+'</p></div>'+
    badge(shift.end_at?'settled':'shiftOpen')+'</div>'+
    section('shiftEntries',canAdd?btn('addPayment','shiftPayment',{id,style:'primary',glyph:'plus'}):'')+
    (records.items.length?'<ul class="shift-ledger">'+records.items.map(entry=>shiftEntry(entry,id,canCorrect)).join('')+'</ul>':empty())+
    (offset||records.more?pagination:''));
}
async function shiftCorrection(id,shiftId){
  const {items}=await api('ledger'+query({entry:id,shift:shiftId}));
  const entry=items[0];
  if(!entry||entry.reversed||entry.kind!=='payment') throw new Error('recordChanged');
  const original=Number(entry.original_minor);
  const amount=entry.currency==='UZS'?String(original):(original/100).toFixed(2);
  modal('correctPayment','<p class="notice">'+e(entry.guest_name+' · '+formatRoom(entry))+'</p>'+
    '<p class="hint">'+e(t('correctionHint'))+'</p>'+
    form('shiftCorrection',shiftInput(shiftId)+
      '<input type="hidden" name="operation" value="'+operation()+'">'+
      '<input type="hidden" name="reversalOperation" value="'+operation()+'">'+
      '<input type="hidden" name="currency" value="'+e(entry.currency)+'">'+
      select('channel','channel',entry.channel,paymentChannels())+
      field('displayAmount',t('amount')+' · '+entry.currency,amount,{type:'number',min:entry.currency==='UZS'?'1':'0.01',
        step:entry.currency==='UZS'?'1':'0.01',required:true})+
      field('reason','reason','',{type:'textarea',wide:true,required:true}),'save',attribute(id))+
    shiftBack(shiftId));
}
function guestForm(g={}){
  modal(g.id?'edit':'add',form('guest',input('name','fullName',g.name,{required:true,wide:true})+
    input('phone','phone',g.phone,{type:'tel'})+input('email','email',g.email,{type:'email'})+memo('notes','notes',g.notes),'save',attribute(g.id))+
    (g.id&&director()?'<div class="dialog-actions">'+btn('delete','deleteAsk',{id:g.id,value:'guests',style:'danger'})+'</div>':''));
}
async function findRoom(id){
  const inventory=state.data?.inventory??(state.page==='rooms'?state.data.items:null);
  return (inventory??(await api('rooms')).items).find(r=>r.id===id);
}
async function roomForm(id){
  const r=id?await findRoom(id):{};
  modal(id?'edit':'add',form('room',input('name','name',r.name,{required:true})+input('category','category',r.category,{required:true})+
    num('capacity','capacity',r.capacity??1,1)+input('floor','roomFloor',r.floor)+
    check('dorm','dorm',r.dorm)+check('active','active',r.active??true)+check('maintenance','maintenance',r.maintenance)+
    input('rates','nightlyRates',r.prices?.map(x=>(x.usdCents/100).toFixed(2)).join(', ')??'',{wide:true,required:true})+
    input('beds','bedLabels',r.beds?.filter(x=>x.active).map(b=>b.label).join(', ')??'',{wide:true})+memo('notes','notes',r.notes),
    'save',attribute(id)));
}
function employeeForm(r={}){
  modal(r.id?'edit':'add',form('employee',input('name','fullName',r.name,{required:true})+input('username','username',r.username,{required:true})+
    select('role','role',r.role??'admin',roles)+select('language','language',r.language??'ru',['ru','en','uz'].map(x=>[x,t('language'+x.toUpperCase())]))+
    input('phone','phone',r.phone,{type:'tel'})+input('password','temporaryPassword','',{type:'password',required:!r.id,auto:'new-password'})+
    check('active','active',r.active??true)+check('canInspect','canInspect',r.canInspect??true)+
    field('expenseLimit','expenseLimit',r.expenseLimit??'',{type:'number',min:0,wide:true}),'save',attribute(r.id)));
}
function contactForm(r={}){
  modal(r.id?'edit':'add',form('contact',input('name','name',r.name,{required:true})+input('position','position',r.position)+
    input('phone','phone',r.phone,{required:true,type:'tel'})+input('email','email',r.email,{type:'email'})+
    select('category','category',r.category??'other',['director','manager','maintenance','security','medical','taxi','supplier','other'])+
    check('priority','urgent',r.priority)+memo('notes','notes',r.notes),'save',attribute(r.id))+
    (r.id?'<div class="dialog-actions">'+btn('delete','deleteAsk',{id:r.id,value:'contacts',style:'danger'})+'</div>':''));
}
async function scheduleForm(r={}){
  const staff=(await api('staff')).items;
  modal(r.id?'edit':'add',form('schedule',select('employee','employee',r.employee_id??staff[0]?.id,idOptions(staff))+
    input('day','date',r.work_date??day(),{type:'date',required:true})+select('kind','status',r.kind??'day',['day','night'])+
    select('state','status',r.state??'scheduled',['scheduled','absent','cancelled'])+
    input('start','start',r.start_time?.slice(0,5)??'09:00',{type:'time',required:true})+
    input('end','end',r.end_time?.slice(0,5)??'18:00',{type:'time',required:true})+memo('notes','notes',r.notes),'save',attribute(r.id)));
}
async function newTask(){
  const [inventory,staff]=await Promise.all([api('rooms'),api('staff')]);
  const rooms=inventory.items.filter(r=>r.active);
  modal('newTask',form('task',select('room','room',rooms[0]?.id,idOptions(rooms))+'<div id="clean-bed"></div>'+
    field('assignee','assigned','',{list:[['',t('unassigned')],...idOptions(staff.items.filter(x=>x.role==='housekeeping'))]})+
    select('priority','priority','normal',options)+num('estimate','estimate',30,1)+memo('notes','notes')));
  const f=dialog().querySelector('form');
  const update=()=>{
    const selected=rooms.find(x=>x.id===f.elements.room.value);
    f.querySelector('#clean-bed').innerHTML=selected?.dorm?field('bed','bed','',{list:[['',t('all')],...idOptions(selected.beds.filter(b=>b.active),b=>b.label)]}):'';
  };
  f.elements.room.addEventListener('change',update);update();
}
function exportCsv(kind){
  const datasets={
    ledger:['at','kind','channel','amount_uzs','signed_amount','currency','original_minor','rate_uzs','booking_ref','employee_name','notes'],
    debt:['reference','guest_name','room_name','departure','status','due'],
    schedule:['work_date','name','kind','start_time','end_time','state','notes']
  };
  const cols=datasets[kind];
  const safe=value=>{
    let str=String(value??'');
    if(/^[\t\r\n =+\-@]/.test(str)&&!/^[-+]?(?:\d+(?:\.\d+)?|\d{4}-\d{2}-\d{2})$/.test(str)) str="'"+str;
    return '"'+str.replaceAll('"','""')+'"';
  };
  const body=[cols.join(','),...state.data.items.map(x=>cols.map(c=>safe(x[c])).join(','))].join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF',body],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='topchan-'+kind+'-'+day()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
export async function openAction(action,{id,value,refresh,go}){
  switch(action){
    case 'bookingNew': return bookingForm(null,value?JSON.parse(value):{});
    case 'bookingEdit': return bookingForm(id);
    case 'verifyOpening': {
      const optionalPayments=Array.from({length:3},(_,i)=>'<details class="wide"><summary>'+
        e(t('historicalPayment')+' '+(i+1))+'</summary><div class="form-grid">'+
        field('amount'+i,'amount','',{type:'number',min:1,step:1})+
        field('channel'+i,'channel','cash',{list:['cash','terminal','transfer','partner','other']})+
        field('bucket'+i,'fees','accommodation',{list:bucket})+
        field('day'+i,'proofDate','',{type:'date',max:day()})+input('reference'+i,'reference','')+
        '</div></details>').join('');
      return modal('verifyOpening',form('verifyOpening',num('accommodation','accommodation','')+
        num('credits','verifiedCredits',0)+num('city','city','')+num('other','other',0)+
        field('evidence','openingEvidence','',{required:true,wide:true})+optionalPayments+
        field('verified','verifiedPaymentHistory',false,{type:'checkbox',required:true,wide:true}),
        'confirm',attribute(id)));
    }
    case 'reservation': return reservation(id,value);
    case 'bookingTransition':
      if(value==='checked_in'){
        const d=await api('reservations/'+id);
        return modal('checkIn',kv('guest',d.reservation.guest_name)+kv('room',formatRoom(d.reservation))+
          kv('due',verifiedCash(d.balance.due),true)+form('bookingTransition','<input type="hidden" name="state" value="checked_in">','confirm',attribute(id)));
      }
      await api('reservations/'+id+'/transition','POST',{state:value});toast(t('saved'));return reservation(id);
    case 'bookingCheckout': {
      const d=await api('reservations/'+id);
      return modal('checkOut',kv('due',verifiedCash(d.balance.due),true)+form('bookingTransition',
        '<input type="hidden" name="state" value="checked_out">'+(d.balance.due>0?check('acknowledge','debtAcknowledged'):'')+
        memo('reason','notes'),'checkOut',attribute(id)));
    }
    case 'bookingCancel':return modal(value==='no_show'?'markNoShow':'cancelBooking',form('bookingTransition',
      '<input type="hidden" name="state" value="'+e(value)+'">'+memo('reason','reason'),'confirm',attribute(id)));
    case 'guestNew': return guestForm();
    case 'guestEdit': return guestForm(item(id));
    case 'roomNew': return roomForm();
    case 'roomEdit': return roomForm(id);
    case 'roomInfo': {
      const r=await findRoom(id);
      return modal(r.name,kv('category',r.category)+kv('capacity',r.capacity)+kv('status',t(r.occupancy))+
        kv('housekeeping',t(r.cleaning))+kv('maintenance',r.maintenance?t('blocked'):'—')+
        '<div class="dialog-actions">'+(director()?btn('edit','roomEdit',{id}):'')+
        (!r.maintenance&&r.active?btn('newBooking','bookingNew',{value:JSON.stringify({roomId:id}),style:'primary'}):'')+'</div>');
    }
    case 'dashboardRange':return modal('range',form('dashboardRange',input('from','from',state.data.from,{type:'date',required:true})+
      input('to','to',state.data.to,{type:'date',required:true}),'filter'));
    case 'paymentNew':return paymentForm(id,value??'payment');
    case 'ledgerNew':return paymentForm(null,'expense');
    case 'shiftDetails':return shiftDetails(id,Number(value)||0);
    case 'shiftPayment':return paymentForm(null,'payment',id);
    case 'shiftCorrect':return shiftCorrection(id,value);
    case 'reverse':return modal('reversal',form('reverse',memo('notes','reason')+
      '<input type="hidden" name="operation" value="'+operation()+'">','confirm',attribute(id)));
    case 'debtNote':return modal('debtNote',form('debtNote',select('state','status','note',['note','contacted','escalated'])+
      memo('note','notes'),'save',attribute(id)));
    case 'shiftStart':return modal('openShift',kv('employee',state.session.name)+form('shiftStart',select('kind','status','day',['day','night'])+
      num('opening','opening')+memo('notes','handover'),'openShift'));
    case 'shiftClose': {
      const d=(await api('shifts')).current;
      if(!d||d.id!==id) throw new Error('noShift');
      const s=d.totals;
      modal('closeShift',kv('cashExpected',cash(s.expected),true)+kv('cash',cash(s.cash))+
        kv('terminal',cash(s.terminal))+kv('transfer',cash(s.transfer))+kv('expenses',cash(s.expenses))+kv('refund',cash(s.refunds))+
        kv('cash_in',cash(s.cashIn))+kv('cash_out',cash(s.cashOut))+
        '<p class="notice" id="discrepancy">'+e(t('discrepancy')+' · '+cash(0))+'</p>'+
        form('shiftClose',num('counted','cashCounted',Math.max(s.expected,0))+memo('explanation','explanation')+
        '<fieldset class="field-set field wide"><legend>'+e(t('handover'))+'</legend><div class="form-grid">'+
        ['arrivals','late','debts','cleaning','maintenance','complaints','registration'].map(key=>input('handover_'+key,key)).join('')+
        '</div></fieldset>'+memo('notes','notes'),'closeShift',attribute(id)));
      const f=dialog().querySelector('form');
      const update=()=>{const diff=Number(f.elements.counted.value)-s.expected;dialog().querySelector('#discrepancy').textContent=t('discrepancy')+' · '+cash(diff);
        f.elements.explanation.required=diff!==0;}; f.elements.counted.addEventListener('input',update);update();
      return;
    }
    case 'shiftReview':return modal('reviewShift',form('shiftReview','','confirm',attribute(id)));
    case 'employeeNew':return employeeForm();
    case 'employeeEdit':return employeeForm(item(id));
    case 'contactNew':return contactForm();
    case 'contactEdit':return contactForm(item(id));
    case 'scheduleNew':return scheduleForm();
    case 'scheduleEdit':return scheduleForm(item(id));
    case 'taskNew':return newTask();
    case 'taskTransition':
      await api('cleaning/'+id+'/transition','POST',{state:value});toast(t('saved'));return refresh({preserve:true});
    case 'taskFinish':return modal('finishCleaning',form('taskFinish',checklist.map(x=>check(x,x)).join(''),'finishCleaning',attribute(id)));
    case 'taskReturn':return modal('returnTask',form('taskReturn',memo('notes','reason'),'confirm',attribute(id)));
    case 'taskProblem':return modal('reportProblem',form('problem',memo('problem','problem')+
      field('photo','photo','',{type:'file',wide:true}),'save',attribute(id)));
    case 'deleteAsk':return modal('delete',form('delete','<input type="hidden" name="entity" value="'+e(value)+'">','confirm',attribute(id)));
    case 'csv':return exportCsv(value);
    case 'syncRates':await api('rates/refresh','POST');toast(t('queued'));return refresh({preserve:true});
    case 'bnovoFetch':return modal('fetchBookings',form('bnovoFetch',input('start','from',day(),{type:'date',required:true})+
      input('end','to',move(day(),7),{type:'date',required:true}),'fetchBookings'));
    case 'bookingFetch':return modal('fetchReviews',form('bookingFetch',input('from','from',move(day(),-30),{type:'date',required:true}),'fetchReviews'));
    case 'bnovoApply':{
      const item=state.data.staged.items.find(x=>x.external_id===id);
      if(!item||item.reservation_id||item.summary.cancelled) throw new Error('recordChanged');
      const x=item.summary;
      const source=/emerging|etg|ostrovok|ratehawk/i.test(x.source??'')?'etg':/booking\.com/i.test(x.source??'')?'booking':'bnovo';
      return bookingForm(null,{bnovoId:id,arrival:x.arrival,departure:x.departure,adults:x.adults,children:x.children,
        source,externalId:x.partnerReference??x.reference??''});
    }
    case 'levyRule':return modal('statutoryLevy',form('levyRule',input('label','name','',{required:true,wide:true})+
      input('starts','from',day(),{type:'date',required:true})+input('ends','to','',{type:'date'})+
      num('amount','personNight')+memo('reference','authorityReference')));
    case 'levyAssessment':{
      const {rules}=await api('levies');
      return modal('statutoryLevy',form('levyAssessment',field('rule','category','',{list:[['',t('not_applicable')],...idOptions(rules,x=>x.label+' · '+x.starts_on)]})+
        num('people','eligiblePeople')+num('collected','collected')+num('remitted','remitted')+memo('evidence','evidence'),'save',attribute(id)));
    }
    case 'mailSearch':await api('reservations/'+id+'/mail-search','POST');toast(t('queued'));return reservation(id,'payments');
    case 'assistant':return assistant();
    case 'reviewImport':return modal('importReviews',form('reviewImport','<p class="hint field wide">source,externalId,displayName,reviewDate,rating,language,body</p>'+
      memo('csv','CSV'),'importReviews'));
    case 'messageNew':return messageForm(null,id);
    case 'messageEdit':return messageForm(id);
    case 'reviewNew':return modal('reviews',form('review',input('source','source','Booking.com',{required:true})+
      input('externalId','external','',{required:true})+input('displayName','guest')+input('reviewDate','date',day(),{type:'date',required:true})+
      input('rating','rating','',{type:'number',min:0,max:10,step:'0.1',required:true})+select('language','language',state.lang,['ru','en','uz'])+
      memo('body','notes')));
    case 'reviewReply':return reviewReply(id);
    default:return;
  }
}
const list=x=>x?.split(',').map(s=>s.trim()).filter(Boolean)??[];
function minor(amount,currency){
  if(!/^\d+(?:\.\d{1,2})?$/.test(amount)) throw new Error('validation');
  const [whole,frac='']=amount.split('.');
  if(currency==='UZS'&&Number(frac)) throw new Error('validation');
  return currency==='UZS'?Number(whole):Number(whole)*100+Number(frac.padEnd(2,'0'));
}
async function photoData(file){
  if(!file?.size) return null;
  if(file.size>1_000_000||!['image/jpeg','image/png'].includes(file.type))throw new Error('validation');
  const raw=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
  return {photo:raw.split(',')[1],media:file.type};
}
export async function submitOperation(type,f,v,{refresh,go}){
  const id=f.dataset.id;
  const save=(path,data)=>api(path+(id?'/'+id:''),id?'PUT':'POST',data);
  let returnTo=null,tab='detail',returnShift=null;
  switch(type){
    case 'booking': {
      const entries=Array.from({length:Number(v.adults)+Number(v.children)},(_,i)=>({breakfast:!!v['breakfast'+i],dietary:v['dietary'+i]}));
      const result=await save('reservations',{guestId:v.guestId||null,guest:v.guestId?undefined:posted(v),roomId:v.roomId,bedId:v.bedId||null,
        arrival:v.arrival,departure:v.departure,adults:Number(v.adults),children:Number(v.children),source:v.source,externalId:v.externalId,
        status:v.status,rate:v.rate.trim(),city:Number(v.city),other:Number(v.other),early:!!v.early,notes:v.notes,special:v.special,guests:entries,bnovoId:v.bnovoId});
      returnTo=result.id;break;
    }
    case 'bookingTransition':await api('reservations/'+id+'/transition','POST',{state:v.state,reason:v.reason,acknowledge:!!v.acknowledge});returnTo=id;break;
    case 'guest':await save('guests',posted(v));break;
    case 'room': {
      const existing=id?await findRoom(id):null;
      const beds=list(v.beds).map(label=>({id:existing?.beds.find(b=>b.label===label)?.id,label,active:true}));
      await save('rooms',{name:v.name,category:v.category,capacity:Number(v.capacity),floor:v.floor,notes:v.notes,
        dorm:!!v.dorm,active:!!v.active,maintenance:!!v.maintenance,beds: v.dorm?beds:[],
        prices:list(v.rates).map((amount,i)=>({occupancy:i+1,usdCents:minor(amount,'USD')}))});break;
    }
    case 'dashboardRange':state.filters.dashboard={...v,period:'range'};break;
    case 'registration':await api('reservations/'+id+'/registration','PUT',v);returnTo=id;tab='registration';break;
    case 'verifyOpening': {
      const payments=[];
      for(let i=0;i<3;i++){
        if(v['amount'+i]===''&&v['day'+i]===''&&v['reference'+i]==='') continue;
        payments.push({amount:Number(v['amount'+i]),channel:v['channel'+i],bucket:v['bucket'+i],
          day:v['day'+i],reference:v['reference'+i]});
      }
      await api('reservations/'+id+'/verify-opening','POST',{accommodation:Number(v.accommodation),
        credits:Number(v.credits),city:Number(v.city),other:Number(v.other),evidence:v.evidence,verified:!!v.verified,payments});
      returnTo=id;tab='payments';break;
    }
    case 'ledger':await api('ledger','POST',{...v,amount:minor(v.displayAmount,v.currency),rate:v.rate||undefined,
      reservationId:v.reservationId||null});returnTo=id;tab='payments';returnShift=v.shiftId;break;
    case 'shiftCorrection':await api('ledger/'+id+'/correct','POST',{shiftId:v.shiftId,operation:v.operation,
      reversalOperation:v.reversalOperation,channel:v.channel,amount:minor(v.displayAmount,v.currency),reason:v.reason});
      returnShift=v.shiftId;break;
    case 'reverse':await api('ledger','POST',{kind:'reversal',reverses:id,operation:v.operation,notes:v.notes});break;
    case 'debtNote':await api('reservations/'+id+'/debt-note','POST',v);returnTo=id;tab='payments';break;
    case 'shiftStart':await api('shifts','POST',{...v,opening:Number(v.opening)});break;
    case 'shiftClose':await api('shifts/'+id+'/close','POST',{...v,counted:Number(v.counted),
      handover:Object.fromEntries(Object.entries(v).filter(([key])=>key.startsWith('handover_')).map(([key,value])=>[key.slice(9),value]))});break;
    case 'shiftReview':await api('shifts/'+id+'/review','POST');break;
    case 'employee':await save('employees',{...v,password:v.password||undefined,active:!!v.active,canInspect:!!v.canInspect,
      expenseLimit:v.expenseLimit===''?null:Number(v.expenseLimit)});break;
    case 'contact':await save('contacts',{...v,priority:!!v.priority});break;
    case 'schedule':await save('schedules',v);break;
    case 'delete':await api(v.entity+'/'+id,'DELETE');break;
    case 'task':await api('cleaning','POST',{...v,estimate:Number(v.estimate),bed:v.bed||null,assignee:v.assignee||null});break;
    case 'taskFinish':await api('cleaning/'+id+'/transition','POST',{state:'inspection',checklist:checklist.filter(x=>v[x])});break;
    case 'taskReturn':await api('cleaning/'+id+'/transition','POST',{state:'dirty',notes:v.notes});break;
    case 'problem':await api('cleaning/'+id+'/problem','POST',{problem:v.problem,...await photoData(v.photo)});break;
    case 'kitchen':await api('kitchen','PUT',v);break;
    case 'property':await api('settings/property','PUT',v);break;
    case 'discount':await api('settings/discount','PUT',{enabled:!!v.enabled,allNights:!!v.allNights,end:Number(v.end),maximum:Number(v.maximum),
      categories:list(v.categories),sources:['walk_in','phone','website'].filter(x=>v['source_'+x])});break;
    case 'bnovoFetch':await api('integrations/bnovo','POST',v);toast(t('queued'));await refresh({preserve:true});return dialog().close();
    case 'bookingFetch':await api('integrations/booking','POST',v);toast(t('queued'));await refresh({preserve:true});return dialog().close();
    case 'levyRule':await api('levies','POST',{...v,ends:v.ends||null,amount:Number(v.amount)});break;
    case 'levyAssessment':await api('reservations/'+id+'/levy','POST',{...v,rule:v.rule||null,people:Number(v.people),
      collected:Number(v.collected),remitted:Number(v.remitted)});returnTo=id;tab='registration';break;
    case 'assistant':return assistant(v.q,await api('assistant'+query({q:v.q})));
    case 'reviewImport':await api('reviews/import','POST',{items:parseReviewCsv(v.csv)});break;
    case 'message':await save('messages',v);break;
    case 'review':await api('reviews','POST',{...v,rating:Number(v.rating)});break;
    case 'reviewReply':await api('reviews/'+id+'/reply','PUT',v);break;
    default:return;
  }
  toast(t(type==='dashboardRange'?'filter':'saved'));
  await refresh({preserve:true});
  if(returnShift) return shiftDetails(returnShift);
  if(returnTo) return reservation(returnTo,tab);
  if(dialog().open) dialog().close();
}
const messageTypes=['booking_confirmation','arrival_confirmation','parking','check_in','late_arrival','payment_reminder','debt_reminder','thank_you','check_out','review_response'];
async function messageForm(id,reservationId){
  const [bookings,loaded]=await Promise.all([api('reservations'),id?api('messages/'+id):null]);
  const current=loaded?.message??{};
  const wanted=current.reservation_id??reservationId;
  const list=idOptions(bookings.items,x=>x.reference+' · '+x.guest_name);
  if(wanted&&!list.some(x=>x[0]===wanted)) {
    const reservation=(await api('reservations/'+wanted)).reservation;
    list.unshift([wanted,reservation.reference+' · '+reservation.guest_name]);
  }
  modal('messages',form('message',select('reservationId','reference',wanted??list[0]?.[0],list)+
    select('category','category',current.category??'arrival_confirmation',messageTypes)+
    select('language','language',current.language??state.lang,['ru','en','uz'])+select('state','status',current.state??'draft',['draft','approved'])+
    memo('body','notes',current.body), 'save',attribute(id)));
  const f=dialog().querySelector('form');
  if(!current.body){
    const populate=async()=>{
      if(!f.elements.reservationId.value) return;
      const body=await api('message-template'+query({reservation:f.elements.reservationId.value,category:f.elements.category.value,language:f.elements.language.value}));
      f.elements.body.value=body.body;
    };
    f.addEventListener('change',event=>{if(['reservationId','category','language'].includes(event.target.name))populate().catch(()=>{});});
    await populate();
  }
}
async function reviewReply(id){
  const d=await api('reviews/'+id),r=d.review;
  modal('reply','<p class="notice">'+e(r.body??'—')+'</p>'+
    form('reviewReply',memo('body','reply',d.reply?.body??'')+
      select('state','status',d.reply?.state??'draft',['draft','approved']),'save',attribute(id))+
    '<div class="dialog-actions">'+btn('AI · '+t('draft'),'reviewAI',{id})+'</div>');
  dialog().querySelector('[data-action=reviewAI]').addEventListener('click',async event=>{
    event.stopPropagation();const button=event.currentTarget;button.disabled=true;
    try{await api('reviews/'+id+'/draft','POST');await reviewReply(id);}catch(error){toast(t(error.message),true);}finally{button.disabled=false;}
  },{once:true});
}

function assistant(question='',result=null){
  const answer=result?'<div class="notice"><strong>'+e(t(result.label))+'</strong>'+
    (result.value!==undefined&&result.value!==null?'<p>'+e(result.label==='cashExpected'||result.label==='exchangeRates'?cash(result.value):nf(result.value))+'</p>':'')+
    (result.stale?'<p class="hint">'+e(t('stale'))+'</p>':'')+
    (result.items?.length?'<ul class="note-list">'+result.items.map(x=>'<li>'+e(x.key?t(x.key):x.label)+
      (x.value!==undefined?' · '+e(result.label==='debt'?cash(x.value):nf(x.value)):'')+
      (x.id?btn('detail','reservation',{id:x.id,style:'flat limit'}):'')+'</li>').join('')+'</ul>':'')+
    (result.options?'<p>'+e(result.options.map(t).join(' · '))+'</p>':'')+
    (result.page?btn('viewAll','go',{value:result.page,style:'flat'}):'')+'</div>':'';
  modal('assistant',form('assistant',input('q','question',question,{wide:true,required:true}),'ask')+answer);
}
function parseReviewCsv(source){
  const expected=['source','externalId','displayName','reviewDate','rating','language','body'];
  const records=[];
  let row=[],cell='',quoted=false;
  for(let index=0;index<source.length;index++){
    const ch=source[index];
    if(ch==='"'){
      if(quoted&&source[index+1]==='"'){cell+='"';index++;}
      else if(quoted||!cell)quoted=!quoted;else throw new Error('validation');
    }else if(ch===','&&!quoted){row.push(cell);cell='';}
    else if(ch==='\n'&&!quoted){row.push(cell.replace(/\r$/,''));if(row.some(Boolean))records.push(row);row=[];cell='';}
    else cell+=ch;
  }
  if(quoted)throw new Error('validation');
  row.push(cell.replace(/\r$/,''));if(row.some(Boolean))records.push(row);
  const header=records.shift();
  if(!header||header.length!==expected.length||!expected.every((name,i)=>header[i].trim()===name)||
     records.some(r=>r.length!==expected.length)) throw new Error('validation');
  return records.map(r=>Object.fromEntries(expected.map((name,i)=>[name,name==='rating'?Number(r[i]):r[i]])));
}

