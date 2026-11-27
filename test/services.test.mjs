import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../server/db.mjs';
import { seed } from '../server/seed.mjs';
import { createProviders,normalizeRates,readMailEvidence } from '../server/providers.mjs';
import { application } from '../server/http.mjs';
import { reputationRoutes,weeklyReport } from '../server/reputation.mjs';
import { today } from '../server/lib.mjs';
import { convertAmount } from '../public/currency.js';

const example=[
  {Ccy:'USD',Rate:'12400.99',Nominal:'1',Date:'21.11.2026'},
  {Ccy:'EUR',Rate:'14477.31',Nominal:'1',Date:'21.11.2026'},
  {Ccy:'RUB',Rate:'16421.77',Nominal:'100',Date:'21.11.2026'}
];
const json=(item,status=200)=>new Response(JSON.stringify(item),{status,headers:{'content-type':'application/json'}});

test('Official feed normalizes quoted rate per nominal without binary float',()=>{
  const rows=normalizeRates(example);
  assert.equal(rows[2].rate,'164.217700');
  assert.throws(()=>normalizeRates([example[0]]),/invalidProviderData/);
});

test('Currency conversion handles decimal input, cross-rates and precise rounding',()=>{
  assert.equal(convertAmount('100',['0.9989','12000.45'],[],2),119872495n);
  assert.equal(convertAmount('100',[],['0.9989','12000.45'],6),8342n);
  assert.equal(convertAmount('1 234,90',['12000.45'],[],2),1481935571n);
  assert.equal(convertAmount('0.005',[],[],2),1n);
  assert.equal(convertAmount('-1',['12000.45'],[],2),null);
  assert.equal(convertAmount('100',[],['0'],2),null);
});

test('Local live foundation persists through closing and reopening the database',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'topchan-test-'));
  const env={bootstrap:{name:'Director',username:'director',password:'test-only-password-26!'}};
  let db=await openDatabase({dir});
  await seed(db,env);
  await db.one("UPDATE rooms SET notes='Persisted maintenance note' WHERE name='Violet'");
  await db.close();
  db=await openDatabase({dir});
  try{
    await seed(db);
    assert.equal((await db.one("SELECT notes FROM rooms WHERE name='Violet'")).notes,'Persisted maintenance note');
    assert.equal(Number((await db.one('SELECT count(*) AS n FROM reservations')).n),0);
    assert.equal(Number((await db.one('SELECT count(*) AS n FROM employees')).n),1);
    await assert.rejects(seed(db,{demo:true}),/different database/);
  }finally{await db.close();}
});

test('IMAP evidence lookup cannot mark a candidate as a payment or write to the mailbox',async()=>{
  let released=false,ended=false;
  const config={mailUser:'example@example.invalid',mailSecret:'test-only',mailSenders:'partner@example.invalid'};
  const res=await readMailEvidence({bookingId:'ETG-1234',since:'2026-11-01'},config,async options=>{
    assert.equal(options.secure,true);
    return {on(){},async connect(){},async getMailboxLock(name,flags){
      assert.equal(name,'INBOX');assert.deepEqual(flags,{readOnly:true});return {release(){released=true;}};
    },async search(criteria){
      assert.equal(criteria.text,'ETG-1234');return [74];
    },async *fetch(ids){
      assert.deepEqual(ids,[74]);
      yield {envelope:{messageId:'id@example.invalid',from:[{address:'partner@example.invalid'}],date:'2026-11-12'}};
    },close(){ended=true;}};
  });
  assert.equal(res.length,1);assert.equal(res[0].trusted,true);
  assert.equal(released&&ended,true);
  assert.ok(!('amount' in res[0])&&!('paid' in res[0]));
});

test('Persistent queue, provider staging, review approvals and role-filtered assistant',async ctx=>{
  const db=await openDatabase();
  await seed(db,{demo:true});
  const requests=[];
  let feedFails=false;
  const clock=new Date('2026-11-22T15:00:00Z');
  const quoteTime=Math.floor(Math.min(clock.getTime(),Date.now())/1000)-120;
  const config={openAi:'test-secret',aiModel:'test-model',bnovoId:'123',bnovoKey:'test-provider-key',
    bookingProperty:'2814',bookingClient:'test-client',bookingSecret:'test-booking-secret'};
  const transport=async (url,init)=>{
    url=String(url);
    requests.push({url,init});
    if(url.includes('cbu.uz')) return json(feedFails?{}:example,feedFails?503:200);
    if(url.includes('api.coingecko.com')) return json({tether:{usd:0.9989,last_updated_at:quoteTime}});
    if(url.endsWith('/auth')) return json({data:{access_token:'test-access-token'}});
    if(url.includes('bnovo.ru')) return json({data:{bookings:[{id:542,number:'REF-542',room_id:9,dates:{arrival:'2026-11-22',departure:'2026-11-23'},status:{name:'confirmed'},passport:'must-not-be-stored'}]}});
    if(url.includes('connectivity-authentication.booking.com')) return json({jwt:'booking-fixture-token'});
    if(url.includes('supply-xml.booking.com')) {
      assert.equal(init.headers.Authorization,'Bearer booking-fixture-token');
      return json({errors:[],meta:{},data:{reviews:[{review_id:'original-1',created_timestamp:'2026-10-25 13:00:00',
        content:{language_code:'en',positive:'Great location'},scoring:{review_score:9}}]}});
    }
    if(url.includes('openai.com')) return json({output:[{type:'message',content:[{type:'output_text',text:'Thank you for your feedback about the bathrooms.'}]}]});
    throw new Error('Unexpected provider request');
  };
  const services=createProviders(db,config,transport);
  const server=application(db,{demo:true,now:()=>clock,extensions:[services.routes,reputationRoutes(config,transport)]});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  ctx.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close();});
  const hostname='http://127.0.0.1:'+server.address().port;
  const browser=username=>{
    let session='';
    return async (path,method='GET',body={},status=200)=>{
      const r=await fetch(hostname+'/api/'+path,{method,headers:{cookie:session,'content-type':'application/json','x-topchan-request':'1'},
        body:method==='GET'?undefined:JSON.stringify(body)});
      if(r.headers.has('set-cookie')) session=r.headers.get('set-cookie').split(';')[0];
      const data=await r.json();
      assert.equal(r.status,status,JSON.stringify(data));
      return data;
    };
  };
  const director=browser(),kitchen=browser();
  await director('login','POST',{username:'director',password:'Topchan-demo-2026!'});
  await kitchen('login','POST',{username:'kitchen',password:'Topchan-demo-2026!'});
  await director('rates/refresh','POST');
  await Promise.all([services.runNext(),services.runNext()]);
  let cache=await director('rates');
  assert.equal(cache.items.length,3);
  assert.equal(Number(cache.items[0].rate),12400.99);
  assert.equal(requests.filter(x=>x.url.includes('cbu.uz')).length,1);
  await services.scheduleMarket(clock);
  await services.scheduleMarket(clock);
  await services.runNext();
  cache=await director('rates');
  assert.equal(Number(cache.usdt.usd_rate),0.9989);
  assert.equal(cache.usdt.quoted_at,new Date(quoteTime*1000).toISOString());
  assert.equal(cache.usdt.source,'CoinGecko');
  assert.equal(requests.filter(x=>x.url.includes('coingecko.com')).length,1);
  feedFails=true;
  const {id:job}=await director('rates/refresh','POST');
  for(let n=0;n<3;n++){
    await services.runNext();
    await db.one('UPDATE integration_jobs SET due_at=now() WHERE id=$1',[job]);
  }
  assert.equal((await director('integrations')).items.find(x=>x.key==='cbu').status,'failed');
  cache=await director('rates');
  assert.equal(cache.items.length,3);
  for(let n=0;n<2;n++){
    await director('integrations/bnovo','POST',{start:'2026-11-22',end:'2026-11-23'});
    await services.runNext();
  }
  const staging=await director('integrations/bnovo');
  assert.equal(staging.items.length,1);
  assert.equal(staging.items[0].external_id,'542');
  assert.ok(!JSON.stringify(staging).includes('passport'));
  assert.ok(!JSON.stringify(await director('integrations')).includes(config.bnovoKey));
  const room=(await director('rooms')).items.find(x=>x.name==='Small 5');
  const snapshot=staging.items[0].summary;
  const imported=await director('reservations','POST',{guest:{name:'Mapped guest'},bnovoId:'542',source:'bnovo',
    externalId:snapshot.reference,roomId:room.id,arrival:snapshot.arrival,departure:snapshot.departure,adults:1,children:0,rate:'12400.99'});
  const mapped=await director('reservations/'+imported.id);
  assert.equal(mapped.externalLinks[0].external_id,'542');
  assert.equal(mapped.reservation.rate_origin,'cbu');
  await director('reservations/'+imported.id,'PUT',{guestId:mapped.reservation.lead_guest_id,source:'bnovo',externalId:snapshot.reference,
    roomId:room.id,arrival:snapshot.arrival,departure:'2026-11-25',adults:1,children:0,rate:'12400.99'},409);
  for(let n=0;n<2;n++){
    await director('integrations/booking','POST',{from:'2026-10-01'});
    await services.runNext();
  }
  assert.equal((await director('reviews')).items.filter(x=>x.source==='Booking.com').length,1);
  const seedReview={source:'manual',externalId:'RV-1',displayName:'Private reviewer',reviewDate:'2026-11-21',
    rating:5,language:'en',body:'Bathroom was untidy. My email is guest@example.invalid.'};
  const list=[seedReview,{...seedReview,externalId:'RV-2'},{...seedReview,externalId:'RV-3',body:'Great staff!',rating:10}];
  assert.equal((await director('reviews/import','POST',{items:list})).inserted,3);
  assert.equal((await director('reviews/import','POST',{items:list})).duplicates,3);
  const insights=await director('insights?from=2026-11-16&to=2026-11-22');
  assert.equal(insights.reviewCount,3);
  assert.equal(insights.recommendations.find(x=>x.theme==='bathrooms').evidence.length,2);
  const r=(await director('reviews')).items.find(x=>x.external_id==='RV-1');
  await director('reviews/'+r.id+'/draft','POST');
  assert.equal((await director('reviews/'+r.id)).reply.state,'draft');
  const external=requests.find(x=>x.url.includes('openai.com'));
  assert.ok(!external.init.body.includes('guest@example.invalid')&&!external.init.body.includes('Private reviewer'));
  assert.equal(JSON.parse(external.init.body).store,false);
  await director('reviews/'+r.id+'/reply','PUT',{state:'approved',body:'Reviewed and approved draft.'});
  assert.equal((await director('reviews/'+r.id)).reply.state,'approved');
  await weeklyReport(db,new Date('2026-11-23T07:00:00Z'));
  assert.equal((await director('weekly-reports')).items[0].report.reviewCount,3);
  const blocked=await kitchen('assistant?q=who+owes+money');
  assert.equal(blocked.label,'unknownQuestion');
  assert.ok(!blocked.items&&!blocked.options.includes('debt'));
  const answer=await kitchen('assistant?q=breakfast+tomorrow');
  assert.equal(answer.label,'forecast');
  await kitchen('reviews','GET',{},403);
  const rsv=(await director('reservations')).items[0];
  const template=await director('message-template?reservation='+rsv.id+'&category=arrival_confirmation&language=ru');
  assert.ok(template.body.includes(rsv.guest_name)&&template.body.includes(rsv.arrival));
  const message=await director('messages','POST',{reservationId:rsv.id,category:'arrival_confirmation',language:'ru',state:'draft',body:template.body});
  assert.equal((await director('messages/'+message.id)).message.state,'draft');
});

