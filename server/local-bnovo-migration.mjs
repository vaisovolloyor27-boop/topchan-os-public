import { randomBytes } from 'node:crypto';
import { mkdir,readFile,stat,writeFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { openDatabase } from './db.mjs';
import { seed } from './seed.mjs';
import { importBackup } from './bnovo-backup.mjs';
import { commitBnovoPlan,parseImport } from './bnovo-import.mjs';
import { importLimits } from './bnovo-limits.mjs';
import { planBnovo } from './bnovo-plan.mjs';
import { ensure,uuid } from './lib.mjs';

async function run(){
  const [action,...paths]=process.argv.slice(2);
  ensure(action==='--preview'||/^--apply=[\da-f]{64}$/.test(action??''),'invalidCommand');
  ensure(paths.length>=1&&paths.length<=importLimits.files,'importFileLimit');
  const sizes=await Promise.all(paths.map(path=>stat(path)));
  ensure(sizes.every(file=>file.isFile())&&sizes.reduce((n,file)=>n+file.size,0)<=importLimits.input,'importFileLimit');
  const files=await Promise.all(paths.map(async path=>({name:path,bytes:await readFile(path)})));
  const rows=await parseImport(files);
  ensure(rows.length,'importNoRows');
  const root=resolve('data');
  const directory=join(root,'live');
  await mkdir(directory,{recursive:true,mode:0o700});
  const db=await openDatabase({dir:directory});
  try{
    const initialized=await db.one("SELECT value FROM settings WHERE key='initialized'");
    const username='director';
    if(!initialized){
      const access=join(root,'operator-access');
      const credentialPath=join(access,'director-first-login.txt');
      await mkdir(access,{recursive:true,mode:0o700});
      let password;
      try{
        const saved=await readFile(credentialPath,'utf8');
        password=/^Temporary password: (\S+)$/m.exec(saved)?.[1];
        ensure(password,'localBootstrapFileInvalid');
      } catch(error){
        if(error.code!=='ENOENT') throw error;
        password=randomBytes(24).toString('base64url');
        await writeFile(credentialPath,'Username: '+username+'\nTemporary password: '+password+'\n',
          {flag:'wx',mode:0o600,flush:true});
      }
      await seed(db,{bootstrap:{username,name:'Director',password}});
    }
    ensure((await db.one("SELECT value FROM settings WHERE key='initialized'"))?.value==='live','importDemoDisabled',409);
    const user=await db.one("SELECT id FROM employees WHERE username=$1 AND active AND role='director'",[username]);
    ensure(user,'forbidden',403);
    const now=()=>new Date();
    const result=await db.transaction(async tx=>{
      const plan=await planBnovo(tx,rows,[],now());
      const totals={files:paths.length,rows:rows.filter(row=>row.row).length,
        codes:new Set(rows.map(row=>row.code?.toUpperCase()).filter(Boolean)).size,counts:plan.counts,
        mappedUnits:new Set(plan.writes.map(row=>row.target.id)).size,
        mappedPhysicalRooms:new Set(plan.writes.map(row=>row.target.room_id)).size,
        distinctRecordedGuestNames:new Set(plan.writes.map(row=>row.row.guest.normalize('NFKC').toLowerCase())).size,
        issues:Object.fromEntries([...new Set(plan.lines.flatMap(row=>row.issue?[row.issue]:[]))]
          .map(issue=>[issue,plan.lines.filter(row=>row.issue===issue).length]))};
      if(action==='--preview') return {...totals,signature:plan.signature};
      ensure(action==='--apply='+plan.signature,'importStalePreview',409);
      const report=await commitBnovoPlan({tx,user,plan,run:uuid(),now,
        saveBackup:importBackup({directory:join(root,'live-import-backups')})});
      return {...totals,report,expected:plan.writes.map(x=>({code:x.row.code,...x.next,guest:x.row.guest}))};
    });
    if(result.report){
      const reportDir=join(root,'migration-reports');
      await mkdir(reportDir,{recursive:true,mode:0o700});
      await writeFile(join(reportDir,result.report.id+'.json'),JSON.stringify(result.report,null,2),{mode:0o600,flag:'wx'});
      ensure(result.report.outcome==='applied',result.report.issue??'importWriteFailed');
      let verified=0;
      for(const expected of result.expected){
        const actual=await db.one(`SELECT r.*,g.name FROM bnovo_import_links l JOIN reservations r ON r.id=l.reservation_id
          JOIN guests g ON g.id=r.lead_guest_id WHERE upper(l.bnovo_code)=upper($1)`,[expected.code]);
        ensure(actual?.name===expected.guest&&['room_id','bed_id','arrival','departure','adults','children','source','status','external_id']
          .every(field=>actual[field]===expected[field]),'importVerificationFailed');
        verified++;
      }
      const stats=await db.one(`SELECT (SELECT count(*)::int FROM reservations) AS reservations,
        (SELECT count(*)::int FROM guests) AS guest_records,(SELECT count(*)::int FROM ledger) AS ledger,
        (SELECT count(*)::int FROM reservations WHERE base_uzs IS NULL) AS payments_unverified`);
      const {report,expected,...summary}=result;
      console.log(JSON.stringify({...summary,verified,database:stats,run:report.id,backup:report.backupId}));
    } else console.log(JSON.stringify(result));
  } finally {await db.close();}
}
run().catch(error=>{
  console.error(JSON.stringify({error:error.status?error.code:'localMigrationFailed'}));
  process.exitCode=1;
});
