import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { END, START } from '../src/season.js';
import { getReport, IndexUnavailableError } from '../server/data.mjs';
import { START_BLOCK } from '../server/index.mjs';
import { makeRpc, receiptFee } from '../server/rpc.mjs';
import { makeNonces } from '../server/nonce.mjs';

const ADDRESS = `0x${'a'.repeat(40)}`;
const OTHER = `0x${'b'.repeat(40)}`;
const TOKEN = `0x${'c'.repeat(40)}`;
const ZERO = `0x${'0'.repeat(40)}`;
const WETH = '0x4200000000000000000000000000000000000006';
const HASH = (suffix) => `0x${Number(suffix).toString(16).padStart(64, '0')}`;
const HEX = (number) => `0x${number.toString(16)}`;
const TOPIC = (value) => `0x${'0'.repeat(24)}${value.slice(2)}`;
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const B1 = START_BLOCK + 1;
const B2 = START_BLOCK + 2;
const B3 = START_BLOCK + 3;
const txHash = HASH(1);
const date = (block) => START + (block - START_BLOCK) * 1_000;
const fakeBlock = (number, timestamp = date(number), hash = HASH(number), tx = []) => ({ height: number, hash, timestamp: new Date(timestamp).toISOString(), tx });
const tx = ({ block = B1, hash = txHash, timestamp = date(block), fee = '20' } = {}) => ({
  hash, block_number: block, timestamp: new Date(timestamp).toISOString(), from: { hash: ADDRESS },
  to: { hash: OTHER, is_contract: true }, fee: fee === null ? null : { type: 'actual', value: fee },
});
const transfer = ({ block = B1, log = 0, from = OTHER, to = ADDRESS, token = TOKEN, transaction = txHash, symbol } = {}) => ({
  timestamp: new Date(date(block)).toISOString(), block_number: block, block_hash: HASH(block),
  transaction_hash: transaction, log_index: log, from: { hash: from }, to: { hash: to },
  token: { address_hash: token, type: 'ERC-20', symbol },
});
const receipt = ({ logs = [], ...overrides } = {}) => ({
  type: '0x2', transactionHash: txHash, blockNumber: HEX(B1), blockHash: HASH(B1),
  from: ADDRESS, to: OTHER, gasUsed: '0x2', effectiveGasPrice: '0x3', l1Fee: '0x4', logs, ...overrides,
});
const page = (items, next = null) => Response.json({ items, next_page_params: next });
const down = () => new Response(null, { status: 503 });

function fixture({
  transactions = () => page([tx()]), transfers = () => page([]),
  blocks = [fakeBlock(START_BLOCK - 1), fakeBlock(START_BLOCK), fakeBlock(B1, date(B1), HASH(B1), [txHash]), fakeBlock(B2), fakeBlock(B3)],
  head = blocks.at(-1), safe = blocks.at(-2), chain = 57_073, rpcReceipts = [receipt()],
  indexed = true, rpcReply,
} = {}) {
  const captured = [];
  const byNumber = new Map(blocks.map((block) => [block.height, block]));
  const toRpc = (block) => block ? { number: HEX(block.height), hash: block.hash, timestamp: HEX(Date.parse(block.timestamp) / 1000), transactions: block.tx } : null;
  const fetcher = async (input, options) => {
    const url = new URL(input);
    captured.push(url);
    if (url.host === 'index.test') {
      if (!indexed) return down();
      if (url.pathname === '/node/api/explorer/blocks') return page([head]);
      if (url.pathname.includes('/blocks/')) return Response.json(byNumber.get(Number(url.pathname.split('/').at(-1))));
      if (url.pathname.endsWith('/transactions')) return transactions(url);
      if (url.pathname.endsWith('/token-transfers')) return transfers(url);
      assert.fail(`Unrecognized index request ${url.pathname}`);
    }
    assert.equal(url.host, 'rpc.test');
    const requests = JSON.parse(options.body);
    const replies = requests.map(({ id, method, params }) => {
      let result;
      if (method === 'eth_chainId') result = HEX(chain);
      if (method === 'eth_syncing') result = false;
      if (method === 'eth_getBlockByNumber') result = toRpc(params[0] === 'safe' ? safe : byNumber.get(Number(params[0])));
      if (method === 'eth_getTransactionReceipt') result = rpcReceipts.find((item) => item.transactionHash === params[0]) ?? null;
      assert.notEqual(result, undefined, method);
      return { jsonrpc: '2.0', id, result: rpcReply ? rpcReply(method, params, result) : result };
    });
    return Response.json(replies.reverse());
  };
  return {
    captured,
    get(options = {}) {
      // Partial histories are counted by the nonce only where a test brings its own archive.
      return getReport(ADDRESS, { fetcher, indexUrl: 'https://index.test/node/api/explorer/', rpcUrl: 'http://rpc.test', now: START + 10_000,
        nonces: () => ({ calendar: async () => null }), ...options });
    },
  };
}

test('safe index cursor, verified receipts and ERC-20 logs from a canonical block', async () => {
  const progress = [];
  const log = { logIndex: '0x0', address: TOKEN, topics: [TRANSFER, TOPIC(OTHER), TOPIC(ADDRESS)], removed: false };
  const f = fixture({
    transactions(url) {
      assert.equal(url.searchParams.get('block_number'), String(B2 + 1));
      assert.equal(url.searchParams.get('filter'), 'from');
      assert.equal(url.searchParams.get('index'), '0');
      return page([tx(), tx()]);
    },
    transfers(url) {
      assert.equal(url.searchParams.get('block_number'), String(B2 + 1));
      return page([transfer({ symbol: 'SAMPLE' }), transfer({ symbol: 'SAMPLE' })]);
    },
    rpcReceipts: [receipt({ logs: [log], operatorFeeScalar: '0x2', operatorFeeConstant: '0x3' })],
  });
  const result = await f.get({ onProgress: (event) => progress.push(event.stage) });
  assert.equal(result.asOfBlock, B2);
  assert.equal(result.end, date(B2) + 1);
  assert.equal(result.source, 'mixed');
  assert.equal(result.gasWei, 413n);
  assert.equal(result.txCount, 1);
  assert.equal(result.tokenTransfers, 1);
  assert.equal(result.incomingTransfers, 1);
  assert.equal(result.outgoingTransfers, 0);
  assert.equal(result.daily[0], 1);
  assert.equal(result.hours[0], 1);
  assert.deepEqual(result.topContracts, [{ address: OTHER, count: 1 }]);
  assert.deepEqual(result.topAssets, [{ address: TOKEN, kind: 'ERC-20', count: 1, symbol: 'SAMPLE' }]);
  assert.deepEqual(result.verification, { transactions: 'rpc', contracts: 'index', fees: 'rpc', transfers: 'rpc', anchor: 'rpc' });
  assert.deepEqual(progress, ['rpc', 'index', 'index', 'index', 'verify']);
});

test('pruned receipts keep indexed history, fee provenance and canonical block membership', async () => {
  const result = await fixture({ transfers: () => page([transfer()]), rpcReceipts: [] }).get();
  assert.equal(result.txComplete, true);
  assert.equal(result.transfersComplete, true);
  assert.equal(result.feeComplete, true);
  assert.equal(result.gasWei, 20n);
  assert.equal(result.verification.transactions, 'mixed');
  assert.equal(result.verification.transfers, 'mixed');
  assert.equal(result.verification.fees, 'index');
});

test('a wrong-chain or disagreeing RPC leaves an indexed report', async () => {
  for (const options of [{ chain: 1 }, { safe: fakeBlock(B2, date(B2), HASH(B2 + 99)) }]) {
    const result = await fixture(options).get();
    assert.equal(result.source, 'index');
    assert.equal(result.verification.anchor, 'index');
    assert.equal(result.txCount, 1);
  }
  const changing = await fixture({ rpcReply(method, params, value) {
    return method === 'eth_getBlockByNumber' && params[0] === HEX(B2) ? { ...value, hash: HASH(B2 + 99) } : value;
  } }).get();
  assert.equal(changing.source, 'index');
  assert.equal(changing.verification.anchor, 'index');
});

test('a mismatching canonical receipt log or unconfirmed block membership cannot be counted', async () => {
  const result = await fixture({ transfers: () => page([transfer()]) }).get();
  assert.equal(result.transfersComplete, false);
  assert.equal(result.tokenTransfers, 0);
  assert.equal(result.verification.transfers, null);
  const txConflict = await fixture({ transactions: () => page([tx({ hash: HASH(2) })]) }).get();
  assert.equal(txConflict.txComplete, false);
  assert.equal(txConflict.txCount, 0);
});

test('canonical WETH deposit and withdrawal events are classified like their indexed mint and burn rows', async () => {
  const result = await fixture({
    transfers: () => page([
      transfer({ from: ZERO, to: ADDRESS, token: WETH }),
      transfer({ log: 1, from: ADDRESS, to: ZERO, token: WETH }),
    ]),
    rpcReceipts: [receipt({ logs: [
      { logIndex: '0x0', address: WETH, topics: ['0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c', TOPIC(ADDRESS)] },
      { logIndex: '0x1', address: WETH, topics: ['0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65', TOPIC(ADDRESS)] },
    ] })],
  }).get();
  assert.equal(result.transfersComplete, true);
  assert.equal(result.verification.transfers, 'rpc');
  assert.equal(result.tokenTransfers, 2);
  assert.equal(result.incomingTransfers, 1);
  assert.equal(result.outgoingTransfers, 1);
});

test('missing fee components are unknown, while OP deposits and documented zero operator fees are exact', async () => {
  assert.equal(receiptFee(receipt()), 10n);
  assert.equal(receiptFee(receipt({ type: '0x7e', l1Fee: undefined })), 0n);
  assert.equal(receiptFee(receipt({ type: '0x7d' })), null);
  assert.equal(receiptFee(receipt({ l1Fee: undefined })), null);
  assert.equal(receiptFee(receipt({ operatorFeeScalar: '0x2' })), null);
  const report = await fixture({ rpcReceipts: [receipt({ l1Fee: undefined })] }).get();
  assert.equal(report.gasWei, 20n);
  assert.equal(report.feeComplete, false);
  assert.equal(report.verification.fees, 'index');
});

test('index outages distinguish an initial failure from partial pages and missing transfers', async () => {
  await assert.rejects(fixture({ indexed: false }).get(), IndexUnavailableError);
  await assert.rejects(fixture({ transactions: down }).get(), IndexUnavailableError);
  const result = await fixture({
    transactions: (url) => url.searchParams.get('index') === '0' ? page([tx()], { block_number: B1, index: 1 }) : down(),
    transfers: down,
  }).get();
  assert.equal(result.txCount, 1);
  assert.equal(result.txComplete, false);
  assert.equal(result.feeComplete, false);
  assert.equal(result.transfersComplete, false);
  assert.equal(result.nftTransfers, null);
});

test('a canonical cutoff does not prove that indexed empty history is exhaustive on-chain', async () => {
  const result = await fixture({ transactions: () => page([]) }).get();
  assert.equal(result.source, 'mixed');
  assert.equal(result.verification.anchor, 'rpc');
  assert.equal(result.verification.transactions, 'index');
  assert.equal(result.verification.transfers, 'index');
  assert.equal(result.txCount, 0);
  assert.equal(result.txComplete, true);
});

test('the first block of 2026 is included and the RPC edge closes the season without the index timestamp lookup', async () => {
  const closingNumber = START_BLOCK + 31_536_000;
  const before = fakeBlock(closingNumber - 1, END - 1_000, HASH(closingNumber - 1), [HASH(3)]);
  const closing = fakeBlock(closingNumber, END);
  const first = fakeBlock(START_BLOCK, START, HASH(START_BLOCK), [txHash]);
  const older = fakeBlock(START_BLOCK - 1, START - 1_000);
  const f = fixture({
    blocks: [older, first, before, closing], safe: closing,
    transactions(url) {
      assert.equal(url.searchParams.get('block_number'), String(closingNumber));
      return page([tx({ block: before.height, hash: HASH(3), timestamp: END - 1_000 }), tx({ block: START_BLOCK }), tx({ block: older.height, hash: HASH(2) })], { block_number: older.height, index: 2 });
    }, rpcReceipts: [],
  });
  const result = await f.get({ now: END + 1_000 });
  assert.equal(result.end, END);
  assert.equal(result.asOfBlock, before.height);
  assert.equal(result.txCount, 2);
  assert.equal(result.txComplete, true);
  assert.equal(result.first, START);
  assert.equal(result.last, END - 1_000);
  assert.equal(result.verification.anchor, 'rpc');
  assert.equal(f.captured.some((url) => url.pathname === '/node/api'), false);

  const indexFallback = await fixture({
    blocks: [older, first, before, closing], chain: 1,
    transactions: () => page([tx({ block: before.height, hash: HASH(3), timestamp: END - 1_000 })]),
  }).get({ now: END + 1_000 });
  assert.equal(indexFallback.end, END);
  assert.equal(indexFallback.asOfBlock, before.height);
  assert.equal(indexFallback.verification.anchor, 'index');
});

test('the local RPC bisects consecutive blocks when the one-second timestamp estimate misses the boundary', async () => {
  const offsets = [1, 2, 3, 6, 7, 8, 9, 12];
  const base = START_BLOCK + 100;
  const signal = new AbortController().signal;
  const seen = [];
  const rpc = makeRpc('http://rpc.test', async (_, options) => {
    const calls = JSON.parse(options.body);
    return Response.json(calls.map(({ id, params }) => {
      const number = Number(params[0]);
      seen.push(number);
      return { id, result: { number: HEX(number), hash: HASH(number), transactions: [],
        timestamp: HEX(START / 1000 + offsets[number - base]) } };
    }));
  }, signal);
  const boundary = await rpc.before(START + 6_000, {
    number: base, timestamp: START + 1_000,
  }, { number: base + 7, timestamp: START + 12_000 });
  assert.equal(boundary.previous.number, base + 2);
  assert.equal(boundary.next.number, base + 3);
  assert.ok(seen.length > 2);
});

test('a wallet too busy to read in full gets its exact count, days and first transaction from the nonce', async () => {
  const DAY_BLOCKS = 86_400, D2 = START_BLOCK + 2 * DAY_BLOCKS + 5;
  const blocks = [fakeBlock(START_BLOCK - 1), fakeBlock(START_BLOCK), fakeBlock(D2 - 1), fakeBlock(D2), fakeBlock(D2 + 1)];
  const firstDay = [104, 103, 102, 101, 100].map(n => tx({ block: START_BLOCK + n, hash: HASH(200 + n) }));
  const transactions = (url) => {
    const cursor = Number(url.searchParams.get('block_number'));
    if (cursor === D2 + 1) return page([tx({ block: D2, hash: HASH(101) }), tx({ block: D2 - 1, hash: HASH(102) })], { block_number: D2 - 2, index: 0 });
    if (cursor === START_BLOCK + DAY_BLOCKS) return page(firstDay, { block_number: START_BLOCK + 99, index: 0 });
    assert.fail(`Unexpected cursor ${cursor}`);
  };
  // 10 before the season, 5 on 1 January, none on the 2nd and 2 on the 3rd.
  const nonce = block => block < START_BLOCK ? 10 : block < START_BLOCK + DAY_BLOCKS ? 15 : block < START_BLOCK + 2 * DAY_BLOCKS ? 15 : 17;
  const asked = [];
  const archiveFetcher = async (input, options) => {
    assert.equal(new URL(input).host, 'archive.test');
    const calls = JSON.parse(options.body);
    return Response.json(calls.map(({ id, method, params }) => {
      assert.equal(method, 'eth_getTransactionCount');
      assert.equal(params[0], ADDRESS);
      asked.push(Number(params[1]));
      return { jsonrpc: '2.0', id, result: HEX(nonce(Number(params[1]))) };
    }));
  };
  const options = { now: date(D2) + 60_000, maxPages: 1, verificationLimit: 0, archiveUrl: 'http://archive.test', archiveFetcher };
  const f = fixture({ blocks, transactions, head: blocks.at(-1), safe: blocks.at(-2) });
  const result = await f.get({ ...options, nonces: (url, fetcher, signal) => makeNonces(url, fetcher, signal) });
  assert.equal(result.txComplete, false);
  assert.equal(result.txExact, true);
  assert.equal(result.txCount, 7);
  assert.equal(result.txSeen, 2);
  assert.deepEqual(result.daily.slice(0, 4), [5, 0, 2, 0]);
  assert.equal(result.activeDays, 2);
  assert.equal(result.streak, 1);
  assert.deepEqual(result.peakDay, { timestamp: START, count: 5 });
  assert.equal(result.opening.timestamp, date(START_BLOCK + 100));
  assert.equal(result.first, date(START_BLOCK + 100));
  // The latest transactions cover one of the two active days, enough for the clock.
  assert.equal(result.hours.reduce((sum, n) => sum + n, 0), 2);
  assert.deepEqual(asked, [START_BLOCK - 1, START_BLOCK + DAY_BLOCKS - 1, START_BLOCK + 2 * DAY_BLOCKS - 1, D2]);

  // Settled boundaries are read once per wallet.
  const memory = new Map();
  const shared = (url, fetcher, signal) => makeNonces(url, fetcher, signal, memory);
  const later = { ...options, now: date(D2 + 4_000) + 60_000 };
  const moved = [fakeBlock(START_BLOCK - 1), fakeBlock(START_BLOCK), fakeBlock(D2 + 3_999), fakeBlock(D2 + 4_000), fakeBlock(D2 + 4_001)];
  const shifted = (url) => Number(url.searchParams.get('block_number')) === D2 + 4_001
    ? page([tx({ block: D2 + 4_000, hash: HASH(101) }), tx({ block: D2, hash: HASH(102) })], { block_number: D2 - 1, index: 0 }) : transactions(url);
  await fixture({ blocks: moved, transactions: shifted, head: moved.at(-1), safe: moved.at(-2) }).get({ ...later, nonces: shared });
  asked.length = 0;
  await fixture({ blocks: moved, transactions: shifted, head: moved.at(-1), safe: moved.at(-2) }).get({ ...later, nonces: shared });
  assert.deepEqual(asked, [START_BLOCK + 2 * DAY_BLOCKS - 1, D2 + 4_000].filter(block => block > D2 + 4_000 - 3_600));
});

test('without an answer from the archive, a partial history keeps lower bounds and no clock from a short sample', async () => {
  const D2 = START_BLOCK + 2 * 86_400 + 5;
  const blocks = [fakeBlock(START_BLOCK - 1), fakeBlock(START_BLOCK), fakeBlock(D2 - 1), fakeBlock(D2), fakeBlock(D2 + 1)];
  const result = await fixture({
    blocks, head: blocks.at(-1), safe: blocks.at(-2),
    transactions: () => page([tx({ block: D2, hash: HASH(101) }), tx({ block: D2 - 1, hash: HASH(102) })], { block_number: D2 - 2, index: 0 }),
  }).get({ now: date(D2) + 60_000, maxPages: 1, verificationLimit: 0, archiveUrl: 'http://archive.test',
    archiveFetcher: async () => new Response('{"error":"rate limited"}', { status: 429 }), nonces: (url, fetcher, signal) => makeNonces(url, fetcher, signal, new Map(), 1) });
  assert.equal(result.txComplete, false);
  assert.equal(result.txExact, undefined);
  assert.equal(result.txCount, 2);
  assert.equal(result.hours, null);
});

test('a past season is counted month by month, in a handful of reads', async () => {
  const opening = 1_000_000, start = Date.UTC(2025, 0), march = (Date.UTC(2025, 2, 10) - start) / 1000;
  const feb = opening + (Date.UTC(2025, 1) - start) / 1000, mar = opening + (Date.UTC(2025, 2) - start) / 1000;
  const nonce = block => block < opening ? 3 : block < feb ? 7 : block < mar ? 7 : 12;
  const asked = [];
  const nonces = makeNonces('http://archive.test', async (_, options) => Response.json(JSON.parse(options.body).map(({ id, params }) => {
    asked.push(Number(params[1]));
    return { jsonrpc: '2.0', id, result: HEX(nonce(Number(params[1]))) };
  })), new AbortController().signal);
  const result = await nonces.calendar(ADDRESS, { start, openingBlock: opening, days: 365, monthly: true }, { number: opening + march, timestamp: start + march * 1000 });
  assert.deepEqual(result, { months: [4, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0], total: 9 });
  assert.deepEqual(asked, [opening - 1, feb - 1, mar - 1, opening + march]);
});
