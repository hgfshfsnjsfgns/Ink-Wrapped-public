import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createGate } from '../server/gate.mjs';
import { createWrappedServer } from '../server/http.mjs';
import { IndexUnavailableError, OFFICIAL_INDEX, makeIndex } from '../server/index.mjs';
import { createNodes, nodeList, PUBLIC_NODES, serverHealth } from '../server/nodes.mjs';
import { makeNonces } from '../server/nonce.mjs';
import { makeRpc } from '../server/rpc.mjs';

const urls = ['https://one.test', 'https://two.test', 'https://three.test'];
const never = new AbortController().signal;
test.beforeEach(t => t.mock.method(console, 'warn', () => {}));

/** Nodes of a network, each with its own way to fail. */
function network(behaviour, answer = () => '0x5') {
  const asked = [];
  const fetcher = async (url, { body, signal }) => {
    const calls = JSON.parse(body), list = Array.isArray(calls) ? calls : [calls], way = behaviour[new URL(url).hostname.split('.')[0]];
    asked.push(new URL(url).hostname.split('.')[0]);
    if (way === 'down') throw new TypeError('fetch failed');
    if (way === 'hangs') await new Promise((_, reject) => {
      const socket = setInterval(() => {}, 1_000); // A real connection keeps the process alive.
      signal.addEventListener('abort', () => { clearInterval(socket); reject(signal.reason); }, { once: true });
    });
    if (way === 'limited') return new Response('slow down', { status: 429, headers: { 'retry-after': '40' } });
    if (way === 'html') return new Response('<html>', { status: 200 });
    const rows = list.map(({ id, method, params }, at) => {
      if (method === 'eth_chainId') return { id, result: way === 'elsewhere' ? '0x1' : '0xdef1' };
      if (way === 'refuses') return { id, error: { code: -32602, message: 'block range greater than 1000 max' } };
      if (way === 'reverts') return { id, error: { code: 3, message: 'execution reverted' } };
      if (way === 'half' && at % 2) return { id, error: { code: -32000, message: 'missing trie node' } };
      return { id, result: answer(method, params, url) };
    });
    return Response.json(Array.isArray(calls) ? rows.reverse() : rows[0], { status: rows.every(row => row.error) && way === 'refuses' ? 400 : 200 });
  };
  return { asked, fetcher };
}
const ask = { method: 'eth_getTransactionCount', params: [] };

test('public nodes back up a public address, never a local one', () => {
  assert.deepEqual(nodeList('http://127.0.0.1:8545', 57073), ['http://127.0.0.1:8545']);
  assert.deepEqual(nodeList('https://rpc-gel.inkonchain.com', 57073), PUBLIC_NODES[57073]);
  assert.deepEqual(nodeList(' https://mine.test , https://rpc-gel.inkonchain.com', 1).slice(0, 3), ['https://mine.test', 'https://rpc-gel.inkonchain.com', PUBLIC_NODES[1][0]]);
  assert.ok(PUBLIC_NODES[57073].length >= 4 && PUBLIC_NODES[1].length >= 3);
});

for (const way of ['down', 'limited', 'html', 'hangs', 'elsewhere']) {
  test(`a node that is ${way} is replaced, then left alone`, async () => {
    const { asked, fetcher } = network({ one: way });
    const nodes = createNodes(urls, { fetcher, chainId: 57073, timeout: 80 });
    assert.equal(await nodes.rpc('eth_blockNumber', []), '0x5');
    assert.deepEqual(await nodes.batch([ask, ask]), ['0x5', '0x5']);
    const before = asked.length;
    await nodes.rpc('eth_blockNumber', []);
    assert.deepEqual(asked.slice(before), ['two']);
  });
}

test('a server that goes silent in the middle of its reply is left on time, even while memory is cleaned', async t => {
  const { createServer } = await import('node:http');
  const { setFlagsFromString } = await import('node:v8');
  const { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const clean = runInNewContext('gc'), timer = setInterval(() => clean(), 20);
  const mute = createServer((_, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('[{'); });
  mute.listen(0, '127.0.0.1');
  await once(mute, 'listening');
  t.after(() => { clearInterval(timer); mute.closeAllConnections(); mute.close(); });
  const leave = new AbortController(), started = Date.now();
  const nodes = () => createNodes([`http://127.0.0.1:${mute.address().port}`], { fetcher: (...call) => fetch(...call), chainId: 57073, timeout: 300 });
  const all = await Promise.all(Array.from({ length: 20 }, () => nodes().batch([ask], AbortSignal.any([leave.signal, AbortSignal.timeout(60_000)]))));
  assert.ok(all.every(values => values[0] === null));
  assert.ok(Date.now() - started < 3_000);
});

test('a node rests longer each time it fails, keeps the pause it asked for and comes back', async () => {
  const behaviour = { one: 'limited' };
  let clock = 1e12;
  const { asked, fetcher } = network(behaviour);
  const nodes = createNodes(urls, { fetcher, chainId: 57073, now: () => clock });
  const health = () => serverHealth(fetcher, () => clock)[0];
  await nodes.rpc('eth_blockNumber', []);
  assert.equal(health().resting, 40, 'the retry-after of the node');
  behaviour.one = 'down'; clock += 41_000;
  await nodes.rpc('eth_blockNumber', []);
  assert.equal(health().resting, 15);
  behaviour.one = ''; clock += 16_000; asked.length = 0;
  await nodes.rpc('eth_blockNumber', []);
  assert.deepEqual(asked, ['one', 'one'], 'its network is checked, then it answers');
  assert.equal(health().failures, 0);
});

test('a refusal in words moves on without resting the node, and a revert is final', async () => {
  const refuses = network({ one: 'refuses' });
  const nodes = createNodes(urls, { fetcher: refuses.fetcher, chainId: 57073 });
  assert.equal(await nodes.rpc('eth_getLogs', []), '0x5');
  assert.ok(serverHealth(refuses.fetcher).every(server => !server.resting));
  const reverts = network({ one: 'reverts' });
  await assert.rejects(createNodes(urls, { fetcher: reverts.fetcher, chainId: 57073 }).rpc('eth_call', []), { reason: 'reverted' });
  assert.ok(!reverts.asked.includes('two'));
});

test('what one node leaves empty is asked to the next, and only that', async () => {
  const sizes = [], { fetcher } = network({ one: 'half' }, (_, params) => params[0]);
  const counted = (url, options) => { const calls = JSON.parse(options.body); if (calls[0].method !== 'eth_chainId') sizes.push([url, calls.length]); return fetcher(url, options); };
  const commands = Array.from({ length: 5 }, (_, at) => ({ method: 'eth_getTransactionCount', params: [`0x${at}`] }));
  assert.deepEqual(await createNodes(urls, { fetcher: counted, chainId: 57073 }).batch(commands), ['0x0', '0x1', '0x2', '0x3', '0x4']);
  assert.deepEqual(sizes, [[urls[0], 5], [urls[1], 2]]);
});

test('with every node down the caller gets nothing, quickly, and a reader that leaves blames nobody', async () => {
  const { fetcher } = network({ one: 'down', two: 'down', three: 'down' });
  const nodes = createNodes(urls, { fetcher, chainId: 57073 });
  await assert.rejects(nodes.rpc('eth_blockNumber', []), { reason: 'silent' });
  assert.deepEqual(await nodes.batch([ask]), [null]);
  const slow = network({ one: 'hangs' }), leave = new AbortController();
  const pending = createNodes([urls[0]], { fetcher: slow.fetcher, chainId: 57073 }).batch([ask], leave.signal);
  setTimeout(() => leave.abort(), 10);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(serverHealth(slow.fetcher)[0].failures, 0);
});

test('a batch respects the size each node accepts', async () => {
  const sizes = [];
  const fetcher = async (url, { body }) => {
    const calls = JSON.parse(body);
    if (url.includes('gel') || url.includes('publicnode')) throw new Error('down');
    sizes.push(calls.length);
    return Response.json(calls.map(({ id, method }) => ({ id, result: method === 'eth_chainId' ? '0xdef1' : '0x1' })));
  };
  const values = await createNodes(PUBLIC_NODES[57073], { fetcher, chainId: 57073 }).batch(Array.from({ length: 30 }, () => ask));
  assert.equal(values.filter(value => value === '0x1').length, 30);
  assert.deepEqual(sizes, [1, 20, 10]);
});

test('the safe block skips a node that is syncing and one stuck in the past', async () => {
  const head = 1_790_000_000;
  const block = seconds => ({ number: '0x64', hash: `0x${'1'.repeat(64)}`, timestamp: `0x${seconds.toString(16)}`, transactions: [] });
  const fetcher = async (url, { body }) => Response.json(JSON.parse(body).map(({ id, method }) => ({ id, result: {
    eth_chainId: '0xdef1', eth_syncing: url.includes('one') ? { currentBlock: '0x1' } : false, eth_getBlockByNumber: block(url.includes('two') ? head - 9_000 : head),
  }[method] })));
  const rpc = makeRpc(urls.join(), fetcher, never);
  assert.equal((await rpc.safe()).timestamp, (head - 9_000) * 1000);
  assert.equal((await rpc.safe(value => value.timestamp > (head - 600) * 1000)).timestamp, head * 1000);
});

test('the day-by-day count survives the loss of the archive node', async () => {
  const { fetcher } = network({ one: 'down' }, (_, [, block]) => `0x${Math.floor(Number(block) / 86_400).toString(16)}`);
  const start = Date.UTC(2026, 0, 1), openingBlock = 86_400 * 10;
  const found = await makeNonces(urls.join(), fetcher, never, new Map(), 1).calendar('0xabc', { start, openingBlock, days: 365 }, { number: openingBlock + 3 * 86_400 + 5, timestamp: start + (3 * 86_400 + 5) * 1000 });
  assert.equal(found.total, 4);
});

test('the official index takes over, under its own path, and is spared when its allowance runs out', async () => {
  const block = { height: 9, hash: `0x${'1'.repeat(64)}`, timestamp: '2026-01-02T00:00:00Z' }, asked = [];
  let left = 100;
  const fetcher = async input => {
    const url = new URL(input); asked.push(url.hostname + url.pathname);
    if (url.hostname === 'index.test') return new Response('{}', { status: 429, headers: { 'retry-after': '20' } });
    return Response.json({ items: [block] }, { headers: { 'x-ratelimit-remaining': String(left), 'x-ratelimit-reset': '30000' } });
  };
  const read = (signal = never) => makeIndex(`https://index.test/api/explorer,${OFFICIAL_INDEX}`, fetcher, signal).head();
  assert.equal((await read()).number, 9);
  assert.deepEqual(asked, ['index.test/api/explorer/blocks', 'explorer.inkonchain.com/api/v2/blocks']);
  left = 2; asked.length = 0;
  await read();
  assert.deepEqual(asked, ['explorer.inkonchain.com/api/v2/blocks'], 'the first index is still resting');
  assert.equal(serverHealth(fetcher)[1].resting, 30);
  asked.length = 0;
  await assert.rejects(read(AbortSignal.timeout(40)), { name: 'AbortError' });
  assert.deepEqual(asked, [], 'with no allowance left anywhere, the call waits instead of insisting');
  const down = makeIndex('https://index.test,https://other.test/api/v2', async () => { throw new Error('down'); }, never);
  await assert.rejects(down.head(), IndexUnavailableError);
});

test('an old copy is refused, and an index that drags is overtaken', async () => {
  const block = number => ({ height: number, hash: `0x${'1'.repeat(64)}`, timestamp: '2026-01-02T00:00:00Z' });
  const old = async url => url.includes('one') ? Response.json({ items: [block(1)] }, { headers: { 'x-ink-data-status': 'stale' } }) : Response.json({ items: [block(9)] });
  assert.equal((await makeIndex('https://one.test,https://two.test', old, never).head()).number, 9);
  const slow = async (url, { signal }) => { if (url.includes('one')) await wait(60_000, null, { signal }); return Response.json({ items: [block(9)] }); };
  const started = Date.now(), leave = new AbortController();
  assert.equal((await makeIndex('https://one.test,https://two.test', slow, leave.signal).head()).number, 9);
  assert.ok(Date.now() - started < 2_500);
  leave.abort();
});

test('a busy history read in stretches is the same as page by page, and an unfinished one never has a hole', async () => {
  const opening = 33_727_189, start = Date.UTC(2026, 0, 1), top = opening + 400_000, account = `0x${'a'.repeat(40)}`;
  // Uneven on purpose: crowded at the start and the end of the season, with several rows in one block.
  const blocks = Array.from({ length: 900 }, (_, n) => top - (n < 300 ? n * 20 : n < 500 ? 6_000 + (n - 300) * 1_500 : 306_000 + Math.floor((n - 500) / 3) * 500));
  const row = (block, n) => ({ hash: `0x${n.toString(16).padStart(64, '0')}`, block_number: block, timestamp: new Date(start + (block - opening) * 1000).toISOString(), n });
  const rows = [...blocks.map(row), row(opening - 5, 900)];
  const fetcher = async input => {
    const query = new URL(input).searchParams, block = Number(query.get('block_number')), index = Number(query.get('index'));
    const from = query.has('n') ? Number(query.get('n')) + 1 : rows.findIndex(item => item.block_number < block || index < 0), items = from < 0 ? [] : rows.slice(from, from + 100);
    return Response.json({ items, next_page_params: from >= 0 && from + 100 < rows.length ? { block_number: items.at(-1).block_number, index: 0, n: items.at(-1).n } : null });
  };
  const read = (parallel, maxPages) => makeIndex('https://index.test', fetcher, never).scan('transactions', account, { number: top }, start + 400_001_000, { start, openingBlock: opening, maxPages, parallel, onPage() {} });
  const [one, many] = [await read(false, 12), await read(true, 12)];
  assert.deepEqual([one.complete, many.complete, one.rows.length], [true, true, 900]);
  assert.deepEqual(many.rows.map(item => item.item.n), one.rows.map(item => item.item.n));
  const part = await read(true, 4);
  assert.equal(part.complete, false);
  assert.ok(part.rows.length >= 300);
  assert.deepEqual(part.rows.map(item => item.item.n), one.rows.slice(0, part.rows.length).map(item => item.item.n));
});

test('a gate runs a few at a time, in order, and people can leave the line', async () => {
  const gate = createGate(2, 2), order = [], ahead = [], release = [];
  const task = name => () => new Promise(resolve => { order.push(name); release.push(resolve); });
  const leave = new AbortController();
  const jobs = [gate.run(task('a')), gate.run(task('b')), gate.run(task('c'), { signal: leave.signal }).catch(error => error.name), gate.run(task('d'), { onWait: n => ahead.push(n) })];
  assert.equal(gate.full, true);
  leave.abort();
  assert.equal(await jobs[2], 'AbortError');
  assert.deepEqual(ahead, [1, 0]);
  release[0]();
  await jobs[0]; await wait(1);
  assert.deepEqual(order, ['a', 'b', 'd']);
  release[1](); release[2]();
  await Promise.all(jobs);
  assert.deepEqual([gate.active, gate.waiting], [0, 0]);
});

test('the page asks again by itself when the line is full', async t => {
  const { fetchReport } = await import('../src/api.js');
  const stages = [], { location, fetch: real } = globalThis;
  let calls = 0;
  globalThis.location = { origin: 'http://page.test' };
  globalThis.fetch = async () => ++calls < 3 ? new Response('{}', { status: 429, headers: { 'retry-after': '0' } }) : new Response('{}', { status: 503 });
  t.after(() => { globalThis.fetch = real; globalThis.location = location; });
  await assert.rejects(fetchReport(wallet(1), { onProgress: event => stages.push(event.stage) }), /unavailable/);
  assert.deepEqual([calls, stages], [3, ['queue', 'queue']]);
});

async function open(t, options) {
  const server = createWrappedServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const wallet = n => `0x${(n + 1).toString(16).padStart(40, '5')}`;

test('a crowd waits in line and everyone is served, with their place shown', async t => {
  let running = 0, most = 0;
  const origin = await open(t, { readReport: async () => { most = Math.max(most, ++running); await wait(80); running -= 1; return { txCount: 1 }; } });
  const replies = await Promise.all(Array.from({ length: 60 }, async (_, n) => {
    const reply = await fetch(`${origin}/api/wrapped/2026/${wallet(n)}`, { headers: { accept: 'application/x-ndjson' } });
    return (await reply.text()).trim().split('\n').map(line => JSON.parse(line));
  }));
  assert.ok(replies.every(events => events.at(-1).type === 'report'));
  assert.ok(replies.some(events => events[0].stage === 'queue' && events[0].ahead > 10));
  assert.equal(most, 10);
  const health = await (await fetch(`${origin}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.deepEqual(health.recaps, { running: 0, waiting: 0, saved: 60 });
});

test('one visitor cannot take every place', async t => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const origin = await open(t, { readReport: async () => { await held; return { txCount: 1 }; } });
  const read = (n, visitor) => fetch(`${origin}/api/wrapped/2026/${wallet(n)}`, { headers: { 'cf-connecting-ip': visitor, accept: 'application/x-ndjson' } });
  const first = await Promise.all(Array.from({ length: 6 }, (_, n) => read(n, '203.0.113.1')));
  assert.ok(first.every(reply => reply.status === 200));
  const refused = await read(50, '203.0.113.1');
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('retry-after'), '10');
  assert.equal((await read(0, '203.0.113.1')).status, 200, 'a recap already being read can be joined');
  assert.equal((await read(51, '203.0.113.2')).status, 200);
  release();
  await Promise.all(first.map(reply => reply.text()));
  assert.equal((await read(50, '203.0.113.1')).status, 200);
});

const INK_RPC = 'https://inkexplorer.xyz/api/rpc', INK_INDEX = 'https://inkexplorer.xyz/api/explorer';

test('Ink Explorer answers first, and its node is never asked for history it may have dropped', async () => {
  const asked = [];
  const fetcher = async (url, { body }) => {
    const calls = [JSON.parse(body)].flat(), one = !body.startsWith('[');
    for (const { method } of calls) if (method !== 'eth_chainId') asked.push(`${url === INK_RPC ? 'ink' : 'other'} ${method}`);
    const rows = calls.map(({ id, method }) => ({ id, result: method === 'eth_chainId' ? '0xdef1' : method === 'eth_getBlockByHash' && url === INK_RPC ? null : '0x1' }));
    return Response.json(one ? rows[0] : rows);
  };
  const nodes = createNodes([INK_RPC, ...urls], { fetcher, chainId: 57073 });
  const mixed = [{ method: 'eth_getBlockByNumber', params: ['0x5', false] }, { method: 'eth_getTransactionReceipt', params: ['0x9'] }, { method: 'eth_getTransactionCount', params: ['0xabc', '0x5'] }, { method: 'eth_getTransactionCount', params: ['0xabc', 'latest'] }, { method: 'eth_getBlockByHash', params: ['0x9', false] }];
  assert.deepEqual(await nodes.batch(mixed), ['0x1', '0x1', '0x1', '0x1', '0x1']);
  assert.deepEqual(asked, ['ink eth_getBlockByNumber', 'ink eth_getTransactionCount', 'ink eth_getBlockByHash', 'other eth_getTransactionReceipt', 'other eth_getTransactionCount', 'other eth_getBlockByHash']);
  asked.length = 0;
  await nodes.rpc('eth_call', [{}, 'latest']);
  await nodes.rpc('eth_getLogs', [{}]);
  assert.deepEqual(asked, ['ink eth_call', 'other eth_getLogs'], 'an empty list of logs from a node without them would pass for an answer');
});

test('the visitors of Ink Explorer keep their share of its index', async () => {
  const served = {}, block = { height: 9, hash: `0x${'1'.repeat(64)}`, timestamp: '2026-01-02T00:00:00Z' };
  const fetcher = async input => { const { hostname } = new URL(input); served[hostname] = (served[hostname] ?? 0) + 1; return Response.json({ ...block, height: Number(input.match(/blocks\/(\d+)/)[1]) }); };
  const index = makeIndex(`${INK_INDEX},${OFFICIAL_INDEX}`, fetcher, never);
  for (let number = 1; number <= 130; number++) assert.equal((await index.at(number)).number, number);
  assert.deepEqual(served, { 'inkexplorer.xyz': 110, 'explorer.inkonchain.com': 20 });
  assert.ok(serverHealth(fetcher)[0].resting > 50);
  served['inkexplorer.xyz'] = 0;
  await Promise.all(Array.from({ length: 12 }, (_, at) => index.at(500 + at)));
  assert.equal(served['inkexplorer.xyz'], 0, 'late replies do not end the pause');
});
