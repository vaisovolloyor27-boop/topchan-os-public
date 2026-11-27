import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { openDatabase } from './db.mjs';
import { seed } from './seed.mjs';
import { application } from './http.mjs';
import { createProviders } from './providers.mjs';
import { reputationRoutes,weeklyReport } from './reputation.mjs';
import { policyRoutes } from './policy.mjs';
import { importBackup } from './bnovo-backup.mjs';

const demo=process.argv.includes('--demo');
const env=process.env;
const secure=env.TOPCHAN_SECURE_COOKIE==='1';
const host=env.HOST??'127.0.0.1';
const port=Number(env.PORT??4173);
const privatePort=4177;
const privateOrigin=demo?null:env.TOPCHAN_TAILSCALE_ORIGIN?.trim();
if(privateOrigin&&(!/^https:\/\/[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.ts\.net$/.test(privateOrigin)||port===privatePort))
  throw new Error('Use the exact Tailscale HTTPS origin and reserve port 4177 for private access.');
if(!['127.0.0.1','::1','localhost'].includes(host)&&!demo&&!secure) throw new Error('Set secure cookies and HTTPS before binding outside localhost.');
if(secure&&!env.PUBLIC_ORIGIN?.startsWith('https://')) throw new Error('Secure mode requires an HTTPS PUBLIC_ORIGIN.');
const dir=resolve(env.TOPCHAN_DATA_DIR??(demo?'data/demo':'data/live'));
const databaseUrl=demo
  ? (process.argv.includes('--render-preview') ? env.TOPCHAN_PREVIEW_DATABASE_URL : undefined)
  : env.DATABASE_URL;
if(!databaseUrl) await mkdir(dir,{recursive:true});
const db=await openDatabase({url:databaseUrl,dir});
const password=env.TOPCHAN_DIRECTOR_PASSWORD;
await seed(db,{demo,bootstrap:{username:env.TOPCHAN_DIRECTOR_USERNAME?.toLowerCase(),name:env.TOPCHAN_DIRECTOR_NAME,
  password:password?.length>=12&&password.length<=128?password:undefined}});
const config=demo||env.TOPCHAN_LOCAL_ONLY==='1'?{}:{
  bnovoId:env.BNOVO_ACCOUNT_ID,bnovoKey:env.BNOVO_API_KEY,
  bookingProperty:env.BOOKING_PROPERTY_ID,bookingClient:env.BOOKING_CLIENT_ID,bookingSecret:env.BOOKING_CLIENT_SECRET,
  mailUser:env.YANDEX_MAIL_USER,mailSecret:env.YANDEX_APP_PASSWORD,mailSenders:env.ETG_ALLOWED_SENDERS,
  openAi:env.TOPCHAN_AI_ENABLED==='1'?env.OPENAI_API_KEY:null,aiModel:env.OPENAI_MODEL
};
const services=createProviders(db,config);
const saveBackup=demo?undefined:importBackup({
  directory:resolve(env.TOPCHAN_IMPORT_BACKUP_DIR??dir+'-import-backups'),
  secret:env.TOPCHAN_IMPORT_BACKUP_KEY,executable:env.TOPCHAN_PG_DUMP
});
const appOptions={demo,secure,origin:env.PUBLIC_ORIGIN,saveBackup,extensions:[services.routes,reputationRoutes(config),policyRoutes]};
const server=application(db,appOptions);
const privateServer=privateOrigin?application(db,{...appOptions,secure:true,origin:privateOrigin}):null;
function logWorker(error) { console.error({event:'worker_error',code:error.code??'unknown'}); }
const schedule=()=>services.schedule().then(()=>weeklyReport(db)).catch(logWorker);
const scheduleMarket=()=>services.scheduleMarket().catch(logWorker);
schedule();
scheduleMarket();
const scheduler=setInterval(schedule,1800000);
const marketScheduler=setInterval(scheduleMarket,300000);
const worker=setInterval(()=>services.runNext().catch(logWorker),4000);
server.listen(port,host,()=>console.log(JSON.stringify({event:'ready',mode:demo?'demo':'live',url:'http://'+host+':'+port})));
if(privateServer){
  privateServer.on('error',error=>console.error(JSON.stringify({event:'private_listener_error',code:error.code})));
  privateServer.listen(privatePort,'127.0.0.1',()=>console.log(JSON.stringify({event:'private_listener_ready',port:privatePort})));
}
let closing=false;
async function shutdown() {
  if(closing) return;
  closing=true;
  clearInterval(worker);
  clearInterval(scheduler);
  clearInterval(marketScheduler);
  await Promise.all([server,privateServer].filter(Boolean).map(listener=>new Promise(resolve=>{
    listener.close(resolve);
    listener.closeIdleConnections();
  })));
  await db.close();
  process.exit(0);
}
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);


