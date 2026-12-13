import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { END, START, demoReport, summarizeTransactions, summarizeTransfers } from '../src/season.js';
import { getDemoComparison, getMemories, getRibbon } from '../src/memories.js';
import { getComparison } from '../server/data.mjs';
import { PREVIOUS_START_BLOCK } from '../server/index.mjs';

const address = `0x${'a'.repeat(40)}`;
const other = `0x${'b'.repeat(40)}`;
const token = `0x${'c'.repeat(40)}`;
const txn = `0x${'d'.repeat(64)}`;
const priorStart = Date.UTC(2025, 0);
const emptyTx = () => summarizeTransactions({ rows: [], complete: true }, 'index');
const asset = (timestamp, from = other, kind = 'ERC-721') => ({ timestamp, kind, from, to: address, token, transaction: txn, logIndex: 0 });

function receiver(rows, complete = true) {
  return { address, start: START, end: Date.UTC(2026, 3), ...emptyTx(), ...summarizeTransfers({ rows, pages: 1, complete }, address, 'index') };
}

test('receiver gets their received NFT as the opening, shareable moment and independently dated incoming ribbon', () => {
  const report = receiver([asset(Date.UTC(2026, 0, 2), address), asset(Date.UTC(2026, 2, 1))]);
  const [moment] = getMemories(report);
  assert.equal(moment.id, 'receipt');
  assert.equal(moment.label, 'NFT received');
  assert.match(moment.detail, /1 Mar 2026/);
  assert.equal(moment.metrics[0].value, '1');
  assert.equal(moment.metrics[1].value, '1');
  assert.equal(moment.links[0].href, `https://inkexplorer.xyz/tx/${txn}`);
  const ribbon = getRibbon(report);
  assert.equal(ribbon.basis, 'incoming');
  assert.deepEqual(ribbon.peaks, [0, 2]);
  assert.deepEqual(ribbon.months.slice(0, 4), [
    { count: 1, state: 'observed' }, { count: 0, state: 'observed' }, { count: 1, state: 'observed' }, { count: null, state: 'future' },
  ]);
  const self = getMemories(receiver([asset(START, address)]))[0];
  assert.equal(self.label, 'Incoming transfers');
  assert.match(self.detail, /same address/);
  const batch = getMemories(receiver([asset(START, other, 'ERC-1155')]))[0];
  assert.equal(batch.metrics[0].label, 'NFTs received');
  assert.equal(batch.title, 'NFT transfers received.');
});

test('unknown month, genuine zero, future month and tied peaks remain distinct', () => {
  const report = receiver([asset(Date.UTC(2026, 2, 2))], false);
  const ribbon = getRibbon(report);
  assert.deepEqual(ribbon.months.slice(0, 4), [
    { count: null, state: 'partial' }, { count: null, state: 'partial' }, { count: 1, state: 'partial' }, { count: null, state: 'future' },
  ]);
  const receipt = getMemories(report)[0];
  assert.match(receipt.detail, /Earliest observed/);
  assert.equal(receipt.metrics[0].value, '≥ 1');
  const demo = demoReport();
  demo.months[0] = 45;
  assert.deepEqual(getRibbon(demo).peaks, [0, 8]);
  assert.match(getMemories(demo)[0].title, /January and September/);
  assert.equal(getMemories({ ...demo, txComplete: false })[0].metrics[0].value, '≥ 45');
  const legacy = { ...report, incomingMonths: undefined, transfersComplete: true, receivedNftTransfers: undefined };
  assert.equal(getMemories(legacy)[0].id, 'receipt');
  assert.deepEqual(getRibbon(legacy).months[0], { count: null, state: 'partial' });
  const unavailable = { ...report, txComplete: false, transfersComplete: false, incomingTransfers: null };
  assert.equal(getMemories(unavailable)[0].metrics[0].value, '—');
});

function history({ headTime = priorStart + 10_000, down = false, transfersDown = false, current = receiver([]), calendar = async () => null } = {}) {
  const opening = PREVIOUS_START_BLOCK;
  const hash = n => `0x${n.toString(16).padStart(64, '0')}`;
  const block = n => ({ height: n, hash: hash(n), timestamp: new Date(priorStart + (n - opening) * 1000).toISOString() });
  const makePage = items => Response.json({ items, next_page_params: null });
  const head = opening + (headTime - priorStart) / 1000;
  const scanned = [];
  const fetcher = async (input, options) => {
    const url = new URL(input);
    if (url.host === 'rpc.test') {
      const requests = JSON.parse(options.body);
      return Response.json(requests.map(({ id, method, params }) => {
        let result;
        if (method === 'eth_chainId') result = '0xdef1';
        if (method === 'eth_syncing') result = false;
        if (method === 'eth_getBlockByNumber') {
          const n = params[0] === 'safe' ? head : Number(params[0]);
          result = { number: `0x${n.toString(16)}`, hash: hash(n), timestamp: `0x${((priorStart / 1000) + n - opening).toString(16)}`, transactions: n === opening ? [txn] : [] };
        }
        if (method === 'eth_getTransactionReceipt') result = null;
        assert.notEqual(result, undefined, method);
        return { id, jsonrpc: '2.0', result };
      }));
    }
    if (down) return new Response(null, { status: 503 });
    if (url.pathname === '/api/explorer/blocks') return makePage([block(head)]);
    if (url.pathname.includes('/blocks/')) return Response.json(block(Number(url.pathname.split('/').at(-1))));
    if (url.pathname.endsWith('/transactions')) {
      scanned.push(Number(url.searchParams.get('block_number')) - 1);
      const row = n => ({ hash: txn, block_number: n, timestamp: block(n).timestamp, from: { hash: address }, to: { hash: other, is_contract: true } });
      return makePage([row(opening), row(opening - 1)]);
    }
    if (url.pathname.endsWith('/token-transfers')) return transfersDown ? new Response(null, { status: 503 }) : makePage([]);
    assert.fail(`Unexpected index request ${url.pathname}`);
  };
  const report = { ...current, end: START + 5_001, asOfBlock: 33_727_194 };
  return { scanned, run: () => getComparison(report, { fetcher, indexUrl: 'https://index.test', rpcUrl: 'http://rpc.test', nonces: () => ({ calendar }) }) };
}

test('comparison reads the same UTC window in 2025, including its opening block and excluding the prior year', async () => {
  const f = history();
  const result = await f.run();
  assert.equal(result.comparable, true);
  assert.equal(result.current.end, START + 5_001);
  assert.equal(result.previous.start, priorStart);
  assert.equal(result.previous.end, priorStart + 5_001);
  assert.deepEqual(f.scanned, [PREVIOUS_START_BLOCK + 5]);
  assert.equal(result.previous.txCount, 1);
  assert.deepEqual(result.previous.ribbon.months[0], { count: 1, state: 'observed' });
  assert.equal(result.previous.ribbon.months[1].state, 'future');
  assert.equal(result.previous.contracts, 1);
  assert.equal(result.previous.asOfBlock, PREVIOUS_START_BLOCK + 5);
});

test('the nonce gives the 2025 count without the index, unless it disagrees with the transactions of 2026', async () => {
  const months = [4, ...Array(11).fill(0)], asked = [];
  const calendar = agrees => async (account, season, anchor) => { asked.push([season.start, anchor.number]); return season.start === START ? { months, total: agrees ? 0 : 3 } : { months, total: 4 }; };
  const quick = await history({ down: true, calendar: calendar(true) }).run();
  assert.deepEqual([quick.comparable, quick.previous.txCount, quick.previous.end, quick.previous.ribbon.months[0].count, quick.previous.ribbon.months[1].state], [true, 4, priorStart + 5_001, 4, 'future']);
  assert.deepEqual(asked, [[START, 33_727_194], [priorStart, PREVIOUS_START_BLOCK + 5]]);
  const read = history({ calendar: calendar(false) }), result = await read.run();
  assert.equal(result.previous.txCount, 1);
  assert.equal(read.scanned.length, 1, 'the transactions are read one by one instead');
});

test('incomplete coverage, misaligned cutoff, unavailable index and cancelled reads yield no comparison claim', async () => {
  // Missing transfers only matter when the comparison counts transfers.
  const partial = await history({ transfersDown: true, current: receiver([asset(START)]) }).run();
  assert.deepEqual([partial.comparable, partial.reason], [false, 'partial-history']);
  const sent = await history({ transfersDown: true }).run();
  assert.deepEqual([sent.basis, sent.comparable], ['transactions', true]);
  const lag = await history({ headTime: priorStart + 2_000 }).run();
  assert.deepEqual([lag.comparable, lag.reason, lag.previous.end], [false, 'period-mismatch', priorStart + 2_001]);
  const unavailable = await history({ down: true }).run();
  assert.deepEqual([unavailable.comparable, unavailable.reason, unavailable.previous], [false, 'history-unavailable', null]);
  const incoming = await history({ current: receiver([asset(START)]) }).run();
  assert.equal(incoming.previous.ribbon.basis, 'incoming');
  assert.deepEqual(getRibbon(incoming.previous), incoming.previous.ribbon);
  const empty = await getComparison({ ...receiver([]), end: START });
  assert.equal(empty.reason, 'no-period');
  await assert.rejects(getComparison({ ...receiver([]), end: END }, { signal: AbortSignal.abort() }), { name: 'AbortError' });
  const sample = getDemoComparison(demoReport());
  assert.equal(sample.demo, true);
  assert.equal(sample.previous.ribbon.months.reduce((sum, m) => sum + m.count, 0), sample.previous.txCount);
});
