import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { END, START, addressHash, demoReport, isAddress, isSystemAddress, shortAddress, summarizeTransactions, summarizeTransfers } from '../src/season.js';

const address = `0x${'a'.repeat(40)}`;
const other = `0x${'b'.repeat(40)}`;
const day = 86_400_000;

function transaction(timestamp, value, proof = 'index') {
  return { timestamp, contract: other, contractProof: 'index', proof, fee: { value, complete: value !== null, proof: value === null ? null : proof } };
}

test('the calendar and example report are fixed in UTC', () => {
  assert.equal(new Date(START).toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(new Date(END).toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal(shortAddress(address), '0xaaaa…aaaa');
  assert.equal(addressHash(` ${address.toUpperCase()} `), address);
  assert.equal(isAddress('Demo wallet'), false);
  const demo = demoReport();
  assert.equal(demo.demo, true);
  assert.equal(demo.asOfBlock, null);
  assert.equal(demo.months.reduce((sum, total) => sum + total, 0), demo.txCount);
  assert.equal(demo.months.indexOf(Math.max(...demo.months)), demo.peakMonth);
  assert.notStrictEqual(demoReport().months, demo.months);
});

test('transaction aggregation preserves UTC days, a streak and unknown fees', () => {
  const rows = [transaction(START + 32 * day, null), transaction(START + 2 * day, 3n, 'rpc'),
    transaction(START + day, 5n), transaction(START + day - 1, 2n)];
  const result = summarizeTransactions({ rows, complete: true }, 'rpc');
  assert.equal(result.txCount, 4);
  assert.equal(result.activeDays, 4);
  assert.equal(result.contracts, 1);
  assert.equal(result.streak, 3);
  assert.equal(result.peakMonth, 0);
  assert.equal(result.months[0], 3);
  assert.equal(result.months[1], 1);
  assert.equal(result.gasWei, 10n);
  assert.equal(result.feeComplete, false);
  assert.equal(result.verification.fees, 'mixed');
  assert.equal(result.verification.transactions, 'mixed');
});

test('transfer totals preserve both directions for a self-transfer and unavailable groups are null', () => {
  const result = summarizeTransfers({ rows: [
    { kind: 'ERC-20', token: other, from: address, to: address, proof: 'rpc' },
    { kind: 'ERC-721', token: other, from: other, to: address, proof: 'index' },
  ], pages: 1, complete: true }, address, 'rpc');
  assert.equal(result.incomingTransfers, 2);
  assert.equal(result.outgoingTransfers, 1);
  assert.equal(result.tokenTransfers, 1);
  assert.equal(result.nftTransfers, 1);
  assert.equal(result.collections, 1);
  assert.equal(result.verification, 'mixed');
  const missing = summarizeTransfers({ rows: [], pages: 0, complete: false }, address, 'rpc');
  assert.equal(missing.incomingTransfers, null);
  assert.equal(missing.verification, null);
});

test('addresses that belong to the chain are not wallets', () => {
  for (const address of ['0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dEaD', '0x4200000000000000000000000000000000000006',
    '0xdeaddeaddeaddeaddeaddeaddeaddeaddead0001', '0x0000000000000000000000000000000000000100']) assert.equal(isSystemAddress(address), true, address);
  for (const address of ['0xA875966f05d2b4149CD889aAB7D93Fe8252C633A', '0x4200000000000000000000000000000000001006', '0x0000000000000000000000000000000000010000', 'nope']) {
    assert.equal(isSystemAddress(address), false, address);
  }
});
