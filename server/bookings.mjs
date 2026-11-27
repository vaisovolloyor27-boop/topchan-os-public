import { z } from 'zod';
import { addDays,audit,bookingTotal,convertMinor,date,discountFor,ensure,id,nights,opt,rate,required,text,today,uzs,uuid } from './lib.mjs';

import { classifyRate } from './policy.mjs';

export const sources=['walk_in','phone','website','booking','etg','bnovo','other'];
const guestFields={name:text(120),phone:opt(60),email:z.email().max(254).or(z.literal('')).nullable().optional(),notes:opt(1500)};
const guest=z.object(guestFields);
const pricingFields={
  roomId:id,bedId:id.nullable().optional(),
  arrival:date, departure:date, adults:z.number().int().min(1).max(50), children:z.number().int().min(0).max(49),
  source:z.enum(sources),rate,city:uzs.default(0),other:uzs.default(0)
};
const pricingSchema=z.object(pricingFields);
const schema=z.object({
  ...pricingFields,guestId:id.nullable().optional(),guest:guest.optional(),bnovoId:opt(120),
  externalId:opt(100),status:z.enum(['pending','confirmed']).default('confirmed'),
  special:opt(1000),notes:opt(2000),early:z.boolean().default(false),
  guests:z.array(z.object({breakfast:z.boolean(),dietary:opt(300)})).max(50).default([])
}).refine(x=>x.guestId||x.guest,{message:'Guest required'});
const bookingSelect=`SELECT r.*,g.name AS guest_name,g.phone,g.email,rm.name AS room_name,rm.category,
  rm.maintenance,rm.cleaning,b.label AS bed_label FROM reservations r
  JOIN guests g ON g.id=r.lead_guest_id JOIN rooms rm ON rm.id=r.room_id LEFT JOIN beds b ON b.id=r.bed_id`;
export const signedAmount=`CASE WHEN l.kind='reversal' THEN CASE WHEN o.kind IN ('payment','partner','cash_in') THEN -l.amount_uzs ELSE l.amount_uzs END
  WHEN l.kind IN ('payment','partner','cash_in') THEN l.amount_uzs ELSE -l.amount_uzs END`;
export async function balance(tx,r) {
  const rows=await tx.all(`SELECT l.bucket,sum(${signedAmount}) AS amount FROM ledger l LEFT JOIN ledger o ON o.id=l.reverses
    WHERE l.reservation_id=$1 GROUP BY l.bucket`,[r.id]);
  const paid=Object.fromEntries(rows.map(x=>[x.bucket,Number(x.amount)]));
  if(r.base_uzs===null) return {accommodation:null,city:null,other:null,due:null,total:null,
    paid:Object.values(paid).reduce((x,y)=>x+y,0)};
  const accommodation=Number(r.base_uzs)-Number(r.discount_uzs)-(paid.accommodation??0);
  const city=Number(r.city_uzs)-(paid.city??0);
  const other=Number(r.other_uzs)-(paid.other??0);
  return { accommodation,city,other,due:accommodation+city+other,total:bookingTotal(r),paid:Object.values(paid).reduce((x,y)=>x+y,0) };
}

async function roomFor(tx,body,ignore=null) {
  const room=required(await tx.one('SELECT * FROM rooms WHERE id=$1',[body.roomId]));
  ensure(room.active && !room.maintenance,'roomBlocked',409);
  if (room.dorm) {
    ensure(body.bedId && body.adults===1 && body.children===0,'oneGuestPerBed');
    const bed=await tx.one('SELECT id FROM beds WHERE id=$1 AND room_id=$2 AND active',[body.bedId,room.id]);
    ensure(bed,'invalidBed');
  } else {
    ensure(!body.bedId && body.adults+body.children<=room.capacity,'capacity');
  }
  const conflict=await tx.one(`SELECT reference FROM reservations WHERE room_id=$1 AND bed_id IS NOT DISTINCT FROM $2::uuid
    AND ($5::uuid IS NULL OR id<>$5) AND status IN ('pending','confirmed','checked_in')
    AND ((arrival<$4 AND departure>$3) OR (status='checked_in' AND departure<(now() AT TIME ZONE 'Asia/Tashkent')::date
      AND $3<=(now() AT TIME ZONE 'Asia/Tashkent')::date)) LIMIT 1`,
    [room.id,body.bedId??null,body.arrival,body.departure,ignore]);
  ensure(!conflict,'bookingConflict',409,conflict?.reference);
  return room;
}
async function createGuest(tx,body) {
  const key=uuid();
  await tx.one('INSERT INTO guests(id,name,phone,email,notes) VALUES($1,$2,$3,$4,$5)',[key,body.name,body.phone,body.email||null,body.notes]);
  return key;
}
function bookingNights(body){
  const days=nights(body.arrival,body.departure);
  ensure(days>=1&&days<=365,'invalidStay');
  return days;
}
async function bookingPrice(db,body,room,old,days,now){
  const occupancy=room.dorm?1:body.adults+body.children;
  const price=required(await db.one('SELECT usd_cents FROM prices WHERE room_id=$1 AND occupancy=$2',[room.id,occupancy]));
  const noReprice=old&&old.room_id===room.id&&old.adults+old.children===body.adults+body.children&&
    old.arrival===body.arrival&&old.departure===body.departure&&Number(old.rate_uzs)===Number(body.rate);
  const nightly=noReprice?Number(old.nightly_usd_cents):Number(price.usd_cents);
  const base=noReprice?Number(old.base_uzs):convertMinor(nightly*days,body.rate);
  ensure(base<=100_000_000_000_000,'amountTooLarge');
  const policy=(await db.one("SELECT value FROM settings WHERE key='discount'")).value;
  const discount=noReprice&&old.source===body.source?Number(old.discount_uzs):
    Math.min(base,discountFor(policy,{source:body.source,category:room.category,arrival:body.arrival,days,now:now()}));
  return {nightly,base,discount,policy,noReprice,total:base-discount+body.city+body.other};
}
async function saveBooking(ctx,key) {
  const {tx,user,body,now}=ctx;
  const days=bookingNights(body);
  const old=key?required(await tx.one('SELECT * FROM reservations WHERE id=$1',[key])):null;
  if(old) ensure(old.rate_uzs!==null,'externalAssignmentLocked',409);
  if (old) ensure(['pending','confirmed','checked_in'].includes(old.status),'bookingLocked',409);
  const linked=old?await tx.one("SELECT external_id FROM reservation_external_links WHERE provider='bnovo' AND reservation_id=$1",[key]):null;
  let staged=null;
  if(body.bnovoId&&!key){
    ensure(user.role==='director','forbidden',403);
    staged=required(await tx.one("SELECT * FROM integration_events WHERE provider='bnovo' AND external_id=$1 ORDER BY created_at DESC LIMIT 1",[body.bnovoId]));
    const summary=staged.summary;
    ensure(!summary.cancelled&&summary.arrival===body.arrival&&summary.departure===body.departure,'invalidProviderData',409);
  }
  if(linked) ensure(old.arrival===body.arrival&&old.departure===body.departure&&old.source===body.source&&
    old.external_id===body.externalId,'externalAssignmentLocked',409);
  const room=await roomFor(tx,body,key);
  const {nightly,base,discount,policy,noReprice}=await bookingPrice(tx,body,room,old,days,now);
  const guestId=body.guestId ?? await createGuest(tx,body.guest);
  required(await tx.one('SELECT id FROM guests WHERE id=$1',[guestId]));
  if (old?.status==='checked_in') {
    ensure(old.room_id===room.id && old.bed_id===(body.bedId??null) && old.arrival===body.arrival,'checkedInAssignmentLocked',409);
  }
  if (old) {
    const previous=await balance(tx,old);
    ensure(base-discount>=Number(old.base_uzs)-Number(old.discount_uzs)-previous.accommodation &&
      body.city>=Number(old.city_uzs)-previous.city && body.other>=Number(old.other_uzs)-previous.other,'allocatedPaymentExists',409);
  }
  const reservation=key??uuid();
  const reference=old?.reference??('TC-'+reservation.slice(0,8).toUpperCase());
  const values=[reservation,reference,room.id,body.bedId??null,guestId,body.arrival,body.departure,body.adults,body.children,
    body.source,body.externalId,old?.status==='checked_in'?'checked_in':body.status,base,discount,body.city,body.other,body.rate,nightly,
    body.special,body.notes,body.early,user.id];
  await tx.one(`INSERT INTO reservations(id,reference,room_id,bed_id,lead_guest_id,arrival,departure,adults,children,source,
    external_id,status,base_uzs,discount_uzs,city_uzs,other_uzs,rate_uzs,nightly_usd_cents,special,notes,early,created_by)
    VALUES(${values.map((_,i)=>'$'+(i+1)).join(',')})
    ON CONFLICT(id) DO UPDATE SET room_id=EXCLUDED.room_id,bed_id=EXCLUDED.bed_id,lead_guest_id=EXCLUDED.lead_guest_id,
      arrival=EXCLUDED.arrival,departure=EXCLUDED.departure,adults=EXCLUDED.adults,children=EXCLUDED.children,
      source=EXCLUDED.source,external_id=EXCLUDED.external_id,status=EXCLUDED.status,base_uzs=EXCLUDED.base_uzs,
      discount_uzs=EXCLUDED.discount_uzs,city_uzs=EXCLUDED.city_uzs,other_uzs=EXCLUDED.other_uzs,
      rate_uzs=EXCLUDED.rate_uzs,nightly_usd_cents=EXCLUDED.nightly_usd_cents,special=EXCLUDED.special,notes=EXCLUDED.notes,early=EXCLUDED.early`,values);
  if(staged) await tx.one('INSERT INTO reservation_external_links(provider,external_id,reservation_id,source_fingerprint) VALUES($1,$2,$3,$4)',
    ['bnovo',staged.external_id,reservation,staged.fingerprint]);
  if(!noReprice){
    const fx=await classifyRate(tx,body.rate,'USD',today(now()));
    await tx.one('UPDATE reservations SET rate_origin=$2,rate_date=$3 WHERE id=$1',[reservation,fx.type,fx.date]);
  }
  await tx.one('DELETE FROM reservation_guests WHERE reservation_id=$1',[reservation]);
  for(let pos=0;pos<body.adults+body.children;pos++){
    const person=body.guests[pos];
    await tx.one('INSERT INTO reservation_guests VALUES($1,$2,$3,$4,$5,$6,$7)',
      [uuid(),reservation,pos,pos===0?guestId:null,pos>=body.adults,person?.breakfast??false,person?.dietary??null]);
  }
  await audit(tx,user,old?'update':'create','reservation',reservation,{reference,base,discount,city:body.city,other:body.other,
    reprice:!noReprice,rate:body.rate,discountPolicy:discount?policy:null,old:old?{room:old.room_id,arrival:old.arrival,departure:old.departure,total:bookingTotal(old)}:null});
  return {id:reservation,reference};
}

export async function newCleaning(tx,user,{room,bed=null,reservation=null,notes=null,priority='normal',estimate=30,assignee=null}) {
  const open=await tx.one("SELECT id FROM cleaning_tasks WHERE room_id=$1 AND bed_id IS NOT DISTINCT FROM $2::uuid AND state<>'clean'",[room,bed]);
  ensure(!open,'cleanTaskExists',409);
  const key=uuid();
  await tx.one(`INSERT INTO cleaning_tasks(id,room_id,bed_id,reservation_id,state,priority,notes,estimate,assignee,created_by)
    VALUES($1,$2,$3,$4,'dirty',$5,$6,$7,$8,$9)`,[key,room,bed,reservation,priority,notes,estimate,assignee,user.id]);
  if (!bed) await tx.one("UPDATE rooms SET cleaning='dirty' WHERE id=$1",[room]);
  await audit(tx,user,'create','cleaning',key,{room,bed,reservation,priority});
  return key;
}
export function bookingRoutes(add) {
  add('GET','/api/guests','desk',null,async ({db,query})=>({items:await db.all(
    'SELECT * FROM guests WHERE lower(name) LIKE lower($1) OR phone LIKE $1 ORDER BY name LIMIT 100 OFFSET $2',
    ['%'+(query.get('q')??'')+'%',Math.max(0,Number(query.get('offset'))||0)])}));
  add('POST','/api/guests','desk',guest,async ({tx,user,body})=>{
    const key=await createGuest(tx,body);
    await audit(tx,user,'create','guest',key);
    return {id:key};
  });
  add('PUT','/api/guests/:id','desk',guest,async ({tx,user,body,params})=>{
    const key=id.parse(params.id);
    required(await tx.one('UPDATE guests SET name=$2,phone=$3,email=$4,notes=$5 WHERE id=$1 RETURNING id',[key,body.name,body.phone,body.email||null,body.notes]));
    await audit(tx,user,'update','guest',key);
    return {id:key};
  });
  add('DELETE','/api/guests/:id','director',null,async ({tx,user,params})=>{
    const key=id.parse(params.id);
    ensure(!await tx.one('SELECT id FROM reservations WHERE lead_guest_id=$1 LIMIT 1',[key]),'guestHasReservations',409);
    required(await tx.one('DELETE FROM guests WHERE id=$1 RETURNING id',[key]));
    await audit(tx,user,'delete','guest',key);
    return {};
  });
  add('GET','/api/reservations','desk',null,async ({db,query,now})=>{
    const q=(query.get('q')??'').slice(0,100);
    const start=query.get('start')?date.parse(query.get('start')):null;
    const end=query.get('end')?date.parse(query.get('end')):null;
    const status=query.get('status')||null;
    const offset=Math.min(100000,Math.max(0,Number.parseInt(query.get('offset'))||0));
    const result=await db.all(`${bookingSelect} WHERE ($1::date IS NULL OR r.departure>=$1
      OR ($7::boolean AND r.status='checked_in' AND $1<=$8 AND r.departure<$8)) AND ($2::date IS NULL OR r.arrival<=$2)
      AND ($3::text IS NULL OR r.status=$3) AND ($4::text IS NULL OR r.source=$4) AND
      (concat_ws(' ',g.name,r.reference,r.external_id,rm.name) ILIKE $5 OR EXISTS(SELECT 1 FROM ledger l WHERE l.reservation_id=r.id AND l.reference ILIKE $5) OR EXISTS(SELECT 1 FROM reservation_external_links link WHERE link.reservation_id=r.id AND link.external_id ILIKE $5))
      ORDER BY r.arrival DESC,r.created_at DESC,r.id LIMIT 101 OFFSET $6`,
      [start,end,status,query.get('source')||null,'%'+q+'%',offset,query.get('calendar')==='1',today(now())]);
    return {items:await Promise.all(result.slice(0,100).map(async r=>({...r,balance:await balance(db,r)}))),more:result.length>100};
  });
  add('GET','/api/reservations/quote','desk',null,async ({db,query,now})=>{
    const fields=Object.fromEntries(query);
    const body=pricingSchema.parse({...fields,adults:Number(fields.adults),children:Number(fields.children??0),
      city:Number(fields.city??0),other:Number(fields.other??0)});
    const key=fields.reservationId?id.parse(fields.reservationId):null;
    const old=key?required(await db.one('SELECT * FROM reservations WHERE id=$1',[key])):null;
    if(old) ensure(old.rate_uzs!==null,'externalAssignmentLocked',409);
    const days=bookingNights(body);
    const room=await roomFor(db,body,key);
    const {nightly,base,discount,total}=await bookingPrice(db,body,room,old,days,now);
    return {days,nightly,base,discount,total,city:body.city,other:body.other};
  });
  add('GET','/api/reservations/:id','desk',null,async ({db,params,user})=>{
    const r=required(await db.one(bookingSelect+' WHERE r.id=$1',[id.parse(params.id)]));
    const imported=await db.one(`SELECT v.evidence FROM bnovo_import_links l JOIN bnovo_import_versions v
      ON v.reservation_id=l.reservation_id AND v.fingerprint=l.fingerprint WHERE l.reservation_id=$1`,[r.id]);
    return {reservation:r,balance:await balance(db,r),bnovoReport:imported?.evidence??null,
      bnovoHistory:imported&&user.role==='director'?await db.all(`SELECT r.created_at,
        v.evidence->>'reportedTotal' AS total,v.evidence->>'reportedBalance' AS balance,v.evidence->>'currency' AS currency
        FROM bnovo_import_versions v JOIN bnovo_import_runs r ON r.id=v.run_id
        WHERE v.reservation_id=$1 ORDER BY r.created_at DESC,r.id LIMIT 100`,[r.id]):[],
      externalLinks:await db.all('SELECT provider,external_id FROM reservation_external_links WHERE reservation_id=$1',[r.id]),
      guests:await db.all(`SELECT rg.position,rg.child,rg.breakfast,rg.dietary,g.name
        FROM reservation_guests rg LEFT JOIN guests g ON g.id=rg.guest_id WHERE rg.reservation_id=$1 ORDER BY rg.position`,[r.id]),
      payments:await db.all('SELECT * FROM ledger WHERE reservation_id=$1 ORDER BY at DESC',[r.id]),
      history:await db.all(`SELECT a.action,a.at,a.details,e.name AS actor_name FROM audit a LEFT JOIN employees e ON a.actor=e.id
        WHERE a.entity='reservation' AND a.entity_id=$1 ORDER BY a.id DESC LIMIT 100`,[r.id]),
      registration:await db.one('SELECT * FROM registration WHERE reservation_id=$1',[r.id]),
      debtNotes:await db.all('SELECT * FROM debt_notes WHERE reservation_id=$1 ORDER BY at DESC',[r.id])};
  });
  add('POST','/api/reservations','desk',schema,ctx=>saveBooking(ctx,null));
  add('PUT','/api/reservations/:id','desk',schema,ctx=>saveBooking(ctx,id.parse(ctx.params.id)));
  add('POST','/api/reservations/:id/transition','desk',
    z.object({state:z.enum(['confirmed','checked_in','checked_out','cancelled','no_show']),reason:opt(1000),acknowledge:z.boolean().default(false)}),
    async ({tx,user,params,body,now})=>{
      const key=id.parse(params.id);
      const r=required(await tx.one(bookingSelect+' WHERE r.id=$1',[key]));
      const transitions={pending:['confirmed','cancelled','no_show'],confirmed:['checked_in','cancelled','no_show'],checked_in:['checked_out']};
      ensure(transitions[r.status]?.includes(body.state),'invalidTransition',409);
      if (body.state==='checked_in') {
        const d=today(now());
        ensure(r.arrival<=d && r.departure>d,'outsideStay',409);
        ensure(!r.maintenance,'roomBlocked',409);
        const rm=required(await tx.one('SELECT active FROM rooms WHERE id=$1',[r.room_id]));
        ensure(rm.active,'roomBlocked',409);
        const other=await tx.one("SELECT reference FROM reservations WHERE room_id=$1 AND bed_id IS NOT DISTINCT FROM $2::uuid AND id<>$3 AND status='checked_in'",
          [r.room_id,r.bed_id,key]);
        ensure(!other,'unitOccupied',409);
        const dirty=await tx.one(`SELECT id FROM cleaning_tasks WHERE room_id=$1 AND state<>'clean'
          AND (bed_id IS NULL OR bed_id=$2::uuid) LIMIT 1`,[r.room_id,r.bed_id]);
        ensure(r.cleaning==='clean'&&!dirty,'unitNotClean',409);
      }
      if (body.state==='checked_out') {
        const outstanding=await balance(tx,r);
        ensure(outstanding.due<=0||body.acknowledge,'acknowledgeDebt',409);
        const next=await tx.one(`SELECT arrival FROM reservations WHERE room_id=$1 AND bed_id IS NOT DISTINCT FROM $2::uuid
          AND status IN ('pending','confirmed') AND id<>$3 ORDER BY arrival LIMIT 1`,[r.room_id,r.bed_id,key]);
        const open=await tx.one("SELECT id FROM cleaning_tasks WHERE room_id=$1 AND bed_id IS NOT DISTINCT FROM $2::uuid AND state<>'clean'",[r.room_id,r.bed_id]);
        const priority=next && next.arrival<=today(now())?'high':'normal';
        if (open) {
          await tx.one("UPDATE cleaning_tasks SET reservation_id=$2,state='dirty',priority=$3,checklist='[]',started_by=NULL,started_at=NULL,finished_by=NULL,finished_at=NULL WHERE id=$1",[open.id,key,priority]);
          if (!r.bed_id) await tx.one("UPDATE rooms SET cleaning='dirty' WHERE id=$1",[r.room_id]);
          await audit(tx,user,'reset_after_checkout','cleaning',open.id,{reservation:key});
        } else await newCleaning(tx,user,{room:r.room_id,bed:r.bed_id,reservation:key,priority});
      }
      if (['cancelled','no_show'].includes(body.state)) {
        ensure(body.reason,'reasonRequired');
        const paid=await balance(tx,r);
        ensure(paid.paid===0,'refundBeforeCancellation',409);
      }
      await tx.one(`UPDATE reservations SET status=$2,
        checked_in_at=CASE WHEN $2='checked_in' THEN now() ELSE checked_in_at END,
        checked_out_at=CASE WHEN $2='checked_out' THEN now() ELSE checked_out_at END,
        cancellation_reason=CASE WHEN $2 IN ('cancelled','no_show') THEN $3 ELSE cancellation_reason END WHERE id=$1`,
        [key,body.state,body.reason]);
      await audit(tx,user,body.state,'reservation',key,{previous:r.status,reason:body.reason,debtAcknowledged:body.acknowledge});
      return {id:key};
    });
  add('PUT','/api/reservations/:id/registration','desk',z.object({
    state:z.enum(['required','pending','submitted','confirmed','failed','not_applicable']),reference:opt(160),evidence:opt(500)
  }),async ({tx,user,params,body})=>{
    const key=id.parse(params.id);
    if (['submitted','confirmed'].includes(body.state)) ensure(body.reference&&body.evidence,'evidenceRequired');
    required(await tx.one('SELECT id FROM reservations WHERE id=$1',[key]));
    await tx.one(`INSERT INTO registration VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(reservation_id)
      DO UPDATE SET state=EXCLUDED.state,reference=EXCLUDED.reference,evidence=EXCLUDED.evidence,updated_by=EXCLUDED.updated_by,updated_at=now()`,
      [key,body.state,body.reference,body.evidence,user.id]);
    await audit(tx,user,'manual_registration','reservation',key,{state:body.state,reference:body.reference});
    return {};
  });
}

