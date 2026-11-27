import { read, SSF } from 'xlsx';
import yauzl from 'yauzl';
import { z } from 'zod';
import { nights, ensure } from './lib.mjs';
import { importLimits } from './bnovo-limits.mjs';
const maxCells = 64;
const unpackedLimit = 32 * 1024 ** 2;
const columns = {
  code: ['Код','Код брони','Booking code','Bnovo code'],
  arrival: ['Заезд','Check-in','Arrival'], departure: ['Выезд','Check-out','Departure'],
  booked: ['Дата брони','Booking date'], cancelled: ['Дата отмены','Cancellation date'],
  channel: ['Источник','Source','Channel'], ota: ['Код брони OTA','OTA reservation ID','OTA booking ID'],
  status: ['Статус','Status','Booking status'], ratePlan: ['Тариф','Rate plan'],
  category: ['Категория','Room type'], unit: ['Номер','Room','Room number'],
  lead: ['Гость','Guest','Guest name'], names: ['Гости','Guests'],
  phone: ['Телефон','Phone'], email: ['Email','E-mail','Эл. почта'],
  party: ['Взр./дети','Adults/children'], adults: ['Взрослые','Adults'], children: ['Дети','Children'],
  total: ['Итого','Total'], balance: ['Баланс','Balance'], currency: ['Валюта','Currency']
};
const key = value => String(value??'').normalize('NFKC').trim().toLowerCase();
const aliases = new Map(Object.entries(columns).flatMap(([field, labels]) => labels.map(label => [key(label),field])));
const statuses = new Map([
  ['pending','pending'],['ожидает','pending'],['новое','pending'],
  ['confirmed','confirmed'],['подтверждено','confirmed'],
  ['checked in','checked_in'],['checked_in','checked_in'],['проживает','checked_in'],['заселен','checked_in'],['заселён','checked_in'],
  ['checked out','checked_out'],['checked_out','checked_out'],['выехал','checked_out'],
  ['cancelled','cancelled'],['canceled','cancelled'],['отменено','cancelled'],
  ['no show','no_show'],['no_show','no_show'],['незаезд','no_show']
]);

async function inspectZip(bytes, extract) {
  const zip = await new Promise((resolve,reject) => yauzl.fromBuffer(bytes,{
    lazyEntries:true, validateEntrySizes:true, strictFileNames:true
  },(error, file) => error ? reject(error) : resolve(file)));
  return new Promise((resolve,reject) => {
    const sheets=[];
    let size=0, count=0;
    const fail=error=>{zip.close();reject(error);};
    zip.on('error',fail);
    zip.on('end',()=>resolve(sheets));
    zip.on('entry',entry=>{
      try {
        size+=entry.uncompressedSize;
        ensure(++count<=512&&size<=unpackedLimit&&!(entry.generalPurposeBitFlag&1),'importFileLimit');
        const ext=/\.(xlsx|xls|csv)$/i.exec(entry.fileName)?.[1]?.toLowerCase();
        if(!extract||!ext||entry.fileName.startsWith('__MACOSX/')) {zip.readEntry();return;}
        ensure(entry.uncompressedSize<=importLimits.input&&sheets.length<importLimits.files,'importFileLimit');
        zip.openReadStream(entry,(error,stream)=>{
          if(error) return fail(error);
          const chunks=[];
          stream.on('error',fail);
          stream.on('data',chunk=>chunks.push(chunk));
          stream.on('end',()=>{
            sheets.push({ext,bytes:Buffer.concat(chunks),name:entry.fileName.split('/').at(-1)});
            zip.readEntry();
          });
        });
      } catch(error) {fail(error);}
    });
    zip.readEntry();
  });
}

function csvText(bytes) {
  if(bytes[0]===255&&bytes[1]===254) return new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
  if(bytes[0]===254&&bytes[1]===255) return new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
  try {return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch {return new TextDecoder('windows-1251').decode(bytes);}
}
function sheetsFrom(workbook) {
  const sheets=[];
  for(const name of workbook.SheetNames) {
    const sheet=workbook.Sheets[name];
    const data=sheet?.['!data'];
    if(!data?.length) continue;
    let header;
    for(let row=0;row<Math.min(15,data.length);row++){
      const fields=new Map();
      for(const [col,cell] of (data[row]??[]).entries()){
        const field=aliases.get(key(cell?.v));
        if(field) {
          if(fields.has(field)) { fields.clear(); break; }
          fields.set(field,col);
        }
      }
      if (['code','arrival','departure','unit'].every(x=>fields.has(x))&&(fields.has('lead')||fields.has('names'))) {
        header={row,fields};
        break;
      }
    }
    if(!header) continue;
    ensure(!sheet['!fullref']&&data.length<=importLimits.rows+15,'importFileLimit');
    const records=[];
    for(let row=header.row+1;row<data.length;row++){
      const cells=data[row];
      if(!cells?.some(cell=>cell?.f||String(cell?.v??'').trim())) continue;
      const values={};
      let unsafe=false;
      for(const [field,index] of header.fields){
        const cell=cells[index];
        if(cell?.f||cell?.F||cell?.t==='e'||String(cell?.v??'').length>2000||String(cell?.v??'').includes('\0')) unsafe=true;
        values[field]=cell?.v??null;
      }
      records.push({row:row+1,values,unsafe});
    }
    const tab=key(name);
    const type=['гости','guests'].includes(tab)?'guests':header.fields.has('names')?'bookings':'rows';
    sheets.push({type,records});
  }
  return sheets;
}
const blank = value => value===null||value===undefined||['','-','—'].includes(String(value).trim());
const plain = (value,limit=120) => blank(value)?null:
  typeof value==='string'&&value.trim().length<=limit&&!/[\p{Cc}\p{Cf}]/u.test(value.trim())&&!/^[=@]/.test(value.trim())
    ?value.trim().replace(/\s+/g,' '):null;
const idValue = value => {
  if(typeof value==='number'&&!Number.isSafeInteger(value)) return null;
  const valueText=blank(value)?'':String(value).trim();
  return /^[a-z0-9][a-z0-9_./:-]{0,99}$/i.test(valueText)?valueText:null;
};
const amount = value => {
  if(blank(value)) return null;
  const text=String(value).trim().replace(/[\u00a0\u202f ]/g,'').replace(',','.');
  return /^-?\d{1,14}(?:\.\d{1,6})?$/.test(text)?text:null;
};
function dateValue(value, year1904) {
  if(blank(value)) return null;
  if(typeof value==='number'){
    const x=SSF.parse_date_code(value,{date1904:year1904});
    if(!x) return null;
    const component=(value,length=2)=>String(value).padStart(length,'0');
    value=component(x.y,4)+'-'+component(x.m)+'-'+component(x.d)+' '+component(x.H)+':'+component(x.M);
  }
  const input=String(value).trim();
  const iso=/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d)(?::[0-5]\d)?)?$/.exec(input);
  const local=/^(\d\d)\.(\d\d)\.(\d{4})(?: (\d\d:\d\d)(?::[0-5]\d)?)?$/.exec(input);
  const date=iso?.[1]??(local?local[3]+'-'+local[2]+'-'+local[1]:null);
  const time=iso?.[2]??local?.[4]??null;
  return date&&z.iso.date().safeParse(date).success&&(!time||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))?{date,time}:null;
}

function normalize(record, year1904) {
  const {values:v}=record;
  const issues=[];
  const code=idValue(v.code);
  if(record.unsafe) return {code,invalid:'importUnsafeCell',issues};
  const arrival=dateValue(v.arrival,year1904), departure=dateValue(v.departure,year1904);
  const booked=dateValue(v.booked,year1904), cancelled=dateValue(v.cancelled,year1904);
  const party=/^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(String(v.party??'').trim());
  const occupancy = value => /^\d{1,2}$/.test(String(value??'').trim()) ? Number(value) : NaN;
  const adults=occupancy(party?.[1]??v.adults), children=occupancy(party?.[2]??v.children);
  const duration=arrival&&departure?nights(arrival.date,departure.date):0;
  let invalid;
  if(!code) invalid='importMissingCode';
  else if(duration<1||duration>365) invalid='importInvalidStay';
  else if(!(adults>=1&&children>=0&&adults+children<=50)) invalid='importMissingParty';
  else if(!blank(v.cancelled)&&!cancelled) invalid='importInvalidStatus';

  const explicit=statuses.get(key(v.status));
  if((!blank(v.status)&&!explicit)||(cancelled&&explicit&&explicit!=='cancelled')) invalid??='importInvalidStatus';
  if(!explicit&&!cancelled) issues.push('importStatusUnknown');
  const status=cancelled?'cancelled':explicit??'pending';
  const email=plain(v.email,254);
  const phone=plain(v.phone,60)??(typeof v.phone==='number'&&Number.isSafeInteger(v.phone)?String(v.phone):null);
  const validEmail=email&&z.email().safeParse(email).success?email:null;
  const validPhone=phone&&/^[+\d][\d()+ .-]{4,59}$/.test(phone)?phone:null;
  if(!validEmail&&!validPhone) issues.push('importContactMissing');
  const guest=plain(v.lead)??(adults+children===1?plain(v.names):null);
  const ota=idValue(v.ota);
  const channel=plain(v.channel);
  const source=key(channel)==='booking.com'||key(channel)==='booking'?'booking':
    ['emerging travel group','etg','ostrovok'].includes(key(channel))?'etg':'bnovo';
  if(!ota&&source!=='bnovo') issues.push('importOtaMissing');
  if(!blank(v.ota)&&!ota) issues.push('importOtaInvalid');
  if(!blank(v.booked)&&!booked) issues.push('importDateUnrecognized');
  const total=amount(v.total), balance=amount(v.balance);
  const currency=['UZS','USD','EUR','RUB'].includes(String(v.currency??'').trim().toUpperCase())
    ?String(v.currency).trim().toUpperCase():null;
  if((!blank(v.total)&&total===null)||(!blank(v.balance)&&balance===null)) issues.push('importAmountUnrecognized');
  issues.push(total!==null&&!currency?'importCurrencyMissing':'importPaymentsUndocumented');
  return {code,invalid,issues,arrival:arrival?.date,departure:departure?.date,adults,children,status,source,ota,
    unit:plain(v.unit,80),guest,email:validEmail,phone:validPhone,
    evidence:{arrival,departure,booked,cancelled,channel,category:plain(v.category),ratePlan:plain(v.ratePlan),
      reportedTotal:total,reportedBalance:balance,currency,statusProvided:Boolean(explicit||cancelled)}};
}

async function parseSheet({ext,bytes,name},file) {
  if(ext==='xlsx') {
    ensure(bytes[0]===80&&bytes[1]===75,'importUnsupported');
    await inspectZip(bytes,false);
  } else if(ext==='xls') {
    ensure(bytes.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex')),'importUnsupported');
  } else if(ext==='csv') {
    ensure(!bytes.subarray(0,4).equals(Buffer.from('504b0304','hex')),'importUnsupported');
  } else ensure(false,'importUnsupported');
  const csv=ext==='csv';
  const input=csv?csvText(bytes):bytes;
  if(csv) ensure(!input.includes('\0'),'importUnsupported');
  const book=read(input,{type:csv?'string':'buffer',
    dense:true,raw:true,sheetRows:importLimits.rows+16,cellFormula:true,cellText:false,cellHTML:false,bookVBA:false});
  ensure(book.SheetNames.length<=30,'importFileLimit');
  for(const sheet of Object.values(book.Sheets)){
    const cells=sheet['!data']??[];
    ensure(!cells.some(row=>row?.length>maxCells),'importFileLimit');
  }
  const sheets=sheetsFrom(book);
  ensure(sheets.length>0,'importUnsupported');
  const year1904=Boolean(book.Workbook?.WBProps?.date1904);
  const stamp=/^\d+_bookings_(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)([0-5]\d)_[a-f0-9]+_\d+\.xlsx$/i.exec(name??'');
  const exportedAt=stamp?dateValue(stamp[1]+'-'+stamp[2]+'-'+stamp[3]+' '+stamp[4]+':'+stamp[5]) : null;
  const exportStamp=exportedAt?exportedAt.date+'T'+exportedAt.time+':'+stamp[6]:null;
  const asRows = sheet => sheet.records.map(record=>({...normalize(record,year1904),
    file,row:record.row,tab:sheet.type,exportStamp}));
  const bookings=sheets.filter(sheet=>sheet.type==='bookings').flatMap(asRows);
  if(!bookings.length) return sheets.flatMap(asRows);
  // Both Bnovo tabs repeat the booking. The singular guest tab identifies the lead.
  const guests=new Map();
  const bookingCodes=new Set(bookings.map(row=>row.code));
  const unmatched=[];
  for(const detail of sheets.filter(s=>s.type==='guests').flatMap(asRows)){
    if(!detail.code||!bookingCodes.has(detail.code)) {unmatched.push({...detail,invalid:'importGuestWithoutBooking'});continue;}
    const group=guests.get(detail.code)??[];
    group.push(detail);
    guests.set(detail.code,group);
  }
  for(const booking of bookings){
    const options=(guests.get(booking.code)??[]).filter(x=>!x.invalid&&x.guest&&
      x.arrival===booking.arrival&&x.departure===booking.departure&&key(x.unit)===key(booking.unit));
    const distinct=new Set(options.map(x=>x.guest.normalize('NFKC').toLowerCase()));
    if(distinct.size===1){
      booking.guest=options[0].guest;
      const emails=[...new Set(options.map(x=>x.email).filter(Boolean))];
      const phones=[...new Set(options.map(x=>x.phone).filter(Boolean))];
      booking.email=emails.length===1?emails[0]:booking.email;
      booking.phone=phones.length===1?phones[0]:booking.phone;
      if(booking.email||booking.phone) booking.issues=booking.issues.filter(x=>x!=='importContactMissing');
    } else if(distinct.size>1) booking.invalid??='importAmbiguousGuest';
  }
  return [...bookings,...unmatched,...sheets.filter(s=>s.type==='rows').flatMap(asRows)];
}
export async function parseBnovo(files) {
  ensure(files.length>0&&files.length<=importLimits.files,'importFileLimit');
  let file=0;
  let bytesRead=0;
  const rows=[];
  function badFile(number) {rows.push({file:number,row:null,tab:'file',invalid:'importUnsupported',issues:[]});}
  for(const upload of files){
    const ext=/\.(zip|xlsx|xls|csv)$/i.exec(upload.name)?.[1]?.toLowerCase();
    const bytes=Buffer.from(upload.bytes);
    let items;
    try {items=ext==='zip'?await inspectZip(bytes,true):[{ext,bytes,name:upload.name}];}
    catch(error) {
      if(error.code==='importFileLimit') throw error;
      badFile(++file);
      continue;
    }
    if(!items.length){badFile(++file);continue;}
    for(const item of items){
      file++;
      bytesRead+=item.bytes.length;
      ensure(file<=importLimits.files&&bytesRead<=importLimits.input,'importFileLimit');
      try {rows.push(...await parseSheet(item,file));}
      catch(error) {
        if(error.code==='importFileLimit') throw error;
        badFile(file);
      }
      ensure(rows.length<=importLimits.rows,'importFileLimit');
    }
  }
  return rows;
}
