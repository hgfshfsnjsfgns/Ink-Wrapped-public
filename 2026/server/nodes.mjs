import { warn } from './log.mjs';
import { within } from './limit.mjs';

// The public nodes that take over when the configured one fails, in order. Each was checked for the safe block,
// full history, receipts with the L1 fee and batches.
export const PUBLIC_NODES = {
  57073: ['https://rpc-gel.inkonchain.com', 'https://ink-rpc.publicnode.com', 'https://57073.rpc.thirdweb.com', 'https://rpc-qnd.inkonchain.com', 'https://ink.api.pocket.network'],
  763373: ['https://rpc-gel-sepolia.inkonchain.com', 'https://rpc-qnd-sepolia.inkonchain.com'],
  1: ['https://ethereum-rpc.publicnode.com', 'https://rpc.mevblocker.io', 'https://eth.api.pocket.network', 'https://ethereum.public.blockpi.network/v1/rpc/public'],
};
// What each server accepts before the next one helps: calls in one batch, requests at the same time and requests a minute.
// Ink Explorer comes first. Its index spends the same allowance as its visitors, so a share of each minute is left to them, and its
// node keeps every block but only the latest hours of receipts, logs and balances. PublicNode is the fastest of the others.
// rpc-qnd allows 20 calls a second, Pocket under 100 in a row.
const LIMITS = { 'https://inkexplorer.xyz/api/explorer': { requests: 16, minute: 110 }, 'https://inkexplorer.xyz/api/rpc': { batch: 100, requests: 12, recent: true }, 'https://explorer.inkonchain.com/api/v2': { requests: 24 }, 'https://ink-rpc.publicnode.com': { batch: 100, requests: 24 }, 'https://57073.rpc.thirdweb.com': { batch: 20, requests: 2 }, 'https://rpc-qnd.inkonchain.com': { batch: 12, requests: 1 }, 'https://ink.api.pocket.network': { batch: 12, requests: 1 } };
const USUAL = { batch: 100, requests: 8 };
const limitsOf = url => LIMITS[url] ?? USUAL;
// A node without the old history answers "nothing" instead of failing, so it is not asked for what it may have dropped.
const HISTORY = new Set(['eth_getTransactionReceipt', 'eth_getLogs']);
const holds = (url, { method, params }) => !limitsOf(url).recent || !(HISTORY.has(method) || (method === 'eth_getTransactionCount' && /^0x/.test(params?.[1])));
// Nodes another service of this machine depends on: their allowance counts by address, so they are only asked when the others fail.
const reserved = new Set((process.env.WRAPPED_RESERVE_NODES ?? '').split(',').map(url => url.trim()).filter(Boolean));
const FIRST_REST = 5_000, LONGEST_REST = 5 * 60_000;

/** The configured addresses (comma-separated), then the public nodes of the network. A local node, as in tests and forks, stands alone. */
export function nodeList(configured, chainId) {
  const own = String(configured).split(',').map(url => url.trim()).filter(Boolean);
  return [...new Set([...own, ...(own.every(url => url.startsWith('https://')) ? PUBLIC_NODES[chainId] ?? [] : [])])];
}

// What is known of a server is shared by the whole process: one recap finds it down, the next ones skip it.
const known = new WeakMap();

/** Servers that can stand in for each other: one that fails rests, for longer each time, and a busy one lets the next help. */
export function createPool(urls, fetcher = fetch, now = Date.now) {
  if (!known.has(fetcher)) known.set(fetcher, new Map());
  const states = known.get(fetcher);
  const members = urls.map(url => {
    if (!states.has(url)) states.set(url, { url, active: 0, failures: 0, restUntil: 0, limited: false, minute: 0, used: 0, chains: new Map() });
    return states.get(url);
  });
  const resting = member => member.restUntil > now();
  return {
    members, resting,
    /** Who to ask, best first. Resting servers stay at the end: they are still better than no answer. */
    order() {
      const load = ({ url, active }) => { const share = active / limitsOf(url).requests; return reserved.has(url) ? 1_000 + share : share < 1 ? 0 : share; };
      const ready = members.filter(member => !resting(member)).sort((a, b) => load(a) - load(b));
      return [...ready, ...members.filter(resting).sort((a, b) => a.restUntil - b.restUntil).slice(0, ready.length ? 1 : 2)];
    },
    failed(member, wait = 0) {
      if (resting(member)) return;
      member.failures += 1;
      const rest = Math.min(LONGEST_REST, Math.max(wait, FIRST_REST * 3 ** (member.failures - 1)));
      member.restUntil = now() + rest;
      member.limited = wait > 0;
      warn('node.rest', { host: new URL(member.url).hostname, failures: member.failures, restMs: rest, limited: member.limited, others: members.length - 1 });
    },
    worked(member) {
      member.failures = 0;
      // A server whose share of the minute is spent still waits for the next one.
      member.restUntil = member.minute > now() && member.used >= limitsOf(member.url).minute ? member.minute : 0;
    },
    /** The server works but its allowance is nearly used up. */
    pause(member, wait) { member.restUntil = now() + Math.min(LONGEST_REST, wait); member.limited = true; },
    async track(member, task) {
      member.active += 1;
      const { minute } = limitsOf(member.url);
      if (minute) {
        if (member.minute <= now()) { member.minute = now() + 60_000; member.used = 0; }
        member.used += 1;
        if (member.used >= minute) this.pause(member, member.minute - now());
      }
      try { return await task(); } finally { member.active -= 1; }
    },
  };
}

export const retryAfter = response => Math.min((Number(response.headers?.get('retry-after')) || 0) * 1000, LONGEST_REST);

export class NodeError extends Error {
  constructor(message, reason) { super(message); this.reason = reason; }
}

const crowded = error => error?.code === 429 || /rate.?limit|too many requests|request limit|capacity exceeded/i.test(error?.message ?? '');
const reverted = error => error?.code === 3 || /execution reverted/i.test(error?.message ?? '');

/** JSON-RPC over a list of nodes of one network. */
export function createNodes(urls, { fetcher = fetch, chainId, timeout = 4_000, now } = {}) {
  const pool = createPool(urls, fetcher, now);
  const never = new AbortController().signal;
  let next = 0;

  /** One HTTP request. Null when the node did not give a usable reply, and it then rests. */
  async function post(node, body, signal, limit = timeout) {
    return pool.track(node, async () => {
      let wait = 0, reply = null;
      try {
        await within(limit, signal, async deadline => {
          const response = await fetcher(node.url, { signal: deadline, credentials: 'omit', cache: 'no-store', redirect: 'error', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
          wait = retryAfter(response);
          // Some nodes refuse one call, such as a range of logs, with an HTTP error: the reason is in the body and the node is fine.
          if (response.status === 429) void response.body?.cancel().catch(() => {});
          else reply = await response.json();
          if (!response.ok && !reply?.error) reply = null;
        });
      } catch {
        reply = null;
        // The caller gave up: that says nothing about the node.
        signal.throwIfAborted();
      }
      const rows = Array.isArray(reply) ? reply : reply && typeof reply === 'object' ? [reply] : [];
      if (Array.isArray(body) ? !Array.isArray(reply) || (rows.length && rows.every(row => row?.error && crowded(row.error))) : !rows.length || crowded(rows[0].error)) {
        pool.failed(node, wait);
        return null;
      }
      pool.worked(node);
      // Part of the batch was over its allowance: the next node finishes it.
      if (rows.some(row => row?.error && crowded(row.error))) pool.pause(node, 1_000);
      return rows;
    });
  }

  /** A stand-in must be on the right network. Checked once per node. */
  function fits(node, batched) {
    if (urls.length < 2 || !chainId) return true;
    if (!node.chains.has(chainId)) {
      const check = { jsonrpc: '2.0', id: 0, method: 'eth_chainId', params: [] };
      const proof = post(node, batched ? [check] : check, never).then(rows => {
        if (!rows || rows[0]?.result === undefined) { node.chains.delete(chainId); return null; }
        const right = Number(rows[0].result) === chainId;
        if (!right) warn('node.network', { host: new URL(node.url).hostname, expected: chainId, actual: Number(rows[0].result) });
        return right;
      });
      node.chains.set(chainId, proof);
    }
    return node.chains.get(chainId);
  }

  /** Asks one node, in the batches it accepts. Null when it did not answer. */
  async function ask(node, commands, signal, limit) {
    const results = [], size = limitsOf(node.url).batch;
    for (let start = 0; start < commands.length; start += size) {
      const part = commands.slice(start, start + size);
      const rows = await post(node, part.map(({ method, params }, id) => ({ jsonrpc: '2.0', id, method, params })), signal, limit);
      if (!rows) return results.length ? commands.map((_, index) => results[index] ?? null) : null;
      const values = new Map(rows.map(row => [row?.id, row?.result]));
      results.push(...part.map((_, id) => values.get(id) ?? null));
    }
    return results;
  }

  return {
    pool,
    /** One call. Throws a NodeError when no node answers, or at once when the contract itself refuses. */
    async rpc(method, params, signal = never) {
      let wrong = 0, message = '';
      for (const node of pool.order()) {
        if (!holds(node.url, { method, params })) continue;
        const right = await fits(node, false);
        if (right === false) wrong += 1;
        if (!right) continue;
        const id = ++next, rows = await post(node, { jsonrpc: '2.0', method, params, id }, signal);
        const reply = rows?.[0];
        if (!reply || reply.id !== id) continue;
        if (reply.error) {
          if (reverted(reply.error)) throw new NodeError('The contract refused the call.', 'reverted');
          message = String(reply.error.message ?? '');
        } else if (reply.result != null) return reply.result;
      }
      throw new NodeError(message || 'No node answered.', wrong ? 'network' : 'silent');
    },
    /** Many calls. What one node leaves empty is asked again to the next; null is what none of them had. */
    async batch(commands, signal = never, limit) {
      const results = commands.map(() => null);
      let open = commands.map((_, index) => index), answered = 0;
      for (const node of pool.order()) {
        if (!open.length || answered === 2 || signal.aborted) break;
        const asked = open.filter(index => holds(node.url, commands[index]));
        if (!asked.length || !await fits(node, true)) continue;
        const values = await ask(node, asked.map(index => commands[index]), signal, limit);
        if (!values) continue;
        // What a node with recent history lacks is still worth asking to two others.
        if (!limitsOf(node.url).recent) answered += 1;
        asked.forEach((index, at) => { results[index] = values[at]; });
        open = open.filter(index => results[index] === null);
      }
      return results;
    },
    /** The same calls to one node at a time, until a reply as a whole is accepted. */
    async first(commands, decode, signal = never, limit) {
      for (const node of pool.order()) {
        if (signal.aborted) break;
        if (!await fits(node, true)) continue;
        const values = await ask(node, commands, signal, limit);
        const value = values && decode(values);
        if (value) return value;
      }
      return null;
    },
  };
}

/** The state of every server used so far, by host name: an address may carry a key. */
export function serverHealth(fetcher = fetch, now = Date.now) {
  return [...known.get(fetcher)?.values() ?? []].map(({ url, active, failures, restUntil }) => ({ host: new URL(url).hostname, resting: Math.max(0, Math.ceil((restUntil - now()) / 1000)), failures, active }));
}
