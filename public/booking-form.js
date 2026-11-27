import { api,btn,cash,day,dialog,e,errorText,field,modal,move,nf,query,state,t } from './ui.js';
import { sourceList } from './pages.js';

const text=(name,label,value='',options={})=>field(name,label,value,options);
const number=(name,label,value,min=0,max)=>field(name,label,value,{type:'number',required:true,min,max});
const select=(name,label,value,list)=>field(name,label,value,{list,required:true});
const memo=(name,label,value='')=>field(name,label,value,{type:'textarea',wide:true});
const options=(items,label=item=>item.name)=>items.map(item=>[item.id,label(item)]);
const section=(key,fields)=>'<section class="booking-section"><h3>'+e(t(key))+
  '</h3><div class="form-grid">'+fields+'</div></section>';
const stayLength=(arrival,departure)=>Math.round((Date.parse(departure)-Date.parse(arrival))/86400000);

function bedField(room,picked){
  if(!room?.dorm) return '<input type="hidden" name="bedId" value="">';
  const beds=room.beds.filter(bed=>bed.active);
  return select('bedId','bed',picked||beds[0]?.id,options(beds,bed=>t('bed')+' '+bed.label));
}
function breakfastRows(count,values){
  return Array.from({length:count},(_,index)=>
    field('breakfast'+index,t('guest')+' '+(index+1),values[index]?.breakfast,{type:'checkbox'})+
    text('dietary'+index,'dietary',values[index]?.dietary??'')).join('');
}
function quoteMarkup(quote){
  const charges=[['nightlyRate','USD '+(quote.nightly/100).toFixed(2)+' × '+nf(quote.days)],
    ['accommodation',cash(quote.base)],['discount','−'+cash(quote.discount)],
    ['city',cash(quote.city)],['other',cash(quote.other)]];
  return '<dl class="booking-breakdown">'+charges.filter(([key])=>
    !['discount','city','other'].includes(key)||quote[key]>0).map(([key,value])=>
    '<div><dt>'+e(t(key))+'</dt><dd>'+e(value)+'</dd></div>').join('')+'</dl>';
}
function attachQuote(f,id){
  const details=f.querySelector('[data-booking-quote]');
  const total=f.querySelector('[data-booking-total]');
  let revision=0,lastQuery=null,timer;
  return function refreshQuote(){
    const {roomId,bedId,arrival,departure,adults,children,source,rate,city,other,nightCount}=f.elements;
    const params=query({reservationId:id,roomId:roomId.value,bedId:bedId.value,arrival:arrival.value,departure:departure.value,
      adults:adults.value,children:children.value,source:source.value,rate:rate.value.trim(),city:city.value,other:other.value});
    const valid=Boolean(roomId.value&&arrival.value&&departure.value&&rate.value.trim()&&nightCount.checkValidity());
    const key=valid?params:'';
    if(key===lastQuery) return;
    lastQuery=key;
    const current=++revision;
    clearTimeout(timer);
    total.textContent='—';
    details.textContent=t(valid?'loading':'bookingQuoteRequired');
    if(!valid) return;
    timer=setTimeout(async ()=>{
      try{
        const quote=await api('reservations/quote'+params);
        if(current!==revision||!f.isConnected) return;
        details.innerHTML=quoteMarkup(quote);
        total.textContent=cash(quote.total);
      }catch(error){
        if(current===revision&&f.isConnected) details.textContent=errorText(error);
      }
    },150);
  };
}

export async function bookingForm(id,prefill={}){
  const [inventory,guestRecords,detail,rates]=await Promise.all([
    api('rooms'),api('guests'),id?api('reservations/'+id):null,api('rates').catch(()=>null)
  ]);
  const r=detail?.reservation??{};
  const rooms=inventory.items.filter(room=>room.active&&(!room.maintenance||room.id===r.room_id));
  const arrival=r.arrival??prefill.arrival??day();
  const departure=r.departure??prefill.departure??move(arrival,1);
  const roomId=r.room_id??prefill.roomId??rooms[0]?.id;
  const selectedRoom=rooms.find(room=>room.id===roomId);
  const guestOptions=options(guestRecords.items);
  if(r.lead_guest_id&&!guestOptions.some(([key])=>key===r.lead_guest_id)) guestOptions.push([r.lead_guest_id,r.guest_name]);
  const defaultRate=String(r.rate_uzs??(state.demo?'12900':rates?.items?.find(row=>row.currency==='USD'&&!rates.stale)?.rate??''));
  const adults=r.adults??prefill.adults??1;
  const children=r.children??prefill.children??0;
  const days=stayLength(arrival,departure);

  const period=section('bookingStay',
    text('arrival','arrival',arrival,{type:'date',required:true})+
    text('departure','departure',departure,{type:'date',required:true})+
    number('nightCount','calendarNightCount',days,1,365));
  const accommodation=section('bookingPlacement',
    select('roomId','room',roomId,options(rooms))+
    '<div id="bed-slot"'+(selectedRoom?.dorm?'':' hidden')+'>'+bedField(selectedRoom,r.bed_id??prefill.bedId??'')+'</div>'+
    number('adults','adults',adults,1,50)+number('children','children',children,0,49)+
    select('source','source',r.source??prefill.source??'walk_in',sourceList())+
    select('status','status',r.status==='pending'?'pending':'confirmed',['confirmed','pending']));
  const price=section('bookingCost',
    text('rate','rate',defaultRate,{required:true,inputMode:'decimal'})+
    number('city','city',r.city_uzs??0)+number('other','other',r.other_uzs??0)+
    '<div class="field wide booking-price" data-booking-quote role="status"></div>');
  const guest=section('guest',
    field('guestId','guest',r.lead_guest_id??'',{list:[['',t('add')+' · '+t('guest')],...guestOptions],wide:true})+
    '<div class="form-grid field wide" id="new-guest">'+text('name','fullName','',{wide:true})+
    text('phone','phone','',{type:'tel'})+text('email','email','',{type:'email'})+'</div>');
  const extras='<details class="booking-section"><summary>'+e(t('bookingExtras'))+'</summary><div class="form-grid">'+
    text('externalId','external',r.external_id??prefill.externalId??'')+
    field('early','early',r.early,{type:'checkbox'})+
    '<fieldset class="field-set field wide"><legend>'+e(t('breakfast'))+
    '</legend><div class="form-grid" id="breakfast-people">'+breakfastRows(adults+children,detail?.guests??[])+'</div></fieldset>'+
    memo('special','special',r.special??'')+memo('notes','notes',r.notes??'')+'</div></details>';
  const hidden=prefill.bnovoId?'<input type="hidden" name="bnovoId" value="'+e(prefill.bnovoId)+'">':'';
  modal(id?'edit':'newBooking','<form class="booking-form" data-form="booking" data-id="'+e(id)+'">'+
    '<div class="booking-body">'+hidden+period+accommodation+price+guest+extras+'</div>'+
    '<div class="booking-footer"><div class="form-error" role="alert"></div><div class="booking-footer-row">'+
    '<div class="booking-footer-total"><span>'+e(t('total'))+'</span><strong data-booking-total aria-live="polite">—</strong></div>'+
    btn(id?'save':'bookingCreate','',{style:'primary',type:'submit'})+'</div></div></form>',{variant:'booking-drawer'});

  const f=dialog().querySelector('.booking-form');
  const refreshQuote=attachQuote(f,id);
  const sync=event=>{
    const fields=f.elements;
    const room=rooms.find(item=>item.id===fields.roomId.value);
    const bedSlot=f.querySelector('#bed-slot');
    if(bedSlot.dataset.room!==room?.id){
      const picked=bedSlot.dataset.room?'':fields.bedId.value;
      bedSlot.innerHTML=bedField(room,picked);
      bedSlot.dataset.room=room?.id??'';
    }
    bedSlot.hidden=!room?.dorm;
    if(event?.target.name==='nightCount'){
      if(fields.nightCount.checkValidity()&&fields.arrival.value)
        fields.departure.value=move(fields.arrival.value,Number(fields.nightCount.value));
    }else if(['arrival','departure'].includes(event?.target.name)){
      const length=stayLength(fields.arrival.value,fields.departure.value);
      if(event.target.name==='arrival'&&fields.arrival.value&&!(length>0)){
        fields.departure.value=move(fields.arrival.value,Math.max(1,Number(fields.nightCount.value)||1));
      }
      const next=stayLength(fields.arrival.value,fields.departure.value);
      fields.nightCount.value=Number.isFinite(next)?String(next):'';
    }
    f.querySelector('#new-guest').hidden=Boolean(fields.guestId.value);
    fields.name.required=!fields.guestId.value;
    const count=Math.min(50,Math.max(1,Number(fields.adults.value)+Number(fields.children.value)));
    const breakfast=f.querySelector('#breakfast-people');
    if(breakfast.childElementCount!==count*2){
      const values=Array.from(breakfast.querySelectorAll('[type=checkbox]')).map((input,index)=>
        ({breakfast:input.checked,dietary:fields['dietary'+index]?.value}));
      breakfast.innerHTML=breakfastRows(count,values);
    }
    refreshQuote();
  };
  f.addEventListener('input',sync);
  f.addEventListener('change',sync);
  sync();
}
