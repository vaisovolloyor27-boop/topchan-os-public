import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const magic=Buffer.from('TCBI1');
const headerSize=magic.length+1+12;
const tagSize=16;

export async function backupKey(directory, supplied, generate=false) {
  if(supplied){
    if(!/^[a-f0-9]{64}$/i.test(supplied)) throw new Error('Invalid backup key');
    return Buffer.from(supplied,'hex');
  }
  const keyFile=join(dirname(resolve(directory)),'.topchan-bnovo-backup.key');
  if(generate){
    try{await writeFile(keyFile,randomBytes(32),{flag:'wx',mode:0o600,flush:true});}
    catch(error){if(error.code!=='EEXIST') throw error;}
  }
  const key=await readFile(keyFile);
  if(key.length!==32) throw new Error('Invalid backup key file');
  return key;
}

function pgDump(url, snapshot, executable) {
  const connection=new URL(url);
  // Keep the password out of process arguments and all diagnostics.
  const password=connection.searchParams.get('password')??decodeURIComponent(connection.password);
  connection.password='';
  connection.searchParams.delete('password');
  const proc=spawn(executable,['--format=custom','--no-password','--snapshot='+snapshot,'--dbname='+connection.href],{
    env:{...process.env,PGPASSWORD:password||process.env.PGPASSWORD},stdio:['ignore','pipe','ignore'],
    windowsHide:true,signal:AbortSignal.timeout(120_000)
  });
  const done=new Promise((resolve,reject)=>{
    proc.once('error',reject);
    proc.once('close',code=>code===0?resolve():reject(new Error('pg_dump failed')));
  });
  // A failed spawn may settle before stdout is consumed.
  done.catch(()=>{});
  return {stream:proc.stdout,done,stop:()=>proc.kill()};
}

export function importBackup({directory, secret, executable='pg_dump'}) {
  return async function save(tx, run) {
    const source=await tx.backupSource();
    await mkdir(directory,{recursive:true,mode:0o700});
    const key=await backupKey(directory,secret,true);
    const nonce=randomBytes(12);
    const header=Buffer.concat([magic,Buffer.from(source.file?'E':'P'),nonce]);
    const cipher=createCipheriv('aes-256-gcm',key,nonce);
    cipher.setAAD(header);
    const path=join(directory,run+'.tcbackup');
    const temp=path+'.partial';
    const dump=source.file?null:pgDump(source.url,source.snapshot,executable);
    const stream=dump?.stream??Readable.fromWeb(source.file.stream());
    try {
      await pipeline(Readable.from((async function*(){
        yield header;
        for await(const chunk of stream) yield cipher.update(chunk);
        if(dump) await dump.done;
        yield cipher.final();
        yield cipher.getAuthTag();
      })()),createWriteStream(temp,{mode:0o600,flags:'wx',flush:true}));
      await rename(temp,path);
    } catch(error) {
      dump?.stop();
      await rm(temp,{force:true}).catch(()=>{});
      throw error;
    }
    return run;
  };
}

export async function readImportBackup(path, key, destination) {
  const file=await open(path,'r');
  let header,tag,size;
  try {
    ({size}=await file.stat());
    if(size<=headerSize+tagSize) throw new Error('Invalid backup');
    header=Buffer.alloc(headerSize);
    tag=Buffer.alloc(tagSize);
    await file.read(header,0,header.length,0);
    await file.read(tag,0,tag.length,size-tagSize);
  } finally {await file.close();}
  const type=String.fromCharCode(header[magic.length]);
  if(!header.subarray(0,magic.length).equals(magic)||!['E','P'].includes(type)) throw new Error('Invalid backup');
  const decipher=createDecipheriv('aes-256-gcm',key,header.subarray(magic.length+1));
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const fileOut=await open(destination,'wx',0o600);
  try {
    await pipeline(createReadStream(path,{start:headerSize,end:size-tagSize-1}),decipher,
      fileOut.createWriteStream({flush:true}));
  } catch(error) {
    await fileOut.close().catch(()=>{});
    await rm(destination,{force:true}).catch(()=>{});
    throw error;
  }
  return type==='E'?'pglite':'postgresql';
}
