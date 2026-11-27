import { formatDay,move,nf,t } from './ui.js';

function freeCell(target){
  return target instanceof Element?target.closest('button[data-calendar-night]'):null;
}
function dateRange(start,end){
  const row=start.closest('[data-calendar-unit]');
  if(!row||row!==end?.closest('[data-calendar-unit]')) return null;
  const [arrival,last]=[start.dataset.calendarNight,end.dataset.calendarNight].sort();
  const departure=move(last,1);
  const nights=(Date.parse(departure)-Date.parse(arrival))/86400000;
  const cells=Array.from(row.querySelectorAll('button[data-calendar-night]')).filter(cell=>
    cell.dataset.calendarNight>=arrival&&cell.dataset.calendarNight<=last);
  if(cells.length!==nights) return null;
  return {arrival,departure,nights,cells,roomId:row.dataset.roomId,bedId:row.dataset.bedId||undefined};
}

export function attachCalendarSelection(onSelect){
  let anchor=null;
  let pointer=null;
  let painted=[];
  let suppressClick=false;
  const hit=event=>freeCell(document.elementFromPoint(event.clientX,event.clientY));
  function paint(range,notice){
    for(const cell of painted){
      cell.classList.remove('calendar-selected');
      cell.setAttribute('aria-pressed','false');
    }
    painted=range?.cells??[];
    for(const cell of painted){
      cell.classList.add('calendar-selected');
      cell.setAttribute('aria-pressed','true');
    }
    const status=document.querySelector('[data-calendar-selection]');
    const message=notice?t(notice):range?
      formatDay(range.arrival)+' – '+formatDay(range.departure)+' · '+t('calendarNightCount')+' '+nf(range.nights):
      t('calendarSelectHint');
    if(status&&status.textContent!==message) status.textContent=message;
  }
  function cancel(){
    anchor=null;
    pointer=null;
    paint(null);
  }
  function finish(start,end){
    if(!start.isConnected) return cancel();
    const range=dateRange(start,end);
    if(!range){
      anchor=start;
      paint(dateRange(start,start),'calendarRangeUnavailable');
      return;
    }
    cancel();
    const {arrival,departure,roomId,bedId}=range;
    onSelect({arrival,departure,roomId,bedId});
  }
  document.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0) return;
    suppressClick=false;
    pointer=null;
    const cell=freeCell(event.target);
    if(cell&&event.pointerType!=='touch'){
      pointer={id:event.pointerId,start:cell,x:event.clientX,y:event.clientY,moved:false};
    }
  });
  document.addEventListener('pointermove',event=>{
    if(pointer?.id!==event.pointerId) return;
    if(!(event.buttons&1)) return cancel();
    if(!pointer.moved&&Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)<5) return;
    pointer.moved=true;
    const range=dateRange(pointer.start,hit(event));
    paint(range,range?'':'calendarRangeUnavailable');
  });
  document.addEventListener('pointerup',event=>{
    if(pointer?.id!==event.pointerId) return;
    const {start,moved}=pointer;
    pointer=null;
    if(!moved) return;
    suppressClick=true;
    finish(start,hit(event));
  });
  document.addEventListener('pointercancel',event=>{
    if(pointer?.id===event.pointerId) cancel();
  });
  document.addEventListener('click',event=>{
    const cell=freeCell(event.target);
    if(suppressClick&&event.detail>0&&event.target instanceof Element&&event.target.closest('.calendar-scroll')){
      suppressClick=false;
      event.stopImmediatePropagation();
      return;
    }
    if(!cell) return;
    if(anchor?.isConnected&&anchor.closest('[data-calendar-unit]')===cell.closest('[data-calendar-unit]')){
      finish(anchor,cell);
      return;
    }
    anchor=cell;
    paint(dateRange(cell,cell),'calendarChooseLastNight');
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&(anchor||pointer)) cancel();
  });
  return {cancel};
}
