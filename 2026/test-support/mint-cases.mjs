// Every way a mint can go wrong, on a local Anvil chain, in Chromium, WebKit or Firefox (QA_ENGINE).
// Each case checks what the screen says, the events the page records for the logs, that those events reach the
// server without a single wallet address, and that the page threw nothing.
//   QA_ENGINE=webkit node test-support/mint-cases.mjs
//   QA_CASES=reverted,poor node test-support/mint-cases.mjs     a few cases only
//   QA_OUTPUT=/some/folder                                       also writes report.json and the server's log lines there
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as playwright from 'playwright';
import { recentLogs, startLog } from '../server/log.mjs';
import { render, summarize } from '../scripts/logs.mjs';
import { startGivingPreview } from './giving-preview.mjs';

const engine = process.env.QA_ENGINE || 'chromium';
if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error('Unsupported browser');
const only = process.env.QA_CASES ? new Set(process.env.QA_CASES.split(',')) : null;
const destination = process.env.QA_OUTPUT;
const logs = mkdtempSync(join(tmpdir(), 'ink-mint-cases-'));
startLog({ dataDirectory: logs, journal: 'none' });
const fixture = await startGivingPreview();
const { evm, origin } = fixture;
const ADDRESS = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/;
let browser;

// A new funded account for each case, so every case starts from a recap that was never minted.
async function account() {
  const address = `0x${randomBytes(20).toString('hex')}`;
  await evm.provider.send('anvil_setBalance', [address, '0x8ac7230489e80000']);
  await evm.provider.send('anvil_impersonateAccount', [address]);
  evm.wallets.push(address);
  return address;
}

// The wallet in the page. Each answer can be changed by the case: refusals, a busy wallet, too little ETH, a failed
// transaction, a reply that is not a hash, a prompt left open, a receipt that never comes.
async function installWallet(context, owner) {
  const state = { accounts: [owner], chain: '0xdef1', known: true, connect: 'ok', switch: 'ok', add: 'ok', send: 'ok', receipt: 'ok', sends: 0, calls: [], gate: null, open: null };
  await context.exposeBinding('__inkWallet', async ({ frame }, method, params = []) => {
    assert.equal(new URL(frame.url()).origin, origin);
    state.calls.push(method);
    const no = (code, message) => ({ error: { code, message } });
    switch (method) {
      case 'eth_requestAccounts': return state.connect === 'deny' ? no(4001, 'User rejected the request.') : state.connect === 'busy' ? no(-32002, "Request of type 'wallet_requestPermissions' already pending") : state.accounts;
      case 'eth_accounts': return state.accounts;
      case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
      case 'eth_chainId': return state.chain;
      case 'wallet_switchEthereumChain':
        if (state.switch === 'deny') return no(4001, 'User rejected the request.');
        if (!state.known) return no(4902, 'Unrecognized chain ID "0xdef1". Try adding the chain using wallet_addEthereumChain first.');
        state.chain = params[0].chainId; return null;
      case 'wallet_addEthereumChain':
        if (state.add === 'deny') return no(4001, 'User rejected the request.');
        assert.equal(params[0].chainName, 'Ink'); state.known = true; state.chain = params[0].chainId; return null;
      case 'eth_getTransactionReceipt':
        if (state.receipt === 'error') return no(-32603, 'Internal JSON-RPC error.');
        if (state.receipt === 'none') return null;
        return evm.provider.send(method, params);
      case 'eth_sendTransaction': {
        const [tx] = params;
        if (state.send === 'hang' || state.gate) { state.open = true; await (state.gate ??= new Promise(resolve => { state.release = resolve; })); state.gate = null; state.open = false; }
        if (state.send === 'deny') return no(4001, 'MetaMask Tx Signature: User denied transaction signature.');
        if (state.send === 'busy') return no(-32002, 'Request already pending.');
        if (state.send === 'poor') return no(-32000, 'insufficient funds for gas * price + value: have 1000 want 1000000000000000');
        assert.equal(tx.from.toLowerCase(), state.accounts[0]); assert.equal(tx.to.toLowerCase(), evm.contract); assert.equal(BigInt(tx.chainId), 57073n);
        const gas = BigInt(await evm.provider.send('eth_estimateGas', [tx]));
        // Too little gas: Ink takes the transaction and it fails, as a wallet with a bad estimate would do.
        const hash = await evm.provider.send(method, [{ ...tx, gas: `0x${(state.send === 'revert' ? gas * 2n / 3n : gas).toString(16)}` }]);
        state.sends += 1;
        if (state.send === 'garbage') return { hash };
        return hash;
      }
      default: throw new Error(`Unexpected request to the test wallet: ${method}`);
    }
  });
  await context.addInitScript(() => {
    const listeners = {};
    window.__inkEmit = (name, value) => (listeners[name] ?? []).forEach(listener => listener(value));
    Object.defineProperty(window, 'ethereum', { value: {
      isMetaMask: true,
      async request({ method, params }) { const answer = await window.__inkWallet(method, params); if (answer?.error) throw Object.assign(new Error(answer.error.message), { code: answer.error.code }); return answer; },
      on(name, listener) { (listeners[name] ??= []).push(listener); },
      removeListener(name, listener) { listeners[name] = (listeners[name] ?? []).filter(item => item !== listener); },
    } });
  });
  return state;
}

async function open({ wallet = true, owner = null, width = 390, motion = 'reduce', touch = false, before } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 500 ? 844 : 900 }, reducedMotion: motion, ignoreHTTPSErrors: true, hasTouch: touch, isMobile: touch && engine !== 'firefox' });
  const external = [], faults = [], consoleErrors = [];
  await context.route(/^https?:\/\//, route => { if (new URL(route.request().url()).origin === origin) return route.continue(); external.push(route.request().url()); return route.abort(); });
  const address = owner ?? await account();
  const state = wallet ? await installWallet(context, address) : null;
  if (before) await context.addInitScript(before);
  const page = await context.newPage(); page.setDefaultTimeout(15_000);
  page.on('pageerror', error => faults.push(error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200)); });
  return { context, page, wallet: state, address, faults, external, consoleErrors };
}

const waitText = (page, selector, text, timeout = 15_000) => page.waitForFunction(([selector, text]) => document.querySelector(selector)?.textContent.includes(text), [selector, text], { timeout });
const feedback = (page, text) => waitText(page, '#collectible-panel .mint-feedback', text);
const events = page => page.evaluate(() => window.inkWrappedLog?.() ?? { session: '', events: [] });
async function sawEvent(page, kind, check = () => true, timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const found = (await events(page)).events.find(event => event.kind === kind && check(event));
    if (found) return found;
    if (Date.now() > end) throw new Error(`No ${kind} event. Seen: ${(await events(page)).events.map(event => event.kind).join(', ')}`);
    await page.waitForTimeout(100);
  }
}
const noEvent = async (page, kind) => assert.equal((await events(page)).events.filter(event => event.kind === kind).length, 0, `unexpected ${kind}`);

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
  const target = id === 'share' ? page.locator('.story-tabs [data-chapter]').last() : page.locator(`.story-tabs [data-target-scene="${id}"]`);
  if (await target.getAttribute('aria-current') !== 'step') await pickChapter(page, target);
  await page.locator(`#story[data-scene="${id}"]`).waitFor();
}
async function openRecap(page, address, { connect = true } = {}) {
  await page.goto(origin);
  if (connect) await page.locator('#connect-row [data-action="connect-wallet"]').click();
  else { await page.getByLabel('Wallet address').fill(address); await page.locator('#wallet-form button[type="submit"]').click(); }
  await page.locator('#chapter-title').waitFor();
}
async function openMint(page) {
  await chapter(page, 'share');
  if (!await page.locator('#story-sheet').isVisible()) await page.locator('.scene [data-action="mint-options"]').click();
  await page.locator('#story-sheet[open] #collectible-panel .mint-body').waitFor();
}
async function ready(t, quantity) {
  await openRecap(t.page, t.address); await openMint(t.page);
  await t.page.locator('#submit-mint:enabled').waitFor();
  if (quantity) { await t.page.locator('#mint-quantity').fill(String(quantity)); await waitText(t.page, '#submit-mint', `Mint ${quantity} for`); }
}
const mint = page => page.locator('#submit-mint').click();
const minted = (page, count) => waitText(page, '#collectible-panel .collectible-heading', count === 1 ? 'NFT #' : `${count} NFTs`, 20_000);
// Holds the site's answer about the NFTs at what it was before the mint: Ink's blocks come two seconds after the receipt.
async function holdStatus(page) {
  const hold = { on: true, token: undefined, fail: false };
  await page.route('**/api/collectibles/*/status', async route => {
    if (hold.fail) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Index unavailable in this test.' }) });
    const response = await route.fetch(), body = await response.json();
    if (hold.on) { if (hold.token === undefined) hold.token = body.token ?? null; body.token = hold.token; }
    return route.fulfill({ response, json: body });
  });
  return hold;
}
const snapshotFrom = page => /\/s\/([0-9a-f]{64})/.exec(page.url())?.[1];

// ---------------------------------------------------------------------------------------------------------------
const cases = {
  async 'connect-refused'(t) {
    t.wallet.connect = 'deny';
    await t.page.goto(origin); await t.page.locator('#connect-row [data-action="connect-wallet"]').click();
    await waitText(t.page, '#picker-body .mint-feedback', 'Cancelled in your wallet.');
    await sawEvent(t.page, 'wallet.refused', event => event.code === 4001 && event.level === 'info');
    t.wallet.connect = 'ok'; await t.page.locator('#picker-body [data-action="pick-wallet"]').click();
    await t.page.locator('#chapter-title').waitFor();
    await sawEvent(t.page, 'wallet.connected');
  },
  async 'connect-busy'(t) {
    t.wallet.connect = 'busy';
    await t.page.goto(origin); await t.page.locator('#connect-row [data-action="connect-wallet"]').click();
    await waitText(t.page, '#picker-body .mint-feedback', 'already has a request open');
    await sawEvent(t.page, 'wallet.refused', event => event.code === -32002 && event.level === 'warn');
  },
  async 'send-cancelled-then-minted'(t) {
    await ready(t, 3); t.wallet.send = 'deny'; await mint(t.page);
    await feedback(t.page, 'Cancelled in your wallet.');
    await sawEvent(t.page, 'mint.cancelled', event => event.stage === 'send');
    t.wallet.send = 'ok'; await mint(t.page); await minted(t.page, 3);
    const sent = await sawEvent(t.page, 'mint.sent', event => event.quantity === 3);
    await sawEvent(t.page, 'mint.settled', event => event.hash === sent.hash && event.quantity === 3);
    await sawEvent(t.page, 'effect.none', event => event.reason === 'reduced motion');
    assert.equal(t.wallet.sends, 1);
  },
  async 'wallet-busy'(t) {
    await ready(t); t.wallet.send = 'busy'; await mint(t.page);
    await feedback(t.page, 'already has a request open');
    await sawEvent(t.page, 'mint.error', event => event.stage === 'send' && event.code === -32002 && event.level === 'warn');
  },
  async poor(t) {
    await ready(t, 2); t.wallet.send = 'poor'; await mint(t.page);
    await feedback(t.page, 'Not enough ETH on Ink for this gift and the network fee.');
    await sawEvent(t.page, 'mint.error', event => event.stage === 'send' && event.level === 'warn' && /insufficient funds/.test(event.message));
    assert.ok(await t.page.locator('#submit-mint:enabled').isVisible(), 'the button is there to try again');
  },
  async 'network-added'(t) {
    t.wallet.chain = '0x1'; t.wallet.known = false;
    await ready(t); await mint(t.page); await minted(t.page, 1);
    await sawEvent(t.page, 'mint.switch', event => event.from === 1 && event.to === 57073);
    await sawEvent(t.page, 'mint.add-network');
    assert.equal(t.wallet.chain, '0xdef1');
  },
  async 'switch-refused'(t) {
    t.wallet.chain = '0x1'; t.wallet.switch = 'deny';
    await ready(t); await mint(t.page);
    await feedback(t.page, 'Cancelled in your wallet.');
    await sawEvent(t.page, 'mint.cancelled', event => event.stage === 'switch');
    assert.equal(t.wallet.sends, 0);
  },
  async 'add-refused'(t) {
    t.wallet.chain = '0x1'; t.wallet.known = false; t.wallet.add = 'deny';
    await ready(t); await mint(t.page);
    await feedback(t.page, 'Cancelled in your wallet.');
    await sawEvent(t.page, 'mint.cancelled', event => event.stage === 'add-network');
  },
  async 'other-account-in-wallet'(t) {
    await ready(t); t.wallet.accounts = [evm.wallets[3]]; await mint(t.page);
    await feedback(t.page, 'the owner of this recap');
    await sawEvent(t.page, 'mint.error', event => event.stage === 'accounts' && event.level === 'warn');
    assert.equal(t.wallet.sends, 0);
  },
  async 'account-changed-before-send'(t) {
    await ready(t);
    await t.page.route('**/api/collectibles/*/prepare', route => { t.wallet.accounts = [evm.wallets[3]]; return route.continue(); });
    await mint(t.page);
    await feedback(t.page, 'The wallet or network changed. Try again.');
    await sawEvent(t.page, 'mint.error', event => event.stage === 'check' && event.level === 'warn');
    assert.equal(t.wallet.sends, 0);
  },
  async 'account-event'(t) {
    await ready(t);
    await t.page.evaluate(other => window.__inkEmit('accountsChanged', [other]), evm.wallets[3]);
    await t.page.locator('.wallet-state.is-off').waitFor(); assert.equal(await t.page.locator('#submit-mint').count(), 0);
    await t.page.evaluate(owner => window.__inkEmit('accountsChanged', [owner]), t.address);
    await t.page.locator('#submit-mint:enabled').waitFor();
    await t.page.evaluate(() => window.__inkEmit('accountsChanged', []));
    await t.page.locator('#connect-mint[data-action="connect-wallet"]').waitFor();
  },
  async reverted(t) {
    await ready(t, 2); t.wallet.send = 'revert'; await mint(t.page);
    await feedback(t.page, 'The transaction failed on Ink. Your gift was not taken, only the network fee.');
    const failed = await sawEvent(t.page, 'mint.reverted', event => event.level === 'error' && event.quantity === 2);
    assert.match(failed.hash, /^0x[0-9a-f]{64}$/);
    assert.equal(await t.page.locator('.party').count(), 0);
    assert.ok(await t.page.locator('#submit-mint:enabled').isVisible());
    assert.equal(await t.page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('ink-wrapped:pending:')).length), 0, 'nothing left waiting');
  },
  async 'not-a-hash'(t) {
    await ready(t); t.wallet.send = 'garbage'; await mint(t.page);
    await feedback(t.page, 'did not return a transaction');
    await sawEvent(t.page, 'mint.hash', event => event.type === 'object');
  },
  async 'prepare-down'(t) {
    await ready(t);
    await t.page.route('**/api/collectibles/*/prepare', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The network is unavailable. Try again shortly.' }) }));
    await mint(t.page); await feedback(t.page, 'The network is unavailable. Try again shortly.');
    await sawEvent(t.page, 'mint.error', event => event.stage === 'prepare' && event.status === 503 && event.level === 'error' && event.path === ':id/prepare');
  },
  async 'proxy-error-page'(t) {
    await ready(t);
    await t.page.route('**/api/collectibles/*/prepare', route => route.fulfill({ status: 502, contentType: 'text/html', body: '<!DOCTYPE html><html><body>502 Bad Gateway</body></html>' }));
    await mint(t.page); await feedback(t.page, 'The collection is unavailable right now. Try again.');
    assert.doesNotMatch(await t.page.locator('#collectible-panel').textContent(), /DOCTYPE|JSON|Unexpected token/);
    await sawEvent(t.page, 'mint.error', event => event.status === 502 && event.level === 'error');
  },
  async 'closed-meanwhile'(t) {
    await ready(t);
    await t.page.route('**/api/collectibles/*/prepare', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Minting is closed for now.' }) }));
    await mint(t.page); await feedback(t.page, 'Minting is closed for now.');
    await sawEvent(t.page, 'mint.error', event => event.status === 409 && event.level === 'warn');
  },
  async 'config-down'(t) {
    let down = true;
    await t.page.route('**/api/collectibles/config', route => down ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"x"}' }) : route.continue());
    await openRecap(t.page, t.address); await openMint(t.page);
    await feedback(t.page, 'The collection is unavailable right now.');
    await sawEvent(t.page, 'mint.config', event => event.level === 'error');
    down = false; await t.page.locator('[data-action="check-mint"]').click();
    await t.page.locator('#submit-mint:enabled').waitFor();
  },
  async soon(t) {
    await t.page.route('**/api/collectibles/config', async route => { const response = await route.fetch(); return route.fulfill({ response, json: { ...await response.json(), mintAvailable: false } }); });
    await openRecap(t.page, t.address); await openMint(t.page);
    await waitText(t.page, '#collectible-panel h2', 'Mint NFT · Soon');
    assert.equal(await t.page.locator('#submit-mint').count(), 0);
    await sawEvent(t.page, 'mint.panel', event => event.view === 'soon' && event.open === false);
  },
  async demo(t) {
    await t.page.goto(`${origin}/?demo=1`); await t.page.locator('#chapter-title').waitFor(); await openMint(t.page);
    await t.page.locator('#collectible-panel [data-action="reset"]').waitFor();
    assert.equal(await t.page.locator('#submit-mint').count(), 0);
  },
  async 'status-down-while-waiting'(t) {
    await ready(t); t.wallet.receipt = 'none';
    const hold = await holdStatus(t.page); hold.on = false;
    await t.page.route('**/api/collectibles/*/prepare', async route => { await route.continue(); hold.fail = true; });
    await mint(t.page);
    await waitText(t.page, '#collectible-panel h2', 'Minting…');
    await sawEvent(t.page, 'mint.status', event => event.misses >= 1 && event.level === 'warn');
    assert.match(await t.page.locator('#collectible-panel').textContent(), /View the transaction/);
    hold.fail = false; await minted(t.page, 1);
    await sawEvent(t.page, 'mint.settled', event => event.firstSeenBy === 'block' && event.misses >= 1);
  },
  async 'receipt-error'(t) {
    await ready(t); t.wallet.receipt = 'error'; await mint(t.page); await minted(t.page, 1);
    await sawEvent(t.page, 'mint.receipt', event => event.level === 'warn' && event.code === -32603);
    await sawEvent(t.page, 'mint.settled', event => event.firstSeenBy === 'block');
  },
  async 'reload-while-waiting'(t) {
    await ready(t, 4); t.wallet.receipt = 'none';
    const hold = await holdStatus(t.page); await mint(t.page);
    await waitText(t.page, '#collectible-panel h2', 'Minting…'); await t.page.waitForFunction(() => /\/s\/[0-9a-f]{64}/.test(location.pathname));
    await t.page.reload(); await t.page.locator('#chapter-title').waitFor(); await openMint(t.page);
    await waitText(t.page, '#collectible-panel h2', 'Minting…');
    await sawEvent(t.page, 'mint.restored', event => event.quantity === 4);
    hold.on = false; await minted(t.page, 4);
    await sawEvent(t.page, 'mint.settled', event => event.quantity === 4);
  },
  async 'slow-then-start-again'(t) {
    await ready(t); t.wallet.send = 'deny';
    const prepared = t.page.waitForRequest('**/api/collectibles/*/prepare'); await mint(t.page);
    const id = /collectibles\/([0-9a-f]{64})\/prepare/.exec((await prepared).url())[1];
    await feedback(t.page, 'Cancelled');
    await t.page.evaluate(id => localStorage.setItem(`ink-wrapped:pending:${id}`, JSON.stringify({ hash: `0x${'e'.repeat(64)}`, amountWei: '1000000000000000', quantity: 1, before: 0, time: Date.now() - 200_000 })), id);
    await t.page.goto(`${origin}/s/${id}`); await t.page.locator('#chapter-title').waitFor(); await openMint(t.page);
    await waitText(t.page, '#collectible-panel .mint-summary', 'taking longer than usual');
    await sawEvent(t.page, 'mint.slow'); await sawEvent(t.page, 'mint.restored', event => event.ageMs >= 200_000);
    await t.page.locator('[data-action="retry-mint"]').click();
    await sawEvent(t.page, 'mint.retry');
    await t.page.locator('#collectible-panel .mint-body[data-view="form"]').waitFor();
    assert.equal(await t.page.evaluate(id => localStorage.getItem(`ink-wrapped:pending:${id}`), id), null);
  },
  async 'panel-closed-while-wallet-open'(t) {
    await ready(t, 2); t.wallet.send = 'hang'; await mint(t.page);
    await t.page.waitForFunction(() => document.querySelector('#collectible-panel h2')?.textContent === 'Confirm in your wallet');
    await t.page.keyboard.press('Escape'); await t.page.locator('#story-sheet').waitFor({ state: 'hidden' });
    await chapter(t.page, 'mint'); await waitText(t.page, '#mint-cta', 'Minting…');
    t.wallet.release(); await t.page.waitForFunction(() => /^View your/.test(document.querySelector('#mint-cta')?.textContent ?? ''), null, { timeout: 20_000 });
    await openMint(t.page); await minted(t.page, 2);
    assert.equal(t.wallet.sends, 1);
  },
  async 'chapter-changed-while-waiting'(t) {
    await ready(t); t.wallet.receipt = 'none'; const hold = await holdStatus(t.page); await mint(t.page);
    await waitText(t.page, '#collectible-panel h2', 'Minting…');
    await t.page.keyboard.press('Escape'); await t.page.locator('#story-sheet').waitFor({ state: 'hidden' });
    await chapter(t.page, 'race'); await chapter(t.page, 'mint'); await waitText(t.page, '#mint-cta', 'Minting…');
    hold.on = false; await t.page.waitForFunction(() => /^View your/.test(document.querySelector('#mint-cta')?.textContent ?? ''), null, { timeout: 20_000 });
    await openMint(t.page); await minted(t.page, 1);
  },
  async 'double-tap'(t) {
    await ready(t); t.wallet.send = 'hang';
    await t.page.locator('#submit-mint').dblclick();
    await t.page.waitForFunction(() => document.querySelector('#collectible-panel h2')?.textContent === 'Confirm in your wallet');
    await t.page.waitForTimeout(300); t.wallet.release(); await minted(t.page, 1);
    assert.equal(t.wallet.sends, 1);
    assert.equal((await events(t.page)).events.filter(event => event.kind === 'mint.submit').length, 1);
  },
  async 'odd-input'(t) {
    await ready(t); const field = t.page.locator('#mint-quantity'), gift = t.page.locator('#mint-amount');
    // Only digits count, and the button always says the number that will be minted.
    for (const [typed, expected] of [['1e3', '13'], ['-5', '5'], [' 7 ', '7'], ['007', '7'], ['9999', '300'], ['٣', '300']]) { await field.fill(typed); await field.blur(); assert.equal(await field.inputValue(), expected, typed); await waitText(t.page, '#submit-mint', `Mint ${expected} for`); }
    await field.fill('0'); assert.ok(await t.page.locator('#submit-mint').isDisabled(), '0 cannot be minted'); await field.blur(); assert.equal(await field.inputValue(), '300');
    await field.fill('2');
    for (const [typed, valid] of [[',', false], ['1e-3', false], ['0.0019', false], [' 0.002 ', true], ['0,0021', true], [`0.${'0'.repeat(17)}12`, false], ['0.002000000000000000', true]]) {
      await gift.fill(typed); assert.equal(await gift.getAttribute('aria-invalid'), String(!valid), typed); assert.equal(await t.page.locator('#submit-mint').isDisabled(), !valid, typed);
    }
    await gift.fill('0.0001'); await gift.blur(); assert.equal(await gift.inputValue(), '0.002');
    await sawEvent(t.page, 'mint.limit', event => event.asked === 9999);
  },
  async 'no-webgl'(t) {
    await ready(t, 2); await mint(t.page);
    await t.page.locator('.party.is-plain').waitFor({ state: 'attached' });
    await minted(t.page, 2); await t.page.locator('.party').waitFor({ state: 'detached', timeout: 20_000 });
    await sawEvent(t.page, 'webgl.missing');
    await sawEvent(t.page, 'effect.end', event => event.webgl === false && event.reason === 'auto');
  },
  async 'hidden-tab'(t) {
    await ready(t);
    await t.page.evaluate(() => { window.__hidden = false; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__hidden ? 'hidden' : 'visible' }); });
    await t.page.route('**/api/collectibles/*/prepare', async route => { await t.page.evaluate(() => { window.__hidden = true; document.dispatchEvent(new Event('visibilitychange')); }); return route.continue(); });
    await mint(t.page); await t.page.waitForTimeout(2500);
    assert.equal(await t.page.locator('.party').count(), 0, 'nobody is there to see it');
    await t.page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await t.page.locator('.party').waitFor({ state: 'attached' });
    await sawEvent(t.page, 'effect.start', event => event.waited === true);
    await t.page.waitForTimeout(600); await t.page.keyboard.press('Enter'); await t.page.locator('.party').waitFor({ state: 'detached' });
    await sawEvent(t.page, 'effect.end', event => event.reason === 'key');
  },
  async 'back-during-confirmation'(t) {
    await ready(t, 3); await mint(t.page);
    await t.page.locator('.party').waitFor({ state: 'attached' }); await t.page.waitForTimeout(500);
    await t.page.goBack(); await t.page.locator('#story-sheet').waitFor({ state: 'hidden' });
    await t.page.locator('.party').waitFor({ state: 'detached', timeout: 1500 });
    await sawEvent(t.page, 'effect.end', event => event.reason === 'closed');
    // The keyboard works again at once.
    await t.page.locator('.scene [data-action="mint-options"]').focus(); await t.page.keyboard.press('Enter'); await t.page.locator('#story-sheet[open]').waitFor();
    await minted(t.page, 3);
  },
  async 'skip-with-a-tap'(t) {
    await ready(t, 8); await mint(t.page);
    await t.page.locator('.party').waitFor({ state: 'attached' }); await t.page.waitForTimeout(700);
    await t.page.mouse.click(30, 300); await t.page.locator('.party').waitFor({ state: 'detached' });
    const end = await sawEvent(t.page, 'effect.end', event => event.reason === 'tap');
    assert.ok(end.frames > 3 && end.median > 0, JSON.stringify(end));
    await minted(t.page, 8);
  },
  async 'two-tabs'(t) {
    await ready(t);
    const second = await t.context.newPage(); second.on('pageerror', error => t.faults.push(error.message));
    await openRecap(second, t.address, { connect: false }); await openMint(second); await second.locator('#submit-mint:enabled').waitFor();
    await mint(t.page); await minted(t.page, 1);
    await mint(second); await minted(second, 1);
    assert.equal(t.wallet.sends, 1, 'the second tab sees the mint instead of paying twice');
    t.extraPages = [second];
  },
  async 'another-wallet'(t) {
    const owner = await account();
    await openRecap(t.page, owner, { connect: false }); await openMint(t.page);
    await t.page.locator('#connect-mint').click(); await t.page.locator('.wallet-state.is-off').waitFor();
    assert.equal(await t.page.locator('#submit-mint').count(), 0);
    await sawEvent(t.page, 'wallet.connected', event => event.purpose === 'mint');
  },
  async 'phone-without-wallet'(t) {
    await openRecap(t.page, await account(), { connect: false }); await openMint(t.page);
    await t.page.locator('#connect-mint').click();
    await t.page.locator('#wallet-picker[open] a.wallet-choice').first().waitFor();
    await sawEvent(t.page, 'wallet.list', event => event.count === 0 && event.touch === true);
    await t.page.keyboard.press('Escape'); await t.page.locator('#wallet-picker').waitFor({ state: 'hidden' });
  },
  async 'private-link'(t) {
    await openRecap(t.page, t.address); await chapter(t.page, 'share');
    await t.page.locator('.scene [data-action="share-options"]').click(); await t.page.locator('#story-sheet[open]').waitFor();
    await t.page.locator('#story-sheet [data-action="private"]').click();
    const made = t.page.waitForResponse(response => response.url().endsWith('/api/collectibles/snapshots') && response.request().postData()?.includes('"hidden":true'));
    await t.context.grantPermissions?.(['clipboard-read', 'clipboard-write']).catch(() => {});
    await t.page.locator('#story-sheet [data-action="copy"]').first().click();
    const { id } = await (await made).json();
    await t.page.goto(`${origin}/s/${id}`); await t.page.locator('#chapter-title').waitFor();
    await chapter(t.page, 'share');
    if (await t.page.locator('.scene [data-action="mint-options"]').count()) { await t.page.locator('.scene [data-action="mint-options"]').click(); await t.page.locator('#story-sheet[open]').waitFor(); }
    assert.doesNotMatch(await t.page.locator('body').textContent(), new RegExp(t.address.slice(2, 10), 'i'), 'no address on a private link');
    t.note = `mint panel on a private link: ${await t.page.locator('#collectible-panel .mint-body').getAttribute('data-view').catch(() => 'none')}`;
  },
};
const options = {
  'phone-without-wallet': { wallet: false, touch: true },
  'another-wallet': {},
  'no-webgl': { motion: 'no-preference', before: () => { const original = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : original.call(this, type, ...rest); }; } },
  'hidden-tab': { motion: 'no-preference' },
  'back-during-confirmation': { motion: 'no-preference' },
  'skip-with-a-tap': { motion: 'no-preference', width: 1280 },
  'odd-input': { width: 1280 },
};

const results = [];
try {
  browser = await playwright[engine].launch({ headless: true });
  for (const [name, run] of Object.entries(cases)) {
    if (only && !only.has(name)) continue;
    const t = await open(options[name]), began = Date.now();
    let error = null, session = '';
    try {
      await Promise.race([run(t), new Promise((_, reject) => setTimeout(() => reject(new Error('case took more than 90 s')), 90_000))]);
      ({ session } = await events(t.page));
      const page = await events(t.page);
      assert.deepEqual(t.faults, [], 'the page threw');
      assert.deepEqual(page.events.filter(event => ['page.error', 'page.rejection'].includes(event.kind)), [], 'page errors in the log');
      assert.deepEqual(t.external, [], 'nothing leaves for another site');
      // The page sends what it kept when it goes away. The server must have it, without any address.
      for (const each of [t.page, ...(t.extraPages ?? [])]) await each.evaluate(() => dispatchEvent(new Event('pagehide')));
      const kept = page.events.length, end = Date.now() + 5000;
      while (recentLogs(line => line.session === session).length < kept && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 100));
      const received = recentLogs(line => line.session === session);
      assert.ok(received.length >= kept, `the server received ${received.length} of ${kept} events for this visit: ${received.map(line => line.kind).join(' ')} / ${page.events.map(event => event.kind).join(' ')}`);
      assert.doesNotMatch(JSON.stringify(received), ADDRESS);
    } catch (failure) { error = failure; }
    results.push({ name, ok: !error, ms: Date.now() - began, session, error: error?.message?.split('\n')[0], kinds: [...new Set((await events(t.page).catch(() => ({ events: [] }))).events.map(event => event.kind))], consoleErrors: t.consoleErrors.length });
    console.log(`${error ? 'FAIL' : 'ok  '} ${engine} ${name} (${Date.now() - began} ms)${t.note ? ` — ${t.note}` : ''}${error ? `\n     ${error.message.split('\n').slice(0, 3).join('\n     ')}` : ''}`);
    await t.context.close();
  }
} finally {
  try { await browser?.close(); } finally { await fixture.close(); }
}

const files = readdirSync(join(logs, 'logs')).filter(name => name.endsWith('.jsonl'));
const lines = files.flatMap(name => readFileSync(join(logs, 'logs', name), 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)));
assert.doesNotMatch(lines.map(line => JSON.stringify(line)).join('\n'), ADDRESS, 'an address reached the log file');
console.log(`\n${render(summarize(lines)).split('\n').slice(0, 40).join('\n')}`);
if (destination) {
  mkdirSync(destination, { recursive: true });
  writeFileSync(join(destination, `mint-cases-${engine}.json`), JSON.stringify({ engine, results }, null, 2));
  writeFileSync(join(destination, `server-log-${engine}.jsonl`), lines.map(line => JSON.stringify(line)).join('\n') + '\n');
}
const failed = results.filter(result => !result.ok);
console.log(`\n${engine}: ${results.length - failed.length}/${results.length} cases passed`);
if (failed.length) process.exitCode = 1;
