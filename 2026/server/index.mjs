import { setTimeout as pause } from 'node:timers/promises';
import { START } from '../src/season.js';
import { linked, within } from './limit.mjs';
import { createPool, retryAfter } from './nodes.mjs';
import { hash, integer } from './wire.mjs';

// Ink Explorer's own API, on the same machine. The official explorer serves the same data under another path.
export const DEFAULT_INDEX = 'http://127.0.0.1:4194';
export const OFFICIAL_INDEX = 'https://explorer.inkonchain.com/api/v2';
// Each opening and its immediate predecessor straddle midnight UTC on Ink Mainnet.
export const START_BLOCK = 33_727_189;
export const PREVIOUS_START_BLOCK = 2_191_189;
const PAGE_TIMEOUT = 8_000;
const MAX_WAIT = 30_000;
// The official explorer allows 180 calls a minute. Waiting for the next minute beats an incomplete recap.
const SCAN_TIMEOUT = 100_000;
// Nabot reads the same explorer from the same address, so production leaves it a share of them.
const SPARE_CALLS = Number(process.env.WRAPPED_INDEX_SPARE) || 8;
// The largest page both indexes give, twice the usual one: half the calls for the same rows.
const PAGE_ROWS = 100;
const STRETCHES = 4;
// Ink Explorer may answer with a copy up to a day old when its source fails. It says so, and it would hide the latest activity.
const OLDEST_COPY = 2 * 60_000;
const outdated = (headers) => headers?.get('x-ink-data-status') === 'stale' || Date.now() - Date.parse(headers?.get('x-ink-data-fetched-at') ?? '') > OLDEST_COPY;
// A page takes a fifth of a second. Past this, the other index is asked as well and the first reply wins.
const SLOW_PAGE = 1_200;
const HEAD_AGE = 3_000;
const BLOCK_AGE = 60_000;

export class IndexUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IndexUnavailableError';
  }
}

function indexBlock(value) {
  const number = integer(value?.height);
  const blockHash = hash(value?.hash);
  const timestamp = typeof value?.timestamp === 'string' ? Date.parse(value.timestamp) : NaN;
  if (number === null || !blockHash || !Number.isFinite(timestamp)) {
    throw new IndexUnavailableError('Ink Explorer returned an invalid block.');
  }
  return { number, hash: blockHash, timestamp };
}

function pageQuery(cursor, kind) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(cursor)) {
    if (['string', 'number', 'boolean'].includes(typeof value)) query.set(key, String(value));
  }
  if (kind === 'transactions') query.set('filter', 'from');
  query.set('items_count', String(PAGE_ROWS));
  query.sort();
  return query.toString();
}

function rootOf(text) {
  const root = new URL(text);
  root.search = '';
  root.hash = '';
  const official = /\/api\/v2\/?$/.test(root.pathname);
  root.pathname = official ? root.pathname.replace(/\/$/, '') : `${root.pathname.replace(/(?:\/api(?:\/explorer)?)?\/?$/, '')}/api/explorer`;
  return root.href;
}

const shared = new Map();

/** Reads the history from one index, or from several comma-separated ones that stand in for each other. */
export function makeIndex(urls, fetcher, signal, memory = fetcher === fetch ? shared : new Map()) {
  const pool = createPool([...new Set(urls.split(',').map((url) => rootOf(url.trim())))], fetcher);

  /** One page from one index: `reply`, or how long the index asks to wait when it is limiting calls. */
  async function page(member, path, options, parentSignal) {
    const request = new URL(member.url + path);
    request.search = typeof options === 'string' ? options : new URLSearchParams(options).toString();
    return pool.track(member, async () => {
      let wait = 0;
      try {
        const { response, reply } = await within(PAGE_TIMEOUT, parentSignal, async (deadline) => {
          const answer = await fetcher(String(request), { signal: deadline, credentials: 'omit', cache: 'no-store', redirect: 'error' });
          if (!answer.ok) void answer.body?.cancel().catch(() => {});
          return { response: answer, reply: answer.ok ? await answer.json() : null };
        });
        wait = [429, 502].includes(response.status) ? response.headers?.has('retry-after') ? Math.max(50, retryAfter(response)) : 3_000 : 0;
        if (response.ok) {
          if (outdated(response.headers)) wait = 5_000;
          else if (reply && typeof reply === 'object') {
            pool.worked(member);
            // The official explorer counts calls per minute and says how many are left.
            const left = Number(response.headers?.get('x-ratelimit-remaining') ?? NaN);
            if (left <= SPARE_CALLS) pool.pause(member, Number(response.headers.get('x-ratelimit-reset')) || 5_000);
            return { reply };
          }
        } else if (response.status < 500 && response.status !== 429) return {}; // An answer about this page only.
      } catch {
        parentSignal.throwIfAborted();
      }
      pool.failed(member, wait);
      return { wait };
    });
  }

  /** Asks the first index, then the next when it fails or drags. Gives the first reply, or what each asked to wait. */
  function firstReply(path, options, parentSignal) {
    return new Promise((resolve, reject) => {
      const order = pool.order(), waits = [];
      let next = 0, open = 0, timer;
      const ask = () => {
        clearTimeout(timer);
        if (next === order.length) { if (!open) resolve({ waits }); return; }
        const member = order[next++];
        open += 1;
        if (next < order.length && !pool.resting(order[next])) timer = setTimeout(ask, SLOW_PAGE);
        page(member, path, options, parentSignal).then(({ reply, wait }) => {
          open -= 1;
          if (reply) { clearTimeout(timer); resolve({ reply }); return; }
          if (wait) waits.push(wait);
          ask();
        }, (error) => { clearTimeout(timer); reject(error); });
      };
      ask();
    });
  }

  async function get(path, options = {}, parentSignal = signal) {
    for (let attempt = 0; attempt < 4; attempt++) {
      // Nobody is asked while every index has used up its allowance.
      while (pool.members.every((member) => pool.resting(member) && member.limited)) {
        const rest = Math.min(...pool.members.map((member) => member.restUntil)) - Date.now();
        await pause(Math.max(rest, 0) + 20 + Math.random() * 400, undefined, { signal: parentSignal });
      }
      const { reply, waits } = await firstReply(path, options, parentSignal);
      if (reply) return reply;
      // An index that limits calls is worth waiting for. One that is down gets a single second try.
      if (attempt === 3 || (!waits.length && attempt)) break;
      const wait = waits.length ? Math.min(...waits) * 2 ** attempt : 50;
      await pause(Math.min(wait, MAX_WAIT) * (1 + Math.random() * .3), undefined, { signal: parentSignal });
    }
    throw new IndexUnavailableError('Ink Explorer is unavailable.');
  }

  // Everyone asks for the same few blocks at the same time.
  async function remembered(key, age, read) {
    const saved = memory.get(key);
    if (saved && Date.now() - saved.time < age) return saved.block;
    const block = await read();
    memory.delete(key);
    memory.set(key, { block, time: Date.now() });
    if (memory.size > 500) memory.delete(memory.keys().next().value);
    return block;
  }
  const head = () => remembered('head', HEAD_AGE, async () => indexBlock((await get('/blocks', { type: 'block' })).items?.[0]));
  const at = (number) => remembered(number, BLOCK_AGE, async () => {
    const block = indexBlock(await get(`/blocks/${number}`));
    if (block.number !== number) throw new IndexUnavailableError('Ink Explorer returned a different block.');
    return block;
  });

  // Ink produces one block per second, so a date gives its block. Both neighbours confirm it.
  async function before(timestamp, headBlock) {
    let boundary = START_BLOCK + Math.ceil((timestamp - START) / 1000);
    for (let attempt = 0; attempt < 4; attempt++) {
      if (boundary <= 0 || boundary > headBlock.number) break;
      const [previous, closing] = await Promise.all([at(boundary - 1), boundary === headBlock.number ? headBlock : at(boundary)]);
      if (previous.timestamp < timestamp && closing.timestamp >= timestamp) return previous;
      boundary += Math.ceil((timestamp - closing.timestamp) / 1000) || (closing.timestamp < timestamp ? 1 : -1);
    }
    throw new IndexUnavailableError('Ink Explorer could not resolve the UTC boundary.');
  }

  /**
   * Reads the history of an address backwards from the anchor. The first page tells how busy the address is; with
   * `parallel`, the rest of the season is then cut in stretches of blocks read at the same time.
   */
  async function scan(kind, address, anchor, end, { start, openingBlock, maxPages, onPage, onRows, onBusy, parallel = false }) {
    const path = `/addresses/${address}/${kind === 'transactions' ? kind : 'token-transfers'}`;
    const scanSignal = linked(signal, SCAN_TIMEOUT).signal;
    const visited = new Set();
    let pages = 0;
    let left = maxPages;

    /** Pages from a cursor down to `floor`, the first block of the stretch. */
    async function walk(cursor, top, floor, limit) {
      const rows = [];
      let query = pageQuery(cursor, kind);
      let previousBlock = top;
      let valid = true;
      let next = null;
      while (limit > 0 && left > 0 && !visited.has(query)) {
        signal.throwIfAborted();
        visited.add(query);
        left -= 1;
        limit -= 1;
        let page;
        try {
          page = await get(path, query, scanSignal);
          if (!Array.isArray(page.items) || (page.next_page_params !== null && (
            typeof page.next_page_params !== 'object' || Array.isArray(page.next_page_params)
          ))) throw new IndexUnavailableError('Ink Explorer returned an invalid page.');
        } catch (error) {
          signal.throwIfAborted();
          if (kind === 'transactions' && pages === 0) throw error instanceof IndexUnavailableError ? error : new IndexUnavailableError('Ink Explorer did not answer in time.');
          break;
        }

        pages += 1;
        onPage();
        const fresh = [];
        let reachedEnd = false;
        for (const item of page.items) {
          const block = integer(item?.block_number);
          const timestamp = typeof item?.timestamp === 'string' ? Date.parse(item.timestamp) : NaN;
          if (kind === 'transactions' && item?.block_number === null && item.timestamp === null) continue;
          if (block === null || !Number.isFinite(timestamp) || block > top) {
            valid = false;
            continue;
          }
          if (block > previousBlock) valid = false;
          previousBlock = block;
          if (block < floor) reachedEnd = true;
          // The stretch below belongs to another walk, unless it is the season before.
          if (block < floor && (floor > openingBlock || timestamp < start)) continue;
          if (timestamp < start || timestamp >= end || block < openingBlock) {
            valid = false;
            continue;
          }
          fresh.push({ item, block, timestamp, proof: 'index' });
        }
        rows.push(...fresh);
        onRows?.(fresh);
        if ((reachedEnd && valid) || page.next_page_params === null) return { rows, valid, done: true };
        next = page.next_page_params;
        query = pageQuery(next, kind);
      }
      return { rows, valid, done: false, next, lowest: previousBlock };
    }

    const first = await walk({ block_number: anchor.number + 1, index: 0 }, anchor.number, openingBlock, 1);
    if (first.done) return { rows: first.rows, pages, complete: first.valid };
    if (!first.next || !left) return { rows: first.rows, pages, complete: false };

    // At the pace of the first page, how many more the season takes.
    const read = Math.max(1, anchor.number - first.lowest), rest = first.lowest - openingBlock;
    const expected = first.valid ? rest / read : 0;
    if (expected > maxPages * 1.2) onBusy?.();
    const stretches = parallel ? Math.max(1, Math.min(STRETCHES, Math.round(Math.min(expected, left)))) : 1;
    const span = Math.min(rest, read * left) / stretches;
    const floors = Array.from({ length: stretches }, (_, index) => index === stretches - 1 ? openingBlock : first.lowest - Math.floor(span * (index + 1)));
    // The oldest stretch may not take the pages of the recent ones, and a stretch that was denser than expected gets more.
    const share = stretches > 1 ? Math.ceil(left / stretches) : Infinity;
    const walks = await Promise.all(floors.map((floor, index) => index
      ? walk({ block_number: floors[index - 1], index: 0 }, floors[index - 1] - 1, floor, share)
      : walk(first.next, first.lowest, floor, share)));
    if (stretches > 1) left += stretches - 1;

    // Only what follows on without a gap counts.
    const rows = [...first.rows];
    for (const [index, part] of walks.entries()) {
      rows.push(...part.rows);
      let { done, valid } = part;
      if (!done && valid && part.next && left > 0 && stretches > 1) {
        const more = await walk(part.next, part.lowest, floors[index], Infinity);
        rows.push(...more.rows);
        ({ done, valid } = more);
      }
      if (!done || !valid) return { rows, pages, complete: false };
    }
    return { rows, pages, complete: first.valid };
  }

  return { head, at, before, scan };
}
