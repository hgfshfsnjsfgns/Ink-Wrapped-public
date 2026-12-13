import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Wallet } from 'ethers';
import { createDonorBoard } from '../server/donors.mjs';
import { createWrappedServer } from '../server/http.mjs';
import { recentLogs } from '../server/log.mjs';
import { boardMessage } from '../src/donor-message.js';
import { COLLECTION, ETH, INK, fakeChains, milli } from '../test-support/donor-chain.mjs';

const lower = value => value.toLowerCase();

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'wrapped-donors-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
function board(t, chain, path, options = {}) {
  return createDonorBoard({ contract: COLLECTION, chainId: 57073, inkRpc: INK, ethereumRpc: ETH, start: 1, directory: path, fetcher: chain.fetcher, ...options });
}
const wallets = Array.from({ length: 12 }, (_, index) => new Wallet('0x' + (index + 1).toString(16).padStart(64, '0')));
const at = wallet => lower(wallet.address);
async function signed(wallet, hidden, time) {
  const signedAt = new Date(time).toISOString();
  return { address: wallet.address, hidden, signedAt, signature: await wallet.signMessage(boardMessage(at(wallet), hidden, signedAt)) };
}

test('the board ranks wallets by what they gave, read from the DonationPaid events, with the latest gifts', async t => {
  const chain = fakeChains(), path = await directory(t);
  // Twelve donors, the first one twice. Wallets 4 and 5 give the same: the earlier ranks first.
  wallets.forEach((wallet, index) => chain.give(wallet.address, milli(2 * (index + 1)), index + 1, 100 + index));
  chain.give(wallets[0].address, milli(50), 25, 900);
  chain.give(wallets[5].address, milli(10), 5, 120); // Now 12 + 10 = 22 milli: still behind wallet 11 (24).
  const equal = new Wallet('0x' + 'ab'.repeat(32));
  chain.give(equal.address, milli(10), 5, 950);
  chain.reverse.set(at(wallets[11]), 'top-donor.eth'); chain.forward.set('top-donor.eth', wallets[11].address);
  chain.reverse.set(at(wallets[10]), 'fake.eth'); chain.forward.set('fake.eth', wallets[0].address); // Leads elsewhere: not shown.
  chain.reverse.set(at(wallets[9]), 'Apple.eth'); // Not written the way ENS keeps names: not shown.
  chain.reverse.set(at(wallets[8]), '<b>x</b>.eth');
  // The biggest donor's latest gift came from a private recap, the others from recaps of another wallet: no link.
  const store = { async get(id) { return { id, hidden: id === chain.recaps.get(79).slice(2), report: { address: at(wallets[0]), txCount: 0 } }; } };
  const donorBoard = board(t, chain, path, { store }), view = await donorBoard.view();

  assert.equal(view.live, true);
  // One wallet's own total, all its gifts together, for its recap to say it fights childhood cancer.
  assert.deepEqual(await donorBoard.givenBy(wallets[0].address.toUpperCase().replace('0X', '0x')), { totalWei: String(milli(52)), nfts: 26 });
  assert.equal(await donorBoard.givenBy(new Wallet('0x' + 'cd'.repeat(32)).address), null);
  assert.equal(await donorBoard.givenBy('not a wallet'), null);
  assert.deepEqual([view.donors, view.gifts, view.nfts, view.raisedWei], [13, 15, 78 + 25 + 5 + 5, String(milli(2 * 78 + 50 + 10 + 10))]);
  // Equal totals: wallet 5 (first gift at block 105) before wallet 10 (110), wallet 4 (104) before the late wallet (950).
  assert.deepEqual(view.top.map(row => row.address), [...[0, 11, 5, 10, 9, 8, 7, 6, 4].map(index => at(wallets[index])), lower(equal.address)]);
  assert.deepEqual(view.top.map(row => row.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(view.top[0], { rank: 1, totalWei: String(milli(52)), nfts: 26, gifts: 2, firstAt: 1_765_000_100, lastAt: 1_765_000_900, hidden: false, address: at(wallets[0]), name: null, recap: null, persona: null, tx: chain.logs[12].transactionHash });
  const named = Object.fromEntries(view.top.map(row => [row.address, row.name]));
  assert.equal(named[at(wallets[11])], 'top-donor.eth');
  assert.equal(named[at(wallets[10])], null, 'a name that leads to another wallet is not shown');
  assert.equal(named[at(wallets[9])], null, 'a name ENS would write otherwise is not shown');
  assert.equal(named[at(wallets[8])], null, 'markup is not a name');
  assert.deepEqual(view.latest.map(gift => gift.time), [950, 900, 120, 111, 110, 109, 108, 107].map(block => 1_765_000_000 + block));
  assert.deepEqual(view.latest[0], { time: 1_765_000_950, amountWei: String(milli(10)), nfts: 5, rank: 10, hidden: false, address: lower(equal.address), name: null, recap: null, persona: null, tx: chain.logs[14].transactionHash });
  assert.equal(view.latest[1].rank, 1);
  const saved = JSON.parse(await readFile(join(path, 'donors.json'), 'utf8'));
  assert.equal(saved.gifts.length, 15);
});

test('a donor shows its persona and recap link, read again only for new blocks, never twice', async t => {
  const chain = fakeChains(), path = await directory(t);
  let time = 1_000_000;
  chain.give(wallets[0].address, milli(4), 2, 500);
  const store = { async get(id) { return { id, hidden: false, report: { address: at(wallets[0]), txCount: 0 } }; } };
  const donors = board(t, chain, path, { store, now: () => time });
  const first = await donors.view();
  assert.deepEqual([first.top[0].persona, first.top[0].recap], [{ id: 'magnet', title: 'The Magnet' }, chain.recaps.get(1).slice(2)]);
  chain.head = 1_500; chain.give(wallets[1].address, milli(6), 3, 1_400);
  assert.equal((await donors.view()).gifts, 1, 'kept for 30 seconds');
  time += 31_000;
  const second = await donors.view();
  assert.deepEqual([second.gifts, second.donors, second.top[0].address], [2, 2, at(wallets[1])]);
  // The last 900 blocks are read again: the gift at 1,400 is not counted twice.
  chain.head = 1_600; time += 31_000;
  assert.equal((await donors.view()).gifts, 2);
  // A restart starts from the saved state.
  const again = await board(t, chain, path, { store, now: () => time }).view();
  assert.deepEqual([again.gifts, again.raisedWei], [2, String(milli(10))]);
});

test('a donor leaves the board with a signature and comes back with a newer one; old, foreign and expired signatures fail', async t => {
  const chain = fakeChains(), path = await directory(t);
  let time = Date.parse('2026-12-20T10:00:00Z');
  chain.give(wallets[0].address, milli(8), 4, 600);
  chain.give(wallets[1].address, milli(2), 1, 700);
  chain.reverse.set(at(wallets[0]), 'giver.eth'); chain.forward.set('giver.eth', wallets[0].address);
  const donors = board(t, chain, path, { now: () => time });
  assert.equal((await donors.view()).top[0].name, 'giver.eth');

  const hide = await signed(wallets[0], true, time - 60_000);
  const result = await donors.setVisibility(hide);
  assert.equal(result.hidden, true);
  const anonymous = result.board.top[0];
  assert.deepEqual(anonymous, { rank: 1, totalWei: String(milli(8)), nfts: 4, gifts: 1, firstAt: 1_765_000_600, lastAt: 1_765_000_600, hidden: true, address: null, name: null, recap: null, persona: null, tx: null });
  assert.deepEqual(result.board.latest.map(gift => gift.hidden), [false, true]);
  assert.equal(result.board.raisedWei, String(milli(10)), 'a hidden donor still counts');
  assert.ok(!JSON.stringify(result.board).includes(at(wallets[0]).slice(2)));
  const file = join(path, 'donor-visibility.json');
  assert.equal((await stat(file)).mode & 0o777, 0o600);

  await assert.rejects(donors.setVisibility(hide), { status: 409 }, 'the same signature twice');
  const show = await signed(wallets[0], false, time - 30_000);
  assert.equal((await donors.setVisibility(show)).board.top[0].address, at(wallets[0]));
  await assert.rejects(donors.setVisibility(await signed(wallets[0], true, time - 45_000)), { status: 409 }, 'older than the last choice');
  await assert.rejects(donors.setVisibility(await signed(wallets[0], true, time - 11 * 60_000)), { status: 400 });
  await assert.rejects(donors.setVisibility(await signed(wallets[0], true, time + 5 * 60_000)), { status: 400 });
  const foreign = await signed(wallets[1], true, time);
  await assert.rejects(donors.setVisibility({ ...foreign, address: wallets[0].address }), { status: 403 });
  await assert.rejects(donors.setVisibility({ ...foreign, hidden: false }), { status: 403 }, 'the words are part of the signature');
  for (const bad of [{ ...foreign, address: 'nope' }, { ...foreign, hidden: 'yes' }, { ...foreign, signedAt: '2026-12-20 10:00' }, { ...foreign, signature: '0x12' }]) await assert.rejects(donors.setVisibility(bad), { status: 400 });

  // The site can take a name off. The wallet cannot undo that; the site can.
  time += 60_000;
  await donors.setByAdmin({ address: wallets[1].address, hidden: true });
  await assert.rejects(donors.setVisibility(await signed(wallets[1], false, time + 1_000)), { status: 403 });
  time += 60_000;
  await donors.setByAdmin({ address: wallets[1].address, hidden: false });
  assert.equal((await donors.setVisibility(await signed(wallets[1], true, time + 1_000))).hidden, true);
  // Logs carry a tag, never the wallet.
  const lines = recentLogs(line => line.kind === 'donors.visibility');
  assert.ok(lines.length >= 4 && lines.every(line => /^w:[0-9a-f]{10}$/.test(line.wallet)));
  assert.ok(!JSON.stringify(lines).includes(at(wallets[0]).slice(2)) && !JSON.stringify(lines).includes(at(wallets[1]).slice(2)));
  // The choices survive a restart.
  const restarted = await board(t, chain, path, { now: () => time }).view();
  assert.deepEqual(restarted.top.map(row => row.hidden), [false, true]);
});

test('a contract wallet signs through its own isValidSignature on Ink, and a wallet can leave before it gives', async t => {
  const chain = fakeChains(), path = await directory(t), time = Date.parse('2026-12-20T10:00:00Z');
  const account = '0x' + '5a'.repeat(20), owner = wallets[3];
  chain.contracts.set(account, () => true);
  chain.give(account, milli(4), 2, 600);
  const donors = board(t, chain, path, { now: () => time });
  const signedAt = new Date(time).toISOString(), signature = await owner.signMessage(boardMessage(account, true, signedAt));
  assert.equal((await donors.setVisibility({ address: account, hidden: true, signedAt, signature })).board.top[0].hidden, true);
  chain.contracts.set(account, () => false);
  await assert.rejects(donors.setVisibility({ address: account, hidden: false, signedAt: new Date(time + 1000).toISOString(), signature }), { status: 403 });
  // Before the first mint.
  const early = await donors.setVisibility(await signed(wallets[7], true, time));
  assert.equal(early.hidden, true);
  chain.give(wallets[7].address, milli(20), 10, 800);
  const later = board(t, chain, path, { now: () => time + 60_000 });
  assert.deepEqual((await later.view()).top[0], { rank: 1, totalWei: String(milli(20)), nfts: 10, gifts: 1, firstAt: 1_765_000_800, lastAt: 1_765_000_800, hidden: true, address: null, name: null, recap: null, persona: null, tx: null });
});

test('without a collection the board is closed, and a silent node is an error, never an empty board', async t => {
  const path = await directory(t);
  assert.equal((await createDonorBoard({ contract: '', directory: path }).view()).live, false);
  const down = createDonorBoard({ contract: COLLECTION, inkRpc: 'http://127.0.0.1:9', directory: path, fetcher: async () => { throw new Error('offline'); } });
  await assert.rejects(down.view(), error => error.status === 503 && /Ink node did not answer/.test(error.message));
});

test('the server serves the board, takes signed choices and keeps the site key for its own', async t => {
  const calls = [];
  const donors = {
    view: async () => ({ live: true, top: [], latest: [] }),
    setVisibility: async input => { calls.push(['wallet', input]); return { hidden: input.hidden }; },
    setByAdmin: async input => { calls.push(['admin', input]); return { hidden: input.hidden }; },
    givenBy: async address => (lower(address) === at(wallets[1]) ? { totalWei: '3000000000000000', nfts: 3 } : null),
  };
  const key = 'right-key-right-key-right';
  const donations = { view: async () => [], check: async value => { if (value !== key) throw Object.assign(new (await import('../server/snapshots.mjs')).EditionError(403, 'Wrong key.')); } };
  const server = createWrappedServer({ donors, donations });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(`${origin}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.deepEqual(await (await fetch(`${origin}/2026/api/donors`)).json(), { live: true, top: [], latest: [] });
  assert.deepEqual(await (await fetch(`${origin}/api/donors/${wallets[1].address}`)).json(), { given: { totalWei: '3000000000000000', nfts: 3 } });
  assert.deepEqual(await (await fetch(`${origin}/2026/api/donors/${wallets[2].address}`)).json(), { given: null });
  assert.equal((await fetch(`${origin}/api/donors/0x123`)).status, 404);
  assert.deepEqual(await (await post('/api/donors/visibility', { address: wallets[0].address, hidden: true })).json(), { hidden: true });
  assert.equal((await post('/api/donors/visibility', { hidden: true }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post('/api/donors/admin', { key: 'wrong', address: wallets[0].address, hidden: true })).status, 403);
  assert.equal((await post('/api/donors/admin', { key, address: wallets[0].address, hidden: true })).status, 200);
  assert.deepEqual(calls.map(([who]) => who), ['wallet', 'admin']);
  assert.equal((await fetch(`${origin}/api/donors/visibility`)).status, 405);
  const script = await fetch(`${origin}/2026/src/donor-message.js`);
  assert.equal(script.status, 200);
  const page = await (await fetch(`${origin}/2026/donations`)).text();
  assert.match(page, /id="donors"/);
  assert.match(page, /St\. Jude does not run or endorse it/);
  donors.view = async () => { throw Object.assign(new Error('The Ink node did not answer.'), { status: 503 }); };
  const failed = await fetch(`${origin}/api/donors`);
  assert.deepEqual([failed.status, await failed.json()], [503, { error: 'The Ink node did not answer.' }]);
  // Without the board, a recap simply does not say it.
  donors.givenBy = async () => { throw new Error('offline'); };
  assert.deepEqual(await (await fetch(`${origin}/api/donors/${wallets[1].address}`)).json(), { given: null });
});
