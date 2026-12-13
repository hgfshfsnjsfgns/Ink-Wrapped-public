import assert from 'node:assert/strict';
import test from 'node:test';

// A page with one announced wallet and one old-style injected wallet.
const store = new Map();
globalThis.localStorage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };
const page = new EventTarget();
globalThis.window = page;
const ALICE = '0x' + 'a1'.repeat(20), BOB = '0x' + 'b2'.repeat(20);
function fakeWallet(accounts) {
  const listeners = {}, calls = [];
  return { calls, accounts, emit: (name, value) => listeners[name]?.(value),
    provider: { on: (name, listener) => { listeners[name] = listener; }, async request({ method }) {
      calls.push(method);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') { if (accounts.denied) throw Object.assign(new Error('no'), { code: 4001 }); return accounts.list; }
      if (method === 'wallet_requestPermissions') return [];
      throw new Error(`unexpected ${method}`);
    } } };
}
const rabby = fakeWallet({ list: [ALICE.toUpperCase().replace('0X', '0x')] });
const legacy = fakeWallet({ list: [BOB] });
legacy.provider.isMetaMask = true;
page.ethereum = legacy.provider;
page.addEventListener('eip6963:requestProvider', () => {
  for (const detail of [
    { info: { uuid: '7d2e7a5c-0d6a-4a7e-9f6e-3c1e2b4a5d6f', name: 'Rabby Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'io.rabby' }, provider: rabby.provider },
    { info: { uuid: 'not-a-uuid', name: 'Broken' }, provider: {} },
    { info: { uuid: '1d2e7a5c-0d6a-4a7e-9f6e-3c1e2b4a5d6f', name: 'Evil', icon: 'javascript:alert(1)' }, provider: { request: async () => [] } },
  ]) page.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail }));
});

const wallet = await import('../src/wallet.js');

test('wallets are found once each, with safe names and icons', async () => {
  const list = await wallet.findWallets(5);
  assert.deepEqual(list.map(item => item.name), ['Evil', 'Rabby Wallet'], 'window.ethereum is left out once wallets announce themselves');
  assert.equal(list.find(item => item.name === 'Evil').icon, '');
  assert.equal(list.find(item => item.name === 'Rabby Wallet').icon, 'data:image/svg+xml;base64,PHN2Zy8+');
  assert.equal((await wallet.findWallets(5)).length, 2);
});

test('connecting reads one address and follows the wallet', async () => {
  const seen = [];
  const stop = wallet.onWallet(now => seen.push(now?.address ?? null));
  const rabbyId = (await wallet.findWallets(5)).find(item => item.rdns === 'io.rabby').id;
  assert.equal(await wallet.connect(wallet.walletById(rabbyId)), ALICE);
  assert.equal(wallet.connected().address, ALICE);
  assert.deepEqual(JSON.parse(store.get('ink-wrapped:wallet')), { rdns: 'io.rabby', name: 'Rabby Wallet' });
  rabby.emit('accountsChanged', [BOB]);
  assert.equal(wallet.connected().address, BOB);
  legacy.emit('accountsChanged', [ALICE]);
  assert.equal(wallet.connected().address, BOB, 'Another wallet cannot move the session');
  rabby.emit('accountsChanged', []);
  assert.equal(wallet.connected(), null);
  assert.equal(store.has('ink-wrapped:wallet'), false);
  stop();
  assert.deepEqual(seen, [ALICE, BOB, null]);
});

test('a declined prompt leaves nothing connected, and the last wallet comes back without one', async () => {
  rabby.accounts.denied = true;
  const id = (await wallet.findWallets(5)).find(item => item.rdns === 'io.rabby').id;
  await assert.rejects(wallet.connect(wallet.walletById(id)), error => error.code === 4001);
  assert.equal(wallet.connected(), null);
  rabby.accounts.denied = false; rabby.accounts.list = [ALICE];
  await wallet.connect(wallet.walletById(id));
  wallet.disconnect();
  assert.equal(wallet.connected(), null);
  store.set('ink-wrapped:wallet', JSON.stringify({ rdns: 'io.rabby', name: 'Rabby Wallet' }));
  rabby.calls.length = 0;
  assert.equal((await wallet.restore())?.address, ALICE);
  assert.deepEqual(rabby.calls, ['eth_accounts'], 'Restoring never prompts');
  assert.equal((await wallet.switchAccount()), ALICE);
  assert.deepEqual(rabby.calls.slice(1), ['wallet_requestPermissions', 'eth_requestAccounts']);
});

test('phones without a wallet open the page in a wallet app', () => {
  const [metamask, coinbase] = wallet.walletApps('https://ink-wrapped.com/s/abc?v=2');
  assert.equal(metamask.href, 'https://link.metamask.io/dapp/ink-wrapped.com/s/abc?v=2');
  assert.equal(coinbase.href, 'https://go.cb-w.com/dapp?cb_url=https%3A%2F%2Fink-wrapped.com%2Fs%2Fabc%3Fv%3D2');
});
