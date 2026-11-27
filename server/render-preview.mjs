import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin=process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/$/,'');
if(!origin||!/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin)){
  throw new Error('Set RENDER_EXTERNAL_URL to the HTTPS address of the Render preview.');
}

// A fresh demo database makes this entry point independent of operating data.
Object.assign(process.env,{
  HOST:'0.0.0.0',
  PUBLIC_ORIGIN:origin,
  TOPCHAN_SECURE_COOKIE:'1',
  TOPCHAN_LOCAL_ONLY:'1',
  TOPCHAN_DATA_DIR:await mkdtemp(join(tmpdir(),'topchan-render-demo-')),
  DATABASE_URL:''
});
process.argv.push('--demo');
await import('./index.mjs');
