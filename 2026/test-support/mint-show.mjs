// Takes pictures of the whole mint on a local chain: choosing, confirming, the ink, the thank you.
// node test-support/mint-show.mjs <folder> [width] [height] [quantity] [gift]
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import * as playwright from 'playwright';
import { startGivingPreview } from './giving-preview.mjs';

const [folder, width = 390, height = 844, quantity = 7, gift] = process.argv.slice(2), closed = process.env.QA_CLOSED === '1', engine = process.env.QA_ENGINE || 'chromium', calm = process.env.QA_REDUCED === '1';
if (!folder) throw new Error('Give a folder for the pictures.');
await mkdir(folder, { recursive: true });
const fixture = await startGivingPreview(), { evm, origin } = fixture, account = evm.wallets[0];
const browser = await playwright[engine].launch({ headless: true, args: engine === 'chromium' ? ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
try {
  const phone = Number(width) < 900, context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone && engine !== 'firefox', ignoreHTTPSErrors: true, reducedMotion: calm ? 'reduce' : 'no-preference' }), faults = [];
  await context.exposeBinding('__wallet', async (_, method, params) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
    if (method === 'eth_chainId') return '0xdef1';
    if (method === 'eth_sendTransaction') await new Promise(resolve => setTimeout(resolve, 1400));
    return evm.provider.send(method, params ?? []);
  });
  await context.addInitScript(() => { window.ethereum = { request: ({ method, params }) => window.__wallet(method, params) }; });
  // The local chain has no price oracle.
  await context.route('**/api/collectibles/config', async route => { const reply = await route.fetch(); await route.fulfill({ response: reply, json: { ...await reply.json(), ethUsd: 3120 } }); });
  const page = await context.newPage(), shot = name => page.screenshot({ path: join(folder, `${name}.png`) });
  page.on('pageerror', error => faults.push(error.message)); page.on('console', line => { if (line.type() === 'error' && !line.text().includes('apply a stylesheet')) faults.push(line.text()); });
  await page.goto(origin); await page.locator('#connect-row [data-action="connect-wallet"]').click(); await page.locator('#chapter-title').waitFor();
  // On a phone the bar opens the chapter list.
  const mintTab = page.locator('.story-tabs [data-target-scene="mint"]');
  if (await page.locator('.tabs-key').isVisible()) { await page.locator('.tabs-key').click(); await page.locator(`#story-sheet[open] [data-pick-chapter="${await mintTab.getAttribute('data-chapter')}"]`).click(); }
  else await mintTab.click();
  await page.locator('#story[data-scene="mint"] #mint-card canvas').waitFor();
  await page.waitForTimeout(1800); await shot('0-offer');
  await page.locator('#mint-cta').click(); await page.locator('#submit-mint:enabled').waitFor(); await page.locator('.fan.is-ready').waitFor(); await page.waitForTimeout(700); await shot('1-panel');
  await page.locator('#mint-quantity').fill(String(quantity)); if (gift) await page.locator('#mint-amount').fill(gift); await page.waitForTimeout(700); await shot('2-quantity');
  await page.locator('#submit-mint').click(); await page.waitForTimeout(900); await shot('3-wallet');
  if (calm) { await page.locator('.mint-body[data-view="minted"]').waitFor(); if (await page.locator('.party').count()) throw new Error('The ink played with reduced motion.'); await page.waitForTimeout(300); await shot('9-minted'); }
  else {
    if (closed) await page.evaluate(() => document.querySelector('[data-action="close-sheet"]').click());
    await page.locator('.party').waitFor({ state: 'attached' });
    // Screenshots of moving GPU scenes are slow, so the film is taken from inside the page.
    const start = Date.now(); let i = 0;
    while (await page.locator('.party').count()) { const at = Date.now() - start; await shot(`4-ink-${String(i++).padStart(2, '0')}-${String(at).padStart(4, '0')}ms`); }
    await page.waitForTimeout(600); await shot('9-minted');
  }
  console.log(JSON.stringify({ faults, heading: await page.locator('.collectible-heading').textContent(), focus: await page.evaluate(() => document.activeElement?.tagName + ' ' + document.activeElement?.textContent?.slice(0, 30)), live: await page.locator('#mint-live').textContent() }));
} finally { await browser.close(); await fixture.close(); }
