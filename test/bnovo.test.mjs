import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir,mkdtemp,readFile,readdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { parseBnovo } from '../server/bnovo-parse.mjs';
import { backupKey,importBackup,readImportBackup } from '../server/bnovo-backup.mjs';
import { matchBnovoUnit } from '../server/bnovo-plan.mjs';
import { application } from '../server/http.mjs';
import { openDatabase } from '../server/db.mjs';
import { seed } from '../server/seed.mjs';
import { csv,sample,upload,workbook } from './bnovo-fixtures.mjs';

test('Bnovo XLS/XLSX sheets and semicolon CSV normalize by booking code',async ()=>{
  const row=sample({plural:'Synthetic Guest One; Synthetic Guest Two'});
  const files=[['xlsx',workbook([row])],['xls',workbook([row],'biff8')],['csv',csv([row])]];
  for(const [format,bytes] of files){
    const result=await parseBnovo([{name:'synthetic.'+format,bytes}]);
    assert.equal(result.length,1);
    const [booking]=result;
    assert.equal(booking.guest,row.guest);
    assert.equal(booking.code,row.code);
    assert.equal(booking.ota,row.ota);
    assert.equal(booking.arrival,'2026-12-05');
    assert.equal(booking.evidence.arrival.time,'14:00');
    assert.equal(booking.evidence.reportedBalance,'-17.5');
    assert.equal(booking.evidence.reportedTotal,'44');
    assert.equal(booking.evidence.currency,null);
    assert.equal(booking.evidence.statusProvided,false);
    assert.equal(booking.status,'pending');
  }
  const failed=await parseBnovo([{name:'wrong.xlsx',bytes:Buffer.from('other document')},
    {name:'bad-date.csv',bytes:csv([sample({arrival:'31.02.2026 14:00'})])}]);
  assert.deepEqual(failed.map(x=>[x.file,x.invalid]),[[1,'importUnsupported'],[2,'importInvalidStay']]);
});

test('Bnovo aliases map to physical rooms and exact dorm beds',()=>{
  const units=[
    {id:'small',room:'Small 1',bed:null},{id:'yellow',room:'Yellow 5',bed:null},{id:'family',room:'Blue Family',bed:null},
    {id:'mixed',room:'Mixed Dormitory',bed:'3'},{id:'six',room:'Six-bed Dormitory',bed:'3'},{id:'female',room:'Female Dormitory',bed:'3'}
  ];
  for(const [label,id] of [['Small-1','small'],['Yellow–5','yellow'],['Family','family'],['MIX-3','mixed'],
    ['SIX-03','six'],['FEM-3','female']]) assert.equal(matchBnovoUnit(label,units)?.id,id);
  assert.equal(matchBnovoUnit('MIX-4',units),null);
  assert.equal(matchBnovoUnit('Mixed Dorm',units),null);
  assert.equal(matchBnovoUnit('top 1',units),null);
  assert.equal(matchBnovoUnit('top 1',units,new Map([['top 1','small']]))?.id,'small');
});

async function start(ctx,db,options={}){
  const server=application(db,{now:()=>new Date('2026-11-27T04:00:00Z'),...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  ctx.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
  return ()=> {
    let cookie='';
    return async (path,method='GET',body,expected=200,more={})=>{
      const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
        method,headers:{cookie,'x-topchan-request':'1','content-type':'application/json',...more},
        body:method==='GET'?undefined:JSON.stringify(body??{})
      });
      if(response.headers.has('set-cookie')) cookie=response.headers.get('set-cookie').split(';')[0];
      const data=await response.json();
      assert.equal(response.status,expected,JSON.stringify(data));
      return data;
    };
  };
}
const preview=(client,rows,extras=[])=>client('data-import/preview','POST',{files:[upload(workbook(rows)),...extras]});
const apply=(client,plan)=>client('data-import/apply','POST',{preview:plan.preview,revision:plan.revision});
const timeShift={arrival:'10.12.2026 14:00',departure:'12.12.2026 12:00'};

test('Director preview, backup, apply, reimport, conflicts and report privacy',async ctx=>{
  const directory=await mkdtemp(join(tmpdir(),'topchan-bnovo-test-'));
  const backupDir=join(directory,'backups');
  const dir=join(directory,'db');
  await mkdir(dir);
  const db=await openDatabase({dir});
  ctx.after(async()=>{await db.close();await rm(directory,{recursive:true,force:true});});
  await seed(db,{bootstrap:{password:'Test-Initial-Password-99'}});
  const native=importBackup({directory:backupDir});
  let backupUnavailable=false;
  const client=await start(ctx,db,{saveBackup:(...args)=>{
    if(backupUnavailable) throw new Error('Synthetic backup failure');
    return native(...args);
  }});
  const director=client(),other=client(),anon=client(),desk=client();
  const credentials={username:'director',password:'Test-Initial-Password-99'};
  await anon('data-import','GET',null,401);
  await director('login','POST',credentials);
  await director('data-import','GET',null,403);
  await director('password','POST',{current:credentials.password,password:'Test-Changed-Password-00'});
  await other('login','POST',{...credentials,password:'Test-Changed-Password-00'});
  await director('employees','POST',{username:'test.desk',name:'Test Front Desk',role:'admin',
    language:'en',password:'Test-Desk-Password-00'});
  await desk('login','POST',{username:'test.desk',password:'Test-Desk-Password-00'});
  await desk('password','POST',{current:'Test-Desk-Password-00',password:'Test-Desk-New-Password-00'});
  await desk('data-import/preview','POST',{files:[]},403);
  await director('data-import/preview','POST',{files:[]},403,{origin:'https://example.test'});
  const row=sample();
  const alias=sample({code:'TEST0-000102',ota:'FAKE-OTA-02',room:'Test External Room',...timeShift});
  const plan=await preview(director,[row,alias],[upload(csv([row]),'repeat.csv')]);
  assert.deepEqual(plan.counts,{create:1,update:0,skipped:1,failed:1});
  const pending=plan.unknown[0];
  const room=plan.units.find(unit=>unit.name==='Small 2');
  const refine={preview:plan.preview,mappings:[{label:pending.label,target:room.id}]};
  await other('data-import/refine','POST',refine,410);
  const mapped=await director('data-import/refine','POST',refine);
  assert.deepEqual(mapped.counts,{create:2,update:0,skipped:1,failed:0});
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM guests')).n),0);
  await director('data-import/apply','POST',{preview:plan.preview,revision:plan.revision},409);

  const report=await apply(director,mapped);
  assert.equal(report.outcome,'applied');
  assert.equal(report.counts.create,2);
  assert.ok(report.backupId);
  const backup=join(backupDir,report.backupId+'.tcbackup');
  const key=await backupKey(backupDir);
  const decrypted=join(directory,'decoded.tar.gz');
  assert.equal(await readImportBackup(backup,key,decrypted),'pglite');
  const restored=await PGlite.create({loadDataDir:new Blob([await readFile(decrypted)])});
  try {
    assert.equal((await restored.query('SELECT count(*)::int AS n FROM reservations')).rows[0].n,0);
    assert.equal((await restored.query('SELECT count(*)::int AS n FROM rooms')).rows[0].n,20);
  } finally {await restored.close();}
  await assert.rejects(readImportBackup(backup,Buffer.alloc(32),join(directory,'invalid-key.tar.gz')));
  assert.ok(!(await readdir(directory)).includes('invalid-key.tar.gz'));
  assert.deepEqual(await apply(director,mapped),report);
  assert.deepEqual(await director('data-import/reports/'+report.id),report);
  await desk('data-import/reports/'+report.id,'GET',null,403);
  for(const secret of [row.code,row.guest,row.email,row.phone,row.ota]) assert.ok(!JSON.stringify(report).includes(secret));
  const links=await db.all('SELECT external_id FROM reservation_external_links WHERE external_id IN ($1,$2)',[row.ota,row.code]);
  assert.deepEqual(new Set(links.map(x=>x.external_id)),new Set([row.code,row.ota]));
  const imported=await db.one('SELECT reservation_id FROM bnovo_import_links WHERE bnovo_code=$1',[row.code]);
  const persisted=await director('reservations/'+imported.reservation_id);
  assert.equal(persisted.balance.due,null);
  assert.equal(persisted.payments.length,0);
  assert.equal(persisted.registration,null);
  assert.equal(persisted.bnovoReport.reportedTotal,'44');
  assert.equal((await director('debts')).items.length,0);
  assert.deepEqual((await preview(director,[row,alias])).lines.map(x=>x.issue),['importUnchanged','importUnchanged']);

  const conflicting=sample({code:'TEST0-000103',ota:'FAKE-OTA-03'});
  assert.equal((await preview(director,[conflicting])).lines[0].issue,'importExistingConflict');
  const clashA=sample({code:'TEST0-000105',ota:'FAKE-OTA-05',room:'Yellow-1'});
  const clashB=sample({code:'TEST0-000106',ota:'FAKE-OTA-06',room:'Yellow 1'});
  const internal=await preview(director,[clashA,clashB]);
  assert.deepEqual(internal.lines.map(x=>x.issue),['importBatchConflict','importBatchConflict']);

  const changed={...row,departure:'08.12.2026 12:00',ota:undefined};
  const edit=await preview(director,[changed]);
  assert.equal(edit.counts.update,1);
  assert.equal((await apply(director,edit)).outcome,'applied');
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM reservations')).n),2);
  const after=await director('reservations/'+imported.reservation_id);
  assert.equal(after.reservation.departure,'2026-12-08');
  assert.equal(after.reservation.external_id,row.ota);
  assert.equal((await preview(director,[row])).lines[0].issue,'importOlderVersion');
  const mappedAgain=await preview(director,[{...alias,departure:'13.12.2026 12:00'}]);
  assert.equal(mappedAgain.counts.update,1);
  assert.equal(mappedAgain.lines[0].unit,'Small 2');

  const stale=await preview(director,[clashA]);
  await director('reservations','POST',{roomId:stale.units.find(x=>x.name==='Yellow 1').id,
    arrival:'2026-12-05',departure:'2026-12-07',adults:1,children:0,rate:'13000',source:'walk_in',
    guest:{name:'Synthetic Local Guest'}});
  await director('data-import/apply','POST',{preview:stale.preview,revision:stale.revision},409);
  const ready=await preview(director,[{...clashA,room:'Yellow-2'}]);
  backupUnavailable=true;
  const denied=await apply(director,ready);
  assert.equal(denied.issue,'importBackupFailed');
  assert.equal(denied.lines[0].action,'failed');
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM reservations')).n),3);
  backupUnavailable=false;
  const clean=await preview(director,[{...clashA,room:'Yellow-2'},{...clashB,room:'Yellow-3'}]);
  await db.exec(`CREATE FUNCTION reject_bnovo_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.room_id IN (SELECT id FROM rooms WHERE name='Yellow 3') THEN
      RAISE EXCEPTION 'Synthetic test failure'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER reject_fixture BEFORE INSERT ON reservations FOR EACH ROW EXECUTE FUNCTION reject_bnovo_fixture();`);
  const rolledBack=await apply(director,clean);
  assert.equal(rolledBack.issue,'importWriteFailed');
  assert.ok(rolledBack.backupId);
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM reservations')).n),3);
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM guests')).n),3);
  assert.equal(Number((await db.one('SELECT count(*) AS n FROM ledger')).n),0);
  assert.ok((await director('data-import')).runs.some(x=>x.id===rolledBack.id));

  const endpoint='reservations/'+imported.reservation_id+'/verify-opening';
  const opening={accommodation:50000,credits:10000,city:10000,other:0,
    evidence:'Synthetic settlement statement',verified:true, payments:[
      {channel:'partner',bucket:'accommodation',amount:40000,day:'2026-11-25',reference:'SYNTHETIC-PARTNER'}
    ]};
  await desk(endpoint,'POST',opening,403);
  const verified=await director(endpoint,'POST',opening);
  assert.equal(verified.accommodation,0);
  assert.equal(verified.city,10000);
  await director(endpoint,'POST',opening,409);
  await director('shifts','POST',{kind:'day',opening:10000});
  const payment=await director('ledger','POST',{operation:'a9d7bbe4-1dc6-4a64-859a-8da563196069',
    reservationId:imported.reservation_id,kind:'payment',bucket:'city',channel:'cash',currency:'UZS',amount:2000});
  const evidenceOnly=await preview(director,[{...changed,total:61}]);
  assert.equal(evidenceOnly.counts.update,1);
  assert.ok(evidenceOnly.lines[0].notes.includes('importFinanceChanged'));
  assert.equal((await apply(director,evidenceOnly)).outcome,'applied');
  const reconciled=await director('reservations/'+imported.reservation_id);
  assert.equal(reconciled.balance.due,8000);
  assert.equal(reconciled.payments[0].id,payment.id);
  assert.equal(reconciled.payments.find(line=>line.kind==='partner').shift_id,null);
  assert.equal(reconciled.bnovoHistory.length,3);
});

test('Demo rejects import before accepting a file',async ctx=>{
  const db=await openDatabase();
  ctx.after(()=>db.close());
  await seed(db,{demo:true});
  const client=(await start(ctx,db,{demo:true}))();
  await client('login','POST',{username:'director',password:'Topchan-demo-2026!'});
  assert.equal((await client('data-import')).enabled,false);
  const error=await client('data-import/preview','POST',{},409);
  assert.equal(error.error,'importDemoDisabled');
});
