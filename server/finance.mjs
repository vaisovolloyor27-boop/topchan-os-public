import { z } from 'zod';
import { audit,convertMinor,date,ensure,id,opt,rate,required,sha,text,today,uzs,uuid } from './lib.mjs';
import { balance,signedAmount } from './bookings.mjs';

import { classifyRate } from './policy.mjs';

const kinds=['payment','refund','expense','cash_in','cash_out','partner','reversal'];
const money=z.object({
  operation:id,kind:z.enum(kinds),channel:z.enum(['cash','terminal','transfer','partner']).optional(),
  amount:uzs.optional(),currency:z.enum(['UZS','USD','EUR','RUB']).default('UZS'),rate:rate.optional(),
  bucket:z.enum(['accommodation','city','other']).optional(),reservationId:id.nullable().optional(),
  reference:opt(160),notes:opt(1500),category:opt(100),reverses:id.optional(),shiftId:id.optional()
});
const paymentCorrection=z.object({shiftId:id,operation:id,reversalOperation:id,
  channel:z.enum(['cash','terminal','transfer']),amount:uzs,reason:text(1000)});
const opening=z.object({
  accommodation:uzs,credits:uzs,city:uzs,other:uzs,evidence:text(500),verified:z.literal(true),
  payments:z.array(z.object({
    channel:z.enum(['cash','terminal','transfer','partner','other']),
    bucket:z.enum(['accommodation','city','other']),amount:uzs.refine(x=>x>0),
    day:date,reference:text(160)
  })).max(20)
});
async function reconcileOpening({tx,user,body,params,now}){
  const booking=id.parse(params.id);
  const r=required(await tx.one(`SELECT r.* FROM reservations r JOIN bnovo_import_links i ON i.reservation_id=r.id
    WHERE r.id=$1`,[booking]));
  ensure(r.base_uzs===null,'openingAlreadyVerified',409);
  ensure(body.credits<=body.accommodation,'invalidAmount');
  ensure(!await tx.one('SELECT id FROM ledger WHERE reservation_id=$1 LIMIT 1',[booking]),'openingAlreadyVerified',409);
  const refs=new Set();
  for(const payment of body.payments){
    ensure(payment.day<=today(now()),'invalidDate');
    ensure(!refs.has(payment.reference.toLowerCase()),'duplicateRecord',409);
    refs.add(payment.reference.toLowerCase());
    if(payment.channel==='partner') ensure(['booking','etg'].includes(r.source)&&payment.bucket==='accommodation','invalidPartner');
  }
  await tx.one('UPDATE reservations SET base_uzs=$2,discount_uzs=$3,city_uzs=$4,other_uzs=$5 WHERE id=$1',
    [booking,body.accommodation,body.credits,body.city,body.other]);
  for(const payment of body.payments){
    const entry=uuid();
    await tx.one(`INSERT INTO ledger(id,reservation_id,employee_id,kind,channel,amount_uzs,original_minor,currency,
      rate_uzs,bucket,reference,category,at,idempotency_key,request_hash,rate_origin)
      VALUES($1,$2,$3,$4,$5,$6,$6,'UZS',1,$7,$8,'historical_verified',
      $9::date::timestamp AT TIME ZONE 'Asia/Tashkent',$1,$10,'identity')`,
      [entry,booking,user.id,payment.channel==='partner'?'partner':'payment',payment.channel,payment.amount,
        payment.bucket,payment.reference,payment.day,sha(JSON.stringify(payment))]);
    await audit(tx,user,'payment','ledger',entry,{reservation:booking,amount:payment.amount,channel:payment.channel,verification:'opening'});
  }
  await audit(tx,user,'verifyOpening','reservation',booking,{evidence:body.evidence,accommodation:body.accommodation,
    credits:body.credits,city:body.city,other:body.other,payments:body.payments.length});
  return balance(tx,{...r,base_uzs:body.accommodation,discount_uzs:body.credits,city_uzs:body.city,other_uzs:body.other});
}
export async function shiftTotals(db,shift) {
  const rows=await db.all(`SELECT l.channel,l.kind,o.kind AS reversed_kind,l.category,count(*) AS entries,
    sum(l.amount_uzs) AS amount FROM ledger l LEFT JOIN ledger o ON o.id=l.reverses WHERE l.shift_id=$1
    GROUP BY l.channel,l.kind,o.kind,l.category`,[shift.id]);
  const totals={cash:0,terminal:0,transfer:0,expenses:0,refunds:0,cashIn:0,cashOut:0,cashExpenses:0,cashRefunds:0,
    expected:Number(shift.opening),expensesByCategory:{}};
  for(const row of rows){
    const kind=row.reversed_kind??row.kind;
    const amount=Number(row.amount)*(row.kind==='reversal'?-1:1);
    if(kind==='payment') totals[row.channel]+=amount;
    if(kind==='refund'){
      totals.refunds+=amount;
      if(row.channel==='cash') totals.cashRefunds+=amount;
    }
    if(kind==='expense'){
      totals.expenses+=amount;
      if(row.channel==='cash') totals.cashExpenses+=amount;
      const category=row.category??'other';
      totals.expensesByCategory[category]=(totals.expensesByCategory[category]??0)+amount;
    }
    if(kind==='cash_in') totals.cashIn+=amount;
    if(kind==='cash_out') totals.cashOut+=amount;
  }
  totals.expected+=totals.cash-totals.cashExpenses-totals.cashRefunds+totals.cashIn-totals.cashOut;
  return totals;
}
async function ledgerWrite({tx,user,body,now}) {
  const requestHash=sha(JSON.stringify(body));
  const duplicate=await tx.one('SELECT id,request_hash,employee_id FROM ledger WHERE idempotency_key=$1',[body.operation]);
  if(duplicate) {
    ensure(duplicate.request_hash===requestHash&&duplicate.employee_id===user.id,'idempotencyMismatch',409);
    return {id:duplicate.id,duplicate:true};
  }
  const original=body.kind==='reversal' ? required(await tx.one('SELECT * FROM ledger WHERE id=$1',[id.parse(body.reverses)])):null;
  if(original) {
    ensure(user.role==='director','forbidden',403);
    ensure(original.kind!=='reversal','invalidReversal');
    ensure(body.notes,'reasonRequired');
    ensure(!await tx.one('SELECT id FROM ledger WHERE reverses=$1',[original.id]),'alreadyReversed',409);
  }
  const kind=body.kind;
  const channel=original?.channel??body.channel;
  ensure(channel,'channelRequired');
  const partner=channel==='partner';
  ensure(partner ? kind==='partner'||kind==='reversal' : kind!=='partner','invalidChannel');
  if(kind==='partner') ensure(body.reference&&body.notes,'evidenceRequired');
  if(['cash_in','cash_out'].includes(kind)) ensure(channel==='cash'&&body.notes,'cashMovementReason');
  if(kind==='expense') ensure(body.category&&body.notes,'expenseDetails');
  if(kind==='refund') ensure(body.notes,'reasonRequired');
  const reservation=original?.reservation_id??body.reservationId??null;
  const bucket=original?.bucket??body.bucket??null;
  const linked=['payment','refund','partner'].includes(kind) || Boolean(original?.reservation_id);
  ensure(linked ? reservation&&bucket : !reservation&&!bucket,'invalidAllocation');
  if (kind==='partner') ensure(bucket==='accommodation','invalidAllocation');
  const currency=original?.currency??body.currency;
  const fx=original?.rate_uzs?.toString()??(currency==='UZS'?'1':body.rate);
  ensure(fx,'rateRequired');
  const minor=Number(original?.original_minor??body.amount??0);
  const uzsAmount=Number(original?.amount_uzs??convertMinor(minor,fx,currency==='UZS'?1:100));
  ensure(minor>0&&uzsAmount>0&&uzsAmount<=100_000_000_000_000,'invalidAmount');
  if(kind==='expense'&&user.role==='admin'&&user.expense_limit_uzs!==null)
    ensure(uzsAmount<=Number(user.expense_limit_uzs),'expenseApprovalRequired',403);
  if (linked) {
    const r=required(await tx.one('SELECT * FROM reservations WHERE id=$1',[reservation]));
    ensure(r.base_uzs!==null,'importFinanceUnknown',409);
    ensure(!['cancelled','no_show'].includes(r.status)||kind==='refund'||original,'bookingLocked',409);
    if(kind==='partner') ensure(r.source==='etg','invalidPartner');
    const b=await balance(tx,r);
    const charge=bucket==='accommodation'?Number(r.base_uzs)-Number(r.discount_uzs):Number(r[bucket+'_uzs']);
    const increases=['payment','partner'].includes(kind)||original?.kind==='refund';
    ensure(increases ? uzsAmount<=b[bucket] : uzsAmount<=charge-b[bucket],'allocationExceedsBalance',409);
  }
  const separateFromShift=partner||original?.category==='historical_verified';
  const current=separateFromShift?null:await tx.one('SELECT * FROM shifts WHERE end_at IS NULL');
  if (!separateFromShift) ensure(current && (current.employee_id===user.id || user.role==='director'),'openShiftRequired',409);
  if(body.shiftId) ensure(current?.id===body.shiftId,'shiftChanged',409);
  const key=uuid();
  const origin=original?{type:original.rate_origin,date:original.rate_date}:await classifyRate(tx,fx,currency,today(now()));
  await tx.one(`INSERT INTO ledger(id,shift_id,reservation_id,employee_id,kind,channel,amount_uzs,original_minor,currency,rate_uzs,
    bucket,reference,notes,category,reverses,idempotency_key,request_hash,rate_origin,rate_date)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [key,current?.id??null,reservation,user.id,kind,channel,uzsAmount,minor,currency,fx,bucket,
      body.reference,body.notes,original?.category??body.category,original?.id??null,body.operation,requestHash,origin.type,origin.date]);
  await audit(tx,user,kind,'ledger',key,{reservation,shift:current?.id,amount:uzsAmount,currency,channel,reverses:original?.id});
  return {id:key,amount:uzsAmount};
}
async function correctPayment({tx,user,body,params,now}){
  const key=id.parse(params.id);
  const entry=required(await tx.one('SELECT * FROM ledger WHERE id=$1 AND shift_id=$2',[key,body.shiftId]));
  ensure(entry.kind==='payment'&&entry.reservation_id,'invalidReversal');
  ensure(body.amount!==Number(entry.original_minor)||body.channel!==entry.channel,'paymentUnchanged');
  ensure(body.operation!==body.reversalOperation,'idempotencyMismatch',409);
  await ledgerWrite({tx,user,now,body:money.parse({operation:body.reversalOperation,shiftId:body.shiftId,
    kind:'reversal',reverses:key,notes:body.reason})});
  return ledgerWrite({tx,user,now,body:money.parse({operation:body.operation,shiftId:body.shiftId,
    kind:'payment',reservationId:entry.reservation_id,bucket:entry.bucket,channel:body.channel,
    currency:entry.currency,rate:String(entry.rate_uzs),amount:body.amount,reference:entry.reference,notes:entry.notes})});
}
const debtQuery=`WITH allocations AS (
      SELECT l.reservation_id,sum(${signedAmount}) AS paid FROM ledger l LEFT JOIN ledger o ON o.id=l.reverses
      WHERE l.reservation_id IS NOT NULL GROUP BY l.reservation_id)
    SELECT r.id,r.reference,r.arrival,r.departure,r.status,r.source,g.name AS guest_name,rm.name AS room_name,b.label AS bed_label,
      r.base_uzs-r.discount_uzs+r.city_uzs+r.other_uzs-COALESCE(a.paid,0) AS due
    FROM reservations r JOIN guests g ON g.id=r.lead_guest_id JOIN rooms rm ON rm.id=r.room_id
    LEFT JOIN beds b ON b.id=r.bed_id LEFT JOIN allocations a ON a.reservation_id=r.id WHERE r.status IN ('pending','confirmed','checked_in','checked_out')
      AND r.base_uzs-r.discount_uzs+r.city_uzs+r.other_uzs>COALESCE(a.paid,0)
    `;
export async function debtList(db) {
  return db.all(debtQuery+' ORDER BY r.departure,r.reference LIMIT 1000');
}
export async function debtTotal(db) {
  const row=await db.one('SELECT COALESCE(sum(due),0) AS total FROM ('+debtQuery+') d');
  return Number(row.total);
}
export function financeRoutes(add) {
  add('POST','/api/reservations/:id/verify-opening','director',opening,reconcileOpening);
  add('POST','/api/ledger','desk',money,ledgerWrite);
  add('POST','/api/ledger/:id/correct','director',paymentCorrection,correctPayment);
  add('GET','/api/ledger','desk',null,async ({db,query})=>{
    const from=query.get('from')?date.parse(query.get('from')):null;
    const to=query.get('to')?date.parse(query.get('to')):null;
    const shift=query.get('shift')?id.parse(query.get('shift')):null;
    const entry=query.get('entry')?id.parse(query.get('entry')):null;
    const rows=await db.all(`SELECT l.*,e.name AS employee_name,r.reference AS booking_ref,g.name AS guest_name,rm.name AS room_name,b.label AS bed_label,
      ${signedAmount} AS signed_amount,EXISTS(SELECT 1 FROM ledger rv WHERE rv.reverses=l.id) AS reversed
      FROM ledger l JOIN employees e ON e.id=l.employee_id
      LEFT JOIN ledger o ON o.id=l.reverses LEFT JOIN reservations r ON r.id=l.reservation_id
      LEFT JOIN guests g ON g.id=r.lead_guest_id LEFT JOIN rooms rm ON rm.id=r.room_id LEFT JOIN beds b ON b.id=r.bed_id
      WHERE ($1::text IS NULL OR l.channel=$1) AND ($2::date IS NULL OR (l.at AT TIME ZONE 'Asia/Tashkent')::date >= $2)
      AND ($3::date IS NULL OR (l.at AT TIME ZONE 'Asia/Tashkent')::date <= $3)
      AND ($5::uuid IS NULL OR l.shift_id=$5) AND ($6::uuid IS NULL OR l.id=$6)
      ORDER BY l.at DESC,l.id LIMIT 101 OFFSET $4`,
      [query.get('channel')||null,from,to,Math.max(0,Number.parseInt(query.get('offset'))||0),shift,entry]);
    return {items:rows.slice(0,100),more:rows.length>100};
  });
  add('GET','/api/debts','desk',null,async ({db})=>({items:await debtList(db)}));
  add('POST','/api/reservations/:id/debt-note','desk',z.object({state:z.enum(['note','contacted','escalated']),note:text(1000)}),
    async ({tx,user,params,body})=>{
      const key=id.parse(params.id);
      required(await tx.one('SELECT id FROM reservations WHERE id=$1',[key]));
      const note=uuid();
      await tx.one('INSERT INTO debt_notes(id,reservation_id,actor,state,note) VALUES($1,$2,$3,$4,$5)',[note,key,user.id,body.state,body.note]);
      await audit(tx,user,'debt_'+body.state,'reservation',key,{note});
      return {id:note};
    });
  add('GET','/api/shifts','desk',null,async ({db})=>{
    const items=await db.all('SELECT s.*,e.name AS employee_name FROM shifts s JOIN employees e ON e.id=s.employee_id ORDER BY start_at DESC LIMIT 60');
    const current=items.find(s=>!s.end_at);
    return {current:current?{...current,totals:await shiftTotals(db,current)}:null,items};
  });
  add('POST','/api/shifts','desk',z.object({kind:z.enum(['day','night']),opening:uzs,notes:opt(2000)}),
    async ({tx,user,body})=>{
      ensure(!await tx.one('SELECT id FROM shifts WHERE end_at IS NULL'),'shiftAlreadyOpen',409);
      const key=uuid();
      await tx.one('INSERT INTO shifts(id,employee_id,kind,opening,opening_notes) VALUES($1,$2,$3,$4,$5)',[key,user.id,body.kind,body.opening,body.notes]);
      await audit(tx,user,'start','shift',key,{opening:body.opening});
      return {id:key};
    });
  add('POST','/api/shifts/:id/close','desk',z.object({counted:uzs,notes:opt(4000),explanation:opt(1500),handover:z.object({arrivals:opt(400),late:opt(400),debts:opt(400),cleaning:opt(400),maintenance:opt(400),complaints:opt(400),registration:opt(400)}).optional()}),
    async ({tx,user,body,params})=>{
      const key=id.parse(params.id);
      const shift=required(await tx.one('SELECT * FROM shifts WHERE id=$1 AND end_at IS NULL',[key]));
      ensure(shift.employee_id===user.id||user.role==='director','forbidden',403);
      const totals=await shiftTotals(tx,shift);
      const difference=body.counted-totals.expected;
      ensure(!difference||body.explanation,'differenceExplanationRequired');
      await tx.one('UPDATE shifts SET end_at=now(),counted=$2,expected=$3,discrepancy=$4,closing_notes=$5,explanation=$6,handover=$7 WHERE id=$1',
        [key,body.counted,totals.expected,difference,body.notes,body.explanation,JSON.stringify(body.handover??{})]);
      await audit(tx,user,'settle','shift',key,{counted:body.counted,expected:totals.expected,difference});
      return {id:key,difference,totals};
    });
  add('POST','/api/shifts/:id/review','director',null,async ({tx,user,params})=>{
    const key=id.parse(params.id);
    required(await tx.one('UPDATE shifts SET reviewed_by=$2,reviewed_at=now() WHERE id=$1 AND end_at IS NOT NULL AND reviewed_at IS NULL RETURNING id',[key,user.id]));
    await audit(tx,user,'review','shift',key);
    return {};
  });
}

