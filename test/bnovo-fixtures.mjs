import { utils, write } from 'xlsx';

const headers=['Код','Источник','Группа','Дата брони','Дата отмены','Заезд','Выезд','Тариф','Категория','Номер',
  'Гость','Гражданство','Дата рождения','Телефон','Email','Взр./дети','Баланс','Итого','Код брони OTA','Статус'];
export const sample=(overrides={})=>({
  code:'TEST0-000101',source:'Booking.com',booked:'01.11.2026',cancelled:'-',arrival:'05.12.2026 14:00',
  departure:'07.12.2026 12:00',category:'Small Twin',room:'Small-1',guest:'Synthetic Guest One',
  email:'synthetic-one@example.test',phone:'+998000000000',party:'2 / 0',balance:-17.5,total:44,ota:'FAKE-OTA-01',
  ...overrides
});
function values(x, plural=false){
  return [x.code,x.source,null,x.booked,x.cancelled,x.arrival,x.departure,'Test rate',x.category,x.room,
    plural?(x.plural??x.guest):x.guest,null,null,x.phone,x.email,x.party,x.balance,x.total,x.ota,x.status];
}
export function workbook(rows,format='xlsx'){
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet([headers,...rows.map(row=>values(row))]),'Гости');
  const plural=[...headers];
  plural[10]='Гости';
  utils.book_append_sheet(book,utils.aoa_to_sheet([plural,...rows.map(row=>values(row,true))]),'Бронирования');
  return write(book,{bookType:format,type:'buffer',compression:true});
}
export function csv(rows){
  return Buffer.from('\ufeff'+[headers,...rows.map(row=>values(row))]
    .map(row=>row.map(cell=>'"'+String(cell??'').replaceAll('"','""')+'"').join(';')).join('\r\n'));
}
export const upload=(bytes,name='synthetic.xlsx')=>({name,data:bytes.toString('base64')});
