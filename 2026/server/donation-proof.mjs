// Everything the donations page shows as proof. None of it comes from us: the address is compared with stjude.org and
// with the ENS name, the balances and every transfer are read from Ink and Ethereum, and the deployed code is compared
// with the code of this repository. Past transfers are kept on disk; the rest is read again on every refresh.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Interface, id, namehash, zeroPadValue } from 'ethers';
import collectionCode from '../contracts/manifest.json' with { type: 'json' };
import bridgeCode from '../contracts/bridge-manifest.json' with { type: 'json' };
import { DONATION } from '../contracts/donation-config.mjs';
import { createNodes, nodeList } from './nodes.mjs';
import { DEFAULT_RPC } from './rpc.mjs';

const NFT = new Interface(['function totalSupply() view returns (uint256)', 'function raisedWei() view returns (uint256)', 'function donationWallet() view returns (address)', 'function PRICE() view returns (uint256)']);
const TRANSFER = id('Transfer(address,address,uint256)'), ZERO = '0x' + '0'.repeat(40);
const TOKEN = new Interface(['function balanceOf(address) view returns (uint256)']);
const ENS = new Interface(['function resolver(bytes32) view returns (address)', 'function addr(bytes32) view returns (address)']);
const POOL = new Interface([
  'event FundsDeposited(bytes32 inputToken, bytes32 outputToken, uint256 inputAmount, uint256 outputAmount, uint256 indexed destinationChainId, uint256 indexed depositId, uint32 quoteTimestamp, uint32 fillDeadline, uint32 exclusivityDeadline, bytes32 indexed depositor, bytes32 recipient, bytes32 exclusiveRelayer, bytes message)',
  'event FilledRelay(bytes32 inputToken, bytes32 outputToken, uint256 inputAmount, uint256 outputAmount, uint256 repaymentChainId, uint256 indexed originChainId, uint256 indexed depositId, uint32 fillDeadline, uint32 exclusivityDeadline, bytes32 exclusiveRelayer, bytes32 indexed relayer, bytes32 depositor, bytes32 recipient, bytes32 messageHash, (bytes32 updatedRecipient, bytes32 updatedMessageHash, uint256 updatedOutputAmount, uint8 fillType) relayExecutionInfo)',
]);
const DEPOSITED = POOL.getEvent('FundsDeposited').topicHash, FILLED = POOL.getEvent('FilledRelay').topicHash;
const OVERLAP = 900; // Ink blocks, one per second.
const MINUTE = 60_000, PAGE_AGE = 6 * 60 * MINUTE, PAGE_LIMIT = 4_000_000;
const lower = value => String(value).toLowerCase();
const hex = value => '0x' + BigInt(value).toString(16);
const pad = value => lower(zeroPadValue(typeof value === 'string' ? value : '0x' + BigInt(value).toString(16).padStart(64, '0'), 32));
const sum = (rows, key) => String(rows.reduce((total, row) => total + BigInt(row[key] ?? 0), 0n));
const ST_JUDE = lower(DONATION.address);

/**
 * Who holds the NFTs, from the collection's Transfer events: a count per wallet, and a holder is a wallet with at least one.
 * The last minutes are read twice (see OVERLAP), so each event is counted once by its transaction and position.
 */
export function applyTransfers(holders, logs) {
  const seen = new Set(holders.recent.map(row => row.id));
  for (const log of logs) {
    const key = `${lower(log.transactionHash)}:${Number(log.logIndex)}`;
    // ERC-20 transfers share the signature with three topics; an NFT has its id as the fourth.
    if (log.removed || log.topics?.length !== 4 || seen.has(key)) continue;
    seen.add(key); holders.recent.push({ id: key, block: Number(log.blockNumber) });
    const from = lower('0x' + log.topics[1].slice(26)), to = lower('0x' + log.topics[2].slice(26));
    if (from !== ZERO) { holders.balances[from] = (holders.balances[from] ?? 0) - 1; if (holders.balances[from] <= 0) delete holders.balances[from]; }
    if (to !== ZERO) holders.balances[to] = (holders.balances[to] ?? 0) + 1;
  }
  return Object.keys(holders.balances).length;
}

export class ProofError extends Error {
  constructor(message, status = 503) { super(message); this.status = status; }
}

/** Calls to one network. A contract that refuses a call is told apart from a node that does not answer. */
export function chainClient(urls, chainId, fetcher, label) {
  const nodes = createNodes(urls, { fetcher, chainId, timeout: 8_000 });
  async function rpc(method, params) {
    try { return await nodes.rpc(method, params); } catch (error) { throw Object.assign(new ProofError(`The ${label} node did not answer.`), { refused: error?.reason === 'reverted' }); }
  }
  const call = async (to, iface, name, args = []) => iface.decodeFunctionResult(name, await rpc('eth_call', [{ to, data: iface.encodeFunctionData(name, args) }, 'latest']))[0];
  const block = async (tag = 'latest') => { const { number, timestamp } = await rpc('eth_getBlockByNumber', [tag, false]); return { number: Number(number), time: Number(timestamp) }; };
  /** Scans in slices the node accepts: a slice shrinks after a refusal and grows back after successes. */
  async function logs(filter, from, to) {
    const found = [];
    for (let start = from, size = 50_000; start <= to;) {
      const end = Math.min(to, start + size - 1);
      try {
        found.push(...await rpc('eth_getLogs', [{ ...filter, fromBlock: hex(start), toBlock: hex(end) }]));
        start = end + 1; size = Math.min(size * 2, 50_000);
      } catch (error) {
        if (size <= 100) throw error;
        size = Math.max(100, Math.floor(size / 4));
      }
    }
    return found;
  }
  const codeHash = async address => createHash('sha256').update(Buffer.from((await rpc('eth_getCode', [address, 'latest'])).slice(2), 'hex')).digest('hex');
  /** The first block holding code at this address. It needs an archive node; the deploy record saves the search. */
  async function deployedAt(address, latest) {
    let low = 0, high = latest;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if ((await rpc('eth_getCode', [address, hex(middle)])) === '0x') low = middle + 1; else high = middle;
    }
    return low;
  }
  return { rpc, call, block, logs, codeHash, deployedAt };
}

/** Whether stjude.org publishes the address right now. Null when the page could not be read: never a guess. */
async function readPage(fetcher) {
  const response = await fetcher(DONATION.page, { headers: { accept: 'text/html', 'accept-language': 'en-US,en', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok || !new URL(response.url || DONATION.page).hostname.endsWith('stjude.org')) return null;
  const text = lower((await response.text()).slice(0, PAGE_LIMIT));
  return text.includes(ST_JUDE) && text.includes(DONATION.ens);
}

export function createDonationProof({
  contract = process.env.WRAPPED_MINT_CONTRACT, chainId = Number(process.env.WRAPPED_CHAIN_ID || DONATION.ink.chainId),
  inkRpc = process.env.INK_RPC || DEFAULT_RPC, ethereumRpc = process.env.ETHEREUM_RPC || DONATION.ethereum.rpc,
  start = Number(process.env.WRAPPED_BRIDGE_BLOCK) || null, collectionStart = Number(process.env.WRAPPED_COLLECTION_BLOCK) || null,
  directory = process.env.WRAPPED_DATA_DIR || fileURLToPath(new URL('../.wrapped-data/', import.meta.url)),
  fetcher = fetch, pageFetcher = fetcher, now = Date.now, maxAge = 20_000,
} = {}) {
  const target = contract ? lower(contract) : null, file = `${directory.replace(/\/?$/, '/')}donation-proof.json`;
  const ink = chainClient(nodeList(inkRpc, chainId), chainId, fetcher, 'Ink');
  const ethereum = chainClient(nodeList(ethereumRpc, 1), 1, fetcher, 'Ethereum');
  const address = { value: DONATION.address, charity: DONATION.charity, ein: DONATION.ein, ens: { name: DONATION.ens, matches: null, checkedAt: null }, page: { url: DONATION.page, matches: null, checkedAt: null }, archive: { url: DONATION.archive, date: DONATION.archiveDate } };
  const tried = { ens: 0, page: 0 };
  let state, cached, running;

  // Each check keeps its own time. One that fails keeps the last answer, with the time it was read.
  async function check(name, age, read) {
    const last = address[name];
    if (now() - (last.checkedAt ?? 0) < age || now() - tried[name] < MINUTE) return;
    tried[name] = now();
    try {
      const matches = await read();
      if (matches !== null) Object.assign(last, { matches, checkedAt: now() });
    } catch { /* The page shows when it was last read. */ }
  }
  const checkAddress = () => Promise.all([
    check('ens', 10 * MINUTE, async () => {
      const node = namehash(DONATION.ens), resolver = await ethereum.call(DONATION.ethereum.ensRegistry, ENS, 'resolver', [node]);
      return lower(await ethereum.call(resolver, ENS, 'addr', [node])) === ST_JUDE;
    }),
    check('page', PAGE_AGE, () => readPage(pageFetcher)),
  ]);

  async function load(bridge) {
    state ??= await readFile(file, 'utf8').then(JSON.parse, () => null);
    // Another bridge has another history.
    if (state?.version !== 2 || state.bridge !== bridge) state = { version: 2, bridge, next: null, transfers: [] };
  }
  async function save() {
    await mkdir(directory, { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(state));
    await rename(`${file}.tmp`, file);
  }
  async function firstBlock(latest) {
    const record = await readFile(new URL('../contracts/build/mainnet-bridge.json', import.meta.url), 'utf8').then(JSON.parse, () => null);
    return start || (lower(record?.address) === state.bridge && record.block) || ink.deployedAt(state.bridge, latest);
  }
  /** What left the bridge on Ink. */
  async function findTransfers(latest, head) {
    state.next ??= await firstBlock(latest);
    if (state.next > latest) return;
    for (const log of await ink.logs({ address: DONATION.ink.spokePool, topics: [DEPOSITED, null, null, pad(state.bridge)] }, state.next, latest)) {
      const { args } = POOL.parseLog(log), depositId = String(args.depositId);
      if (state.transfers.some(row => row.depositId === depositId)) continue;
      const { time } = await ink.block(log.blockNumber);
      // Ethereum makes at most one block every 12 seconds, so the delivery cannot be earlier than this.
      const from = Math.max(0, head.number - Math.ceil(Math.max(0, head.time - time) / 12) - 25);
      state.transfers.push({ tx: log.transactionHash, time, depositId, sentWei: String(args.inputAmount), deadline: Number(args.fillDeadline), from, deliveryTx: null, deliveredAt: null, deliveredWei: null });
    }
    // A node a little behind leaves recent transfers out without an error, so the last minutes are read again.
    state.next = Math.max(state.next, latest + 1 - OVERLAP);
  }
  /** Every NFT that changed hands since the last reading, from the block the collection was created in. */
  async function findHolders(latest) {
    if (state.holders?.collection !== target) state.holders = { collection: target, next: null, balances: {}, recent: [] };
    const holders = state.holders;
    if (holders.next === null) {
      const record = await readFile(new URL('../contracts/build/mainnet.json', import.meta.url), 'utf8').then(JSON.parse, () => null);
      holders.next = collectionStart || (lower(record?.address) === target && record.block) || await ink.deployedAt(target, latest);
    }
    if (holders.next > latest) return;
    applyTransfers(holders, await ink.logs({ address: target, topics: [TRANSFER] }, holders.next, latest));
    holders.next = Math.max(holders.next, latest + 1 - OVERLAP);
    holders.recent = holders.recent.filter(row => row.block >= holders.next);
  }
  /** What arrived at St. Jude on Ethereum. Across numbers each deposit, so a delivery can only match its own. */
  async function findDeliveries(head) {
    const open = state.transfers.filter(row => !row.deliveryTx && !row.closed);
    if (!open.length) return;
    const found = await ethereum.logs({ address: DONATION.ethereum.spokePool, topics: [FILLED, pad(chainId), open.map(row => pad(BigInt(row.depositId)))] }, Math.min(...open.map(row => row.from)), head.number);
    for (const log of found) {
      const { args } = POOL.parseLog(log), row = open.find(item => item.depositId === String(args.depositId)), delivered = args.relayExecutionInfo;
      if (!row || lower(args.depositor) !== pad(state.bridge) || lower(delivered.updatedRecipient) !== pad(DONATION.address)) continue;
      Object.assign(row, { deliveryTx: log.transactionHash, deliveredAt: (await ethereum.block(log.blockNumber)).time, deliveredWei: String(delivered.updatedOutputAmount) });
    }
    // Past the deadline Across refuses a delivery. One more hour leaves every node the time to show it.
    for (const row of open) if (!row.deliveryTx && head.time > row.deadline + 3600) row.closed = true;
  }

  async function refresh() {
    const checks = checkAddress();
    if (!target) { await checks; return { live: false, checkedAt: now(), address: structuredClone(address) }; }
    const [minted, raised, wallet, collectionHash, price] = await Promise.all([ink.call(target, NFT, 'totalSupply'), ink.call(target, NFT, 'raisedWei'), ink.call(target, NFT, 'donationWallet'), ink.codeHash(target), ink.call(target, NFT, 'PRICE')]);
    const bridge = lower(wallet), bridgeVerified = await ink.codeHash(bridge) === bridgeCode.runtimeSha256;
    const basics = {
      checkedAt: now(), chainId, minted: Number(minted), raisedWei: String(raised), priceWei: String(price), rules: { sendAtWei: String(DONATION.rules.sendAtWei), minSendWei: String(DONATION.rules.minSendWei), feeBps: DONATION.rules.feeBps, maxFeeBps: DONATION.rules.maxFeeBps },
      collection: { address: target, verified: collectionHash === collectionCode.runtimeSha256 }, bridge: { address: bridge, verified: bridgeVerified },
    };
    // Only the published bridge proves where the money goes.
    if (!bridgeVerified) { await checks; return { ...basics, live: false, mismatch: true, address: structuredClone(address) }; }

    const [eth, weth, inkHead, ethHead] = await Promise.all([ink.rpc('eth_getBalance', [bridge, 'latest']), ink.call(DONATION.ink.weth, TOKEN, 'balanceOf', [bridge]), ink.block(), ethereum.block()]);
    const head = { number: ethHead.number - 2, time: ethHead.time };
    await load(bridge);
    await findTransfers(inkHead.number - 3, head);
    await findHolders(inkHead.number - 3);
    await findDeliveries(head);
    await save();
    await checks;

    const seconds = now() / 1000;
    const transfers = state.transfers.map(({ from, closed, deadline, ...row }) => ({ ...row, status: row.deliveryTx ? 'delivered' : closed || seconds > deadline + 600 ? 'expired' : 'in-transit' })).sort((a, b) => b.time - a.time);
    const delivered = transfers.filter(row => row.status === 'delivered');
    return {
      ...basics, live: true, address: structuredClone(address), blocks: { ink: inkHead.number, ethereum: ethHead.number }, holders: Object.keys(state.holders.balances).length,
      totals: {
        waitingWei: String(BigInt(eth) + weth), inTransitWei: sum(transfers.filter(row => row.status === 'in-transit'), 'sentWei'),
        deliveredWei: sum(delivered, 'deliveredWei'), feesWei: String(BigInt(sum(delivered, 'sentWei')) - BigInt(sum(delivered, 'deliveredWei'))), deliveries: delivered.length,
      },
      transfers,
    };
  }

  return {
    async view() {
      if (cached && now() - cached.time < maxAge) return cached.value;
      running ??= refresh().then(value => { cached = { time: now(), value }; return value; }).finally(() => { running = undefined; });
      try { return await running; }
      catch (error) {
        // An older reading stays useful while a node is down; the page says when it was read.
        if (cached) return { ...cached.value, stale: true };
        throw error instanceof ProofError ? error : new ProofError('The proof could not be read right now.');
      }
    },
  };
}
