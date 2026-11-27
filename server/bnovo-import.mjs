import { Worker } from 'node:worker_threads';
import { z } from 'zod';
import { audit, ensure, id, Problem, uuid } from './lib.mjs';
import { importLimits } from './bnovo-limits.mjs';
import { planBnovo, writeBnovo } from './bnovo-plan.mjs';

const stageLife=15*60_000;
const upload=z.object({files:z.array(z.object({
  name:z.string().min(1).max(240),
  data:z.string().min(4).max(Math.ceil(importLimits.input/3)*4)
})).min(1).max(importLimits.files)});
const mapping=z.object({label:z.string().min(1).max(80),target:id});
const refine=z.object({preview:id,mappings:z.array(mapping).max(100)});
const apply=z.object({preview:id,revision:id});
function decode(files) {
  let total=0;
  return files.map(file=>{
    ensure(/^[a-z\d+/]+={0,2}$/i.test(file.data)&&file.data.length%4===0,'importUnsupported');
    const bytes=Buffer.from(file.data,'base64');
    total+=bytes.length;
    ensure(bytes.length&&total<=importLimits.input,'importFileLimit',413);
    return {name:file.name,bytes};
  });
}

export async function parseImport(files) {
  const worker=new Worker(new URL('./bnovo-worker.mjs',import.meta.url),{
    workerData:files,resourceLimits:{maxOldGenerationSizeMb:128,maxYoungGenerationSizeMb:32},
    stdout:true,stderr:true
  });
  let timer;
  try {
    return await new Promise((resolve,reject)=>{
      const failure=()=>reject(new Problem(400,'importUnsupported'));
      timer=setTimeout(()=>reject(new Problem(413,'importFileLimit')),12_000);
      worker.once('message',result=>result.error?reject(new Problem(413,'importFileLimit')):resolve(result.rows));
      worker.once('error',failure);
      worker.once('exit',failure);
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

export async function commitBnovoPlan({tx,user,plan,run,now,saveBackup}) {
  let backupId=null, issue=null;
  try {
    if(plan.writes.length){
      ensure(saveBackup,'importBackupFailed',503);
      backupId=await saveBackup(tx,run);
    }
  } catch {issue='importBackupFailed';}
  const reportFor=issue=>{
    const lines=plan.lines.map(line=>['create','update'].includes(line.action)&&issue?
      {...line,action:'failed',issue}:line);
    const counts={create:0,update:0,skipped:0,failed:0};
    for(const line of lines) counts[line.action]++;
    return {id:run,at:now().toISOString(),outcome:issue?'failed':'applied',backupId,issue,counts,lines};
  };
  async function store(report){
    await tx.one('INSERT INTO bnovo_import_runs(id,actor,outcome,backup_id,report) VALUES($1,$2,$3,$4,$5)',
      [run,user.id,report.outcome,backupId,JSON.stringify(report)]);
    await audit(tx,user,report.outcome==='applied'?'bnovo_import_applied':'bnovo_import_failed',
      'bnovo_import',run,{backupId,counts:report.counts,issue:report.issue});
  }
  if(issue){
    const report=reportFor(issue);
    await store(report);
    return report;
  }
  await tx.exec('SAVEPOINT import_rows');
  try {
    const report=reportFor(null);
    await store(report);
    await writeBnovo(tx,user,run,plan);
    await tx.exec('RELEASE SAVEPOINT import_rows');
    return report;
  } catch {
    await tx.exec('ROLLBACK TO SAVEPOINT import_rows');
    const report=reportFor('importWriteFailed');
    await store(report);
    return report;
  }
}

export function bnovoImportRoutes(add,{demo,saveBackup}) {
  const stages=new Map();
  let parsing=0;
  function beforeBody() {ensure(!demo,'importDemoDisabled',409);}
  async function live(db) {
    beforeBody();
    ensure((await db.one("SELECT value FROM settings WHERE key='initialized'"))?.value==='live','importDemoDisabled',409);
  }
  function expired(){for(const [id,stage] of stages) if(stage.expires<=Date.now()) stages.delete(id);}
  const timer=setInterval(expired,60_000);
  timer.unref();
  function own(ctx) {
    expired();
    const stage=stages.get(ctx.body.preview);
    ensure(stage?.session===ctx.session&&stage.actor===ctx.user.id,'importPreviewExpired',410);
    return stage;
  }
  function response(stage,plan) {
    return {preview:stage.id,revision:stage.revision,expires:stage.expires,lines:plan.lines,counts:plan.counts,
      unknown:plan.unknown,units:plan.units};
  }
  const recent=(db)=>db.all(`SELECT id,created_at,outcome,backup_id,report->'counts' AS counts
    FROM bnovo_import_runs ORDER BY created_at DESC LIMIT 20`);
  add('GET','/api/data-import','director',null,async ({db})=>({enabled:!demo,runs:demo?[]:await recent(db)}));
  add('GET','/api/data-import/reports/:id','director',null,async ({db,params})=>{
    await live(db);
    const run=await db.one('SELECT * FROM bnovo_import_runs WHERE id=$1',[id.parse(params.id)]);
    ensure(run,'notFound',404);
    return run.report;
  });
  add('POST','/api/data-import/preview','director',upload,async ({db,user,session,body,now})=>{
    await live(db);
    ensure(parsing<2,'importBusy',429);
    parsing++;
    try {
      const rows=await parseImport(decode(body.files));
      ensure(rows.length,'importNoRows');
      const plan=await db.transaction(tx=>planBnovo(tx,rows,[],now()));
      expired();
      for(const [key,old] of stages) if(old.session===session) stages.delete(key);
      if(stages.size>=8) stages.delete(stages.keys().next().value);
      const stage={id:uuid(),revision:uuid(),signature:plan.signature,actor:user.id,session,
        rows,edits:[],expires:Date.now()+stageLife};
      stages.set(stage.id,stage);
      return response(stage,plan);
    } finally {parsing--;}
  },{external:true,beforeBody,maxBody:Math.ceil(importLimits.input/3)*4+8192});
  add('POST','/api/data-import/refine','director',refine,async ctx=>{
    await live(ctx.tx);
    const stage=own(ctx);
    const edits=[...new Map(ctx.body.mappings.map(x=>[x.label,x])).values()];
    const plan=await planBnovo(ctx.tx,stage.rows,edits,ctx.now());
    stage.edits=edits;
    stage.signature=plan.signature;
    stage.revision=uuid();
    return response(stage,plan);
  },{beforeBody});
  add('POST','/api/data-import/apply','director',apply,async ctx=>{
    const {tx,user,body,now}=ctx;
    await live(tx);
    const previous=await tx.one('SELECT report FROM bnovo_import_runs WHERE id=$1 AND actor=$2',[body.preview,user.id]);
    if(previous) return previous.report;
    const stage=own(ctx);
    ensure(stage.revision===body.revision,'importStalePreview',409);
    const plan=await planBnovo(tx,stage.rows,stage.edits,now());
    ensure(plan.signature===stage.signature,'importStalePreview',409);
    return commitBnovoPlan({tx,user,plan,run:stage.id,now,saveBackup});
  },{beforeBody});
}
