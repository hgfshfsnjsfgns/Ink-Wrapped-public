// Run with Node and Playwright installed. All signing happens on a new loopback Anvil VM.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as playwright from 'playwright';
import { startGivingPreview } from './giving-preview.mjs';

const destination = process.env.QA_OUTPUT;
const engine = process.env.QA_ENGINE || 'chromium';
if (!['chromium','firefox','webkit'].includes(engine)) throw new Error('Unsupported browser');
if (destination) await mkdir(destination, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fixture = await startGivingPreview();
const { evm, origin } = fixture;
const declarations = { environment: 'Local Anvil simulation. No real donation.', engine, chainId: 57073, checks: [], cases: [] };
let browser;

async function installWallet(context, account) {
  const state = { rejected: false, sends: 0, chain: '0x1', known: false };
  const allowed = new Set(Object.entries(evm.manifest.selectors).filter(([name]) => name.startsWith('mint(')).map(([,selector])=>selector));
  const rpc = new URL(evm.mintOptions.rpcUrl);
  assert.equal(rpc.protocol,'http:'); assert.equal(rpc.hostname,'127.0.0.1'); assert.ok(rpc.port);
  await context.exposeBinding('__inkLocalWallet', async ({frame}, method, params = []) => {
    assert.equal(new URL(frame.url()).origin, origin);
    switch (method) {
      case 'eth_requestAccounts':
        if (state.rejected) { state.rejected = false; return { denied: true }; }
        return [account];
      case 'eth_accounts': return [account];
      case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
      case 'eth_chainId': return state.chain;
      case 'wallet_switchEthereumChain': assert.equal(params[0].chainId, '0xdef1'); return state.known ? (state.chain = '0xdef1', null) : { unknown: true };
      case 'wallet_addEthereumChain': assert.equal(params[0].chainName, 'Ink'); state.known = true; state.chain = '0xdef1'; return null;
      case 'eth_getTransactionReceipt':
        assert.match(params[0], /^0x[0-9a-f]{64}$/i);
        return evm.provider.send(method, params);
      case 'eth_sendTransaction': {
        const [tx] = params;
        assert.equal(tx.from.toLowerCase(), account); assert.equal(tx.to.toLowerCase(), evm.contract);
        assert.equal(BigInt(tx.chainId), 57073n); assert.ok(allowed.has(tx.data.slice(2,10)));
        assert.ok(BigInt(tx.value) <= 10n ** 16n);
        const gas = await evm.provider.send('eth_estimateGas', [tx]);
        const hash = await evm.provider.send(method, [{ ...tx, gas }]);
        const receipt = await evm.provider.send('eth_getTransactionReceipt', [hash]);
        assert.equal(receipt?.status, '0x1');
        state.sends++; return hash;
      }
      default: throw new Error('Unexpected request to the test wallet: '+method);
    }
  });
  await context.addInitScript(() => {
    Object.defineProperty(window,'ethereum',{value:{ async request({method,params}) {
      const answer = await window.__inkLocalWallet(method,params);
      if (answer?.denied) throw Object.assign(new Error('Rejected by test wallet'),{code:4001});
      if (answer?.unknown) throw Object.assign(new Error('Unknown network'),{code:4902});
      return answer;
    }}});
  });
  return state;
}
async function contextAt(width, account) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : width < 900 ? 1024 : 900 },
    reducedMotion: 'reduce', ignoreHTTPSErrors: true, acceptDownloads: true });
  const faults = [], external = [];
  await context.route(/^https?:\/\//, route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url()); return route.abort();
  });
  const wallet = await installWallet(context, account);
  const page = await context.newPage();
  page.on('pageerror', e => faults.push(e.message));
  return {context, page, wallet, faults, external};
}
async function stable(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled([...document.images].filter(el=>el.getClientRects().length).map(el=>el.decode()));
    await Promise.allSettled(document.getAnimations().filter(a=>a.playState==='running' && a.effect?.getTiming().iterations !== Infinity).map(a=>a.finished));
  });
}
async function shot(page, name, target) {
  await stable(page);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} page overflow`);
  if (!destination) return;
  if (target) await target.screenshot({path:join(destination, name+'.png'),animations:'disabled'});
  else await page.screenshot({path:join(destination, name+'.png'),fullPage:true,animations:'disabled'});
}
// Where the segments are too thin for a finger, the bar opens the chapter list: the chapter is picked there.
// The bar can change mode under the finger: more chapters arrive a moment after the recap opens and thin the segments.
async function pickChapter(page, target) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await page.locator('.tabs-key').isVisible()) {
      await page.locator('.tabs-key').click();
      await page.locator(`#story-sheet[open] [data-pick-chapter="${await target.getAttribute('data-chapter')}"]`).click();
      await page.locator('#story-sheet').waitFor({ state: 'hidden' });
      return;
    }
    if (await target.click({ timeout: 3000 }).then(() => true, () => false)) return;
  }
  throw new Error('The chapter could not be reached from the bar or the list');
}
async function chapter(page, id) {
  const target = id === 'share'
    ? page.locator('.story-tabs [data-chapter]').last()
    : page.locator(`.story-tabs [data-target-scene="${id}"]`);
  if (await target.getAttribute('aria-current') !== 'step') await pickChapter(page, target);
  await page.locator(`#story[data-scene="${id}"]`).waitFor();
}
async function closeSheet(page) {
  const sheet = page.locator('#story-sheet');
  if (await sheet.isVisible()) {
    await sheet.locator('[data-action="close-sheet"]').click();
    await sheet.waitFor({state:'hidden'});
  }
}
async function openSheet(page, action) {
  await closeSheet(page);
  await page.locator(`.scene [data-action="${action}"]`).click();
  await page.locator('#story-sheet[open]').waitFor();
}
async function openRecap(page, address, { connect = false } = {}) {
  await page.goto(origin);
  if (connect) {
    // The only wallet in the browser connects as soon as the list opens, and its recap starts.
    await page.locator('#connect-row [data-action="connect-wallet"]').click();
    await page.locator('#chapter-title').waitFor();
    assert.equal((await page.getByLabel('Wallet address').inputValue()).toLowerCase(), address.toLowerCase());
    assert.ok(await page.locator('#wallet-picker').isHidden());
    return;
  }
  await page.getByLabel('Wallet address').fill(address);
  await page.locator('#wallet-form button[type="submit"]').click();
  await page.locator('#chapter-title').waitFor();
}
async function ready(page) {
  await page.waitForFunction(()=>!!document.querySelector('#card-preview canvas') && document.querySelector('#card-preview').getAttribute('aria-busy') !== 'true');
}
async function browserCard(page) {
  await ready(page);
  return Buffer.from(await page.locator('#card-preview canvas').evaluate(el=>el.toDataURL('image/png').split(',')[1]),'base64');
}
async function actualDownload(page) {
  const [file] = await Promise.all([page.waitForEvent('download'),page.locator('#story-sheet [data-action="send"]').click()]);
  const stream = await file.createReadStream(), parts = [];
  for await (const chunk of stream) parts.push(chunk);
  return Buffer.concat(parts);
}
async function getBytes(context, url) {
  const parsed = new URL(url,origin); assert.equal(parsed.origin,origin);
  const response = await context.request.get(parsed.href); assert.equal(response.status(),200);
  return response.body();
}
async function record(context, id) {
  const { png, metadata } = fixture.pins.get(id);
  assert.equal(metadata.attributes.at(-1).value, 'St. Jude Children’s Research Hospital');
  assert.equal(await evm.deployment.tokenURI((await readStatus(context, id)).token.tokenId), `ipfs://${evm.cid}`);
  const html = (await getBytes(context, metadata.external_url)).toString();
  assert.ok(html.includes('Donated to fight childhood cancer with St. Jude Children’s Research Hospital'));
  const og = await getBytes(context, /property="og:image" content="([^"]+)"/.exec(html)[1]);
  assert.equal(og.readUint32BE(16), 1200); assert.equal(og.readUint32BE(20), 630);
  if (destination) { await writeFile(join(destination, 'nft.png'), png); await writeFile(join(destination, 'og.png'), og); }
}
async function waitText(page, selector, text) {
  await page.waitForFunction(([selector,text])=>document.querySelector(selector)?.textContent.includes(text),[selector,text]);
}
async function readStatus(context,id) {
  return JSON.parse((await getBytes(context,`/api/collectibles/${id}/status`)).toString());
}
async function validateScreen(page, width, name) {
  assert.ok(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches));
  const fits = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth <= innerWidth + 1 && root.scrollHeight <= innerHeight + 1;
  });
  assert.ok(fits, `Document scrolls at ${width}: ${name}`);
  if (width < 500) {
    const rect = await page.locator('#story').boundingBox();
    const viewport = page.viewportSize();
    assert.ok(Math.abs(rect.x) <= 1 && Math.abs(rect.y) <= 1);
    assert.ok(Math.abs(viewport.width - rect.width) <= 1 && Math.abs(viewport.height - rect.height) <= 1);
  }
}
async function mainFlow(width, walletIndex, write) {
  const address = evm.wallets[walletIndex], {context,page,wallet,faults,external} = await contextAt(width,address);
  const checked = [];
  try {
    await page.goto(origin);
    if (write) await shot(page,`landing-${width}`);
    const connectFirst = walletIndex === 0;
    await openRecap(page,address,{ connect: connectFirst });
    if (write) await shot(page,`opening-${width}`);
    await validateScreen(page,width,'opening');
    await page.locator('.reader-id').click(); await page.locator('#story-sheet[open]').waitFor();
    await page.keyboard.press('Escape'); await page.locator('#story-sheet').waitFor({state:'hidden'});
    await chapter(page, 'race'); await page.locator('.race').waitFor();
    if (write) await shot(page,`comparison-${width}`);
    checked.push('comparison','escape-closes-sheet');
    await chapter(page, 'mint'); await page.locator('#mint-card canvas').waitFor();
    assert.match(await page.locator('#mint-card canvas').getAttribute('aria-label'), /Supports St\. Jude/);
    if (write) await shot(page, `mint-${width}`);
    await chapter(page, 'share');
    const neutral = await browserCard(page);
    await openSheet(page, 'mint-options');
    if (!connectFirst) {
      // Minting needs the recap's own wallet, connected.
      assert.equal(await page.locator('#submit-mint').count(), 0);
      if (write) await shot(page, `connect-${width}`, page.locator('#story-sheet'));
      await page.locator('#connect-mint').click();
    }
    await page.locator('.wallet-state.is-on').waitFor();
    await page.locator('#submit-mint:enabled').waitFor();
    await page.locator('#mint-amount').fill('0.0009'); assert.ok(await page.locator('#submit-mint').isDisabled());
    await page.locator('.amounts button[value="5"]').click(); await waitText(page, '#submit-mint', 'Mint 5 for 0.005 ETH');
    await page.locator('#mint-quantity').fill('3');
    await waitText(page, '#submit-mint', 'Mint 3 for 0.003 ETH');
    await page.locator('#mint-amount').fill('0.0029'); assert.ok(await page.locator('#submit-mint').isDisabled());
    await page.locator('#mint-amount').fill('0.01');
    await waitText(page, '#submit-mint', 'Mint 3 for 0.01 ETH');
    if (write) await shot(page, `panel-${width}`, page.locator('#story-sheet'));
    wallet.rejected = true; await page.locator('#submit-mint').click();
    await waitText(page, '.mint-feedback', 'Cancelled');
    assert.equal(wallet.sends, 0); assert.equal(sha(await browserCard(page)), sha(neutral));
    checked.push('minimum-amount', 'rejection-stays-neutral');
    const before = await evm.provider.send('eth_getBalance', [evm.wallet, 'latest']);
    await page.locator('#submit-mint').click();
    await waitText(page, '.collectible-heading', '3 NFTs');
    assert.equal(BigInt(await evm.provider.send('eth_getBalance', [evm.wallet, 'latest'])) - BigInt(before), 10n ** 16n);
    const id = /\/s\/([a-f0-9]{64})/.exec(page.url())?.[1]; assert.ok(id);
    await waitText(page, '.mint-summary', '0.01 ETH for St. Jude Children’s Research Hospital');
    if (write) await shot(page, `minted-${width}`, page.locator('#story-sheet'));
    assert.notEqual(sha(await browserCard(page)), sha(neutral));
    await record(context, id);
    checked.push('network-added', 'wallet-paid-100-percent', 'card-carries-the-mark');
    // The same wallet comes back for one more.
    await page.locator('#mint-more').click(); await waitText(page, '#submit-mint', 'Mint for 0.001 ETH');
    await page.locator('#submit-mint:enabled').click(); await waitText(page, '.collectible-heading', '4 NFTs');
    await waitText(page, '.mint-summary', '0.011 ETH for St. Jude'); await waitText(page, '.mint-note', 'ETH raised so far');
    checked.push('several-at-once', 'mint-more');
    await page.locator('.collectible-panel [data-action="share-options"]').click();
    for (const [format,w,h] of [['landscape',1200,630],['square',1080,1080],['portrait',1080,1920]]) {
      await page.locator(`.format-picker label:has(input[value="${format}"])`).click();
      await page.waitForFunction(([w,h])=>{const c=document.querySelector('#card-preview canvas');return c?.width===w&&c?.height===h;},[w,h]);
      const expected=await browserCard(page), downloaded=await actualDownload(page); assert.equal(sha(expected),sha(downloaded));
      if (write) await writeFile(join(destination,`export-${format}.png`),downloaded);
    }
    checked.push('three-formats-download-exact-preview');
    await page.goto(`${origin}/s/${id}?v=0`);
    await page.locator('#chapter-title').waitFor(); await chapter(page, 'share');
    await openSheet(page, 'mint-options'); await waitText(page, '.collectible-heading', '4 NFTs');
    checked.push('reopen-shared-link');
    await page.route(`**/api/collectibles/${id}/status`,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Unavailable in local test.'})}));
    await openSheet(page, 'share-options');
    await page.locator('#story-sheet [data-action="send"]').click();
    await page.waitForFunction(()=>!document.querySelector('#card-preview canvas'));
    await page.unroute(`**/api/collectibles/${id}/status`);
    await openSheet(page, 'mint-options');
    await page.locator('[data-action="check-mint"]').click(); await ready(page);
    assert.match(await page.locator('#card-preview canvas').getAttribute('aria-label'), /St\. Jude Children’s Research Hospital/);
    checked.push('verification-failure-recovers');
    assert.equal(wallet.sends, 2); assert.deepEqual(faults, []); assert.deepEqual(external, []);
    declarations.cases.push({ width, checked });
  } finally { await context.close(); }
}
// A phone browser without a wallet gets a way into one.
async function withoutWallet() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', ignoreHTTPSErrors: true, hasTouch: true, isMobile: engine !== 'firefox' }), page = await context.newPage();
  try {
    await openRecap(page, evm.wallets[5]); await chapter(page, 'share'); await openSheet(page, 'mint-options');
    await page.locator('#connect-mint').click();
    const apps = page.locator('#wallet-picker[open] a.wallet-choice');
    await apps.first().waitFor();
    if (destination) await shot(page, 'no-wallet', page.locator('#wallet-picker'));
    assert.match(await apps.nth(0).getAttribute('href'), /^https:\/\/link\.metamask\.io\/dapp\/[^/]+\/s\/[a-f0-9]{64}$/);
    assert.match(await apps.nth(1).getAttribute('href'), /^https:\/\/go\.cb-w\.com\/dapp\?cb_url=https%3A%2F%2F[^&]+%2Fs%2F[a-f0-9]{64}$/);
    await page.keyboard.press('Escape');
    await page.locator('#wallet-picker').waitFor({ state: 'hidden' });
    assert.ok(await page.locator('#story-sheet').isVisible(), 'Closing the wallet list keeps the mint panel');
    assert.equal(await page.locator('#submit-mint').count(), 0);
    declarations.checks.push('no-wallet');
  } finally { await context.close(); }
}
// A wallet on another account can never mint someone else's recap.
async function wrongWallet() {
  const {context, page, wallet, faults} = await contextAt(390, evm.wallets[6]);
  try {
    await openRecap(page, evm.wallets[5]); await chapter(page, 'share'); await openSheet(page, 'mint-options');
    await page.locator('#connect-mint').click();
    await page.locator('.wallet-state.is-off').waitFor();
    assert.equal(await page.locator('#submit-mint').count(), 0);
    if (destination) await shot(page, 'wrong-wallet', page.locator('#story-sheet'));
    await page.locator('#connect-mint[data-action="switch-wallet"]').click();
    await page.locator('.wallet-state.is-off').waitFor();
    assert.equal(wallet.sends, 0); assert.deepEqual(faults, []);
    declarations.checks.push('wrong-wallet');
  } finally { await context.close(); }
}
// Every way to choose a number, then the confirmation as someone sees it: the ink, a tap to skip it, and no second showing.
async function celebration() {
  const account = evm.wallets[4], context = await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true }), faults = [];
  const wallet = await installWallet(context, account); wallet.chain = '0xdef1';
  const page = await context.newPage(); page.on('pageerror', error => faults.push(error.message));
  const value = id => page.locator(id).inputValue(), button = text => waitText(page, '#submit-mint', text), focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  try {
    await openRecap(page, account, { connect: true }); await chapter(page, 'mint'); await page.locator('#mint-card canvas').waitFor(); await openSheet(page, 'mint-options'); await page.locator('#submit-mint:enabled').waitFor();
    const more = page.locator('[data-step="1"]'), less = page.locator('[data-step="-1"]'), field = page.locator('#mint-quantity');
    assert.equal(await less.getAttribute('aria-disabled'), 'true'); await less.click({ force: true }); assert.equal(await value('#mint-quantity'), '1'); await more.click(); await more.click(); await button('Mint 3 for 0.003 ETH'); await less.click(); await button('Mint 2 for 0.002 ETH');
    // Held, the button keeps counting, and letting go adds nothing.
    await more.hover(); await page.mouse.down(); await page.waitForFunction(() => Number(document.querySelector('#mint-quantity').value) > 12); await page.mouse.up(); const held = await value('#mint-quantity'); await page.waitForTimeout(350); assert.equal(await value('#mint-quantity'), held); assert.equal(await page.locator('.fan-count').textContent(), `×${held}`);
    await more.focus(); await page.keyboard.press('Enter'); assert.equal(await value('#mint-quantity'), String(Number(held) + 1));
    // A tap selects the number, typing replaces it without losing the cursor, and the arrows count.
    await field.click(); await page.waitForTimeout(60); await page.keyboard.type('42'); assert.equal(await value('#mint-quantity'), '42'); assert.equal(await focused(), 'mint-quantity'); await button('Mint 42 for 0.042 ETH');
    for (const [key, result] of [['ArrowUp', '43'], ['PageDown', '33'], ['End', '300'], ['ArrowUp', '300'], ['Home', '1'], ['ArrowDown', '1']]) { await page.keyboard.press(key); assert.equal(await value('#mint-quantity'), result, key); }
    await field.fill('250'); await button('Mint 250 for 0.25 ETH'); await field.fill('450'); await button('Mint 300 for 0.3 ETH'); await waitText(page, '#quantity-note', '300 at a time. You can mint more');
    await field.fill(''); assert.ok(await page.locator('#submit-mint').isDisabled()); await field.blur(); assert.equal(await value('#mint-quantity'), '300'); await button('Mint 300');
    // A larger gift stays as long as it covers every NFT, and an amount too small is put right on leaving.
    await field.fill('2'); await page.locator('#mint-amount').fill('0,008'); await button('Mint 2 for 0.008 ETH'); await more.click(); await button('Mint 3 for 0.008 ETH'); assert.equal(await value('#mint-amount'), '0.008');
    await page.locator('#mint-amount').fill('0.002'); assert.equal(await page.locator('#mint-amount').getAttribute('aria-invalid'), 'true'); await page.locator('#mint-amount').blur(); await button('Mint 3 for 0.003 ETH');
    await page.locator('.amounts button[value="5"]').click(); await field.fill('4');
    // Straight from the field to the button: one tap is enough.
    await page.locator('#submit-mint').click();
    await page.locator('.party').waitFor({ state: 'attached' }); await waitText(page, '.party-gift', '0.004 ETH on its way to St. Jude'); assert.equal(await page.locator('.party .fan-card').count(), 4);
    await waitText(page, '.collectible-heading', '4 NFTs'); await page.waitForTimeout(400);
    const skipped = Date.now(); await page.keyboard.press('Escape'); await page.locator('.party').waitFor({ state: 'detached' }); assert.ok(Date.now() - skipped < 2500, 'Any key ends it'); assert.ok(await page.locator('#story-sheet').isVisible(), 'Escape only closes the confirmation'); assert.equal(await focused(), 'H2'); await waitText(page, '#mint-live', 'Minted 4 NFTs');
    // Mint more, change one's mind, come back.
    await page.locator('#mint-more').click(); await page.locator('#submit-mint').waitFor(); await closeSheet(page); await openSheet(page, 'mint-options'); await waitText(page, '.collectible-heading', 'Minted. Thank you.');
    await page.locator('#mint-more').click(); await page.locator('#submit-mint:enabled').click(); await page.locator('.party').waitFor({ state: 'attached' }); await page.waitForTimeout(700); await page.mouse.click(40, 400); await page.locator('.party').waitFor({ state: 'detached' }); await waitText(page, '.collectible-heading', '5 NFTs');
    // On Ink the receipt comes two seconds before the block. The ink starts with the receipt and waits for the block before it says so in the panel.
    let late = true; const old = await readStatus(context, /\/s\/([a-f0-9]{64})/.exec(page.url())[1]);
    await page.route('**/api/collectibles/*/status', route => late ? route.fulfill({ json: old }) : route.continue());
    await page.locator('#mint-more').click(); await page.locator('#submit-mint:enabled').click(); await page.locator('.party').waitFor({ state: 'attached' }); await page.waitForTimeout(900); assert.match(await page.locator('.collectible-heading').textContent(), /Minting/);
    await page.waitForTimeout(3600); assert.equal(await page.locator('.party').count(), 1, 'The ink waits for the block'); late = false; await page.locator('.party').waitFor({ state: 'detached' }); await waitText(page, '.collectible-heading', '6 NFTs');
    // Skipped before the block, the panel goes on waiting, then says it.
    const recent = await readStatus(context, /\/s\/([a-f0-9]{64})/.exec(page.url())[1]); late = true; Object.assign(old, recent);
    await page.locator('#mint-more').click(); await page.locator('#submit-mint:enabled').click(); await page.locator('.party').waitFor({ state: 'attached' }); await page.waitForTimeout(600); await page.keyboard.press('Enter'); await page.locator('.party').waitFor({ state: 'detached' }); assert.match(await page.locator('.collectible-heading').textContent(), /Minting/); assert.equal(await page.locator('.fan').getAttribute('data-state'), 'gathered');
    late = false; await waitText(page, '.collectible-heading', '7 NFTs'); assert.equal(await page.locator('.fan').getAttribute('data-state'), 'stamped'); await waitText(page, '#mint-live', 'Minted 1 NFT'); await page.waitForTimeout(600); assert.equal(await page.locator('.party').count(), 0, 'One mint, one confirmation');
    await page.reload(); await page.locator('#chapter-title').waitFor(); await openSheet(page, 'mint-options'); await waitText(page, '.collectible-heading', '7 NFTs'); await page.waitForTimeout(800); assert.equal(await page.locator('.party').count(), 0, 'An old mint is not celebrated again');
    assert.equal(wallet.sends, 4); assert.deepEqual(faults, []); declarations.checks.push('any-quantity', 'ink-confirmation');
  } finally { await context.close(); }
}
try {
  browser = await playwright[engine].launch({ headless: true });
  const widths=(process.env.QA_WIDTHS||'1440,390,768').split(',').map(Number);
  for(const [index,width] of widths.entries()) { await mainFlow(width,index,Boolean(destination) && (width===1440 || width===390 || widths.length===1)); console.log('Passed',engine,width); }
  await celebration(); console.log('Passed', engine, 'any number and the ink');
  await withoutWallet();
  await wrongWallet();
  console.log('Passed', engine, 'no wallet and wrong wallet');
  if(destination) await writeFile(join(destination,'report.json'),JSON.stringify(declarations,null,2)+'\n');
} finally { try { await browser?.close(); } finally { await fixture.close(); } }
