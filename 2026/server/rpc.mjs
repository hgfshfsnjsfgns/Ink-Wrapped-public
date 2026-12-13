import { addressHash } from '../src/season.js';
import { linked } from './limit.mjs';
import { createNodes, nodeList } from './nodes.mjs';
import { hash, integer, quantity } from './wire.mjs';

export const DEFAULT_RPC = 'http://127.0.0.1:8545';
const CHAIN = 57_073;
const BATCH_SIZE = 25;
const WORKERS = 3;
const RPC_TIMEOUT = 3_000;

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const TRANSFER_SINGLE = '0xc3d58168c5ae7397731d063d5bbf3d657854427343f4c083240f7aacaa2d0f62';
const TRANSFER_BATCH = '0x4a39dc06d4c0dbc64b70af90fd698a233a518aa5d07e595d983b8c0526c8f7fb';
const WETH = '0x4200000000000000000000000000000000000006';
const ZERO = '0x0000000000000000000000000000000000000000';
const DEPOSIT = '0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c';
const WITHDRAWAL = '0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65';

function blockValue(value) {
  const number = integer(value?.number);
  const blockHash = hash(value?.hash);
  const seconds = integer(value?.timestamp);
  if (number === null || !blockHash || seconds === null || !Array.isArray(value.transactions)) return null;
  return { number, hash: blockHash, timestamp: seconds * 1000, transactions: new Set(value.transactions.map(hash).filter(Boolean)) };
}

export function sameBlock(left, right) {
  return !!left && !!right && left.number === right.number && left.hash === right.hash && left.timestamp === right.timestamp;
}

export function makeRpc(url, fetcher, signal) {
  const nodes = createNodes(nodeList(url, CHAIN), { fetcher, chainId: CHAIN, timeout: RPC_TIMEOUT });
  // Blocks and receipts are matched by hash afterwards, so any node of the list may answer any of them.
  async function call(commands, parentSignal = signal) {
    try {
      return await nodes.batch(commands, parentSignal);
    } catch {
      signal.throwIfAborted();
      return commands.map(() => null);
    }
  }

  const blockCommand = (number) => ({
    method: 'eth_getBlockByNumber', params: [typeof number === 'number' ? `0x${number.toString(16)}` : number, false],
  });

  /** The safe block of the first node that is synced, on Ink and accepted. */
  async function safe(accept = () => true) {
    try {
      return await nodes.first([
        { method: 'eth_chainId', params: [] }, { method: 'eth_syncing', params: [] }, blockCommand('safe'),
      ], ([chain, syncing, value]) => {
        const block = integer(chain) === CHAIN && syncing === false ? blockValue(value) : null;
        return block && accept(block) ? block : null;
      }, signal);
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }

  const at = async (number) => blockValue((await call([blockCommand(number)]))[0]);
  const neighbors = async (number, deadline = signal) => (
    (await call([blockCommand(number - 1), blockCommand(number)], deadline)).map(blockValue)
  );

  async function before(timestamp, opening, safeHead) {
    if (!opening || opening.timestamp >= timestamp || safeHead.timestamp < timestamp) return null;
    const deadline = linked(signal, 6_000).signal;
    let low = opening;
    let high = safeHead;
    // Ink uses one-second blocks. Check the estimated edge, then bisect if necessary.
    const estimated = high.number - Math.floor((high.timestamp - timestamp) / 1000);
    if (estimated > low.number && estimated <= high.number) {
      const [previous, next] = await neighbors(estimated, deadline);
      if (previous?.number === estimated - 1 && next?.number === estimated) {
        if (previous.timestamp < timestamp && next.timestamp >= timestamp) return { previous, next };
        if (previous.timestamp >= timestamp) high = previous;
        if (next.timestamp < timestamp) low = next;
      }
    }

    while (high.number - low.number > 1 && !deadline.aborted) {
      const number = Math.floor((high.number + low.number) / 2);
      const block = blockValue((await call([blockCommand(number)], deadline))[0]);
      if (block?.number !== number || block.timestamp < low.timestamp || block.timestamp > high.timestamp) return null;
      if (block.timestamp >= timestamp) high = block;
      else low = block;
    }
    return high.number - low.number === 1 ? { previous: low, next: high } : null;
  }

  async function read(keys, command, decode, deadline) {
    const values = new Map();
    let offset = 0;
    async function worker() {
      while (offset < keys.length && !deadline.aborted) {
        const batch = keys.slice(offset, offset + BATCH_SIZE);
        offset += BATCH_SIZE;
        const results = await call(batch.map(command), deadline);
        batch.forEach((key, index) => {
          const parsed = decode(results[index]);
          if (parsed) values.set(key, parsed);
        });
      }
    }
    await Promise.all(Array.from({ length: WORKERS }, worker));
    return values;
  }

  // Small contract reads, batched like everything else.
  async function readAll(commands) {
    const results = [];
    for (let i = 0; i < commands.length; i += BATCH_SIZE) results.push(...await call(commands.slice(i, i + BATCH_SIZE)));
    return results;
  }

  return {
    safe,
    read: readAll,
    at,
    neighbors,
    before,
    blocks: (numbers, deadline) => read(numbers, blockCommand, blockValue, deadline),
    receipts: (hashes, deadline) => read(hashes, (transaction) => ({
      method: 'eth_getTransactionReceipt', params: [transaction],
    }), (value) => value, deadline),
  };
}

export function canonicalReceipt(receipt, block, transaction) {
  if (!receipt || !block || hash(receipt.transactionHash) !== transaction
    || hash(receipt.blockHash) !== block.hash || integer(receipt.blockNumber) !== block.number
    || !addressHash(receipt.from)) return null;
  return receipt;
}

export function receiptFee(receipt) {
  const type = integer(receipt.type);
  // OP deposits are fee-exempt. All 2026 Ink blocks use Jovian operator pricing.
  if (type === 0x7e) return 0n;
  if (![0, 1, 2, 4].includes(type)) return null;
  const gas = quantity(receipt.gasUsed);
  const price = quantity(receipt.effectiveGasPrice);
  const l1 = quantity(receipt.l1Fee);
  if (gas === null || price === null || l1 === null) return null;

  // A conforming OP receipt omits both operator parameters when both are zero.
  if (receipt.operatorFeeScalar === undefined && receipt.operatorFeeConstant === undefined) return gas * price + l1;
  const scalar = quantity(receipt.operatorFeeScalar);
  const constant = quantity(receipt.operatorFeeConstant);
  if (scalar === null || constant === null) return null;
  return gas * price + l1 + gas * scalar * 100n + constant;
}

function topicAddress(value) {
  return typeof value === 'string' && /^0x0{24}[\da-f]{40}$/i.test(value) ? `0x${value.slice(-40).toLowerCase()}` : null;
}

export function transferLog(receipt, row) {
  if (!Array.isArray(receipt.logs)) return null;
  const log = receipt.logs.find((candidate) => integer(candidate?.logIndex) === row.logIndex);
  if (!log || log.removed || addressHash(log.address) !== row.token || !Array.isArray(log.topics)) return false;
  const signature = hash(log.topics[0]);
  // The index represents canonical WETH9 deposits and withdrawals as mint and burn rows.
  if (row.kind === 'ERC-20' && row.token === WETH && log.topics.length === 2) {
    const account = topicAddress(log.topics[1]);
    if (signature === DEPOSIT) return row.from === ZERO && row.to === account;
    if (signature === WITHDRAWAL) return row.from === account && row.to === ZERO;
  }
  const nft1155 = row.kind === 'ERC-1155';
  if (nft1155) {
    if (![TRANSFER_SINGLE, TRANSFER_BATCH].includes(signature) || log.topics.length !== 4) return false;
  } else if (signature !== TRANSFER || log.topics.length !== (row.kind === 'ERC-20' ? 3 : 4)) {
    return false;
  }
  const offset = nft1155 ? 2 : 1;
  return topicAddress(log.topics[offset]) === row.from && topicAddress(log.topics[offset + 1]) === row.to;
}
