import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { authRoutes,sessionCookieName } from './auth.mjs';
import { bookingRoutes } from './bookings.mjs';
import { operationsRoutes } from './operations.mjs';
import { managementRoutes } from './management.mjs';
import { financeRoutes } from './finance.mjs';
import { bnovoImportRoutes } from './bnovo-import.mjs';
import { ensure,sha } from './lib.mjs';

const permissions={
  director:['director'], desk:['director','admin'], clean:['director','admin','housekeeping'],
  kitchen:['director','cook'], staff:['director','admin','cook','housekeeping']
};
const files=new Map([
  ['app.js','text/javascript'],['i18n.js','text/javascript'],['ui.js','text/javascript'],['pages.js','text/javascript'],
  ['forms.js','text/javascript'],['booking-form.js','text/javascript'],['currency.js','text/javascript'],
  ['calendar-selection.js','text/javascript'],['data-import.js','text/javascript'],['styles.css','text/css'],
  ['manifest.webmanifest','application/manifest+json'],['sw.js','text/javascript'],['logo.svg','image/svg+xml'],
  ['icon-192.png','image/png'],['icon-512.png','image/png'],['offline.html','text/html']
]);
const guardBody=1_500_000;
async function bodyFor(req,schema,maxBody) {
  ensure(req.headers['content-type']?.split(';')[0]==='application/json','jsonRequired',415);
  ensure(Number(req.headers['content-length']??0)<=maxBody,'tooLarge',413);
  const chunks=[];
  let length=0;
  for await(const chunk of req) {
    length+=chunk.length;
    ensure(length<=maxBody,'tooLarge',413);
    chunks.push(chunk);
  }
  let data;
  try {data=JSON.parse(Buffer.concat(chunks).toString('utf8'));} catch {ensure(false,'invalidJson');}
  return schema?schema.parse(data):data;
}
async function lookup(db,hash) {
  if(!hash) return null;
  return db.one(`SELECT e.* FROM sessions s JOIN employees e ON e.id=s.employee_id
    WHERE s.hash=$1 AND s.expires_at>now() AND e.active`,[hash]);
}
function response(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data,(_,v)=>typeof v==='bigint'?v.toString():v));
}
function authorize(user,access) {
  if(access==='public') return;
  ensure(user,'loginRequired',401);
  if(access==='signed') return;
  ensure(!user.must_change,'passwordChangeRequired',403);
  ensure(permissions[access]?.includes(user.role),'forbidden',403);
}
export function application(db,{demo=false,secure=false,origin=null,now=()=>new Date(),extensions=[],logger=console,saveBackup}={}) {
  const routes=[];
  const cookiePattern=new RegExp('(?:^|;\\s*)'+sessionCookieName(demo)+'=([A-Za-z0-9_-]{43})(?:;|$)');
  function add(method,route,access,schema,handler,{external=false,beforeBody,maxBody=guardBody}={}) {
    const names=[];
    const pattern=route.split('/').map(part=>{
      if(!part.startsWith(':')) return part;
      names.push(part.slice(1)); return '([^/]+)';
    }).join('/');
    routes.push({method,re:new RegExp('^'+pattern+'$'),names,access,schema,handler,external,beforeBody,maxBody});
  }
  authRoutes(add,{secure,demo});
  bookingRoutes(add);
  financeRoutes(add);
  operationsRoutes(add);
  managementRoutes(add);
  bnovoImportRoutes(add,{demo,saveBackup});
  for(const extension of extensions) extension(add);
  return http.createServer({requestTimeout:30000,headersTimeout:12000},async (req,res)=>{
    try {
      const url=new URL(req.url,'http://localhost');
      const method=req.method;
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('X-Frame-Options','DENY');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
      if(secure) res.setHeader('Strict-Transport-Security','max-age=31536000');
      if(url.pathname==='/health') {
        await db.one('SELECT 1');
        return response(res,200,{status:'ok',mode:demo?'demo':'live'});
      }
      if(url.pathname.startsWith('/api/')) {
        const route=routes.find(r=>r.method===method&&r.re.test(url.pathname));
        ensure(route,'notFound',404);
        const raw=cookiePattern.exec(req.headers.cookie??'')?.[1];
        const session=raw?sha(raw):null;
        const user=await lookup(db,session);
        authorize(user,route.access);
        const read=['GET','HEAD'].includes(method);
        if(!read){
          ensure(req.headers['x-topchan-request']==='1','csrf',403);
          ensure(!req.headers.origin||req.headers.origin===(origin??((secure?'https://':'http://')+req.headers.host)),'csrf',403);
          ensure(req.headers['sec-fetch-site']!=='cross-site','csrf',403);
        }
        route.beforeBody?.();
        const body=read?null:await bodyFor(req,route.schema,route.maxBody);
        const match=route.re.exec(url.pathname);
        const params=Object.fromEntries(route.names.map((name,index)=>[name,decodeURIComponent(match[index+1])]));
        const context={db,user,session,body,params,query:url.searchParams,req,res,now};
        const result=read||route.access==='public'||route.external?await route.handler(context):
          await db.transaction(async tx=>{
            const fresh=await lookup(tx,session);
            authorize(fresh,route.access);
            return route.handler({...context,tx,user:fresh});
          });
        if(!res.writableEnded) response(res,200,result??{});
        return;
      }
      ensure(method==='GET'||method==='HEAD','notFound',404);
      const name=url.pathname.slice(1);
      const asset=files.get(name);
      ensure(asset||['','login','director','admin','kitchen','housekeeping','profile','notifications'].includes(name.split('/')[0]),'notFound',404);
      const file=asset?name:'index.html';
      const bytes=await readFile(new URL('../public/'+file,import.meta.url));
      res.writeHead(200,{'Content-Type':(asset??'text/html')+(asset?.startsWith('image/')?'':'; charset=utf-8'),
        'Cache-Control':'no-cache'});
      res.end(method==='HEAD'?undefined:bytes);
    } catch(error) {
      if(res.writableEnded||res.destroyed) return;
      if(error instanceof z.ZodError) return response(res,400,{error:'validation',details:error.issues.map(x=>({field:x.path.join('.'),message:x.message}))});
      if(error.code==='23505') return response(res,409,{error:'duplicateRecord'});
      if(error.code==='23503') return response(res,409,{error:'recordInUse'});
      if(error.status) return response(res,error.status,{error:error.code,details:error.details});
      const path=req.url?.split('?')[0];
      const privateImport=path?.startsWith('/api/data-import');
      logger.error({event:'request_failed',method:req.method,path:privateImport?'/api/data-import':path,
        code:error.code,message:privateImport||!demo?undefined:error.message});
      response(res,500,{error:'serverError'});
    }
  });
}

