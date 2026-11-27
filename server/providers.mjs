import { z } from 'zod';
import { addDays,audit,date,ensure,id,nights,Problem,required,sha,text,today,uuid } from './lib.mjs';

export const CBU_URL='https://cbu.uz/ru/arkhiv-kursov-valyut/json/';
const USDT_URL='https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=usd&include_last_updated_at=true&precision=8';
const BNOVO_URL='https://api.pms.bnovo.ru/api/v1/';
const BOOKING_HOST='https://supply-xml.booking.com';
const BOOKING_TOKEN='https://connectivity-authentication.booking.com/token-based-authentication/exchange';
const decimal=z.string().regex(/^\d{1,10}(?:\.\d{1,6})?$/);
const cbuRow=z.object({Ccy:z.string().regex(/^[A-Z]{3}$/),Rate:decimal,Nominal:z.coerce.number().int().min(1).max(1_000_000),
  Date:z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/)});
const keys=['USD','EUR','RUB'];

export function normalizeRates(payload) {
  ensure(Array.isArray(payload)&&payload.length<=1000,'invalidProviderData',502);
  const result=[];
  const seen=new Set();
  for (const raw of payload) {
    const row=cbuRow.safeParse(raw);
    if(!row.success) continue;
    const x=row.data;
    const rateDate=x.Date.split('.').reverse().join('-');
    if(!date.safeParse(rateDate).success||seen.has(x.Ccy+rateDate)) continue;
    const [whole,fraction='']=x.Rate.split('.');
    const rawRate=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));
    const micro=(rawRate+BigInt(x.Nominal)/2n)/BigInt(x.Nominal);
    if(!micro) continue;
    const rate=(micro/1000000n)+'.'+String(micro%1000000n).padStart(6,'0');
    result.push({currency:x.Ccy,rateDate,rate,officialRate:x.Rate,nominal:x.Nominal});
    seen.add(x.Ccy+rateDate);
  }
  ensure(keys.every(currency=>result.some(x=>x.currency===currency)),'invalidProviderData',502);
  return result;
}
async function upstream(url,options={},transport=fetch) {
  let res;
  try {res=await transport(url,{...options,signal:AbortSignal.timeout(9000),redirect:'error'});}
  catch {throw new Problem(502,'providerUnavailable');}
  if(res.status===401||res.status===403) throw new Problem(502,'providerAuth');
  if(res.status===429) throw new Problem(502,'providerRateLimit');
  ensure(res.ok,'providerUnavailable',502);
  try {return await res.json();} catch {throw new Problem(502,'invalidProviderData');}
}
async function readUsdt(transport){
  const {tether}=await upstream(USDT_URL,{},transport);
  const price=tether?.usd;
  const timestamp=tether?.last_updated_at;
  ensure(typeof price==='number'&&Number.isFinite(price)&&price>0&&price<1_000_000&&
    Number.isSafeInteger(timestamp)&&timestamp>0&&timestamp*1000<=Date.now()+5*60_000,'invalidProviderData',502);
  const usdRate=price.toFixed(8);
  ensure(Number(usdRate)>0,'invalidProviderData',502);
  return [{usdRate,quotedAt:new Date(timestamp*1000)}];
}
async function bnovoRead(payload,config,transport) {
  const {start,end}=payload;
  const account=Number(config.bnovoId);
  ensure(Number.isSafeInteger(account)&&account>0&&config.bnovoKey,'notConnected',409);
  const auth=await upstream(BNOVO_URL+'auth',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:account,password:config.bnovoKey})},transport);
  const access=auth.access_token??auth.data?.access_token;
  ensure(typeof access==='string'&&access.length>10,'invalidProviderData',502);
  const items=[];
  const hashes=new Set();
  for(let offset=0;offset<1000;offset+=50){
    const query=new URLSearchParams({date_from:start,date_to:end,data_type:'checkmate',limit:'50',offset:String(offset)});
    const raw=await upstream(BNOVO_URL+'bookings?'+query,{headers:{Authorization:'Bearer '+access}},transport);
    const batch=raw.data?.bookings;
    ensure(Array.isArray(batch)&&batch.length<=50,'invalidProviderData',502);
    for(const x of batch){
      const key=String(x.id??'').slice(0,120);
      if(!key||hashes.has(key)) continue;
      hashes.add(key);
      const limit=x=>typeof x==='string'||typeof x==='number'?String(x).slice(0,160):null;
      const businessDate=x=>typeof x==='string'&&date.safeParse(x.slice(0,10)).success?x.slice(0,10):null;
      items.push({key,room:limit(x.room_name??x.room_id),arrival:businessDate(x.dates?.arrival),
        departure:businessDate(x.dates?.departure),status:limit(x.status?.name??x.status?.id),reference:limit(x.number),
        partnerReference:limit(x.provider_booking_id)||null,source:limit(x.source?.name),adults:Number(x.extra?.adults)||1,
        children:Number(x.extra?.children)||0,cancelled:Boolean(x.dates?.cancel_date)});
    }
    const total=Number(raw.data?.meta?.total);
    if(batch.length<50||Number.isFinite(total)&&offset+50>=total)break;
    ensure(offset+50<1000,'providerLimit',502);
  }
  return items;
}
async function bookingReviews({from},config,transport) {
  const property=config.bookingProperty;
  ensure(/^\d{1,16}$/.test(property??'')&&config.bookingClient&&config.bookingSecret,'notConnected',409);
  const auth=await upstream(BOOKING_TOKEN,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({client_id:config.bookingClient,client_secret:config.bookingSecret})},transport);
  ensure(typeof auth.jwt==='string'&&auth.jwt.length>10,'invalidProviderData',502);
  const items=new Map();
  const path='/review-api/properties/'+property+'/reviews';
  let next=new URL(BOOKING_HOST+path+'?'+new URLSearchParams({from_date:from,limit:'50'}));
  for(let page=0;page<20;page++){
    const raw=await upstream(next,{headers:{Authorization:'Bearer '+auth.jwt}},transport);
    const reviews=raw.data?.reviews;
    ensure(!raw.errors?.length&&Array.isArray(reviews)&&reviews.length<=100,'invalidProviderData',502);
    for(const item of reviews){
      const externalId=item.review_id;
      const reviewDate=item.created_timestamp?.slice(0,10);
      const rating=item.scoring?.review_score;
      if(typeof externalId!=='string'||externalId.length>150||!date.safeParse(reviewDate).success||
        typeof rating!=='number'||rating<0||rating>10) continue;
      const content=item.content??{};
      const language=/^[a-z]{2}(?:-[a-z]{2})?$/i.test(content.language_code??'')?content.language_code:'en';
      if(!items.has(externalId)) items.set(externalId,{externalId,reviewDate,rating,language,
        displayName:typeof item.reviewer?.name==='string'?item.reviewer.name.slice(0,120):null,
        body:[content.headline,content.positive,content.negative].filter(x=>typeof x==='string'&&x.trim()).join('\n').slice(0,8000)});
    }
    if(!raw.meta?.next_page||!reviews.length) return [...items.values()];
    const target=new URL(raw.meta.next_page,BOOKING_HOST);
    ensure(target.origin===BOOKING_HOST&&target.username===''&&target.password===''&&
      [path,'/reviews/properties/'+property+'/reviews'].includes(target.pathname)&&target.href!==next.href,'invalidProviderData',502);
    target.pathname=path;
    next=target;
  }
  throw new Problem(502,'providerLimit');
}
export async function readMailEvidence({bookingId,since},config,makeClient) {
  ensure(config.mailUser&&config.mailSecret,'notConnected',409);
  const create=makeClient??(async options=>{
    const {ImapFlow}=await import('imapflow');
    return new ImapFlow(options);
  });
  const client=await create({host:'imap.yandex.com',port:993,secure:true,auth:{user:config.mailUser,pass:config.mailSecret},
    logger:false,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
  client.on('error',()=>{});
  try{
    await client.connect();
    const mailbox=await client.getMailboxLock('INBOX',{readOnly:true});
    try {
      const ids=await client.search({since:new Date(since+'T00:00:00Z'),text:bookingId},{uid:true});
      if(!ids||!ids.length) return [];
      const allow=new Set((config.mailSenders??'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean));
      const result=[];
      for await(const msg of client.fetch(ids.slice(-20),{envelope:true,internalDate:true},{uid:true})){
        const env=msg.envelope;
        const sender=env?.from?.[0]?.address?.toLowerCase();
        if(!sender||!env.messageId||sender.length>254||env.messageId.length>500) continue;
        result.push({messageId:env.messageId,sender,at:msg.internalDate||env.date||null,trusted:allow.has(sender)});
      }
      return result;
    }finally{mailbox.release();}
  }catch(error){if(error instanceof Problem) throw error;throw new Problem(502,'providerUnavailable');}
  finally{client.close();}
}
async function writeProviderResults(tx,provider,payload,result,actor) {
  if(provider==='cbu'){
    for(const x of result) await tx.one(`INSERT INTO exchange_rates(currency,rate_date,rate,nominal,official_rate)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT(currency,rate_date) DO UPDATE SET rate=EXCLUDED.rate,
      nominal=EXCLUDED.nominal,official_rate=EXCLUDED.official_rate,synced_at=now()`,[x.currency,x.rateDate,x.rate,x.nominal,x.officialRate]);
  }
  if(provider==='usdt'){
    const {usdRate,quotedAt}=result[0];
    await tx.one(`INSERT INTO market_rates(currency,usd_rate,quoted_at) VALUES('USDT',$1,$2)
      ON CONFLICT(currency) DO UPDATE SET usd_rate=EXCLUDED.usd_rate,quoted_at=EXCLUDED.quoted_at
      WHERE EXCLUDED.quoted_at>=market_rates.quoted_at`,[usdRate,quotedAt]);
  }
  if(provider==='bnovo') for(const x of result){
    const summary=JSON.stringify(x);
    await tx.one('INSERT INTO integration_events(provider,external_id,fingerprint,summary) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [provider,x.key,sha(summary),summary]);
  }
  if(provider==='yandex') for(const x of result) await tx.one(`INSERT INTO mail_evidence(id,reservation_id,message_id,sender,received_at,trusted_sender)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(reservation_id,message_id) DO NOTHING`,[uuid(),payload.reservationId,x.messageId,x.sender,x.at,x.trusted]);
  if(provider==='booking') for(const x of result) await tx.one(`INSERT INTO reviews
    (id,source,external_id,display_name,review_date,rating,language,body,created_by)
    VALUES($1,'Booking.com',$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(source,external_id) DO UPDATE SET
    display_name=EXCLUDED.display_name,review_date=EXCLUDED.review_date,rating=EXCLUDED.rating,language=EXCLUDED.language,body=EXCLUDED.body`,
    [uuid(),x.externalId,x.displayName,x.reviewDate,x.rating,x.language,x.body,actor]);
}
export async function ratesList(db,clock=new Date()) {
  const rows=await db.all(`SELECT DISTINCT ON (currency) currency,rate,rate_date,synced_at FROM exchange_rates
    WHERE rate_date<=$1 ORDER BY currency,rate_date DESC`,[today(clock)]);
  const latest=await db.one("SELECT max(completed_at) AS at FROM integration_jobs WHERE provider='cbu' AND state='complete'");
  const stale=!latest.at||(clock-new Date(latest.at))>36*3600000;
  const ranking=x=>keys.includes(x)?keys.indexOf(x):99;
  rows.sort((a,b)=>ranking(a.currency)-ranking(b.currency)||a.currency.localeCompare(b.currency));
  const quote=await db.one("SELECT usd_rate,quoted_at FROM market_rates WHERE currency='USDT'");
  const usdt=quote?{...quote,source:'CoinGecko',stale:clock-new Date(quote.quoted_at)>30*60_000}:null;
  return {items:rows,stale,lastSuccess:latest.at,usdt};
}
export function createProviders(db,config={},transport=fetch) {
  const available=provider=>provider==='cbu'||provider==='usdt'||(provider==='bnovo'&&!!config.bnovoId&&!!config.bnovoKey)||
    (provider==='yandex'&&!!config.mailUser&&!!config.mailSecret)||
    (provider==='booking'&&!!config.bookingProperty&&!!config.bookingClient&&!!config.bookingSecret);
  const adapters={
    cbu:async ()=>normalizeRates(await upstream(CBU_URL,{},transport)),
    usdt:()=>readUsdt(transport),
    bnovo:payload=>bnovoRead(payload,config,transport),
    yandex:payload=>readMailEvidence(payload,config,config.mailClient),
    booking:payload=>bookingReviews(payload,config,transport)
  };
  let inFlight=null;
  async function enqueue(tx,provider,payload,actor,slot=uuid()) {
    const previous=await tx.one("SELECT id FROM integration_jobs WHERE provider=$1 AND state IN ('queued','running') AND payload=$2::jsonb ORDER BY created_at LIMIT 1",
      [provider,JSON.stringify(payload)]);
    if(previous) return previous.id;
    const key=uuid();
    const saved=await tx.one(`INSERT INTO integration_jobs(id,provider,slot,state,payload,requested_by)
      VALUES($1,$2,$3,'queued',$4,$5) ON CONFLICT(provider,slot) DO NOTHING RETURNING id`,[key,provider,slot,JSON.stringify(payload),actor?.id??null]);
    return saved?.id??null;
  }
  async function processJob() {
    const lease=uuid();
    const job=await db.transaction(async tx=>{
      const found=await tx.one(`SELECT * FROM integration_jobs WHERE (state='queued' AND due_at<=now())
        OR (state='running' AND leased_until<now()) ORDER BY due_at LIMIT 1 FOR UPDATE`);
      if(!found) return null;
      return tx.one(`UPDATE integration_jobs SET state='running',lease_id=$2,attempts=attempts+1,leased_until=now()+interval '5 minutes'
        WHERE id=$1 RETURNING *`,[found.id,lease]);
    });
    if(!job) return null;
    try{
      ensure(available(job.provider),'notConnected',409);
      const results=await adapters[job.provider](job.payload);
      await db.transaction(async tx=>{
        const claim=await tx.one('SELECT id FROM integration_jobs WHERE id=$1 AND lease_id=$2 AND state=\'running\'',[job.id,lease]);
        if(!claim) return;
        await writeProviderResults(tx,job.provider,job.payload,results,job.requested_by);
        await tx.one("UPDATE integration_jobs SET state='complete',records=$2,completed_at=now(),last_error=NULL WHERE id=$1",[job.id,results.length]);
      });
    }catch(error){
      const failure=error instanceof Problem?error.code:'providerUnavailable';
      const retry=job.attempts<3&&['providerUnavailable','providerRateLimit'].includes(failure);
      await db.transaction(tx=>tx.one(`UPDATE integration_jobs SET state=$3,last_error=$4,completed_at=CASE WHEN $3='failed' THEN now() END,
        due_at=now()+interval '1 minute' * attempts WHERE id=$1 AND lease_id=$2`,[job.id,lease,retry?'queued':'failed',failure]));
    }
    return job.id;
  }
  function runNext(){
    if(inFlight) return inFlight;
    inFlight=processJob().finally(()=>{inFlight=null;});
    return inFlight;
  }
  async function schedule(clock=new Date()){
    const slot=clock.toISOString().slice(0,13);
    await db.transaction(tx=>enqueue(tx,'cbu',{},null,slot));
    return runNext();
  }
  async function scheduleMarket(clock=new Date()){
    const slot=String(Math.floor(clock.getTime()/300_000));
    await db.transaction(tx=>enqueue(tx,'usdt',{},null,slot));
  }
  function routes(add){
    add('GET','/api/rates','desk',null,({db,now})=>ratesList(db,now()));
    add('POST','/api/rates/refresh','director',null,async ({tx,user})=>({id:await enqueue(tx,'cbu',{},user)}));
    add('POST','/api/integrations/booking','director',z.object({from:date}),async ({tx,user,body})=>{
      ensure(available('booking'),'notConnected',409);
      const key=await enqueue(tx,'booking',body,user);
      await audit(tx,user,'queue_sync','integration',key,{provider:'booking'});
      return {id:key};
    });
    add('POST','/api/integrations/bnovo','director',z.object({start:date,end:date}),async ({tx,user,body})=>{
      ensure(available('bnovo'),'notConnected',409);
      ensure(nights(body.start,body.end)>0&&nights(body.start,body.end)<=30,'invalidRange');
      const key=await enqueue(tx,'bnovo',body,user);
      await audit(tx,user,'queue_sync','integration',key,{provider:'bnovo'});
      return {id:key};
    });
    add('GET','/api/integrations/bnovo','director',null,async ({db})=>({items:await db.all(`SELECT DISTINCT ON (external_id)
      external_id,summary,created_at,(SELECT reservation_id FROM reservation_external_links link WHERE link.provider='bnovo' AND link.external_id=integration_events.external_id) AS reservation_id FROM integration_events WHERE provider='bnovo' ORDER BY external_id,created_at DESC LIMIT 250`)}));
    add('GET','/api/integrations','director',null,async ({db})=>{
      const defs=[['cbu','Central Bank of Uzbekistan',''],['bnovo','Bnovo','bnovoStaging'],['yandex','Yandex Mail','mailCandidates'],
        ['booking','Booking.com','bookingApproval'],['emehmon','E-Mehmon','manualReg'],['ai','OpenAI','draft']];
      const jobs=await db.all(`SELECT DISTINCT ON (provider) provider,state,completed_at,last_error,records FROM integration_jobs ORDER BY provider,created_at DESC`);
      const successes=await db.all("SELECT provider,max(completed_at) AS at FROM integration_jobs WHERE state='complete' GROUP BY provider");
      return {items:defs.map(([key,name,note])=>{
        const job=jobs.find(x=>x.provider===key);
        const configured=available(key)||(key==='ai'&&!!config.openAi);
        return {key,name,note,status:!configured?'notConnected':job?.state==='complete'?'connected':job?.state??'configurationRequired',
          configured,last_success:successes.find(x=>x.provider===key)?.at??null,error_code:job?.last_error,records:job?.records};
      })};
    });
    add('POST','/api/reservations/:id/mail-search','desk',null,async ({tx,user,params,now})=>{
      ensure(available('yandex'),'notConnected',409);
      const r=required(await tx.one('SELECT id,source,external_id,arrival FROM reservations WHERE id=$1',[id.parse(params.id)]));
      ensure(r.source==='etg'&&/^[A-Za-z0-9-]{5,100}$/.test(r.external_id??''),'invalidPartner');
      const since=[addDays(today(now()),-365),addDays(r.arrival,-180)].sort().at(-1);
      const key=await enqueue(tx,'yandex',{reservationId:r.id,bookingId:r.external_id,since},user);
      await audit(tx,user,'mail_search','reservation',r.id,{job:key});
      return {id:key};
    });
    add('GET','/api/reservations/:id/mail-search','desk',null,async ({db,params})=>{
      const key=id.parse(params.id);
      return {enabled:available('yandex'),items:await db.all('SELECT id,message_id,sender,received_at,trusted_sender,state FROM mail_evidence WHERE reservation_id=$1 ORDER BY received_at DESC LIMIT 40',[key]),
        status:await db.one("SELECT state,last_error,records FROM integration_jobs WHERE provider='yandex' AND payload->>'reservationId'=$1 ORDER BY created_at DESC LIMIT 1",[key])};
    });
  }
  return {routes,runNext,schedule,scheduleMarket,enqueue};
}

