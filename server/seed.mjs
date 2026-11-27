import { addDays, hashPassword, today, uuid } from './lib.mjs';

const groups = [
  ['Small',6,[18,22]], ['Yellow',5,[20,25]], ['Orange',1,[20,25]],
  ['Pink',1,[20,25,33]], ['Violet',1,[22,28]], ['Red',1,[22,28]],
  ['Green',1,[22,28]], ['Blue Family',1,[32,35,42,51]]
];
const demoPassword = 'Topchan-demo-2026!';
export async function seed(db, { demo=false, bootstrap, now=new Date() }={}) {
  const count = await db.one('SELECT count(*) AS n FROM employees');
  const adminHash = demo ? await hashPassword(demoPassword) : bootstrap?.password ? await hashPassword(bootstrap.password) : null;
  return db.transaction(async tx => {
    const existing = await tx.one("SELECT value FROM settings WHERE key='initialized'");
    if (existing) {
      if (existing.value !== (demo ? 'demo':'live')) throw new Error('Use a different database for demo and live data.');
      return;
    }
    if (!adminHash && !Number(count.n)) throw new Error('Set a bootstrap director password of at least 12 characters.');
    const employees={};
    const accounts=demo ? [
      ['director','Dilara Karimova','director'],['frontdesk','Aziz Rasulov','admin'],
      ['kitchen','Malika Saidova','cook'],['cleaning','Nargiza Aliyeva','housekeeping']
    ] : [[bootstrap?.username ?? 'director',bootstrap?.name ?? 'Director','director']];
    for (const [username,name,role] of accounts) {
      const employee=uuid();
      employees[role]=employee;
      await tx.one('INSERT INTO employees(id,username,name,role,password_hash,must_change) VALUES($1,$2,$3,$4,$5,$6)',
        [employee,username,name,role,adminHash,!demo]);
    }
    const rooms={};
    async function room(name,category,capacity,dorm,prices) {
      const id=uuid();
      await tx.one('INSERT INTO rooms(id,name,category,capacity,dorm) VALUES($1,$2,$3,$4,$5)',[id,name,category,capacity,dorm]);
      rooms[name]={id,beds:[]};
      for (const [i,price] of prices.entries()) await tx.one('INSERT INTO prices VALUES($1,$2,$3)',[id,i+1,price*100]);
      for (let i=1; dorm && i<=capacity; i++) {
        const bed=uuid();
        rooms[name].beds.push(bed);
        await tx.one('INSERT INTO beds(id,room_id,label) VALUES($1,$2,$3)',[bed,id,String(i)]);
      }
    }
    for (const [category,quantity,prices] of groups)
      for (let n=1;n<=quantity;n++) await room(quantity>1 ? category+' '+n : category,category,prices.length,false,prices);
    await room('Mixed Dormitory','Mixed Dormitory',10,true,[9]);
    await room('Six-bed Dormitory','Six-bed Dormitory',6,true,[9]);
    await room('Female Dormitory','Female Dormitory',4,true,[9]);
    if (demo) await fixture(tx,employees,rooms,now);
    await tx.one("INSERT INTO settings(key,value) VALUES('initialized',$1)",[JSON.stringify(demo?'demo':'live')]);
    await tx.one("UPDATE settings SET value=$1 WHERE key='mode'",[JSON.stringify(demo?'demo':'live')]);
  });
}
async function fixture(tx,staff,rooms,now) {
  const date=today(now);
  const sample=[
    ['Maya Chen','Yellow 2',-2,0,2,'checked_in','booking',25,2],
    ['Ilya Morozov','Small 1',-1,2,1,'checked_in','walk_in',18,1],
    ['Samira Yusuf','Pink',-1,1,3,'checked_in','phone',33,2],
    ['Daniel Brooks','Mixed Dormitory',-1,2,1,'checked_in','booking',9,0,0],
    ['Amina Saleh','Female Dormitory',-1,0,1,'checked_in','booking',9,1,0],
    ['Alex Rivera','Blue Family',0,3,3,'confirmed','etg',42,2],
    ['Nina Petrova','Green',0,2,2,'confirmed','booking',28,2],
    ['Leo Martin','Mixed Dormitory',0,2,1,'confirmed','phone',9,0,1],
    ['Sofia Klein','Orange',0,3,2,'confirmed','website',25,1],
    ['Jamshid Akramov','Yellow 1',1,3,1,'pending','phone',20,0],
    ['Olivia Bennett','Small 3',-2,0,1,'checked_out','walk_in',18,0]
  ];
  await tx.one("UPDATE rooms SET maintenance=true WHERE name='Violet'");
  const shift=uuid();
  await tx.one("INSERT INTO shifts(id,employee_id,kind,opening,opening_notes) VALUES($1,$2,'day',700000,$3)",
    [shift,staff.admin,'Check room readiness for arrivals.']);
  for (const [i,[name,room,from,to,adults,status,source,cents,eligible,bed]] of sample.entries()) {
    const guest=uuid(), reservation=uuid();
    const reference='TC-'+String(4101+i);
    const price=cents*100;
    const base=cents*(to-from)*12900;
    await tx.one('INSERT INTO guests(id,name) VALUES($1,$2)',[guest,name]);
    await tx.one(`INSERT INTO reservations(id,reference,room_id,bed_id,lead_guest_id,arrival,departure,adults,children,
      source,status,base_uzs,discount_uzs,city_uzs,other_uzs,rate_uzs,nightly_usd_cents,
      special,early,checked_in_at,checked_out_at,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,0,$12,0,12900,$13,$14,$15,$16,$17,$18)`,
      [reservation,reference,rooms[room].id,rooms[room].beds[bed]??null,guest,addDays(date,from),addDays(date,to),adults,
        source,status,base,source==='etg'?116100:0,price,i===2?'One vegetarian portion':null,i===4,
        status==='checked_in'||status==='checked_out'?new Date(now.getTime()-86400000):null,status==='checked_out'?now:null,staff.admin]);
    for(let n=0;n<adults;n++) await tx.one('INSERT INTO reservation_guests VALUES($1,$2,$3,$4,false,$5,$6)',
      [uuid(),reservation,n,n===0?guest:null,n<eligible,i===2&&n===0?'Vegetarian':null]);
    if ([0,1,3,4,10].includes(i)) {
      const amount=i===0?400000:base;
      await tx.one(`INSERT INTO ledger(id,shift_id,reservation_id,employee_id,kind,channel,amount_uzs,original_minor,
        currency,rate_uzs,bucket,idempotency_key,request_hash) VALUES($1,$2,$3,$4,'payment',$5,$6,$6,'UZS',1,'accommodation',$7,'demo')`,
        [uuid(),shift,reservation,staff.admin,i===1?'terminal':'cash',amount,uuid()]);
    }
  }
  for (const [name,priority,notes] of [['Small 3','urgent','Guest checked out. Refresh linen and towels.'],['Green','high','Prepare twin room for arrival.'],['Yellow 4','normal','Routine room refresh.']]) {
    await tx.one("UPDATE rooms SET cleaning='dirty' WHERE id=$1",[rooms[name].id]);
    await tx.one("INSERT INTO cleaning_tasks(id,room_id,state,priority,notes,created_by,assignee) VALUES($1,$2,'dirty',$3,$4,$5,$6)",
      [uuid(),rooms[name].id,priority,notes,staff.admin,staff.housekeeping]);
  }
}
