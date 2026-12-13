import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createMintService } from '../server/mint.mjs';
import { createPins, readPinned, upload } from '../server/pins.mjs';

const address = '0x' + '1'.repeat(40), digest = '2'.repeat(64);

test('an inactive collection does not contact a chain or prepare wallet requests', async () => {
  const service = createMintService({ contract: '', fetcher: () => assert.fail('Unexpected RPC call') });
  assert.deepEqual(await service.config(), { enabled: false, mintAvailable: false, contract: null, chainId: 57073, priceWei: '1000000000000000' });
  assert.equal(await service.bySnapshot(digest, address), null);
  await assert.rejects(service.prepare({ snapshotId: digest, address, amountWei: '1000000000000000' }), /activated/);
});

test('invalid inputs never reach the contract', async () => {
  const service = createMintService({ contract: address, fetcher: () => assert.fail('Unexpected RPC call') });
  for (const id of ['0'.repeat(64), 'aa', null]) await assert.rejects(service.bySnapshot(id, address), { status: 400 });
  for (const amountWei of [undefined, 10 ** 15, '0', '1', '999999999999999', '0.1', '1e18', '9'.repeat(78)]) {
    await assert.rejects(service.prepare({ snapshotId: digest, address, amountWei }), { status: 400 });
  }
});

test('the node must prove the network and the exact contract, and a second node takes over', async () => {
  for (const [chainId, reason] of [['0x1', /another network/], ['0xdef1', /contract could not be verified/]]) {
    const asked = new Set(), expected = chainId === '0x1' ? 6 : 2;
    const fetcher = async (url, { body }) => {
      const { id, method } = JSON.parse(body);
      asked.add(url);
      if (url.includes('first')) throw new Error('down');
      return Response.json({ jsonrpc: '2.0', id, result: { eth_chainId: chainId, eth_getCode: '0x00' }[method] });
    };
    const service = createMintService({ contract: address, rpcUrl: 'https://first.example', fetcher });
    await assert.rejects(service.bySnapshot(digest, address), reason);
    assert.equal(asked.size, expected, 'every node is asked until one is on the right network');
  }
});

test('a recap is pinned once, as a JPEG then its metadata, within the hourly limit', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wrapped-pins-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#7132f5' } }).png().toBuffer();
  const sent = [], cid = n => 'bafkrei' + String.fromCharCode(96 + n).repeat(52);
  let down = false;
  const fetcher = async (url, { headers, body }) => {
    assert.equal(url, 'https://uploads.pinata.cloud/v3/files'); assert.equal(headers.authorization, 'Bearer secret'); assert.equal(body.get('network'), 'public');
    if (down) return new Response('no', { status: 500 });
    sent.push(body.get('file'));
    return Response.json({ data: { cid: cid(sent.length) } });
  };
  const options = { jwt: 'secret', directory, fetcher, hourly: 2 }, pin = createPins(options), make = async () => ({ png, site: 'https://wrapped.example', metadata: { name: 'Recap' } });
  assert.deepEqual(await Promise.all([pin(digest, make), pin(digest, make)]), [cid(2), cid(2)]);
  assert.equal(await createPins(options)(digest, () => assert.fail('Already pinned')), cid(2));
  assert.deepEqual(sent.map(file => file.type), ['image/jpeg', 'application/json']);
  assert.deepEqual(JSON.parse(await sent[1].text()), { name: 'Recap', image: `ipfs://${cid(1)}`, image_url: `https://wrapped.example/ipfs/${cid(1)}` });
  // The same bytes stay on our server.
  for (const [n, type] of [[1, 'image/jpeg'], [2, 'application/json']]) assert.deepEqual(await readPinned(cid(n), directory), { type, bytes: Buffer.from(await sent[n - 1].arrayBuffer()) });
  for (const name of [cid(9), '../pins', '']) assert.equal(await readPinned(name, directory), null);
  down = true; t.mock.method(console, 'error', () => {});
  await assert.rejects(pin('3'.repeat(64), make), { status: 503 });
  await assert.rejects(pin('4'.repeat(64), make), { status: 429 });
  assert.equal(createPins({ jwt: '' }), null);
});

test('our own IPFS node can replace Pinata: same files, same local copies, nothing paid', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'wrapped-node-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#7132f5' } }).png().toBuffer();
  const sent = [], cid = n => 'bafybei' + String.fromCharCode(96 + n).repeat(52);
  let down = false;
  const fetcher = async (url, { method, headers, body }) => {
    assert.equal(url, 'http://127.0.0.1:5001/api/v0/add?cid-version=1&pin=true&quieter=true'); assert.equal(method, 'POST'); assert.equal(headers, undefined);
    if (down) return new Response('{"Message":"repo full"}', { status: 500 });
    sent.push(body.get('file'));
    // Kubo answers one JSON line per file.
    return new Response(`{"Name":"${body.get('file').name}","Hash":"${cid(sent.length)}","Size":"${body.get('file').size}"}\n`);
  };
  const pin = createPins({ jwt: '', api: 'http://127.0.0.1:5001/', directory, fetcher }), make = async () => ({ png, site: 'https://wrapped.example', metadata: { name: 'Recap' } });
  assert.equal(await pin(digest, make), cid(2));
  assert.deepEqual(sent.map(file => [file.name, file.type]), [['ink-wrapped-2026.jpg', 'image/jpeg'], ['ink-wrapped-2026.json', 'application/json']]);
  assert.deepEqual(JSON.parse(await sent[1].text()), { name: 'Recap', image: `ipfs://${cid(1)}`, image_url: `https://wrapped.example/ipfs/${cid(1)}` });
  for (const [n, type] of [[1, 'image/jpeg'], [2, 'application/json']]) assert.deepEqual(await readPinned(cid(n), directory), { type, bytes: Buffer.from(await sent[n - 1].arrayBuffer()) });
  down = true; t.mock.method(console, 'error', () => {});
  await assert.rejects(pin('5'.repeat(64), make), { status: 503 });
  await assert.rejects(upload('x.json', 'application/json', Buffer.from('{}'), { api: 'http://127.0.0.1:5001', fetcher: async () => new Response('not json') }), /The IPFS node answered 200/);
  assert.equal(createPins({ jwt: '', api: '' }), null);
});
