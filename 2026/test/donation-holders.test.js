import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTransfers } from '../server/donation-proof.mjs';

const word = address => '0x' + address.slice(2).toLowerCase().padStart(64, '0');
const ZERO = '0x' + '0'.repeat(40), alice = '0x' + 'a1'.repeat(20), bob = '0x' + 'b2'.repeat(20);
const SIG = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
let index = 0;
const transfer = (from, to, block, tx = `0x${(++index).toString(16).padStart(64, '0')}`, extra = {}) => ({ transactionHash: tx, logIndex: '0x0', blockNumber: block, topics: [SIG, word(from), word(to), word('0x' + index.toString(16))], ...extra });

test('a holder is a wallet with at least one NFT, after mints, sales and the minutes read twice', () => {
  const holders = { balances: {}, recent: [] };
  const mints = [transfer(ZERO, alice, 10), transfer(ZERO, alice, 10), transfer(ZERO, bob, 11)];
  assert.equal(applyTransfers(holders, mints), 2);
  // The same minutes, read again from a node that was behind: nothing counts twice.
  assert.equal(applyTransfers(holders, mints), 2);
  assert.deepEqual(holders.balances, { [alice]: 2, [bob]: 1 });
  // Bob sells his only NFT to Alice: one holder left.
  assert.equal(applyTransfers(holders, [transfer(bob, alice, 12)]), 1);
  assert.deepEqual(holders.balances, { [alice]: 3 });
  // A token burnt leaves the count, an ERC-20 transfer (three topics) and a removed log change nothing.
  const erc20 = { ...transfer(alice, bob, 13), topics: [SIG, word(alice), word(bob)] };
  assert.equal(applyTransfers(holders, [transfer(alice, ZERO, 13), erc20, transfer(ZERO, bob, 13, undefined, { removed: true })]), 1);
  assert.deepEqual(holders.balances, { [alice]: 2 });
});
