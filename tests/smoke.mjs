// Browser smoke test: starts the Vite dev server, opens the game in headless Chrome and clicks through the main flow
// (title, packs, build, shop, mods, library, launch, flight, results, history, daily puzzle, guide), then checks a
// sideways phone and a desktop layout. Fails on any uncaught page error or console error.
//
//   npm run smoke            the dev server (needs Google Chrome; CHROME_PATH=/path/to/chrome for another Chromium)
//   npm run smoke -- --dist  the production build in dist/ (run npm run build first): what players get
//   SMOKE_HEADED=1 npm run smoke   to watch it
//
// Requests to other hosts (game server, cloud save, telemetry) are blocked, so the test never touches production.
import { createServer, preview } from 'vite';
import { chromium } from 'playwright-core';

const errors = [];
const step = name => console.log('  · ' + name);
const fail = msg => { throw new Error(msg); };

async function newPage(browser, viewport, label) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 900, isMobile: false, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.route(url => !/^(localhost|127\.0\.0\.1)$/.test(url.hostname), r => r.abort());
  page.on('pageerror', e => errors.push(`[${label}] page error: ${e.message}`));
  page.on('console', m => {
    // blocked requests to other hosts show up as failed loads; anything else logged as an error counts
    if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(`[${label}] console: ${m.text()}`);
  });
  return page;
}
const visible = (page, sel) => page.locator(sel).first().isVisible();
// a new main run first offers a free mod (one of three): take the first
async function startRun(page) {
  await page.click('#start');
  // 0.20: a new player's first run opens the How to play slides first; close them
  await page.waitForTimeout(400);
  if (await visible(page, '#guide')) { await page.click('#grClose'); await page.locator('#guide').waitFor({ state: 'hidden' }); }
}
// 0.20: a new run opens its packs first, then offers the starting mod (pick 1 of 3) on the packs' backdrop
async function openPacks(page) {
  await page.locator('#packs').waitFor({ state: 'visible', timeout: 5000 });
  // one tap opens the whole bundle; then Continue
  await page.click('#pkStage .pack');
  await page.locator('#pkDone').waitFor({ state: 'visible', timeout: 5000 });
  const got = await page.locator('#pkStage .pk-sum>div').count();
  if (!got) fail('the opened packs show no parts');
  await page.click('#pkDone');
  await page.waitForTimeout(300);
  if (await page.locator('#sheet .take').count()) {
    if ((await page.locator('#sheet .take').count()) !== 3) fail('the starting mod does not offer three mods');
    await page.locator('#sheet .take').first().click();
    await page.locator('#veil').waitFor({ state: 'hidden' });
  }
  await page.locator('#packs').waitFor({ state: 'hidden' });
}
// put the selected palette part on a cell (tap the palette, then the cell)
async function place(page, type, c, r) {
  const b = page.locator(`#pal button[data-t="${type}"]`);
  if (!(await b.count())) return false;
  await b.click();
  await page.click(`#grid .cell[data-c="${c}"][data-r="${r}"]`);
  return true;
}
// press on one element and release on another, in small steps (the grid starts a drag after 8 px)
async function dragTo(page, from, to) {
  const a = await page.locator(from).boundingBox(), b = await page.locator(to).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(450); // the drag's click guard
}
// between contracts the button says START CONTRACT n (opens the contract), then LAUNCH!
async function launch(page) {
  if (/START CONTRACT/.test(await page.textContent('#launch'))) await page.click('#launch');
  const label = (await page.textContent('#launch')).trim();
  if (!/^LAUNCH/.test(label)) fail(`launch button says "${label}"`);
  await page.click('#launch');
  // 0.20: a plane where nothing flies (a bare cockpit) needs a second tap
  if ((await page.textContent('#launch')).trim() === 'TAP AGAIN') await page.click('#launch');
  await page.locator('#flight').waitFor({ state: 'visible' });
}
const coins = async page => +((await page.textContent('#hCoins')) || '0').replace(/\D/g, '');

async function portrait(browser, url) {
  console.log('phone portrait 390x844');
  const page = await newPage(browser, { width: 390, height: 844 }, 'portrait');
  await page.goto(url);
  await page.locator('#start').waitFor({ timeout: 10000 });
  step('title');

  await startRun(page);
  await openPacks(page);
  if (!(await visible(page, '#hangar'))) fail('hangar not shown after the packs');
  step('starting pick and packs');

  const before = await page.locator('#grid .cell.on').count();
  await place(page, 'wing', 2, 1);
  (await place(page, 'prop', 3, 2)) || (await place(page, 'rocket', 1, 2));
  const after = await page.locator('#grid .cell.on').count();
  if (after <= before) fail(`placing parts did nothing (${before} -> ${after} parts)`);
  step(`build (${after} parts)`);
  // 0.21.6: phones show the craft numbers behind the Stats button (a tap anywhere closes them); desktops show the Craft card
  if (await visible(page, '#stBtn')) {
    await page.click('#stBtn');
    await page.locator('.stwrap.open .stpop').waitFor();
    if (!(await page.locator('.stwrap.open .stpop .stats dt').count())) fail('the Stats button shows no numbers');
    await page.mouse.click(5, 5);
    await page.locator('.stwrap.open').waitFor({ state: 'detached' });
    step('stats behind the button');
  }
  // 0.20 building: drag a tray part onto the grid, drag it to another square, drag it off the grid to put it back
  const count = () => page.locator('#grid .cell.on').count();
  if (await page.locator('#pal button[data-t="tank"] small:not(.none)').count()) {
    await dragTo(page, '#pal button[data-t="tank"]', '#grid .cell[data-c="2"][data-r="3"]');
    if (!(await page.locator('#grid .cell[data-c="2"][data-r="3"].on').count())) fail('dragging a tray part onto the grid did nothing');
    await dragTo(page, '#grid .cell[data-c="2"][data-r="3"]', '#grid .cell[data-c="1"][data-r="3"]');
    if (!(await page.locator('#grid .cell[data-c="1"][data-r="3"].on').count())) fail('dragging a placed part did not move it');
    const n = await count();
    await dragTo(page, '#grid .cell[data-c="1"][data-r="3"]', '#tShop');
    if ((await count()) !== n - 1) fail('dragging a part off the grid did not remove it');
    step('drag to place, move and remove');
  }

  await page.click('#tShop');
  await page.locator('#dealer.open').waitFor();
  const c0 = await coins(page);
  const buy = page.locator('#dealerBody .buy[data-kind="part"]:not([disabled])').first();
  if (await buy.count()) {
    await buy.click();
    if ((await coins(page)) >= c0) fail('buying a part did not take coins');
  }
  step('shop');
  await page.click('#dealerX');
  await page.locator('#dealer').waitFor({ state: 'hidden' });
  await page.click('#tMods');
  await page.locator('#dealer.open').waitFor();
  await page.click('#libOpen');
  await page.locator('#library.open').waitFor();
  await page.click('#libX');
  await page.locator('#library').waitFor({ state: 'hidden' });
  await page.click('#dealerX');
  await page.locator('#dealer').waitFor({ state: 'hidden' });
  step('mods and library');

  await launch(page);
  await page.click('#bFF');
  await page.waitForTimeout(1500);
  const cv = await page.evaluate(() => { const c = document.getElementById('cv'); return [c.width, c.height]; });
  if (!cv[0] || !cv[1]) fail('flight canvas has no size');
  if (!(await page.textContent('#fDist')).trim()) fail('flight HUD is empty');
  step('flight');

  await page.locator('#sheet #next').waitFor({ state: 'visible', timeout: 90000 });
  await page.click('#sheet .eqn');
  const total = (await page.textContent('#tyT')).trim();
  await page.click('#sheet #next');
  await page.locator('#hangar').waitFor({ state: 'visible' });
  step(`results (score ${total})`);

  await page.click('#tMods');
  await page.click('#aband2');
  await page.click('#aband2');
  await page.locator('#start').waitFor();
  await page.click('#histBtn');
  await page.locator('#sheet .hentry').first().waitFor();
  await page.click('#hOk');
  step('abandon and history');

  await page.click('#skBtn');
  await page.locator('#sheet .sknode').first().waitFor();
  await page.click('#skDone');
  await page.locator('#title').waitFor({ state: 'visible' });
  step('skill tree');

  await page.click('#dPlay');
  if (await visible(page, '#packs')) await openPacks(page);
  await page.locator('#hangar').waitFor({ state: 'visible' });
  await page.click('#tMods');
  await page.click('#aband2');
  await page.click('#aband2');
  await page.locator('#title').waitFor({ state: 'visible' });
  step('daily puzzle');

  await page.click('#howto');
  await page.locator('#guide').waitFor({ state: 'visible' });
  await page.click('#grClose');
  step('guide');
  await page.context().close();
}

async function landscape(browser, url) {
  console.log('phone landscape 844x390');
  const page = await newPage(browser, { width: 844, height: 390 }, 'landscape');
  await page.goto(url);
  await startRun(page);
  await openPacks(page);
  if (!(await page.locator('#dealer.docked').count())) fail('shop is not docked beside the hangar');
  await page.click('#cstrip .route');
  await page.locator('#stormsOk').waitFor();
  const box = await page.locator('#sheet').boundingBox();
  if (box.y < 0 || box.y + box.height > 391) fail(`storms sheet runs off the screen (${Math.round(box.y)}..${Math.round(box.y + box.height)} of 390)`);
  await page.click('#stormsOk');
  step('docked shop and storms ahead');
  await launch(page);
  await page.waitForTimeout(800);
  step('flight');
  await page.context().close();
}

// the tallest score sheet (a cleared contract, many stunts, skill points) on a small sideways phone: its button must be on
// screen and the sheet must fit or scroll (dev server only: it opens the sheet through window.__rf)
async function bigTally(browser, url) {
  console.log('small sideways phone 667x375');
  const page = await newPage(browser, { width: 667, height: 375 }, 'small landscape');
  await page.goto(url);
  await startRun(page);
  await openPacks(page);
  if (!(await page.evaluate(() => !!window.__rf))) { step('skipped (production build has no __rf)'); await page.context().close(); return; }
  await page.evaluate(() => {
    const lines = [{ t: 'b', label: 'Distance 1234 m', v: 1234, dist: 1 }, { t: 'b', label: 'Altitude 500 m', v: 500 }, { t: 'b', label: 'Distance 1250 m', v: 300 }];
    for (const [l, v] of [['Clean touchdown', .5], ['Loop', 1.1], ['Low pass', .6], ['Thermal', .4], ['Coins', .6], ['Redline', 1], ['Greaser', 1.3], ['Showboat', 1], ['Speed Trap', .5], ['Engine Room', .9], ['Mechanic', .4]]) lines.push({ t: l === 'Greaser' ? 'x' : 'm', label: l, v });
    window.__rf.results({ sc: { lines, base: 2034, mult: 8.4, xm: 1.3, total: 22211 }, stage: 0, quota: 500, prevScore: 0, contractScore: 22211, cleared: true, won: false, reward: 6, pay: 9, over: 0, unused: 2, points: 3, flightNo: 1 },
      { landed: true }, { dist: 1234, maxY: 520, maxV: 140, landed: true, loops: 3, coins: 12 });
  });
  await page.click('#sheet .eqn');
  await page.waitForTimeout(300);
  const next = await page.locator('#next').boundingBox();
  if (next.y < 0 || next.y + next.height > 375) fail(`score sheet button off screen (${Math.round(next.y)}..${Math.round(next.y + next.height)} of 375)`);
  const fits = await page.evaluate(() => { const s = document.getElementById('sheet'), r = s.getBoundingClientRect(); return (r.top >= 0 && r.bottom <= innerHeight) || getComputedStyle(s).overflowY === 'auto'; });
  if (!fits) fail('score sheet runs off the screen and cannot scroll');
  step('big score sheet');
  await page.context().close();
}

async function desktop(browser, url) {
  console.log('desktop 1280x800');
  const page = await newPage(browser, { width: 1280, height: 800 }, 'desktop');
  await page.goto(url);
  await startRun(page);
  await openPacks(page);
  if (!(await page.locator('#dealer.docked').count())) fail('shop is not docked beside the hangar');
  await page.click('#dtMods');
  await page.click('#dtShop');
  step('hangar');
  await page.context().close();
}

const dist = process.argv.includes('--dist');
const server = dist
  ? await preview({ preview: { port: 5198, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' })
  : await createServer({ server: { port: 5199, strictPort: false, host: '127.0.0.1' }, logLevel: 'error' });
if (!dist) await server.listen();
const url = server.resolvedUrls.local[0];
console.log(dist ? 'production build (dist/)' : 'dev server');
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: !process.env.SMOKE_HEADED }
    : { channel: 'chrome', headless: !process.env.SMOKE_HEADED });
  // warm-up (dev server): the first load after a change can make Vite bundle dependencies and reload the page, which
  // would land in the middle of a step; let it happen here
  if (!dist) { const w = await newPage(browser, { width: 390, height: 844 }, 'warm-up'); await w.goto(url); await w.locator('#start').waitFor({ timeout: 20000 }); await w.waitForTimeout(1500); await w.context().close(); }
  await portrait(browser, url);
  await landscape(browser, url);
  await bigTally(browser, url);
  await desktop(browser, url);
} catch (e) {
  errors.push(e.message.split('\n')[0]);
} finally {
  if (browser) await browser.close();
  await (dist ? new Promise(r => server.httpServer.close(r)) : server.close());
}
if (errors.length) {
  console.error('\nSMOKE FAILED\n' + errors.map(e => '  ' + e).join('\n'));
  process.exit(1);
}
console.log('\nsmoke ok');
