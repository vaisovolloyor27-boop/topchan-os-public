import { test,expect } from '@playwright/test';
import { once } from 'node:events';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { application } from '../server/http.mjs';
import { openDatabase } from '../server/db.mjs';
import { seed } from '../server/seed.mjs';
import { importBackup } from '../server/bnovo-backup.mjs';
import { policyRoutes } from '../server/policy.mjs';
import { sample,workbook } from './bnovo-fixtures.mjs';

test('Director imports an updated workbook and downloads its report on mobile',async ({page})=>{
  test.setTimeout(60_000);
  const temp=await mkdtemp(join(tmpdir(),'topchan-bnovo-ui-'));
  const db=await openDatabase();
  const password='Synthetic-Password-2026!';
  await seed(db,{bootstrap:{password}});
  const server=application(db,{saveBackup:importBackup({directory:join(temp,'backups')}),extensions:[policyRoutes]});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const url='http://127.0.0.1:'+server.address().port;
    const headers={'x-topchan-request':'1'};
    expect((await page.request.post(url+'/api/login',{headers,data:{username:'director',password}})).ok()).toBeTruthy();
    expect((await page.request.post(url+'/api/password',{headers,data:{current:password,password:password+'-new'}})).ok()).toBeTruthy();
    expect((await page.request.patch(url+'/api/profile',{headers,data:{language:'en'}})).ok()).toBeTruthy();
    await page.setViewportSize({width:390,height:844});
    await page.goto(url+'/director/settings');
    const panel=page.locator('#data-import');
    await expect(panel.getByRole('heading',{name:'Data Import',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const input=panel.getByLabel('Import Updated Bnovo Excel');
    await input.setInputFiles({name:'test-bnovo.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:workbook([sample({room:'Test External Room'})])});
    await panel.getByRole('button',{name:'Import preview',exact:true}).click();
    await expect(panel.getByText('Room or bed mapping required')).toBeVisible();
    await panel.getByRole('combobox',{name:'Test External Room',exact:true}).selectOption({label:'Small 1'});
    await panel.getByRole('button',{name:'Refresh preview',exact:true}).click();
    await expect(panel.getByRole('cell',{name:'Small 1',exact:true})).toBeVisible();
    await panel.getByLabel('I reviewed the preview and approve the import').check();
    await panel.getByRole('button',{name:'Apply import',exact:true}).click();
    await expect(panel.getByRole('heading',{name:'Import processed'})).toBeVisible();
    const downloading=page.waitForEvent('download');
    await panel.getByRole('button',{name:'Download JSON report'}).click();
    const download=await downloading;
    const report=JSON.parse(await readFile(await download.path(),'utf8'));
    expect(report.counts.create).toBe(1);
    expect(report.backupId).toBeTruthy();
    expect(JSON.stringify(report)).not.toContain('Synthetic Guest One');
    await expect(panel.getByRole('button',{name:'Open report'})).toBeVisible();
    await panel.getByRole('button',{name:'Open report'}).click();
    await expect(panel.getByRole('heading',{name:'Import processed'})).toBeVisible();
    const cancelled=sample({code:'TEST0-001003',ota:'FAKE-CANCELLED',guest:'Synthetic Cancelled Guest',
      room:'Small-1',cancelled:'25.11.2026'});
    await input.setInputFiles({name:'test-cancelled.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:workbook([cancelled])});
    await panel.getByRole('button',{name:'Import preview',exact:true}).click();
    await expect(panel.getByRole('cell',{name:'Small 1',exact:true})).toBeVisible();
    await panel.getByLabel('I reviewed the preview and approve the import').check();
    await panel.getByRole('button',{name:'Apply import',exact:true}).click();
    await expect(panel.getByRole('heading',{name:'Import processed'})).toBeVisible();
    await page.goto(url+'/director/calendar');
    const calendar=page.getByRole('table',{name:'Room calendar'});
    await page.getByRole('button',{name:'Day',exact:true}).click();
    await expect(calendar.locator('[data-date]')).toHaveCount(1);
    await page.locator('.calendar-filters summary').click();
    await page.locator('.calendar-filters').getByLabel('Start',{exact:true}).fill('2026-12-05');
    await page.locator('.calendar-filters').getByRole('combobox',{name:'Status',exact:true}).selectOption('cancelled');
    await page.locator('.calendar-filters').getByRole('button',{name:'Apply filters',exact:true}).click();
    const archived=calendar.getByRole('button',{name:/Synthetic Cancelled Guest/});
    await expect(archived).toHaveClass(/cancelled/);
    await expect(archived).toHaveAccessibleName(/Payment unverified/);
    await archived.click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.getByText('Payment not verified — payment export required.')).toBeVisible();
    await dialog.getByRole('button',{name:'Guests',exact:true}).click();
    await expect(dialog.getByRole('heading',{name:'Synthetic Cancelled Guest'})).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await db.close();
    await rm(temp,{recursive:true,force:true});
  }
});
