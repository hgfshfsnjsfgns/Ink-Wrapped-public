import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWrappedServer } from '../server/http.mjs';
import { createSnapshotStore } from '../server/snapshots.mjs';
import { demoReport } from '../src/season.js';
import { MAX_QUANTITY, displayEth, toWei } from '../src/collectible-ui.js';
import { MAX_QUANTITY as SERVER_MAX } from '../server/mint.mjs';

const address = '0x' + '1'.repeat(40), recipient = '0x' + '2'.repeat(40);
const report = { ...demoReport(), address, demo:false, source:'mixed', asOfBlock:34567890 };
const post = (body) => ({ method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify(body) });
async function dir(t) {
  const d = await mkdtemp(join(tmpdir(),'wrapped-editions-'));
  t.after(() => rm(d,{recursive:true,force:true})); return d;
}
async function open(t, options) {
  const server = createWrappedServer(options); server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  return `http://127.0.0.1:${server.address().port}`;
}

test('only server-issued history becomes a durable snapshot, identical across concurrent calls and restarts', async t => {
  const directory = await dir(t), a = createSnapshotStore(directory), b = createSnapshotStore(directory);
  const [first,second] = await Promise.all([a.ticket(report),b.ticket(report)]);
  assert.equal(first,second);
  const [snap,duplicate] = await Promise.all([a.save(first,'peak'),b.save(second,'peak')]);
  assert.equal(snap.id,duplicate.id);
  assert.equal((await createSnapshotStore(directory).get(snap.id)).report.gasWei,String(report.gasWei));
  assert.equal((await a.get(snap.id)).moment.id,'peak');
  await assert.rejects(a.save(first,'fake'));
  const altered = Buffer.from(JSON.stringify({ address, txCount:999 })).toString('base64url') + '.' + first.split('.')[1];
  await assert.rejects(a.save(altered,'peak'));
  await assert.rejects(a.save(await a.ticket(demoReport()),'peak'));
  assert.notEqual((await b.save(second,'overview')).id,snap.id);
});

test('shared cards are neutral, then carry the charity once minted, and survive a node outage', async t => {
  const store = createSnapshotStore(await dir(t)), publicOrigin = 'https://edition.example', pinned = [];
  let token = null, outage = false, pin;
  const mintService = given => {
    pin = given;
    return { config: async () => ({ enabled: true, contract: recipient, chainId: 57073 }), bySnapshot: async () => { if (outage) throw new Error(); return token; },
      prepare: async ({ amountWei }) => { if (amountWei !== '5') throw Object.assign(new Error('The minimum is 0.001 ETH.'), { status: 400 }); return { to: recipient }; } };
  };
  const url = await open(t, { readReport: async () => report, store, mintService, pins: async (id, make) => { pinned.push(id, await make()); return 'cid'; }, publicOrigin });
  const live = await (await fetch(url + '/api/wrapped/2026/' + address)).json();
  const { id } = await (await fetch(url + '/api/collectibles/snapshots', post({ ticket: live.ticket, momentId: 'peak' }))).json();
  const card = async () => Buffer.from(await (await fetch(`${url}/media/2026/${id}/square.png?confirmed=true`)).arrayBuffer());
  const page = async () => (await fetch(`${url}/s/${id}?confirmed=true`)).text();
  const neutral = await card();
  assert.equal(neutral.readUInt32BE(16), 1080); assert.equal(neutral.readUInt32BE(20), 1080);
  assert.ok((await page()).includes(publicOrigin + '/media/2026/' + id)); assert.doesNotMatch(await page(), /Donated to fight/);
  token = { tokenId: '8', snapshotId: id, minter: address, count: 1, paidWei: '1000000000000000' };
  const status = await (await fetch(`${url}/api/collectibles/${id}/status`)).json();
  assert.equal(status.shareUrl, `${publicOrigin}/s/${id}?v=8`); assert.equal(status.support.charityName, 'St. Jude Children’s Research Hospital');
  assert.notDeepEqual(await card(), neutral);
  assert.match(await page(), /Donated to fight childhood cancer with St\. Jude/); assert.ok((await page()).includes('/landscape.png?v=8'));
  outage = true;
  assert.deepEqual(await card(), neutral); assert.equal((await fetch(`${url}/s/${id}`)).status, 200);
  assert.equal((await fetch(`${url}/api/collectibles/${id}/status`)).status, 503);
  const prepare = async body => { const reply = await fetch(`${url}/api/collectibles/${id}/prepare`, post(body)); return [reply.status, await reply.json()]; };
  assert.equal((await prepare({ address: recipient, amountWei: '5' }))[0], 403);
  assert.deepEqual(await prepare({ address, amountWei: '1' }), [400, { error: 'The minimum is 0.001 ETH.' }]);
  assert.deepEqual(await prepare({ address, amountWei: '5' }), [200, { to: recipient }]);
  // The metadata that goes on IPFS names the cause and never the wallet.
  assert.equal(await pin(await store.get(id)), 'cid');
  const [, { png, metadata }] = pinned;
  // The minted picture is drawn at twice its size and tells this wallet's own year.
  assert.equal(png.readUInt32BE(16), 2160); assert.equal(png.readUInt32BE(20), 2160);
  assert.equal(metadata.external_url, `${publicOrigin}/s/${id}`);
  assert.equal(metadata.name, 'Ink Wrapped 2026 · The Trader');
  const traits = Object.fromEntries(metadata.attributes.map(item => [item.trait_type, item.value]));
  assert.deepEqual([traits.Season, traits.Type, traits.Card, traits.Transactions, traits['Active days'], traits['Longest streak (days)'], traits['Busiest month'], traits['Favourite app']], ['2026', 'The Trader', 'Peak month', 346, 89, 7, 'Sep', 'Velodrome']);
  assert.equal(metadata.attributes.at(-1).trait_type, 'Supports'); assert.match(metadata.description, /346 transactions across 89 active days on Ink in 2026/);
  assert.ok(!JSON.stringify(metadata).includes(address)); assert.match(metadata.description, /St\. Jude Children’s Research Hospital to fight childhood cancer/); assert.equal(metadata.attributes.at(-2).value, 'Childhood cancer');
});

test('a wallet that minted another of its recaps wears the mark on this one too, without an NFT of its own', async t => {
  const store = createSnapshotStore(await dir(t)), publicOrigin = 'https://edition.example';
  let gave = null;
  const mintService = () => ({ config: async () => ({ enabled: true, contract: recipient, chainId: 57073 }), bySnapshot: async () => null });
  const donors = { view: async () => ({ live: true, top: [], latest: [] }), givenBy: async wallet => (wallet.toLowerCase() === address ? gave : null) };
  const url = await open(t, { readReport: async () => report, store, mintService, donors, publicOrigin });
  const live = await (await fetch(url + '/api/wrapped/2026/' + address)).json();
  const { id } = await (await fetch(url + '/api/collectibles/snapshots', post({ ticket: live.ticket, momentId: 'peak' }))).json();
  const status = async () => (await fetch(`${url}/api/collectibles/${id}/status`)).json();
  assert.deepEqual(await status(), { token: null, support: null, revision: '0', shareUrl: `${publicOrigin}/s/${id}?v=0` });
  gave = { totalWei: '3000000000000000', nfts: 3 };
  const after = await status();
  assert.equal(after.token, null, 'no NFT of its own: the recap can still be minted');
  assert.deepEqual(after.support, { confirmed: true, charityName: 'St. Jude Children’s Research Hospital', donationWei: '3000000000000000' });
  assert.equal(after.shareUrl, `${publicOrigin}/s/${id}?v=g3`);
  assert.match(await (await fetch(`${url}/s/${id}`)).text(), /Donated to fight childhood cancer with St\. Jude/);
  donors.givenBy = async () => { throw new Error('offline'); };
  assert.equal((await status()).support, null, 'without the board, the card stays as it was before');
});

test('amounts use exact wei and reject invalid or empty values', () => {
  assert.equal(toWei('0.000000000000000001'), '1'); assert.equal(toWei('2.015'), '2015000000000000000');
  assert.equal(displayEth('5000000000000000'), '0.005'); assert.equal(displayEth('2000000000000000000'), '2');
  for (const invalid of ['0', '0.0', '1e-4', '-2', 'NaN', '', '.1', '0.0000000000000000001', '1000000']) assert.equal(toWei(invalid), null);
});

test('a recap minted in another tab never asks the wallet again', async t => {
  const { CollectibleSession } = await import('../src/collectible-ui.js');
  const previous = globalThis.window;
  globalThis.window = { ethereum: { request: async () => assert.fail('Unexpected wallet request') } };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const session = new CollectibleSession(report, 'peak', () => {}, { id: 'a'.repeat(64) });
  Object.assign(session, { draw: () => {}, config: { enabled: true, mintAvailable: true, priceWei: '1000000000000000', chainId: 57073, contract: recipient }, state: { token: null } });
  session.amount = '0.001'; assert.equal(session.canSubmit(), false, 'Minting needs the connected wallet of the recap');
  const { connect, disconnect } = await import('../src/wallet.js');
  t.after(disconnect);
  const other = '0x' + '3'.repeat(40);
  let account = other;
  const wallet = { name: 'Test', rdns: '', provider: { request: async ({ method }) => method === 'eth_requestAccounts' ? [account] : assert.fail(`Unexpected ${method}`) } };
  await connect(wallet); assert.equal(session.canSubmit(), false, 'Another account cannot mint it');
  account = address; await connect(wallet);
  session.amount = '0.0009'; assert.equal(session.canSubmit(), false);
  session.amount = '0.001'; assert.equal(session.canSubmit(), true);
  session.refresh = async () => { session.state = { token: { tokenId: '4', count: 1 } }; };
  await session.submit(); assert.equal(session.message, ''); assert.equal(session.canSubmit(), false);
  // Minting more is a choice, and each NFT gives at least the price.
  session.mintMore(); session.setQuantity(3);
  assert.equal(session.amount, '0.003'); assert.equal(session.canSubmit(), true); assert.equal(MAX_QUANTITY, SERVER_MAX);
  session.amount = '0.0029'; assert.equal(session.canSubmit(), false);
  // Any number goes, up to the limit of the contract. A larger gift typed by hand stays while it covers them all.
  for (const [asked, kept, amount] of [[7, 7, '0.007'], [300, 300, '0.3'], [301, 300, '0.3'], [0, 300, '0.3'], [2.5, 300, '0.3'], [4, 4, '0.004']]) { session.setQuantity(asked); assert.deepEqual([session.quantity, session.amount], [kept, amount]); }
  session.change({ id: 'mint-amount', value: '0,05' }); session.setQuantity(25);
  assert.deepEqual([session.quantity, session.amount], [25, '0.05']); session.setQuantity(60); assert.equal(session.amount, '0.06');
  assert.equal(session.stepQuantity(1), true); assert.equal(session.quantity, 61); assert.equal(session.stepQuantity(1000), true); assert.equal(session.stepQuantity(1), false); assert.equal(session.quantity, MAX_QUANTITY);
  // Typing: an empty field cannot mint, leaving it brings the number back, and too many becomes the most.
  session.change({ id: 'mint-quantity', value: '' }); assert.equal(session.canSubmit(), false); session.leave({ id: 'mint-quantity' }); assert.deepEqual([session.canSubmit(), session.quantity], [true, 300]);
  session.change({ id: 'mint-quantity', value: '12a' }); assert.equal(session.quantity, 12); session.change({ id: 'mint-quantity', value: '250' }); assert.equal(session.quantity, 250); session.change({ id: 'mint-quantity', value: '450' }); assert.equal(session.quantity, 300);
});

test('removing the collection configuration after deployment cannot silently erase a donation badge',async t=>{
  const directory=await dir(t);
  const store=createSnapshotStore(directory);
  const identity={contract:recipient,chainId:57073};
  await store.bindCollection(null); await store.bindCollection(identity);
  const reopened=createSnapshotStore(directory);
  await reopened.bindCollection(identity);
  await assert.rejects(reopened.bindCollection(null),{status:503});
  await assert.rejects(reopened.bindCollection({...identity,contract:address}),{status:503});
});

test('every wallet or site refusal becomes a sentence someone can act on', async () => {
  const { mintProblem, collectionApi } = await import('../src/collectible-ui.js');
  assert.deepEqual(mintProblem({ code: 4001, message: 'User rejected the request.' }), { cancelled: true, message: 'Cancelled in your wallet.' });
  assert.equal(mintProblem({ code: 'ACTION_REJECTED', message: 'x' }).cancelled, true);
  assert.equal(mintProblem({ code: -32603, message: 'MetaMask Tx Signature: User denied transaction signature.' }).cancelled, true);
  assert.equal(mintProblem({ data: { originalError: { code: 4001 } }, message: 'x' }).cancelled, true);
  assert.match(mintProblem({ code: -32002, message: 'Request already pending' }).message, /already has a request open/);
  assert.equal(mintProblem({ code: -32000, message: 'insufficient funds for gas * price + value: have 1 want 2' }, 'Ink Sepolia').message, 'Not enough ETH on Ink Sepolia for this gift and the network fee.');
  assert.match(mintProblem({ code: 4100, message: 'Unauthorized' }).message, /did not allow this site/);
  assert.match(mintProblem({ code: 4901, message: 'Disconnected' }).message, /not connected to Ink/);
  assert.equal(mintProblem(new Error('')).message, 'The transaction was not sent.');
  assert.equal(mintProblem(new Error('x'.repeat(500))).message.length, 181);
  assert.equal(mintProblem(new Error('Minting is closed for now.')).message, 'Minting is closed for now.');
  // A proxy page in place of the site's JSON is never shown.
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('<!DOCTYPE html><title>502 Bad Gateway</title>', { status: 502, headers: { 'content-type': 'text/html' } });
    await assert.rejects(collectionApi(`${'a'.repeat(64)}/status`), error => error.message === 'The collection is unavailable right now. Try again.' && error.status === 502 && error.path === ':id/status');
    globalThis.fetch = async () => Response.json({ error: 'Minting is closed for now.' }, { status: 409 });
    await assert.rejects(collectionApi('x/prepare', {}), error => error.message === 'Minting is closed for now.' && error.status === 409);
    globalThis.fetch = async () => new Response('', { status: 200 });
    await assert.rejects(collectionApi('config'), error => error.status === 200);
  } finally { globalThis.fetch = original; }
});
