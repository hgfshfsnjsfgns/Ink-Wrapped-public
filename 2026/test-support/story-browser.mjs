import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createWrappedServer } from '../server/http.mjs';
import { demoReport } from '../src/season.js';

const engine = process.env.QA_ENGINE || 'chromium';
const browserType = { chromium, webkit }[engine];
assert.ok(browserType, 'QA_ENGINE must be chromium or webkit');
// Screenshots are optional. Playwright injects a stylesheet to take them under WebKit, so only those runs skip the page's style policy.
const output = process.env.QA_OUTPUT;
const demoScenes = ['opening', 'marbles', 'city', 'day', 'chain', 'clock', 'mix', 'vinyl', 'passport', 'coins', 'nado', 'book', 'tydro', 'tide', 'gallery', 'receipt', 'race', 'podium', 'summit', 'persona', 'mint', 'share'];
if (output) await mkdir(output, { recursive: true });

const server = createWrappedServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

async function assertStep(page, index) {
  await page.locator(`.story-tabs [data-chapter="${index}"][aria-current="step"]`).waitFor();
}

// Where the segments are too thin for a finger, the bar opens the chapter list instead: pick the chapter there.
async function jump(page, index) {
  const key = page.locator('.tabs-key');
  if (await key.isVisible()) {
    await key.click();
    await page.locator(`#story-sheet[open] [data-pick-chapter="${index}"]`).click();
    await page.locator('#story-sheet').waitFor({ state: 'hidden' });
  } else await page.locator(`.story-tabs [data-chapter="${index}"]`).click();
  await assertStep(page, index);
}

async function edgePoint(page, side) {
  return page.locator('#story .scene').evaluate((surface, side) => {
    const box = surface.getBoundingClientRect();
    const x = box.x + box.width * (side === 'left' ? .08 : .92);
    for (const fraction of [.45, .32, .20, .64, .78]) {
      const y = box.y + box.height * fraction;
      const target = document.elementFromPoint(x, y);
      if (surface.contains(target) && !target.closest('a,button,input,label,select,summary,[role="button"],[data-no-story-nav]')) return { x, y };
    }
    throw new Error('No tappable point at the story edge');
  }, side);
}

async function screenshot(page, name, width, height) {
  if (!output) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].filter(el => el.getClientRects().length).map(el => el.decode()));
  });
  await page.screenshot({path:join(output, `${name}-${width}x${height}.png`), animations:'disabled'});
}

async function swipe(session, start, dx, dy) {
  const send = (type, fraction) => session.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: fraction === null ? [] : [{ x:start.x + dx * fraction, y:start.y + dy * fraction, id:0 }],
  });
  await send('touchStart', 0);
  for (const fraction of [.25, .6, 1]) await send('touchMove', fraction);
  await send('touchEnd', null);
}

async function exercise(browser, width, height, touch) {
  const context = await browser.newContext({
    bypassCSP: Boolean(output),
    viewport: {width, height}, isMobile: touch, hasTouch: touch, reducedMotion:'reduce',
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(`console: ${message.text()}`); });
    page.on('response', response => {
      if (response.url().startsWith(origin + '/') && response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(`${origin}/2026/`);
    await screenshot(page, 'cover', width, height);
    const wallet = page.getByLabel('Wallet address');
    await wallet.fill('invalid');
    await page.locator('#wallet-form button[type="submit"]').click();
    await page.locator('#wallet-error').waitFor();
    assert.equal(await wallet.getAttribute('aria-invalid'), 'true');
    await wallet.clear();
    // Without a wallet in the browser, connecting explains what to do instead of failing.
    await page.locator('#connect-row [data-action="connect-wallet"]').click();
    await page.locator('#wallet-picker[open]').waitFor();
    if (touch) await page.locator('#wallet-picker a.wallet-choice[href^="https://link.metamask.io/dapp/"]').waitFor();
    else await page.locator('#wallet-picker', { hasText: 'No wallet found in this browser.' }).waitFor();
    assert.ok(await page.evaluate(() => { const box = document.getElementById('wallet-picker').getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight + 1 && box.left >= 0 && box.right <= innerWidth + 1; }), `Wallet list fits at ${width}×${height}`);
    await screenshot(page, 'picker', width, height);
    await page.keyboard.press('Escape');
    await page.locator('#wallet-picker').waitFor({ state: 'hidden' });
    await page.clock.install();
    assert.equal(await page.locator('[data-action="demo"]').count(), 0);
    // The sample year only opens from a local link, for these checks.
    await page.goto(`${origin}/2026/?demo=1`);
    await assertStep(page, 0);
    await screenshot(page, 'overview', width, height);
    if (!touch) {
      const sound = page.locator('[data-action="sound"]');
      await sound.click();
      await page.locator('[data-action="sound"][aria-pressed="true"]').waitFor();
      const media = await page.request.head(`${origin}/2026/assets/music.mp3`);
      assert.equal(media.status(), 200);
      assert.equal(media.headers()['content-type'], 'audio/mpeg');
      await sound.click();
      assert.equal(await sound.getAttribute('aria-pressed'), 'false');
    }

    if (touch) {
      for (const [side, index] of [['right', 1], ['left', 0]]) {
        await page.clock.fastForward(550);
        const {x, y} = await edgePoint(page, side);
        await page.touchscreen.tap(x, y);
        await assertStep(page, index);
      }
      if (engine === 'chromium') {
        const session = await context.newCDPSession(page);
        await jump(page, 2);
        await page.clock.fastForward(550);
        const start = await edgePoint(page, 'right');
        await swipe(session, start, -115, 3);
        await assertStep(page, 3);
        await page.clock.fastForward(550);
        const upright = await edgePoint(page, 'left');
        await swipe(session, upright, 2, 65);
        await assertStep(page, 3);
        await session.detach();
      }
    } else {
      await page.locator('#chapter-title').focus();
      await page.keyboard.press('ArrowRight');
      await assertStep(page, 1);
      await page.keyboard.press('ArrowLeft');
      await assertStep(page, 0);
    }
    const segments = page.locator('.story-tabs [data-chapter]');
    const ids = await segments.evaluateAll(buttons => buttons.map(button => button.dataset.targetScene));
    assert.deepEqual(ids, demoScenes);
    const finalStep = ids.length - 1;
    // A reload, or a tab the browser discarded and brings back, reopens the chapter the reader was on.
    await jump(page, 5);
    await page.reload();
    await assertStep(page, 5);
    for (const [index, scene] of ids.entries()) {
      await jump(page, index);
      await page.locator(`#story[data-scene="${scene}"]`).waitFor();
      if (scene === 'share') await page.locator('#card-preview canvas').waitFor();
      const bounds = await page.evaluate(() => {
        const root = document.documentElement;
        const title = document.getElementById('chapter-title').getBoundingClientRect();
        const art = document.querySelector('.scene').getBoundingClientRect();
        const sceneBox = document.querySelector('#story .scene').getBoundingClientRect();
        return {
          rootFits: root.scrollHeight <= innerHeight + 1 && root.scrollWidth <= innerWidth + 1,
          titleFits: title.width > 0 && title.height > 0 && title.top >= 0 && title.bottom <= innerHeight + 1,
          visibleArt: Math.min(art.bottom, sceneBox.bottom) - Math.max(art.top, sceneBox.top),
        };
      });
      const description = `${width}×${height}, ${scene}`;
      assert.ok(bounds.rootFits, `Document moves at ${description}`);
      assert.ok(bounds.titleFits, `Title clips at ${description}`);
      assert.ok(bounds.visibleArt >= 60, `Only ${bounds.visibleArt}px of art visible at ${description}`);
      await screenshot(page, scene, width, height);
    }
    await page.locator('[data-action="mint-options"]').click();
    await page.locator('#story-sheet[open] .mint-summary').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#story-sheet').waitFor({state:'hidden'});
    await assertStep(page, finalStep);
    await page.goForward();
    await page.locator('#story-sheet[open] .mint-summary').waitFor();
    await page.goBack();
    await page.locator('#story-sheet').waitFor({state:'hidden'});
    await assertStep(page, finalStep);
    await page.locator('[data-action="exit"]').click();
    await page.locator('#wallet-form').waitFor();
    await page.goto(`${origin}/2026/?demo=1`);
    await assertStep(page, 0);
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} ${width}×${height}`);
  } finally {
    await context.close();
  }
}

async function outcomeStates(browser) {
  const page = await browser.newPage({ viewport: {width: 390, height: 844}, reducedMotion:'reduce', bypassCSP: Boolean(output) });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(`console: ${message.text()}`); });
  const address = '0x0000000000000000000000000000000000c00026';
  const base = demoReport();
  const report = { ...base, address, demo:false, source:'index', asOfBlock:123456, gasWei:String(base.gasWei) };
  const path = `**/api/wrapped/2026/${address}`;
  try {
    let deliver;
    const nextRoute = () => new Promise(resolve => { deliver = resolve; });
    await page.route(path, route => deliver(route));
    async function request() {
      const waiting = nextRoute();
      await page.goto(`${origin}/2026/?address=${address}&year=2026`);
      await page.locator('#loading-title').waitFor();
      return waiting;
    }
    const first = await request();
    await screenshot(page, 'loading', 390, 844);
    await first.fulfill({ status:503, json:{error:'Fixture history temporarily unavailable'} });
    await page.locator('#outcome[data-kind="error"]').waitFor();
    assert.ok(await page.locator('#retry').isVisible());
    await screenshot(page, 'error', 390, 844);
    const retried = nextRoute();
    await page.locator('#retry').click();
    const retry = await retried;
    await page.locator('#loading-title').waitFor();
    const empty = { ...report, ...Object.fromEntries(['txCount','streak','activeDays','contracts','tokens','collections',
      'tokenTransfers','nftTransfers','incomingTransfers','outgoingTransfers','selfTransfers','receivedCollections','receivedNftTransfers'].map(key=>[key,0])),
      months:Array(12).fill(0),incomingMonths:Array(12).fill(0),daily:Array((Date.UTC(2027,0)-Date.UTC(2026,0))/86400000).fill(0),peakMonths:[],peakMonth:null,first:null,last:null,firstNftReceived:null,
      hours:Array(24).fill(0),weekdays:Array(7).fill(0),streakStart:null,streakEnd:null,peakDay:null,topAssets:[],topContracts:[],gasWei:'0' };
    await retry.fulfill({json:empty});
    await page.locator('#outcome[data-kind="empty"]').waitFor();
    assert.ok(await page.locator('#outcome [data-action="reset"]').isVisible());
    await screenshot(page, 'empty', 390, 844);
    const last = await request();
    const partial = { ...report, txComplete:false, transfersComplete:false, feeComplete:false };
    for (const key of ['hours','weekdays','daily','streakStart','streakEnd','peakDay','topContracts','topAssets']) delete partial[key];
    await last.fulfill({json:partial});
    await page.locator('#story[data-scene="opening"]').waitFor();
    // Hiding the address clears the screen and the address bar, and stays on for the next chapters.
    assert.match(await page.locator('#story').innerText(), /0x0000/);
    await page.locator('.eye').click();
    assert.doesNotMatch(await page.locator('#story').innerText(), /0x/);
    assert.doesNotMatch(page.url(), /0x/);
    await page.locator('[data-action="share-chapter"]').click();
    await page.locator('#post-card canvas').waitFor();
    assert.equal(await page.locator('#story-sheet .switch').getAttribute('aria-checked'), 'true');
    await page.locator('#story-sheet .switch').click();
    assert.match(await page.locator('.reader-id').innerText(), /0x0000/);
    await page.keyboard.press('Escape');
    await page.locator('#story-sheet').waitFor({state:'hidden'});
    await page.locator('.reader-id').click();
    await page.locator('.notice').waitFor();
    assert.match(await page.locator('.notice').innerText(),/incomplete/i);
    await screenshot(page, 'partial', 390, 844);
    await page.keyboard.press('Escape');
    await page.locator('#story-sheet').waitFor({state:'hidden'});
    const sceneIds = await page.locator('.pill').evaluateAll(all => all.map(el => el.dataset.targetScene));
    for (const id of sceneIds) {
      await page.locator(`[data-target-scene="${id}"]`).click();
      await page.locator(`#story[data-scene="${id}"]`).waitFor();
      const stage = await page.locator('#story .scene').innerText();
      assert.doesNotMatch(stage, /\b(?:NaN|undefined|Invalid Date)\b/, `legacy partial report on ${id}`);
    }
    // The address is hidden from the card screen, not from the cover.
    assert.equal(await page.locator('#landing .switch').count(), 0);
    await page.locator('[data-target-scene="share"]').click();
    const privacy = page.locator('#story .card-privacy');
    assert.equal(await privacy.getAttribute('aria-checked'), 'false');
    await privacy.click();
    assert.equal(await privacy.getAttribute('aria-checked'), 'true');
    assert.doesNotMatch(await page.locator('.reader-id').innerText(), /0x/);
    await screenshot(page, 'card-privacy', 390, 844);
    await privacy.click();
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} loading, retry, empty, partial and legacy reports`);
  } finally { await page.close(); }
}

// With motion on, the story plays by itself, holds under a finger and stops on pause.
async function playback(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(`console: ${message.text()}`); });
  try {
    await page.goto(`${origin}/2026/?demo=1`);
    await page.locator('#story[data-scene="opening"]').waitFor();
    await page.locator('#story[data-scene="marbles"]').waitFor({ timeout: 25_000 });
    await page.waitForTimeout(700);
    await page.mouse.move(300, 420); await page.mouse.down(); await page.waitForTimeout(500);
    const bar = () => page.locator('.pill[aria-current] i').evaluate(el => el.style.transform);
    const held = await bar(); await page.waitForTimeout(600);
    assert.equal(await bar(), held, 'Holding pauses the chapter');
    await page.mouse.up(); await page.waitForTimeout(500);
    assert.notEqual(await bar(), held);
    assert.equal(await page.locator('#story').getAttribute('data-scene'), 'marbles', 'Releasing a hold stays on the chapter');
    await page.locator('[data-action="pause"]').click(); await page.waitForTimeout(100);
    const stopped = await bar(); await page.waitForTimeout(500);
    assert.equal(await bar(), stopped);
    await page.mouse.click(300, 420);
    await page.locator('#story[data-scene="city"]').waitFor();
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} playback, hold and pause`);
  } finally { await page.close(); }
}

let browser;
try {
  browser = await browserType.launch();
  for (const size of [[320,568,true],[390,844,true],[568,320,true],[844,390,true],[768,1024,true],[1440,900,false]]) {
    await exercise(browser, ...size);
  }
  await outcomeStates(browser);
  await playback(browser);
} finally {
  try { await browser?.close(); }
  finally {
    const stopped = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await stopped;
  }
}
