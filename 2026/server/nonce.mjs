import { setTimeout as wait } from 'node:timers/promises';
import { linked } from './limit.mjs';
import { createNodes, nodeList } from './nodes.mjs';
import { integer } from './wire.mjs';

// A wallet's nonce counts the transactions it has sent. Read at the last block of each UTC day,
// it gives an exact day-by-day count without reading the transactions one by one.
// Ink makes exactly one block per second, so every day boundary is a known block number.
export const DEFAULT_ARCHIVE = 'https://rpc-gel.inkonchain.com';
const DAY_BLOCKS = 86_400;
const BATCH = 100;
const WORKERS = 2;
const CHAIN = 57_073;
const TIMEOUT = 10_000;
// A boundary an hour deep never changes, so it is read once per wallet.
const SETTLED = 3_600;
const CACHE_SIZE = 600;
const hex = (number) => `0x${number.toString(16)}`;

// Public nodes limit bursts: few batches at a time, and one refused by all of them waits before it tries again.
export function makeNonces(url, fetcher, signal, memory = new Map(), pause = 800) {
  const urls = nodeList(url, CHAIN);
  const nodes = createNodes(urls, { fetcher, chainId: CHAIN, timeout: urls.length > 1 ? TIMEOUT / 2 : TIMEOUT });
  async function batch(account, blocks, deadline) {
    const commands = blocks.map((block) => ({ method: 'eth_getTransactionCount', params: [account, hex(block)] }));
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await wait(pause * 2 ** (attempt - 1), undefined, { signal: deadline });
      const read = (await nodes.batch(commands, deadline)).map(integer);
      deadline.throwIfAborted();
      if (read.every((value) => value !== null)) return read;
    }
    return blocks.map(() => null);
  }

  // Every settled batch is kept, so a read cut short by a rate limit resumes where it stopped.
  async function nonces(account, key, blocks, settled, deadline) {
    const known = memory.get(key) ?? new Map();
    memory.delete(key);
    memory.set(key, known);
    if (memory.size > CACHE_SIZE) memory.delete(memory.keys().next().value);
    const missing = blocks.filter((block) => !known.has(block));
    const read = new Map();
    const parts = [];
    for (let i = 0; i < missing.length; i += BATCH) parts.push(missing.slice(i, i + BATCH));
    let failed = false;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let part = parts.shift(); part && !failed; part = parts.shift()) {
        const values = await batch(account, part, deadline);
        if (values.some((value) => value === null)) failed = true;
        else part.forEach((block, index) => (block <= settled ? known : read).set(block, values[index]));
      }
    }));
    if (failed) return null;
    return blocks.map((block) => known.get(block) ?? read.get(block));
  }

  /**
   * Sent transactions per UTC day of a season, up to and including `anchor`, or per month when `monthly`
   * is set: a past season only needs its months, at a fraction of the reads.
   * Returns null when the chain does not answer, or when the block clock does not line up.
   */
  async function calendar(account, { start, openingBlock, days, monthly = false }, anchor) {
    if (anchor.number - openingBlock !== Math.floor((anchor.timestamp - start) / 1000)) return null;
    const deadline = linked(signal, TIMEOUT * 2).signal;
    const year = new Date(start).getUTCFullYear();
    const edge = (index) => openingBlock + (monthly ? (Date.UTC(year, index, 1) - start) / 1000 : index * DAY_BLOCKS) - 1;
    const boundaries = [openingBlock - 1];
    for (let index = 1; edge(index) < anchor.number; index++) boundaries.push(edge(index));
    boundaries.push(anchor.number);
    try {
      const values = await nonces(account, `${account}:${openingBlock}`, boundaries, anchor.number - SETTLED, deadline);
      const slots = monthly ? 12 : days;
      if (!values || boundaries.length - 1 > slots) return null;
      const counts = Array(slots).fill(0);
      for (let index = 0; index + 1 < values.length; index++) {
        counts[index] = values[index + 1] - values[index];
        if (counts[index] < 0) return null;
      }
      return { [monthly ? 'months' : 'daily']: counts, total: values.at(-1) - values[0] };
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }

  return { calendar };
}

const shared = new Map();
/** Nonces shared by every report of the process. */
export const archive = (url, fetcher, signal) => makeNonces(url, fetcher, signal, shared);
