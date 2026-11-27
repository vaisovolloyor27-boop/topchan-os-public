import { test,expect } from '@playwright/test';

async function login(page,role){
  await page.goto('/login');
  await page.locator('[data-action=fillDemo][data-value='+role+']').click();
  await page.locator('form[data-form=login] button[type=submit]').click();
  await expect(page.locator('.page h1')).toBeVisible();
  await page.locator('[data-language]').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang','en');
}

test('director dashboard and booking workflow on desktop',async ({page})=>{
  await login(page,'director');
  await expect(page).toHaveURL(/director\/dashboard/);
  await expect(page.getByRole('heading',{name:'Today at Topchan'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Room status'})).toBeVisible();
  await page.getByRole('button',{name:'New reservation',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveClass(/booking-drawer/);
  await dialog.getByLabel('Full name').fill('Playwright Guest');
  await dialog.getByLabel('Room',{exact:true}).selectOption({label:'Small 5'});
  const arrival=await dialog.getByLabel('Arrival',{exact:true}).inputValue();
  await dialog.getByLabel('Nights',{exact:true}).fill('2');
  const departure=new Date(Date.parse(arrival)+2*86400000).toISOString().slice(0,10);
  await expect(dialog.getByLabel('Departure',{exact:true})).toHaveValue(departure);
  await expect(dialog.locator('[data-booking-total]')).toHaveText('464,400 UZS');
  await dialog.getByText('Additional options',{exact:true}).click();
  await dialog.getByLabel('Guest 1',{exact:true}).check();
  await dialog.getByRole('button',{name:'Create reservation',exact:true}).click();
  await expect(dialog.getByRole('heading',{name:'Playwright Guest'})).toBeVisible();
  await dialog.getByRole('button',{name:'Check in',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
  await expect(dialog.getByText('Checked in',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Payments',exact:true}).click();
  await dialog.getByRole('button',{name:'Payment',exact:true}).click();
  await dialog.getByLabel('Amount',{exact:true}).fill('1000');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(dialog.getByText('1,000 UZS',{exact:true}).last()).toBeVisible();
  await dialog.getByRole('button',{name:'Details',exact:true}).click();
  await dialog.getByRole('button',{name:'Check out',exact:true}).click();
  await dialog.getByLabel('Acknowledge the outstanding balance').check();
  await dialog.getByRole('button',{name:'Check out',exact:true}).click();
  await expect(dialog.getByText('Checked out',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('.sidebar [data-nav=housekeeping]').click();
  await expect(page.getByRole('heading',{name:'Small 5'})).toBeVisible();
});

test('room calendar colours stays by balance and opens a booking for a dragged range',async ({page})=>{
  await login(page,'director');
  await page.locator('.sidebar [data-nav=calendar]').click();
  const calendar=page.getByRole('table',{name:'Room calendar'});
  await expect(calendar.locator('[data-date]')).toHaveCount(30);
  expect(await page.locator('.calendar-scroll').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);
  const small=calendar.locator('[data-calendar-group]').filter({has:page.getByRole('button',{name:'Small',exact:true})});
  const small1=small.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Small 1',exact:true})});
  const stay=small1.getByRole('button',{name:/Ilya Morozov/});
  await expect(stay).toHaveCount(1);
  await expect(stay).toHaveClass(/\binhouse\b/);
  await expect(calendar.getByRole('button',{name:/Maya Chen/})).toHaveClass(/\binhouse\b/);
  await expect(calendar.getByRole('button',{name:/Maya Chen/}).locator('.calendar-payment')).toHaveClass(/\bpartiallyPaid\b/);
  await expect(calendar.getByRole('button',{name:/Jamshid Akramov/})).toHaveClass(/\bpending\b/);
  await expect(small1.locator('td.calendar-stay')).toHaveAttribute('colspan','3');
  await stay.click();
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Ilya Morozov'})).toBeVisible();
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();

  const toggle=small.getByRole('button',{name:'Small',exact:true});
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(small1).toHaveCount(0);
  await toggle.click();
  await expect(stay).toBeVisible();

  async function drag(first,last){
    await first.scrollIntoViewIfNeeded();
    await last.scrollIntoViewIfNeeded();
    const a=await first.boundingBox(),b=await last.boundingBox();
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:8});
    await page.mouse.up();
  }
  const aroundStay=small1.locator('button[data-calendar-night]');
  await drag(aroundStay.nth(0),aroundStay.nth(2));
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('[data-calendar-selection]')).toContainText('consecutive free nights');
  await page.keyboard.press('Escape');

  const dorm=calendar.locator('[data-calendar-group]').filter({has:page.getByRole('button',{name:'Mixed Dormitory',exact:true})});
  await expect(dorm.locator('[data-calendar-unit]')).toHaveCount(10);
  const bed=dorm.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Bed 2',exact:true})});
  const slots=bed.getByRole('button',{name:/^Select night · Mixed Dormitory · Bed 2 ·/});
  const arrival=await slots.nth(0).getAttribute('data-calendar-night');
  const last=await slots.nth(2).getAttribute('data-calendar-night');
  const expectedDeparture=new Date(Date.parse(last)+86400000).toISOString().slice(0,10);
  await expect(slots.nth(0)).toHaveText('');
  await drag(slots.nth(0),slots.nth(2));
  const form=page.getByRole('dialog');
  await expect(form).toHaveClass(/booking-drawer/);
  await expect(form.getByLabel('Room',{exact:true})).toHaveValue(await bed.getAttribute('data-room-id'));
  await expect(form.getByLabel('Bed',{exact:true})).toHaveValue(await bed.getAttribute('data-bed-id'));
  await expect(form.getByLabel('Arrival',{exact:true})).toHaveValue(arrival);
  await expect(form.getByLabel('Departure',{exact:true})).toHaveValue(expectedDeparture);
  await form.getByRole('button',{name:'Close',exact:true}).click();
  await expect(form).not.toBeVisible();

  await page.getByRole('button',{name:'7 days',exact:true}).click();
  await expect(calendar.locator('[data-date]')).toHaveCount(7);
  await page.getByText('Filters and start date',{exact:true}).click();
  await page.locator('.calendar-filters').getByLabel('Source',{exact:true}).selectOption('booking');
  await page.getByRole('button',{name:'Apply filters',exact:true}).click();
  await expect(stay).toHaveCount(0);
  await expect(small1.locator('td.calendar-muted-stay')).toHaveAttribute('colspan','3');
});

test('dashboard shows rates and records and corrects a payment from the current shift',async ({page})=>{
  await page.route('**/api/rates',route=>route.fulfill({json:{items:[
    {currency:'USD',rate:'12000.45',rate_date:'2026-11-25'},
    {currency:'EUR',rate:'13900.30',rate_date:'2026-11-25'},
    {currency:'RUB',rate:'151.20',rate_date:'2026-11-25'}
  ],stale:false,usdt:{usd_rate:'0.9989',quoted_at:'2026-11-25T04:00:00Z',source:'CoinGecko',stale:false}}}));
  await login(page,'director');
  await expect(page.locator('.sidebar .brand')).toContainText('Mirobod, 8 mart, 104 uy');
  const rates=page.getByRole('group',{name:'Exchange rates'});
  await expect(rates).toContainText('USD');
  await expect(rates).toContainText('12,000.45');
  const dialog=page.getByRole('dialog');
  await rates.getByRole('button',{name:'Currency calculator',exact:true}).click();
  await dialog.getByLabel('Amount',{exact:true}).fill('100');
  await expect(dialog.locator('output')).toHaveText('1,198,724.95 UZS');
  await dialog.getByRole('button',{name:'Swap currencies'}).click();
  await expect(dialog.locator('output')).toHaveText('0.008342 USDT');
  await dialog.getByLabel('From currency').selectOption('EUR');
  await dialog.getByLabel('To currency').selectOption('UZS');
  await dialog.getByLabel('Amount',{exact:true}).fill('1,5');
  await expect(dialog.locator('output')).toHaveText('20,850.45 UZS');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('button',{name:'Shift details',exact:true}).click();
  await expect(dialog.getByRole('heading',{name:'Shift transactions'})).toBeVisible();
  await expect(dialog.getByText('Ilya Morozov',{exact:true})).toBeVisible();
  await expect(dialog.getByText('Small 1',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Add payment',exact:true}).click();
  const guest=dialog.getByLabel('Guest',{exact:true});
  const guestOption=guest.locator('option').filter({hasText:'Leo Martin'});
  await guest.selectOption(await guestOption.getAttribute('value'));
  const channel=dialog.getByLabel('Payment channel',{exact:true});
  await expect(channel.locator('option')).toHaveText(['Cash','Card terminal','Card transfer']);
  await channel.selectOption('transfer');
  await dialog.getByLabel('Amount',{exact:true}).fill('1000');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  const payment=dialog.getByRole('listitem').filter({hasText:'Leo Martin'});
  await expect(payment.getByText('+1,000 UZS',{exact:true})).toBeVisible();
  await expect(payment).toContainText('Mixed Dormitory · Bed 2');
  await expect(payment).toContainText('Card transfer');
  await payment.getByRole('button',{name:'Correct payment',exact:true}).click();
  await dialog.getByLabel('Payment channel',{exact:true}).selectOption('cash');
  await dialog.getByLabel('Amount · UZS',{exact:true}).fill('1200');
  await dialog.getByLabel('Reason',{exact:true}).fill('Wrong amount and payment channel');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(payment).toHaveCount(3);
  await expect(payment.getByText('+1,200 UZS',{exact:true})).toBeVisible();
  await expect(payment.getByText('−1,000 UZS',{exact:true}).or(payment.getByText('-1,000 UZS',{exact:true}))).toBeVisible();
  await expect(payment.getByText('Reversed',{exact:true})).toBeVisible();
});

test('front desk uses the touch calendar and reconciliation without page overflow',async ({browser})=>{
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  await login(page,'frontdesk');
  await expect(page).toHaveURL(/admin\/dashboard/);
  await expect(page.locator('.mobile-nav')).toBeVisible();
  const viewport=()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth);
  expect(await viewport()).toBe(true);
  await page.locator('.mobile-nav [data-nav=calendar]').click();
  await expect(page.getByRole('table',{name:'Room calendar'})).toBeVisible();
  const grid=page.locator('.calendar-scroll');
  expect(await grid.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
  const label=grid.getByRole('rowheader',{name:'Small 1',exact:true});
  const position=(await label.boundingBox()).x;
  await grid.evaluate(el=>{el.scrollLeft=190;});
  expect((await label.boundingBox()).x).toBeCloseTo(position,0);
  expect(await viewport()).toBe(true);
  await grid.evaluate(el=>{el.scrollLeft=0;});
  const small4=grid.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Small 4',exact:true})});
  const nights=small4.getByRole('button',{name:/^Select night · Small 4 ·/});
  const first=await nights.nth(0).getAttribute('data-calendar-night');
  const final=await nights.nth(2).getAttribute('data-calendar-night');
  await nights.nth(0).tap();
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await nights.nth(2).tap();
  const booking=page.getByRole('dialog');
  await expect(booking.getByLabel('Arrival',{exact:true})).toHaveValue(first);
  expect((await booking.boundingBox()).width).toBeCloseTo(390,0);
  await expect(booking.getByLabel('Departure',{exact:true})).toHaveValue(new Date(Date.parse(final)+86400000).toISOString().slice(0,10));
  await booking.getByRole('button',{name:'Close',exact:true}).click();
  await page.locator('.mobile-nav [data-action=menu]').click();
  await page.locator('.sidebar [data-nav=shifts]').click();
  await page.getByRole('button',{name:'Close shift',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Counted cash').fill('1');
  await expect(dialog.getByLabel('Discrepancy explanation')).toHaveAttribute('required','');
  await dialog.getByLabel('Discrepancy explanation').fill('Counted cash test explanation.');
  await dialog.getByRole('button',{name:'Close shift',exact:true}).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText('Closed',{exact:true})).toBeVisible();
  await page.close();
});

test('cook and housekeeping see role-specific data on narrow phones',async ({browser})=>{
  const kitchen=await browser.newPage({viewport:{width:360,height:800}});
  await login(kitchen,'kitchen');
  await expect(kitchen.getByRole('heading',{name:'Breakfast today'})).toBeVisible();
  await kitchen.getByLabel('Status',{exact:true}).selectOption('preparing');
  await kitchen.getByRole('button',{name:'Save',exact:true}).click();
  await expect(kitchen.getByText('Preparing',{exact:true}).first()).toBeVisible();
  expect(await kitchen.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  const denied=await kitchen.request.get('/api/debts');
  expect(denied.status()).toBe(403);
  await kitchen.close();
  const cleaner=await browser.newPage({viewport:{width:360,height:780}});
  await login(cleaner,'cleaning');
  await expect(cleaner.getByRole('heading',{name:'Housekeeping dashboard'})).toBeVisible();
  const task=cleaner.locator('.task-card').filter({has:cleaner.getByRole('heading',{name:'Green',exact:true})});
  await task.getByRole('button',{name:'Start cleaning'}).click();
  await task.getByRole('button',{name:'Request inspection'}).click();
  const dialog=cleaner.getByRole('dialog');
  for(const checkbox of await dialog.getByRole('checkbox').all()) await checkbox.check();
  await dialog.getByRole('button',{name:'Request inspection'}).click();
  await expect(task.getByText('Awaiting inspection')).toBeVisible();
  expect(await cleaner.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  expect((await cleaner.request.get('/api/reservations')).status()).toBe(403);
  await cleaner.close();
});
