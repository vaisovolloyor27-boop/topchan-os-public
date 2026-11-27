import { z } from 'zod';
import { addDays,audit,date,ensure,id,opt,required,text,today,uzs,uuid } from './lib.mjs';
import { sources } from './bookings.mjs';
import { debtList } from './finance.mjs';

const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const contact=z.object({name:text(100),position:opt(100),phone:text(60),email:opt(160),category:text(60),notes:opt(800),priority:z.boolean().default(false)});
const schedule=z.object({employee:id,day:date,start:time,end:time,kind:z.enum(['day','night']),
  state:z.enum(['scheduled','absent','cancelled']),notes:opt(1000)});
const property=z.object({name:text(120),checkIn:time,checkOut:time});
const discount=z.object({enabled:z.boolean(),end:z.number().int().min(181).max(720),
  sources:z.array(z.enum(sources)).refine(list=>list.every(x=>['walk_in','phone','website'].includes(x))),
  categories:z.array(text(100)),allNights:z.boolean(),maximum:uzs});
async function saveContact({tx,user,body},key=null) {
  const contactId=key??uuid();
  if(key) required(await tx.one('SELECT id FROM contacts WHERE id=$1',[key]));
  await tx.one(`INSERT INTO contacts(id,name,position,phone,email,category,notes,priority) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,position=EXCLUDED.position,phone=EXCLUDED.phone,email=EXCLUDED.email,
    category=EXCLUDED.category,notes=EXCLUDED.notes,priority=EXCLUDED.priority`,
    [contactId,body.name,body.position,body.phone,body.email,body.category,body.notes,body.priority]);
  await audit(tx,user,key?'update':'create','contact',contactId);
  return {id:contactId};
}
async function saveSchedule({tx,user,body,now},key=null) {
  const scheduleId=key??uuid();
  ensure(body.start!==body.end && (body.kind==='day'?body.start<body.end:body.start>body.end),'invalidSchedule');
  required(await tx.one('SELECT id FROM employees WHERE id=$1 AND active',[body.employee]));
  if(key) {
    const old=required(await tx.one('SELECT * FROM schedules WHERE id=$1',[key]));
    ensure(old.work_date>=today(now()),'historicalSchedule',409);
  }
  await tx.one(`INSERT INTO schedules(id,employee_id,work_date,start_time,end_time,kind,state,notes)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET employee_id=EXCLUDED.employee_id,work_date=EXCLUDED.work_date,
      start_time=EXCLUDED.start_time,end_time=EXCLUDED.end_time,kind=EXCLUDED.kind,state=EXCLUDED.state,notes=EXCLUDED.notes`,
    [scheduleId,body.employee,body.day,body.start,body.end,body.kind,body.state,body.notes]);
  await audit(tx,user,key?'update':'create','schedule',scheduleId,{employee:body.employee,day:body.day,state:body.state});
  return {id:scheduleId};
}
async function signals(db,user,day) {
  const items=[];
  const desk=['director','admin'].includes(user.role);
  if(desk){
    const bookings=await db.all(`SELECT id,reference,arrival,departure,status FROM reservations WHERE
      (status IN ('pending','confirmed') AND arrival=$1) OR (status='checked_in' AND departure<=$1) LIMIT 50`,[day]);
    for(const b of bookings) items.push({id:b.id,key:b.id+':'+b.status+':'+day,label:b.reference,
      kind:b.status==='checked_in'?'departures':'arrivals',page:'reservations'});
    for(const b of (await debtList(db)).filter(x=>x.departure<=day).slice(0,20)) items.push({id:b.id,key:b.id+':debt:'+b.due,
      label:b.reference,kind:'debt',page:'debts'});
  }
  if(desk||user.role==='housekeeping'){
    const tasks=await db.all(`SELECT t.id,t.state,t.priority,r.name FROM cleaning_tasks t JOIN rooms r ON r.id=t.room_id
      WHERE t.state<>'clean' AND ($1::boolean OR (t.assignee IS NULL OR t.assignee=$2)) LIMIT 50`,[desk,user.id]);
    for(const t of tasks) items.push({id:t.id,key:t.id+':'+t.state,label:t.name,kind:t.state,page:'housekeeping'});
  }
  if(user.role==='cook') items.push({key:'kitchen:'+day,label:day,kind:'breakfastToday',page:'dashboard'});
  const reads=new Set((await db.all('SELECT notification_key FROM notification_reads WHERE employee_id=$1',[user.id])).map(x=>x.notification_key));
  return items.map(x=>({...x,read:reads.has(x.key)}));
}
export function managementRoutes(add) {
  add('GET','/api/contacts','desk',null,async ({db})=>({items:await db.all('SELECT * FROM contacts ORDER BY priority DESC,name')}));
  add('POST','/api/contacts','director',contact,ctx=>saveContact(ctx));
  add('PUT','/api/contacts/:id','director',contact,ctx=>saveContact(ctx,id.parse(ctx.params.id)));
  add('DELETE','/api/contacts/:id','director',null,async ({tx,user,params})=>{
    const key=id.parse(params.id);
    required(await tx.one('DELETE FROM contacts WHERE id=$1 RETURNING id',[key]));
    await audit(tx,user,'delete','contact',key);
    return {};
  });
  add('GET','/api/schedules','desk',null,async ({db,query,now})=>{
    const start=query.get('start')?date.parse(query.get('start')):today(now());
    const end=query.get('end')?date.parse(query.get('end')):addDays(start,30);
    ensure(start<=end && (Date.parse(end)-Date.parse(start))/86400000<=92,'invalidRange');
    const items=await db.all(`SELECT s.*,e.name,e.role FROM schedules s JOIN employees e ON e.id=s.employee_id
      WHERE work_date BETWEEN $1 AND $2 ORDER BY work_date,start_time`,[start,end]);
    const actual=await db.all(`SELECT s.id,s.employee_id,s.kind,s.start_at,s.end_at,e.name FROM shifts s JOIN employees e ON e.id=s.employee_id
      WHERE (s.start_at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $1 AND $2 ORDER BY s.start_at`,[start,end]);
    return {items,actual};
  });
  add('POST','/api/schedules','director',schedule,ctx=>saveSchedule(ctx));
  add('PUT','/api/schedules/:id','director',schedule,ctx=>saveSchedule(ctx,id.parse(ctx.params.id)));
  add('GET','/api/settings','director',null,async ({db})=>Object.fromEntries((await db.all("SELECT key,value FROM settings WHERE key IN ('property','discount')")).map(x=>[x.key,x.value])));
  for(const [key,schema] of Object.entries({property,discount})) add('PUT','/api/settings/'+key,'director',schema,
    async ({tx,user,body})=>{
      const old=await tx.one('SELECT value FROM settings WHERE key=$1',[key]);
      await tx.one('UPDATE settings SET value=$2 WHERE key=$1',[key,JSON.stringify(body)]);
      await audit(tx,user,'update','settings',key,{old:old.value,new:body});
      return {};
    });
  add('GET','/api/notifications','staff',null,async ({db,user,now})=>({items:await signals(db,user,today(now()))}));
  add('POST','/api/notifications/read','staff',z.object({keys:z.array(text(150)).max(120)}),async ({tx,user,body,now})=>{
    const known=new Set((await signals(tx,user,today(now()))).map(x=>x.key));
    for(const key of body.keys.filter(k=>known.has(k))) await tx.one('INSERT INTO notification_reads(employee_id,notification_key) VALUES($1,$2) ON CONFLICT DO NOTHING',[user.id,key]);
    return {};
  });
}

