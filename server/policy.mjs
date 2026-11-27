import { z } from 'zod';
import { audit,date,ensure,id,required,text,uzs,uuid } from './lib.mjs';

export async function classifyRate(db,rate,code,day){
  if(code==='UZS') return {type:'identity',date:null};
  const result=await db.one(`SELECT rate_date FROM exchange_rates WHERE currency=$1 AND rate_date<=$2 AND rate=$3::numeric
    AND synced_at>now()-interval '36 hours' ORDER BY rate_date DESC LIMIT 1`,[code,day,rate]);
  return result?{type:'cbu',date:result.rate_date}:{type:'manual',date:null};
}
export function policyRoutes(add){
  add('GET','/api/levies','desk',null,async ({db,query})=>{
    const key=query.has('reservation')?id.parse(query.get('reservation')):null;
    return {rules:await db.all('SELECT * FROM statutory_levies ORDER BY starts_on DESC LIMIT 100'),
      assessments:key?await db.all(`SELECT a.*,l.label FROM levy_assessments a LEFT JOIN statutory_levies l ON l.id=a.levy_id
        WHERE reservation_id=$1 ORDER BY assessment_at DESC`,[key]):[]};
  });
  add('POST','/api/levies','director',z.object({label:text(160),starts:date,ends:date.nullable().optional(),amount:uzs,reference:text(400)}),
    async ({tx,user,body})=>{
      ensure(!body.ends||body.ends>=body.starts,'invalidRange');
      const key=uuid();
      await tx.one('INSERT INTO statutory_levies(id,label,starts_on,ends_on,per_person_night,authority_reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [key,body.label,body.starts,body.ends??null,body.amount,body.reference,user.id]);
      await audit(tx,user,'create','levy',key,{effectiveFrom:body.starts,reference:body.reference});
      return {id:key};
    });
  add('POST','/api/reservations/:id/levy','desk',z.object({rule:id.nullable().optional(),
    people:z.number().int().min(0).max(50),collected:uzs,remitted:uzs,evidence:text(700)}),
    async ({tx,user,body,params})=>{
      const key=id.parse(params.id);
      const r=required(await tx.one('SELECT id,arrival,departure,adults,children FROM reservations WHERE id=$1',[key]));
      ensure(body.people<=r.adults+r.children,'capacity');
      const rule=body.rule?required(await tx.one('SELECT * FROM statutory_levies WHERE id=$1',[body.rule])):null;
      if(!rule) ensure(body.people===0&&body.collected===0&&body.remitted===0,'evidenceRequired');
      if(rule) ensure(rule.starts_on<=r.arrival&&(!rule.ends_on || rule.ends_on>=new Date(Date.parse(r.departure)-86400000).toISOString().slice(0,10)),'invalidRange');
      const nights=(Date.parse(r.departure)-Date.parse(r.arrival))/86400000;
      const assessed=rule?Number(rule.per_person_night)*body.people*nights:0;
      ensure(Number.isSafeInteger(assessed)&&assessed<=100_000_000_000_000&&body.collected<=assessed&&body.remitted<=assessed,'invalidAmount');
      const result=uuid();
      await tx.one('INSERT INTO levy_assessments(id,reservation_id,levy_id,assessed,collected,remitted,evidence,actor) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [result,key,rule?.id??null,assessed,body.collected,body.remitted,body.evidence,user.id]);
      await audit(tx,user,'assess','levy',result,{reservation:key,assessed,collected:body.collected,remitted:body.remitted});
      return {id:result,assessed};
    });
}
