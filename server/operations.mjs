import { z } from 'zod';
import { addDays,audit,date,ensure,id,opt,required,text,today,uuid } from './lib.mjs';
import { newCleaning } from './bookings.mjs';
import { debtList,debtTotal,shiftTotals } from './finance.mjs';

const price=z.object({occupancy:z.number().int().min(1).max(50),usdCents:z.number().int().min(0).max(1_000_000)});
const roomSchema=z.object({name:text(100),category:text(100),dorm:z.boolean(),capacity:z.number().int().min(1).max(50),
  floor:opt(50),notes:opt(1500),active:z.boolean(),maintenance:z.boolean(),prices:z.array(price).min(1).max(50),
  beds:z.array(z.object({id:id.optional(),label:text(30),active:z.boolean()})).max(50)});
export const checklist=['linen','towels','bathroom','trash','floor','furniture','supplies'];
export async function rooms(db,day=today()) {
  const inventory=await db.all(`SELECT rm.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('occupancy',p.occupancy,'usdCents',p.usd_cents)
    ORDER BY p.occupancy) FROM prices p WHERE p.room_id=rm.id),'[]') AS prices,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'label',b.label,'active',b.active) ORDER BY length(b.label),b.label)
    FROM beds b WHERE b.room_id=rm.id),'[]') AS beds,
    CASE WHEN EXISTS (SELECT 1 FROM reservations r WHERE r.room_id=rm.id AND r.status='checked_in') THEN 'occupied'
    WHEN EXISTS (SELECT 1 FROM reservations r WHERE r.room_id=rm.id AND r.status IN ('pending','confirmed') AND r.arrival<=$1 AND r.departure>$1)
    THEN 'reserved' ELSE 'vacant' END AS occupancy
    FROM rooms rm ORDER BY CASE rm.category WHEN 'Small' THEN 0 WHEN 'Yellow' THEN 1 ELSE 2 END,rm.dorm,rm.name`,[day]);
  return inventory;
}
const taskView=`SELECT t.id,t.room_id,t.bed_id,t.assignee,t.state,t.priority,t.notes,t.estimate,t.checklist,t.problem,
  (t.photo IS NOT NULL) AS has_photo,t.created_at,t.started_at,t.finished_at,t.inspected_at,
  (t.reservation_id IS NOT NULL) AS departed,rm.name AS room_name,rm.maintenance,b.label AS bed_label,e.name AS assignee_name,
  (SELECT min(r.arrival)::text FROM reservations r WHERE r.room_id=t.room_id AND (t.bed_id IS NULL OR t.bed_id=r.bed_id)
    AND r.status IN ('pending','confirmed')) AS next_arrival
  FROM cleaning_tasks t JOIN rooms rm ON rm.id=t.room_id LEFT JOIN beds b ON b.id=t.bed_id LEFT JOIN employees e ON e.id=t.assignee`;
const taskOrder=` ORDER BY CASE t.state WHEN 'clean' THEN 1 ELSE 0 END,
  CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,t.created_at DESC LIMIT 120`;
const isCleaner = user => user.role==='housekeeping';
const canSeeTask = (task,user)=>!isCleaner(user)||!task.assignee||task.assignee===user.id;

async function saveRoom({tx,user,body},key=null) {
  const old=key?required(await tx.one('SELECT * FROM rooms WHERE id=$1',[key])):null;
  const expected=body.dorm?1:body.capacity;
  ensure(body.prices.length===expected && new Set(body.prices.map(p=>p.occupancy)).size===expected &&
    body.prices.every(p=>p.occupancy<=expected),'invalidPricing');
  ensure(body.dorm?body.beds.filter(b=>b.active).length===body.capacity:!body.beds.length,'invalidInventory');
  ensure(new Set(body.beds.map(b=>b.label)).size===body.beds.length,'invalidInventory');
  if(old) {
    if(old.dorm!==body.dorm) ensure(!await tx.one('SELECT id FROM reservations WHERE room_id=$1 LIMIT 1',[key]),'roomHasReservations',409);
    if(!body.active||body.capacity<old.capacity) {
      const live=await tx.one(`SELECT id FROM reservations WHERE room_id=$1 AND status IN ('pending','confirmed','checked_in')
        AND ($2=false OR adults+children>$3) LIMIT 1`,[key,body.active,body.capacity]);
      ensure(!live,'roomHasReservations',409);
    }
  }
  const room=key??uuid();
  await tx.one(`INSERT INTO rooms(id,name,category,dorm,capacity,floor,notes,active,maintenance)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,category=EXCLUDED.category,
    dorm=EXCLUDED.dorm,capacity=EXCLUDED.capacity,floor=EXCLUDED.floor,notes=EXCLUDED.notes,active=EXCLUDED.active,maintenance=EXCLUDED.maintenance`,
    [room,body.name,body.category,body.dorm,body.capacity,body.floor,body.notes,body.active,body.maintenance]);
  await tx.one('DELETE FROM prices WHERE room_id=$1',[room]);
  for (const p of body.prices) await tx.one('INSERT INTO prices VALUES($1,$2,$3)',[room,p.occupancy,p.usdCents]);
  const previous=old?await tx.all('SELECT * FROM beds WHERE room_id=$1',[room]):[];
  for(const bed of previous){
    const change=body.beds.find(b=>b.id===bed.id);
    if (!change?.active) {
      ensure(!await tx.one("SELECT id FROM reservations WHERE bed_id=$1 AND status IN ('pending','confirmed','checked_in') LIMIT 1",[bed.id]),'bedHasReservations',409);
    }
    if(!change) await tx.one('UPDATE beds SET active=false WHERE id=$1',[bed.id]);
  }
  for(const b of body.beds) {
    if(b.id) {
      ensure(previous.some(p=>p.id===b.id),'invalidBed');
      await tx.one('UPDATE beds SET label=$2,active=$3 WHERE id=$1',[b.id,b.label,b.active]);
    } else await tx.one('INSERT INTO beds VALUES($1,$2,$3,$4)',[uuid(),room,b.label,b.active]);
  }
  await audit(tx,user,key?'update':'create','room',room,{maintenance:body.maintenance,active:body.active,prices:body.prices,capacity:body.capacity});
  return {id:room};
}

function imageUpload(raw,media) {
  ensure(raw.length<=1_400_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(raw),'invalidImage');
  const bytes=Buffer.from(raw,'base64');
  ensure(bytes.length>8 && bytes.length<=1_000_000,'invalidImage');
  const signature=bytes.subarray(0,8).toString('hex');
  ensure((media==='image/jpeg'&&signature.startsWith('ffd8ff'))||(media==='image/png'&&signature==='89504e470d0a1a0a'),'invalidImage');
  return bytes;
}

export async function kitchen(db,day) {
  const next=addDays(day,1);
  const current=await db.all(`SELECT rg.child,rg.breakfast,rg.dietary,r.early FROM reservation_guests rg
    JOIN reservations r ON r.id=rg.reservation_id WHERE r.status='checked_in'`);
  const forecast=await db.all(`SELECT count(*) AS guests,count(*) FILTER(WHERE rg.breakfast) AS portions
    FROM reservation_guests rg JOIN reservations r ON r.id=rg.reservation_id
    WHERE r.status IN ('confirmed','checked_in') AND r.arrival<$1 AND r.departure>=$1`,[next]);
  return {day,total:current.length,adults:current.filter(x=>!x.child).length,children:current.filter(x=>x.child).length,
    portions:current.filter(x=>x.breakfast).length,early:current.filter(x=>x.early).length,
    dietary:current.filter(x=>x.breakfast&&x.dietary).map(x=>x.dietary),
    forecast:forecast[0],service:await db.one('SELECT state,notes,updated_at FROM kitchen_service WHERE day=$1',[day])};
}

export function operationsRoutes(add) {
  add('GET','/api/rooms','desk',null,async ({db,now})=>({items:await rooms(db,today(now()))}));
  add('POST','/api/rooms','director',roomSchema,ctx=>saveRoom(ctx));
  add('PUT','/api/rooms/:id','director',roomSchema,ctx=>saveRoom(ctx,id.parse(ctx.params.id)));
  add('GET','/api/cleaning','clean',null,async ({db,user})=>({items:await db.all(taskView+
    (isCleaner(user)?' WHERE t.assignee IS NULL OR t.assignee=$1':'')+taskOrder,isCleaner(user)?[user.id]:[]),checklist}));
  add('POST','/api/cleaning','desk',z.object({room:id,bed:id.nullable().optional(),assignee:id.nullable().optional(),
    priority:z.enum(['normal','high','urgent']),notes:opt(1500),estimate:z.number().int().min(1).max(720)}),
    async ({tx,user,body})=>{
      required(await tx.one('SELECT id FROM rooms WHERE id=$1 AND active',[body.room]));
      if(body.bed) required(await tx.one('SELECT id FROM beds WHERE id=$1 AND room_id=$2 AND active',[body.bed,body.room]));
      if(body.assignee) required(await tx.one("SELECT id FROM employees WHERE id=$1 AND role='housekeeping' AND active",[body.assignee]));
      return {id:await newCleaning(tx,user,body)};
    });
  add('POST','/api/cleaning/:id/transition','clean',z.object({
    state:z.enum(['cleaning','inspection','clean','dirty']),checklist:z.array(z.enum(checklist)).default([]),notes:opt(1500)
  }),async ({tx,user,params,body})=>{
    const key=id.parse(params.id);
    const t=required(await tx.one('SELECT * FROM cleaning_tasks WHERE id=$1',[key]));
    ensure(canSeeTask(t,user),'forbidden',403);
    const allowed={dirty:['cleaning'],cleaning:['inspection'],inspection:['clean','dirty']};
    ensure(allowed[t.state]?.includes(body.state),'invalidTransition',409);
    if (['clean','dirty'].includes(body.state)) ensure(user.role==='director'||user.role==='admin'&&user.can_inspect,'forbidden',403);
    if (body.state==='dirty') ensure(body.notes,'reasonRequired');
    if (body.state==='inspection') ensure(checklist.every(item=>body.checklist.includes(item)),'checklistIncomplete');
    await tx.one(`UPDATE cleaning_tasks SET state=$2,assignee=CASE WHEN $6 THEN COALESCE(assignee,$3) ELSE assignee END,
      started_by=CASE WHEN $2='cleaning' THEN $3 WHEN $2='dirty' THEN NULL ELSE started_by END,
      started_at=CASE WHEN $2='cleaning' THEN now() WHEN $2='dirty' THEN NULL ELSE started_at END,
      finished_by=CASE WHEN $2='inspection' THEN $3 WHEN $2='dirty' THEN NULL ELSE finished_by END,
      finished_at=CASE WHEN $2='inspection' THEN now() WHEN $2='dirty' THEN NULL ELSE finished_at END,
      inspected_by=CASE WHEN $2='clean' THEN $3 ELSE inspected_by END,inspected_at=CASE WHEN $2='clean' THEN now() ELSE inspected_at END,
      checklist=CASE WHEN $2='inspection' THEN $4::jsonb WHEN $2='dirty' THEN '[]' ELSE checklist END,
      notes=COALESCE($5,notes) WHERE id=$1`,[key,body.state,user.id,JSON.stringify(body.checklist),body.notes,isCleaner(user)]);
    if(!t.bed_id) await tx.one('UPDATE rooms SET cleaning=$2 WHERE id=$1',[t.room_id,body.state]);
    await audit(tx,user,body.state,'cleaning',key,{previous:t.state,notes:body.notes});
    return {};
  });
  add('POST','/api/cleaning/:id/problem','clean',z.object({problem:text(1000),photo:z.string().optional(),media:z.enum(['image/jpeg','image/png']).optional()}),
    async ({tx,user,params,body})=>{
      const key=id.parse(params.id);
      const t=required(await tx.one('SELECT * FROM cleaning_tasks WHERE id=$1',[key]));
      ensure(canSeeTask(t,user),'forbidden',403);
      const bytes=body.photo?imageUpload(body.photo,body.media):null;
      await tx.one('UPDATE cleaning_tasks SET problem=$2,photo=COALESCE($3,photo),photo_content_type=COALESCE($4,photo_content_type) WHERE id=$1',
        [key,body.problem,bytes,bytes?body.media:null]);
      await audit(tx,user,'report_problem','cleaning',key,{photo:!!bytes});
      return {};
    });
  add('GET','/api/cleaning/:id/photo','clean',null,async ({db,user,res,params})=>{
    const t=required(await db.one('SELECT assignee,photo,photo_content_type FROM cleaning_tasks WHERE id=$1',[id.parse(params.id)]));
    ensure(canSeeTask(t,user),'forbidden',403);
    required(t.photo);
    res.setHeader('Content-Type',t.photo_content_type);
    res.end(Buffer.from(t.photo));
  });
  add('GET','/api/kitchen','kitchen',null,async ({db,now})=>kitchen(db,today(now())));
  add('PUT','/api/kitchen','kitchen',z.object({state:z.enum(['planned','preparing','complete']),notes:opt(1200)}),
    async ({tx,user,body,now})=>{
      const day=today(now());
      await tx.one(`INSERT INTO kitchen_service(day,state,notes,updated_by) VALUES($1,$2,$3,$4)
        ON CONFLICT(day) DO UPDATE SET state=EXCLUDED.state,notes=EXCLUDED.notes,updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [day,body.state,body.notes,user.id]);
      await audit(tx,user,'set_service','kitchen',day,{state:body.state});
      return {};
    });
  add('GET','/api/dashboard','desk',null,async ({db,query,now})=>{
    const day=today(now());
    const from=query.get('from')?date.parse(query.get('from')):day;
    const to=query.get('to')?date.parse(query.get('to')):day;
    ensure(from<=to,'invalidRange');
    const units=await rooms(db,day);
    const arrivals=await db.all(`SELECT r.id,r.reference,r.arrival,r.departure,r.status,r.source,g.name AS guest_name,
      rm.name AS room_name FROM reservations r JOIN guests g ON g.id=r.lead_guest_id JOIN rooms rm ON rm.id=r.room_id
      WHERE (r.arrival BETWEEN $1 AND $2 AND r.status IN ('pending','confirmed'))
      OR (r.departure BETWEEN $1 AND $2 AND r.status='checked_in') ORDER BY r.arrival,r.reference LIMIT 50`,[from,to]);
    const stay=await db.one(`SELECT COALESCE(sum(adults+children) FILTER(WHERE r.status='checked_in'),0) AS guests,
      count(*) FILTER(WHERE r.bed_id IS NOT NULL AND r.status='checked_in') AS beds,
      count(*) FILTER(WHERE r.arrival BETWEEN $1 AND $2 AND r.status IN ('pending','confirmed')) AS arrivals,
      count(*) FILTER(WHERE r.departure BETWEEN $1 AND $2 AND r.status='checked_in') AS departures,
      count(*) FILTER(WHERE r.status='confirmed' AND r.departure>$3) AS confirmed,
      count(*) FILTER(WHERE r.base_uzs IS NULL AND r.status NOT IN ('cancelled','no_show')) AS unverified,
      count(*) FILTER(WHERE r.status='pending' AND r.arrival<=$3 AND r.departure>$3
        AND v.evidence->>'statusProvided'='false') AS unknown_occupancy
      FROM reservations r LEFT JOIN bnovo_import_links i ON i.reservation_id=r.id
      LEFT JOIN bnovo_import_versions v ON v.reservation_id=i.reservation_id AND v.fingerprint=i.fingerprint`,[from,to,day]);
    const totals=await db.one(`SELECT COALESCE(sum(CASE WHEN l.kind IN ('payment','partner') THEN l.amount_uzs WHEN l.kind='refund' OR
        (l.kind='reversal' AND o.kind IN ('payment','partner')) THEN -l.amount_uzs WHEN l.kind='reversal' AND o.kind='refund' THEN l.amount_uzs ELSE 0 END),0) AS revenue,
      COALESCE(sum(CASE WHEN l.kind='expense' THEN l.amount_uzs WHEN l.kind='reversal' AND o.kind='expense' THEN -l.amount_uzs ELSE 0 END),0) AS expenses
      FROM ledger l LEFT JOIN ledger o ON o.id=l.reverses WHERE (l.at AT TIME ZONE 'Asia/Tashkent')::date BETWEEN $1 AND $2`,[from,to]);
    const [debt,totalDue]=await Promise.all([debtList(db),debtTotal(db)]);
    const active=units.filter(r=>r.active);
    const clean=await db.all(taskView+" WHERE t.state<>'clean'"+taskOrder);
    const shift=await db.one('SELECT s.*,e.name AS employee_name FROM shifts s JOIN employees e ON e.id=s.employee_id WHERE s.end_at IS NULL');
    const handover=await db.one('SELECT closing_notes,handover,end_at,discrepancy FROM shifts WHERE end_at IS NOT NULL ORDER BY end_at DESC LIMIT 1');
    const occupied=active.filter(r=>r.occupancy==='occupied').length;
    return {day,from,to,inventory:units,arrivals,cleaning:clean,debt:debt.slice(0,5),shift:shift?{...shift,totals:await shiftTotals(db,shift)}:null,handover,
      stats:{guests:Number(stay.guests),occupied,available:active.filter(r=>r.occupancy==='vacant'&&!r.maintenance&&r.cleaning==='clean').length,
        rooms:active.length,beds:Number(stay.beds),bedTotal:active.filter(r=>r.dorm).reduce((x,r)=>x+r.beds.filter(b=>b.active).length,0),
        arrivals:Number(stay.arrivals),departures:Number(stay.departures),confirmed:Number(stay.confirmed),
        unverified:Number(stay.unverified),unknownOccupancy:Number(stay.unknown_occupancy),
        dirty:active.filter(r=>r.cleaning!=='clean'||clean.some(task=>task.room_id===r.id)).length,
        maintenance:active.filter(r=>r.maintenance).length,debt:totalDue,
        revenue:Number(totals.revenue),expenses:Number(totals.expenses)}};
  });
}

