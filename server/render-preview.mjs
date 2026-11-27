const origin=process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/$/,'');
if(!origin||!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin)){
  throw new Error('Set RENDER_EXTERNAL_URL to the HTTPS address of the Render preview.');
}

const connectionString=process.env.TOPCHAN_PREVIEW_DATABASE_URL;
if(!connectionString) throw new Error('The Render preview PostgreSQL URL is missing.');
const database=URL.parse(connectionString);
if(!database||!['postgres:','postgresql:'].includes(database.protocol)||database.pathname!=='/topchan_os_preview'){
  throw new Error('Connect the dedicated Render preview PostgreSQL database.');
}

Object.assign(process.env,{
  HOST:'0.0.0.0',
  PUBLIC_ORIGIN:origin,
  TOPCHAN_SECURE_COOKIE:'1',
  TOPCHAN_LOCAL_ONLY:'1',
  DATABASE_URL:''
});
process.argv.push('--demo','--render-preview');
await import('./index.mjs');
