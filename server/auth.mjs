import { z } from 'zod';
import { account,audit,ensure,hashPassword,id,lang,opt,password,required,roles,sha,text,token,uzs,uuid,verifyPassword } from './lib.mjs';

const username=z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/);
const employee=z.object({username,name:text(120),role:roles,language:lang,phone:opt(50),active:z.boolean().default(true),canInspect:z.boolean().default(true),expenseLimit:uzs.nullable().optional(),password:password.optional()});
const login=z.object({username,password:z.string().min(1).max(128),remember:z.boolean().optional()});
export const sessionCookieName=demo=>demo?'topchan_session':'topchan_live_session';
export function authRoutes(add,{secure,demo}) {
  const sessionCookie=(raw,ttl)=>sessionCookieName(demo)+'='+raw+'; Path=/; HttpOnly; SameSite=Strict'
    +(ttl!==undefined?'; Max-Age='+ttl:'')+(secure?'; Secure':'');
  add('GET','/api/session','public',null,async ({user})=>({user:user?account(user):null,demo}));
  add('POST','/api/login','public',login,async ({db,body,req,res})=>{
    const raw=token();
    const duration=(body.remember?14:0.5)*86400;
    const remote=req.socket.remoteAddress??'unknown';
    const result=await db.transaction(async tx=>{
      const keys=[sha('name:'+body.username),sha('ip:'+remote)];
      for (const [i,key] of keys.entries()) {
        const guard=await tx.one('SELECT attempts,reset_at FROM login_guards WHERE key=$1',[key]);
        if (guard && new Date(guard.reset_at)>new Date() && Number(guard.attempts)>=(i===0?7:80)) return 'rateLimited';
      }
      const user=await tx.one('SELECT * FROM employees WHERE username=$1',[body.username]);
      const good=await verifyPassword(body.password,user?.password_hash);
      if (!good || !user?.active) {
        for (const key of keys) await tx.one(`INSERT INTO login_guards VALUES($1,1,now()+interval '15 minutes')
          ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_guards.reset_at<=now() THEN 1 ELSE login_guards.attempts+1 END,
          reset_at=CASE WHEN login_guards.reset_at<=now() THEN now()+interval '15 minutes' ELSE login_guards.reset_at END`,[key]);
        return 'invalidLogin';
      }
      await tx.one('DELETE FROM login_guards WHERE key=$1 OR reset_at<now()',[keys[0]]);
      await tx.one('DELETE FROM sessions WHERE expires_at<now()');
      await tx.one('INSERT INTO sessions VALUES($1,$2,$3)',[sha(raw),user.id,new Date(Date.now()+duration*1000)]);
      await audit(tx,user,'login','employee',user.id);
      return account(user);
    });
    ensure(typeof result!=='string',result,result==='rateLimited'?429:401);
    res.setHeader('Set-Cookie',sessionCookie(raw,body.remember?duration:undefined));
    return {user:result,demo};
  });
  add('POST','/api/logout','signed',null,async ({tx,session,res})=>{
    await tx.one('DELETE FROM sessions WHERE hash=$1',[session]);
    res.setHeader('Set-Cookie',sessionCookie('',0));
    return {};
  });
  add('POST','/api/password','signed',z.object({current:z.string().min(1).max(128),password}),async ({tx,user,session,body})=>{
    ensure(await verifyPassword(body.current,user.password_hash),'invalidLogin',401);
    ensure(body.password!==body.current,'differentPassword');
    await tx.one('UPDATE employees SET password_hash=$1,must_change=false WHERE id=$2',[await hashPassword(body.password),user.id]);
    await tx.one('DELETE FROM sessions WHERE employee_id=$1 AND hash<>$2',[user.id,session]);
    await audit(tx,user,'change_password','employee',user.id);
    return {user:account({...user,must_change:false})};
  });
  add('PATCH','/api/profile','signed',z.object({language:lang}),async ({tx,user,body})=>{
    await tx.one('UPDATE employees SET language=$1 WHERE id=$2',[body.language,user.id]);
    return {user:account({...user,language:body.language})};
  });
  add('GET','/api/employees','director',null,async ({db})=>({items:(await db.all('SELECT * FROM employees ORDER BY name')).map(account)}));
  add('GET','/api/staff','desk',null,async ({db})=>({items:await db.all('SELECT id,name,role FROM employees WHERE active ORDER BY name')}));
  add('POST','/api/employees','director',employee,async ({tx,user,body})=>{
    ensure(body.password,'passwordRequired');
    const key=uuid();
    await tx.one(`INSERT INTO employees(id,username,name,role,password_hash,active,language,phone,can_inspect,expense_limit_uzs)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[key,body.username,body.name,body.role,await hashPassword(body.password),body.active,body.language,body.phone,body.canInspect,body.expenseLimit??null]);
    await audit(tx,user,'create','employee',key,{role:body.role});
    return {id:key};
  });
  add('PUT','/api/employees/:id','director',employee,async ({tx,user,body,params})=>{
    const key=id.parse(params.id);
    const old=required(await tx.one('SELECT * FROM employees WHERE id=$1',[key]));
    ensure(old.id!==user.id || (body.active && body.role==='director'),'cannotRemoveOwnAccess');
    if (!body.active || body.role!==old.role) {
      const open=await tx.one('SELECT id FROM shifts WHERE employee_id=$1 AND end_at IS NULL',[key]);
      ensure(!open,'closeShiftFirst',409);
    }
    await tx.one(`UPDATE employees SET username=$2,name=$3,role=$4,password_hash=$5,active=$6,language=$7,phone=$8,
      must_change=$9,can_inspect=$10,expense_limit_uzs=$11 WHERE id=$1`,[key,body.username,body.name,body.role,body.password?await hashPassword(body.password):old.password_hash,
      body.active,body.language,body.phone,Boolean(body.password)||old.must_change,body.canInspect,body.expenseLimit??null]);
    if (!body.active || body.password || body.role!==old.role) await tx.one('DELETE FROM sessions WHERE employee_id=$1',[key]);
    await audit(tx,user,body.password?'reset':'update','employee',key,{previousRole:old.role,role:body.role,active:body.active});
    return {id:key};
  });
  add('GET','/api/audit','director',null,async ({db,query})=>({items:await db.all(`SELECT a.*,e.name AS actor_name FROM audit a
    LEFT JOIN employees e ON e.id=a.actor WHERE a.id < $1 ORDER BY a.id DESC LIMIT 100`,[query.get('before')??'9223372036854775807'])}));
}

