// The donor board in a real browser: node test-support/donors-browser.mjs (QA_ENGINE=chromium|firefox|webkit, QA_OUTPUT=folder).
// Ink and Ethereum are simulated on this machine. The wallet signs for real, with new keys.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Wallet, getBytes, toUtf8String } from 'ethers';
import * as playwright from 'playwright';
import { createDonations } from '../server/donations.mjs';
import { createDonorBoard } from '../server/donors.mjs';
import { createWrappedServer } from '../server/http.mjs';
import { createSnapshotStore } from '../server/snapshots.mjs';
import { COLLECTION, ETH, INK, fakeChains, milli } from './donor-chain.mjs';

const engine = process.env.QA_ENGINE || 'chromium', output = process.env.QA_OUTPUT;
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error('Unsupported browser');
if (output) await mkdir(output, { recursive: true });
const done = text => console.log(`✓ ${engine}: ${text}`);
const dir = await mkdtemp(join(tmpdir(), 'ink-donors-qa-')), key = 'qa-board-key-0123456789';
await writeFile(join(dir, 'donations.key'), key, { mode: 0o600 });

const chain = fakeChains(), donor = Wallet.createRandom(), address = donor.address.toLowerCase();
const others = Array.from({ length: 11 }, () => Wallet.createRandom());
others.forEach((wallet, index) => chain.give(wallet.address, milli(index + 1), index + 1, 100 + index));
chain.give(donor.address, milli(40), 20, 500);
chain.reverse.set(address, 'kind-donor.eth'); chain.forward.set('kind-donor.eth', donor.address);
const recaps = { async get(id) { return { id, hidden: false, report: { address, txCount: 0 } }; } };
const donors = createDonorBoard({ contract: COLLECTION, chainId: 57073, inkRpc: INK, ethereumRpc: ETH, start: 1, directory: dir, store: recaps, fetcher: chain.fetcher, maxAge: 0 });
const proof = { view: async () => ({ live: false, checkedAt: Date.now(), address: { page: { matches: true, checkedAt: Date.now() }, ens: { matches: true, checkedAt: Date.now() } } }) };
const server = createWrappedServer({ donors, donationProof: proof, donations: createDonations({ directory: dir }), store: createSnapshotStore(dir) });
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

// A wallet in the page that signs with a real key. It can refuse once, or sign with the wrong key.
const wallet = { signer: donor, refuse: false, messages: [] };
async function sign(_, method, params = []) {
  if (/^eth_(requestAccounts|accounts)$/.test(method)) return [address];
  if (method !== 'personal_sign') throw new Error(`Unexpected wallet request: ${method}`);
  if (wallet.refuse) { wallet.refuse = false; return { code: 4001 }; }
  assert.equal(params[1], address);
  const message = toUtf8String(getBytes(params[0]));
  wallet.messages.push(message);
  return wallet.signer.signMessage(message);
}

let browser;
try {
  browser = await playwright[engine].launch({ headless: true });
  const faults = [], outside = [];
  const watch = page => { page.on('pageerror', error => faults.push(error.message)); page.on('request', request => { if (!request.url().startsWith(origin) && /^https?:/.test(request.url())) outside.push(request.url()); }); return page; };
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', hasTouch: true, isMobile: engine !== 'firefox' });
  await mobile.exposeBinding('__donorWallet', sign);
  await mobile.addInitScript(() => Object.defineProperty(window, 'ethereum', { value: { async request({ method, params }) { const answer = await window.__donorWallet(method, params); if (answer?.code) throw Object.assign(new Error('User rejected the request.'), { code: answer.code }); return answer; } } }));
  const page = watch(await mobile.newPage());
  const text = selector => page.locator(selector).innerText();
  const says = expected => page.waitForFunction(value => document.getElementById('donors-notice').textContent.includes(value), expected, { timeout: 15_000 });
  const first = () => page.locator('#donors-top li').first();

  await page.goto(`${origin}/donations`);
  await page.locator('#donors-live').waitFor();
  assert.equal(await page.locator('#donors-top li').count(), 10);
  assert.equal(await page.locator('#donors-latest li').count(), 8);
  assert.match(await first().innerText(), /1\s+kind-donor\.eth\s+The Magnet · 20 NFTs\s+0\.04 ETH/);
  assert.equal(await first().locator('strong a').getAttribute('href'), `https://inkexplorer.xyz/address/${address}`);
  assert.equal(await first().locator('strong').getAttribute('title'), address);
  assert.equal(new URL(await first().locator('.donor-meta a').getAttribute('href'), page.url()).pathname, `/s/${chain.recaps.get(67).slice(2)}`);
  assert.match(await page.locator('#donors-latest li').first().innerText(), /kind-donor\.eth gave 0\.04 ETH · 20 NFTs/);
  assert.match(await text('#donors-checked'), /12 donors · 12 gifts/);
  assert.match(await text('#donors'), /St\. Jude does not run or endorse it/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
  await page.locator('#donors').scrollIntoViewIfNeeded();
  if (output) await page.locator('#donors').screenshot({ path: join(output, `${engine}-donors.png`) });
  done('the board shows the top 10 and the latest 8 gifts, with the ENS name, the persona and the recap link');

  wallet.refuse = true;
  await page.locator('#donors-hide').click(); await says('Cancelled in the wallet.');
  await page.locator('#donors-hide').click(); await says('is hidden from the board.');
  assert.match(wallet.messages.at(-1), /^Ink Wrapped donor board\n\nHide my wallet from the donor board\.\n\nWallet: 0x[0-9a-f]{40}\nSigned: \d{4}-\d\d-\d\dT[\d:.]+Z\nPage: ink-wrapped\.com\/donations\n/);
  assert.ok(wallet.messages.at(-1).includes(`Wallet: ${address}`));
  assert.match(await first().innerText(), /1\s+Anonymous\s+20 NFTs\s+0\.04 ETH/);
  assert.equal(await first().locator('a').count(), 0);
  assert.match(await page.locator('#donors-latest li').first().innerText(), /Anonymous gave 0\.04 ETH/);
  assert.equal(await page.locator('#donors-latest li').first().locator('a').count(), 0);
  assert.ok(!(await page.locator('#donors').innerHTML()).includes(address.slice(2)), 'the hidden wallet is nowhere in the board');
  if (output) await page.locator('#donors').screenshot({ path: join(output, `${engine}-donors-hidden.png`) });
  done('a refusal in the wallet is said plainly, then one signature hides the wallet: no name, no address, no link');

  await page.locator('#donors-show').click(); await says('shows on the board again.');
  assert.match(await first().innerText(), /kind-donor\.eth/);
  wallet.signer = others[0];
  await page.locator('#donors-hide').click(); await says('This signature is not from this wallet.');
  wallet.signer = donor;
  done('another signature brings it back, and a signature from another key is refused');

  // The site's key adds a button to take a name off. The wallet cannot bring it back.
  await page.goto(`${origin}/donations#add=${key}`);
  await page.locator('#donors-top .donor-admin').first().waitFor();
  await first().locator('.donor-admin').click();
  await page.waitForFunction(() => document.querySelector('#donors-top li')?.textContent.includes('Anonymous'));
  await page.locator('#donors-show').click(); await says('taken off the board by the site');
  done('the site key takes a name off, and the wallet cannot undo it');

  // A browser with two wallets asks which one.
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await desk.exposeBinding('__donorWallet', sign);
  await desk.addInitScript(() => {
    const make = () => ({ async request({ method, params }) { return window.__donorWallet(method, params); } }), wallets = [make(), make()];
    window.addEventListener('eip6963:requestProvider', () => ['Alpha', 'Beta'].forEach((name, index) => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: `0000000${index}-0000-4000-8000-000000000000`, name, icon: '', rdns: `test.${name.toLowerCase()}` }, provider: wallets[index] }) }))));
  });
  const wide = watch(await desk.newPage());
  await wide.goto(`${origin}/donations`); await wide.locator('#donors-live').waitFor();
  await wide.locator('#donors-show').click();
  await wide.locator('#donors-wallets .wallet-choice', { hasText: 'Beta' }).click();
  await wide.waitForFunction(() => document.getElementById('donors-notice').textContent.includes('taken off the board by the site'));
  assert.equal(await wide.locator('#donors-wallets').isHidden(), true);
  assert.ok(await wide.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (output) await wide.locator('#donors').screenshot({ path: join(output, `${engine}-donors-desktop.png`) });
  done('with two wallets the page asks which one signs');

  assert.deepEqual(faults, []); assert.deepEqual(outside, []);
  done('no script error, and nothing asked outside the site');
} finally {
  await browser?.close();
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  await rm(dir, { recursive: true, force: true });
}
