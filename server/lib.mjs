import { randomUUID, scrypt as nodeScrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
export const uuid = randomUUID;
export const sha = value => createHash('sha256').update(value).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
const scrypt = promisify(nodeScrypt);
export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}
export async function verifyPassword(password, stored) {
  const expected = stored ?? 'c9f1c57ff6d815713f74c153719caa39:'+'0'.repeat(128);
  return timingSafeEqual(Buffer.from(await hashPassword(password, expected.split(':')[0])), Buffer.from(expected));
}
export class Problem extends Error {
  constructor(status, code, details) { super(code); this.status=status; this.code=code; this.details=details; }
}
export const ensure = (condition, code, status=400, details) => {
  if (!condition) throw new Problem(status,code,details);
};
export const required = value => { ensure(value,'notFound',404); return value; };
export const text = (n=500) => z.string().trim().min(1).max(n);
export const opt = (n=500) => z.string().trim().max(n).nullable().optional().transform(value => value || null);
export const id = z.uuid();
export const date = z.iso.date();
export const uzs = z.number().int().min(0).max(100_000_000_000_000);
export const rate = z.string().regex(/^(?:0|[1-9]\d{0,10})(?:\.\d{1,6})?$/).refine(x=>Number(x)>0);
export const lang = z.enum(['ru','en','uz']);
export const roles = z.enum(['director','admin','cook','housekeeping']);
export const password = z.string().min(12).max(128);
export const today = (instant=new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tashkent',year:'numeric',month:'2-digit',day:'2-digit'}).format(instant);
export const addDays = (value,days) => new Date(Date.parse(value+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
export const nights = (a,b) => (Date.parse(b)-Date.parse(a))/86400000;
export const account = user => ({
  id:user.id, username:user.username, name:user.name, role:user.role, language:user.language,
  phone:user.phone, mustChange:user.must_change, active:user.active, canInspect:user.can_inspect, expenseLimit:user.expense_limit_uzs
});
export const audit = (tx,user,action,entity,entityId,details={}) =>
  tx.one('INSERT INTO audit(actor,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5)',[user?.id??null,action,entity,entityId,JSON.stringify(details)]);
export function convertMinor(minor, decimal, scale=100) {
  const [whole, fraction=''] = decimal.split('.');
  const scaled = BigInt(whole)*1_000_000n + BigInt(fraction.padEnd(6,'0'));
  const divisor=1_000_000n*BigInt(scale);
  return Number((BigInt(minor)*scaled+divisor/2n)/divisor);
}
export const bookingTotal = r => r.base_uzs===null?null:
  Number(r.base_uzs)-Number(r.discount_uzs)+Number(r.city_uzs)+Number(r.other_uzs);
export function discountFor(policy, {source,category,arrival,days,now}) {
  if (!policy.enabled || !policy.sources.includes(source) || !policy.categories.includes(category)) return 0;
  const [hour, minute] = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Tashkent',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now).split(':').map(Number);
  const local=today(now);
  const minutes=hour*60+minute;
  const businessDate=minutes<policy.end ? addDays(local,-1) : local;
  if (arrival!==businessDate) return 0;
  const amount=minutes>=1380 || minutes<60 ? 10000 : minutes<180 ? 15000 : minutes<policy.end ? 20000 : 0;
  return Math.min(amount*(policy.allNights ? days : 1),policy.maximum);
}

