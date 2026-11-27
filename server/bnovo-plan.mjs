import { audit, ensure, sha, today, uuid } from './lib.mjs';

const busy = new Set(['pending','confirmed','checked_in']);
const unitKey = value => value?.normalize('NFKC').trim().toLowerCase()
  .replace(/[\s\u2010-\u2015-]+/g,' ')??'';
const bookingKey = value => value?.toUpperCase();
const fields = ['room_id','bed_id','arrival','departure','adults','children','source','status','external_id'];
const stayFields = ['room_id','bed_id','arrival','departure','adults','children'];
const digest = value => sha(JSON.stringify(value));
const interval = row => [row.arrival,row.departure];

export function matchBnovoUnit(label, units, custom=new Map()) {
  const name=unitKey(label);
  if(!name) return null;
  if(custom.has(name)) return units.find(unit=>unit.id===custom.get(name))??null;
  const dorm=/^(mix|six|fem) (\d{1,2})$/.exec(name);
  const dormRooms={mix:'mixed dormitory',six:'six bed dormitory',fem:'female dormitory'};
  const roomName=dorm?dormRooms[dorm[1]]:name==='family'?'blue family':name;
  const matches=units.filter(unit=>unitKey(unit.room)===roomName&&
    (dorm?unit.bed===String(Number(dorm[2])):unit.bed===null));
  return matches.length===1?matches[0]:null;
}

async function inventory(tx) {
  const rows=await tx.all(`SELECT rm.id AS room_id,rm.name AS room,rm.capacity,rm.dorm,
    b.id AS bed_id,b.label AS bed,
    rm.active AND NOT rm.maintenance AND COALESCE(b.active,true) AS available
    FROM rooms rm LEFT JOIN beds b ON b.room_id=rm.id AND rm.dorm
    WHERE NOT rm.dorm OR b.id IS NOT NULL ORDER BY rm.name,b.label`);
  return rows.map(row=>({...row,id:row.bed_id??row.room_id}));
}
const hashGuest = row => digest([row.guest,row.email,row.phone]);
const hashName = name => digest(name.normalize('NFKC').trim().toLowerCase());
const rowFingerprint = row => digest({
  code:bookingKey(row.code),stay:interval(row),unit:unitKey(row.unit),party:[row.adults,row.children],
  guest:hashGuest(row),source:row.source,ota:row.ota,status:row.status,evidence:row.evidence
});
const currentState = r => Object.fromEntries(fields.map(field=>[field,r[field]??null]));
const locator = row => ({file:row.file,row:row.row,tab:row.tab});
function outcome(row, action, issue=null, unit=null, notes=[]) {
  return {...locator(row),action,issue,notes:[...row.issues,...notes],unit:unit?unit.room+(unit.bed?' / '+unit.bed:''):null};
}
function overlaps(a,b,local) {
  if(a.room_id!==b.room_id||a.bed_id!==b.bed_id||!busy.has(a.status)||!busy.has(b.status)) return false;
  if(a.status==='checked_in'&&b.status==='checked_in') return true;
  return a.arrival<b.departure&&b.arrival<a.departure||
    b.status==='checked_in'&&b.departure<local&&a.arrival<=local||
    a.status==='checked_in'&&a.departure<local&&b.arrival<=local;
}

export async function planBnovo(tx, rows, edits, now) {
  const units=await inventory(tx);
  const saved=await tx.all('SELECT * FROM bnovo_import_units');
  const custom=new Map(saved.map(x=>[x.label_key,x.bed_id??x.room_id]));
  const labels=new Map(rows.filter(x=>x.unit).map(x=>[unitKey(x.unit),x.unit]));
  for(const {label,target} of edits) {
    ensure(labels.has(label)&&units.some(unit=>unit.id===target&&unit.available),'importInvalidMapping');
    custom.set(label,target);
  }

  const candidates=[];
  const results=new Map();
  const group=new Map();
  for(const row of rows){
    if(row.invalid) {results.set(row,outcome(row,'failed',row.invalid));continue;}
    const key=bookingKey(row.code);
    const same=group.get(key)??[];
    same.push({row,fingerprint:rowFingerprint(row)});
    group.set(key,same);
  }
  const keys=[...group.keys()];
  const keysJson=JSON.stringify(keys);
  const imported=await tx.all(`SELECT i.*,r.*,g.name AS lead_name,g.email AS lead_email,g.phone AS lead_phone,
    v.evidence AS previous_evidence,
    (SELECT external_id FROM reservation_external_links
      WHERE provider='bnovo-report-ota' AND reservation_id=r.id) AS unscoped_ota
    FROM bnovo_import_links i JOIN reservations r ON r.id=i.reservation_id JOIN guests g ON g.id=r.lead_guest_id
    LEFT JOIN bnovo_import_versions v ON v.reservation_id=i.reservation_id AND v.fingerprint=i.fingerprint
    WHERE upper(i.bnovo_code) IN (SELECT jsonb_array_elements_text($1::jsonb))`,[keysJson]);
  const old=new Map(imported.map(x=>[bookingKey(x.bnovo_code),x]));
  const prior=await tx.all(`SELECT v.reservation_id,v.fingerprint FROM bnovo_import_versions v
    JOIN bnovo_import_links i ON i.reservation_id=v.reservation_id
    WHERE upper(i.bnovo_code) IN (SELECT jsonb_array_elements_text($1::jsonb))`,[keysJson]);
  const seenVersions=new Set(prior.map(x=>x.reservation_id+'/'+x.fingerprint));
  const existingBnovo=await tx.all(`SELECT upper(external_id) AS code,reservation_id FROM reservation_external_links
    WHERE provider IN ('bnovo','bnovo-report') AND upper(external_id) IN (SELECT jsonb_array_elements_text($1::jsonb))
    UNION SELECT upper(external_id),id FROM reservations WHERE source='bnovo'
    AND upper(external_id) IN (SELECT jsonb_array_elements_text($1::jsonb))`,[keysJson]);
  const linkedCodes=new Map();
  for(const link of existingBnovo){
    const owners=linkedCodes.get(link.code)??[];
    owners.push(link.reservation_id);
    linkedCodes.set(link.code,owners);
  }
  const otaCodes=JSON.stringify([...new Set(rows.filter(x=>x.ota).map(x=>x.ota.toUpperCase()))]);
  const otaLinks=await tx.all(`SELECT id,source,upper(external_id) AS external_id FROM reservations
    WHERE upper(external_id) IN (SELECT jsonb_array_elements_text($1::jsonb))
    UNION SELECT reservation_id,provider,upper(external_id) FROM reservation_external_links WHERE provider IN ('booking','etg','bnovo-report-ota')
    AND upper(external_id) IN (SELECT jsonb_array_elements_text($1::jsonb))`,[otaCodes]);
  const otaOwners=new Map();
  for(const link of otaLinks){
    const key=link.source+'/'+link.external_id;
    const owners=otaOwners.get(key)??[];
    owners.push(link.id);
    otaOwners.set(key,owners);
  }
  const unknown=new Map();
  for(const [code, entries] of group){
    if(new Set(entries.map(x=>x.fingerprint)).size!==1){
      for(const {row} of entries) results.set(row,outcome(row,'failed','importAmbiguousDuplicate'));
      continue;
    }
    const [{row,fingerprint},...duplicates]=entries.toSorted((a,b)=>(b.row.exportStamp??'').localeCompare(a.row.exportStamp??''));
    for(const {row:duplicate} of duplicates) results.set(duplicate,outcome(duplicate,'skipped','importDuplicateRow'));
    const before=old.get(code);
    if(before?.fingerprint===fingerprint) {results.set(row,outcome(row,'skipped','importUnchanged'));continue;}
    if(before&&(seenVersions.has(before.id+'/'+fingerprint)||
      (row.exportStamp&&before.applied_state.exportStamp&&row.exportStamp<before.applied_state.exportStamp))){
      results.set(row,outcome(row,'skipped','importOlderVersion'));continue;
    }
    if(linkedCodes.get(code)?.some(owner=>owner!==before?.id)) {
      results.set(row,outcome(row,'failed','importAlreadyLinked'));continue;
    }
    if(!row.guest) {results.set(row,outcome(row,'failed','importMissingGuest'));continue;}
    if(!row.unit) {results.set(row,outcome(row,'failed','importRoomMissing'));continue;}
    const target=matchBnovoUnit(row.unit,units,custom);
    if(!target){
      unknown.set(unitKey(row.unit),row.unit);
      results.set(row,outcome(row,'failed','importRoomUnknown'));continue;
    }
    if(!target.available){results.set(row,outcome(row,'failed','roomBlocked',target));continue;}
    if(target.dorm?(row.adults!==1||row.children!==0):row.adults+row.children>target.capacity) {
      results.set(row,outcome(row,'failed','capacity',target));continue;
    }
    const external=row.source==='bnovo'?null:row.ota??(before?.source===row.source?before.external_id:null);
    const proposed={room_id:target.room_id,bed_id:target.bed_id,arrival:row.arrival,departure:row.departure,
      adults:row.adults,children:row.children,source:row.source,
      status:row.evidence.statusProvided||!before?row.status:before.status,external_id:external};
    const next={...proposed};
    const localState=before?currentState(before):null;
    if(before){
      const oldState=before.applied_state.state;
      let edited=false;
      for(const field of fields){
        if(localState[field]===oldState[field]) continue;
        if(proposed[field]!==oldState[field]&&proposed[field]!==localState[field]) edited=true;
        else next[field]=localState[field];
      }
      const protectedStay=(!['pending','confirmed'].includes(before.status)||
        before.base_uzs!==null)&&stayFields.some(field=>next[field]!==localState[field]);
      const statusUpdate=next.status!==before.status&&(
        next.status==='cancelled'||next.status==='no_show'||next.status==='checked_in'||next.status==='checked_out');
      // A file cannot cancel existing verified payments or overwrite an operated stay.
      if(edited||protectedStay||(statusUpdate&&!['pending','confirmed'].includes(before.status))||
        (statusUpdate&&['cancelled','no_show'].includes(next.status)&&
          await tx.one('SELECT id FROM ledger WHERE reservation_id=$1 LIMIT 1',[before.id]))){
        results.set(row,outcome(row,'failed','importLocalChanges',target));continue;
      }
      if(before.external_id&&(before.external_id!==next.external_id||before.source!==next.source)){
        results.set(row,outcome(row,'failed','importOtaChanged',target));continue;
      }
      if(before.unscoped_ota&&row.ota&&before.unscoped_ota!==row.ota){
        results.set(row,outcome(row,'failed','importOtaChanged',target));continue;
      }
      const currentName=hashName(before.lead_name),sourceName=hashName(row.guest);
      const importedName=before.applied_state.guestName;
      if(currentName!==sourceName&&(
        before.lead_guest_id!==before.applied_state.guest||
        (importedName&&currentName!==importedName&&sourceName!==importedName))){
        results.set(row,outcome(row,'failed','importLocalChanges',target));continue;
      }
    }
    const otaKey=next.external_id?next.source+'/'+next.external_id.toUpperCase():
      row.ota?'bnovo-report-ota/'+row.ota.toUpperCase():null;
    if(otaKey&&otaOwners.get(otaKey)?.some(owner=>owner!==before?.id)) {
      results.set(row,outcome(row,'failed','importAlreadyLinked',target));continue;
    }
    const notes=[];
    if(before?.previous_evidence&&['reportedTotal','reportedBalance','currency'].some(field=>
      row.evidence[field]!==before.previous_evidence[field])) notes.push('importFinanceChanged');
    if(before?.base_uzs!=null&&row.evidence.currency==='UZS'&&row.evidence.reportedTotal!==null&&
      Number(row.evidence.reportedTotal)!==Number(before.base_uzs)-Number(before.discount_uzs)+Number(before.city_uzs)+Number(before.other_uzs))
      notes.push('importFinanceDiffers');
    candidates.push({row,fingerprint,before,next,target,otaKey,notes});
  }

  if(candidates.length){
    const local=today(now);
    const first=candidates.map(item=>item.next.arrival).sort()[0];
    const last=candidates.map(item=>item.next.departure).sort().at(-1);
    const active=await tx.all(`SELECT id,room_id,bed_id,arrival,departure,status FROM reservations
      WHERE status IN ('pending','confirmed','checked_in')
      AND ((arrival<$2 AND departure>$1) OR status='checked_in')`,[first,last]);
    const byRoom=new Map();
    for(const x of active){
      const id=x.bed_id??x.room_id;
      const list=byRoom.get(id)??[];
      list.push(x);
      byRoom.set(id,list);
    }
    for(const item of candidates) {
      const room=item.next.bed_id??item.next.room_id;
      if((byRoom.get(room)??[]).some(other=>other.id!==item.before?.id&&overlaps(item.next,other,local)))
        results.set(item.row,outcome(item.row,'failed','importExistingConflict',item.target));
    }
    const available=candidates.filter(x=>!results.has(x.row));
    for(const [i,item] of available.entries()){
      for(let j=i+1;j<available.length;j++){
        const other=available[j];
        const issue=item.otaKey&&item.otaKey===other.otaKey?'importAlreadyLinked':
          overlaps(item.next,other.next,local)?'importBatchConflict':null;
        if(!issue) continue;
        results.set(item.row,outcome(item.row,'failed',issue,item.target));
        results.set(other.row,outcome(other.row,'failed',issue,other.target));
      }
    }
  }
  const writes=candidates.filter(x=>!results.has(x.row));
  for(const item of writes) results.set(item.row,outcome(item.row,item.before?'update':'create',null,item.target,item.notes));
  const lines=rows.map(row=>results.get(row));
  const counts={create:0,update:0,skipped:0,failed:0};
  for(const line of lines) counts[line.action]++;
  const changes=edits.filter(edit=>writes.some(x=>unitKey(x.row.unit)===edit.label));
  const signature=digest({
    lines,changes,writes:writes.map(x=>[x.fingerprint,x.before?.id,x.before?.fingerprint,x.before?.lead_guest_id,
      x.before&&digest([x.before.lead_name,x.before.lead_email,x.before.lead_phone]),
      x.before&&currentState(x.before),x.next])
  });
  return {writes,lines,counts,changes,signature,unknown:[...unknown].map(([label,name])=>({label,name})),
    units:units.filter(x=>x.available).map(x=>({id:x.id,name:x.room+(x.bed?' / '+x.bed:'')}))};
}

export async function writeBnovo(tx, user, run, plan) {
  for(const {row,before,next,fingerprint} of plan.writes) {
    const name=hashName(row.guest);
    const same=before&&hashName(before.lead_name)===name;
    const guest=before?.lead_guest_id&&(same||before.applied_state.guestName===name||
      before.applied_state.guestFingerprint===hashGuest(row))
      ?before.lead_guest_id:uuid();
    let contacts={email:digest(row.email),phone:digest(row.phone)};
    if(guest!==before?.lead_guest_id){
      await tx.one('INSERT INTO guests(id,name,email,phone) VALUES($1,$2,$3,$4)',[guest,row.guest,row.email,row.phone]);
    } else if(same&&(row.email||row.phone)){
      const baseline=before.applied_state.contacts??{};
      const email=before.lead_email===null||baseline.email===digest(before.lead_email)?row.email:null;
      const phone=before.lead_phone===null||baseline.phone===digest(before.lead_phone)?row.phone:null;
      const updated=await tx.one(`UPDATE guests SET email=COALESCE($2,email),phone=COALESCE($3,phone) WHERE id=$1
        AND NOT EXISTS (SELECT 1 FROM reservations WHERE lead_guest_id=$1 AND id<>$4)
        RETURNING id`,[guest,email,phone,before.id]);
      contacts={email:updated&&email?digest(email):baseline.email,phone:updated&&phone?digest(phone):baseline.phone};
    } else {
      contacts=before.applied_state.contacts??{};
    }
    const booking=before?.id??uuid();
    if(before){
      await tx.one(`UPDATE reservations SET room_id=$2,bed_id=$3,arrival=$4,departure=$5,adults=$6,children=$7,
        source=$8,status=$9,external_id=$10,lead_guest_id=$11 WHERE id=$1`,[booking,...fields.map(field=>next[field]),guest]);
    } else {
      await tx.one(`INSERT INTO reservations(id,room_id,bed_id,arrival,departure,adults,children,
        source,status,external_id,lead_guest_id,reference,created_by,base_uzs,discount_uzs,city_uzs,other_uzs,rate_uzs,nightly_usd_cents)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NULL,0,0,0,NULL,NULL)`,
        [booking,...fields.map(field=>next[field]),guest,'TC-'+booking.slice(0,8).toUpperCase(),user.id]);
    }
    await tx.one(`INSERT INTO reservation_guests(id,reservation_id,position,guest_id,child,breakfast)
      VALUES($1,$2,0,$3,false,false) ON CONFLICT(reservation_id,position) DO UPDATE SET guest_id=EXCLUDED.guest_id`,
      [uuid(),booking,guest]);
    const exportStamp=[row.exportStamp,before?.applied_state.exportStamp].filter(Boolean).sort().at(-1)??null;
    const state=JSON.stringify({state:next,guest,guestName:name,guestFingerprint:hashGuest(row),contacts,exportStamp});
    await tx.one(`INSERT INTO bnovo_import_links(reservation_id,bnovo_code,fingerprint,applied_state)
      VALUES($1,$2,$3,$4) ON CONFLICT(reservation_id) DO UPDATE SET fingerprint=EXCLUDED.fingerprint,applied_state=EXCLUDED.applied_state`,
      [booking,row.code,fingerprint,state]);
    await tx.one(`INSERT INTO reservation_external_links(provider,external_id,reservation_id,source_fingerprint)
      VALUES('bnovo-report',$1,$2,$3) ON CONFLICT(provider,reservation_id) DO NOTHING`,[row.code,booking,fingerprint]);
    if(row.ota){
      await tx.one(`INSERT INTO reservation_external_links(provider,external_id,reservation_id,source_fingerprint)
        VALUES($1,$2,$3,$4) ON CONFLICT(provider,reservation_id) DO NOTHING`,
        [next.source==='bnovo'?'bnovo-report-ota':next.source,row.ota,booking,fingerprint]);
    }
    const evidence={...row.evidence,ota:row.ota,unit:row.unit,exportStamp:row.exportStamp};
    await tx.one('INSERT INTO bnovo_import_versions(reservation_id,fingerprint,run_id,evidence) VALUES($1,$2,$3,$4)',
      [booking,fingerprint,run,JSON.stringify(evidence)]);
    await audit(tx,user,before?'bnovo_import_update':'bnovo_import_create','reservation',booking,{run});
  }
  for(const {label,target} of plan.changes) {
    const unit=plan.writes.find(x=>x.target.id===target).target;
    await tx.one(`INSERT INTO bnovo_import_units(label_key,room_id,bed_id) VALUES($1,$2,$3)
      ON CONFLICT(label_key) DO UPDATE SET room_id=EXCLUDED.room_id,bed_id=EXCLUDED.bed_id`,[label,unit.room_id,unit.bed_id]);
  }
}
