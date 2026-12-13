// The donor board: the wallets that gave the most through the mint, and the latest gifts. Every amount, wallet and time
// is read from the DonationPaid events of the collection on Ink, never typed by us. A name is shown only when the wallet
// chose one in ENS and the name leads back to the same wallet. A donor leaves the board by signing a message with the
// wallet that minted: the gifts still count in the totals, without a name or a link. St. Jude has no part in it.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Interface, ZeroAddress, ensNormalize, hashMessage, namehash, verifyMessage } from 'ethers';
import { DONATION } from '../contracts/donation-config.mjs';
import { boardMessage } from '../src/donor-message.js';
import { personaOf } from '../src/persona.js';
import { ProofError, chainClient } from './donation-proof.mjs';
import { info, walletTag } from './log.mjs';
import { nodeList } from './nodes.mjs';
import { DEFAULT_RPC } from './rpc.mjs';
import { EditionError } from './snapshots.mjs';

const NFT = new Interface([
  'event DonationPaid(uint256 indexed firstTokenId, uint256 quantity, address indexed minter, address indexed wallet, uint256 amountWei)',
  'function recapOf(uint256 tokenId) view returns (bytes32 snapshot, address minter)',
]);
const PAID = NFT.getEvent('DonationPaid').topicHash;
const ENS = new Interface(['function resolver(bytes32) view returns (address)', 'function addr(bytes32) view returns (address)', 'function name(bytes32) view returns (string)']);
const SIGNER = new Interface(['function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)']);
const MAGIC = '0x1626ba7e';
export const TOP = 10, LATEST = 8;
const OVERLAP = 900; // Ink blocks, one per second.
const MINUTE = 60_000, NAME_AGE = 6 * 60 * MINUTE, NAME_RETRY = 10 * MINUTE;
// A signature is accepted for ten minutes, and never after a newer choice for the same wallet.
const SIGN_WINDOW = 10 * MINUTE, AHEAD = 2 * MINUTE;
const MOST_CHOICES = 20_000, CHANGES_A_MINUTE = 60;
const ADDRESS = /^0x[0-9a-f]{40}$/;
// Plain letters, digits and hyphens: a name made to look like another, or carrying markup, is not shown.
const PLAIN = /^[a-z0-9-]{1,40}(\.[a-z0-9-]{1,40}){0,3}\.eth$/;
const lower = value => String(value).toLowerCase();
const fail = (status, message) => { throw new EditionError(status, message); };
const later = (a, b) => a.block - b.block || a.index - b.index;

export function createDonorBoard({
  contract = process.env.WRAPPED_MINT_CONTRACT, chainId = Number(process.env.WRAPPED_CHAIN_ID || DONATION.ink.chainId),
  inkRpc = process.env.INK_RPC || DEFAULT_RPC, ethereumRpc = process.env.ETHEREUM_RPC || DONATION.ethereum.rpc,
  start = Number(process.env.WRAPPED_COLLECTION_BLOCK) || null,
  directory = process.env.WRAPPED_DATA_DIR || fileURLToPath(new URL('../.wrapped-data/', import.meta.url)),
  store = null, fetcher = fetch, now = Date.now, maxAge = 15_000,
} = {}) {
  const target = contract ? lower(contract) : null;
  const file = join(directory, 'donors.json'), choices = join(directory, 'donor-visibility.json');
  const ink = chainClient(nodeList(inkRpc, chainId), chainId, fetcher, 'Ink');
  const ethereum = chainClient(nodeList(ethereumRpc, 1), 1, fetcher, 'Ethereum');
  const recaps = new Map(), budget = { minute: 0, used: 0 };
  let state, visibility, cached, running, queue = Promise.resolve();

  async function load() {
    state ??= await readFile(file, 'utf8').then(JSON.parse, () => null);
    // Another collection has other donors.
    if (state?.version !== 1 || state.collection !== target) state = { version: 1, collection: target, next: null, gifts: [], names: {} };
  }
  async function save(path, value, mode) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temp, JSON.stringify(value), { mode });
    await rename(temp, path);
  }
  async function readChoices() {
    visibility ??= await readFile(choices, 'utf8').then(JSON.parse, error => { if (error.code === 'ENOENT') return {}; throw error; });
    return visibility;
  }
  const hidden = address => Boolean(visibility?.[address]?.hidden);

  async function firstBlock(latest) {
    const record = await readFile(new URL('../contracts/build/mainnet.json', import.meta.url), 'utf8').then(JSON.parse, () => null);
    return start || (lower(record?.address) === target && record.block) || ink.deployedAt(target, latest);
  }
  /** Every gift since the last reading. The last minutes are read again: a node a little behind leaves them out silently. */
  async function findGifts(latest) {
    state.next ??= await firstBlock(latest);
    if (state.next > latest) return;
    const seen = new Set(state.gifts.map(gift => `${gift.tx}:${gift.index}`)), times = new Map();
    for (const log of await ink.logs({ address: target, topics: [PAID] }, state.next, latest)) {
      const tx = lower(log.transactionHash), index = Number(log.logIndex);
      if (log.removed || seen.has(`${tx}:${index}`)) continue;
      const { args } = NFT.parseLog(log), block = Number(log.blockNumber);
      if (!times.has(block)) times.set(block, log.blockTimestamp ? Number(log.blockTimestamp) : (await ink.block(log.blockNumber)).time);
      state.gifts.push({ tx, index, block, time: times.get(block), firstTokenId: String(args.firstTokenId), quantity: Number(args.quantity), minter: lower(args.minter), amountWei: String(args.amountWei) });
      seen.add(`${tx}:${index}`);
    }
    state.next = Math.max(state.next, latest + 1 - OVERLAP);
  }

  /** The ENS name a wallet chose for itself, only if that name leads back to it. */
  async function nameOf(address) {
    const reverse = namehash(`${address.slice(2)}.addr.reverse`), registry = DONATION.ethereum.ensRegistry;
    const resolver = await ethereum.call(registry, ENS, 'resolver', [reverse]);
    if (resolver === ZeroAddress) return null;
    const name = await ethereum.call(resolver, ENS, 'name', [reverse]).catch(error => { if (error.refused) return ''; throw error; });
    let plain = false;
    try { plain = typeof name === 'string' && name.length <= 64 && PLAIN.test(name) && ensNormalize(name) === name; } catch { /* Not a valid name. */ }
    if (!plain) return null;
    const node = namehash(name), forward = await ethereum.call(registry, ENS, 'resolver', [node]);
    if (forward === ZeroAddress) return null;
    return lower(await ethereum.call(forward, ENS, 'addr', [node]).catch(error => { if (error.refused) return ZeroAddress; throw error; })) === address ? name : null;
  }
  /** Names are read again every six hours. A failed reading keeps the last name and is tried again ten minutes later. */
  async function names(addresses) {
    await Promise.all(addresses.map(async address => {
      const known = state.names[address];
      if (known && now() - known.at < (known.failed ? NAME_RETRY : NAME_AGE)) return;
      try { state.names[address] = { name: await nameOf(address), at: now() }; }
      catch { state.names[address] = { name: known?.name ?? null, at: now(), failed: true }; }
    }));
  }

  /** The recap a gift was minted from, with its persona. Only recaps shared with a wallet are linked: a mint needs one. */
  async function recapOf(gift) {
    if (!store) return null;
    try {
      gift.snapshot ??= lower(await ink.call(target, NFT, 'recapOf', [gift.firstTokenId])).slice(2);
    } catch { return null; }
    if (!recaps.has(gift.snapshot)) {
      const found = await store.get(gift.snapshot).then(snapshot => {
        if (snapshot.hidden || lower(snapshot.report?.address) !== gift.minter) return null;
        const { id, title } = personaOf(snapshot.report);
        return { id: snapshot.id, persona: { id, title } };
      }, error => { if (error instanceof EditionError) return null; throw error; }).catch(() => undefined);
      if (found === undefined) return null; // The disk failed: asked again next time.
      recaps.set(gift.snapshot, found);
    }
    return recaps.get(gift.snapshot);
  }
  /** How a donor appears. Someone who left the board keeps only the amounts. */
  async function face(address, gift) {
    if (hidden(address)) return { hidden: true, address: null, name: null, recap: null, persona: null, tx: null };
    const recap = await recapOf(gift);
    return { hidden: false, address, name: state.names[address]?.name ?? null, recap: recap?.id ?? null, persona: recap?.persona ?? null, tx: gift.tx };
  }

  async function refresh() {
    if (!target) return { live: false, checkedAt: now() };
    const head = await ink.block(), latest = head.number - 3;
    await Promise.all([load(), readChoices()]);
    await findGifts(latest);

    const donors = new Map();
    let raised = 0n, nfts = 0;
    for (const gift of state.gifts) {
      const row = donors.get(gift.minter) ?? { address: gift.minter, totalWei: 0n, nfts: 0, gifts: 0, first: gift, last: gift };
      row.totalWei += BigInt(gift.amountWei); row.nfts += gift.quantity; row.gifts += 1;
      if (later(gift, row.first) < 0) row.first = gift;
      if (later(gift, row.last) > 0) row.last = gift;
      donors.set(gift.minter, row);
      raised += BigInt(gift.amountWei); nfts += gift.quantity;
    }
    // The most given first. Between equal amounts, whoever gave first.
    const ranked = [...donors.values()].sort((a, b) => (a.totalWei === b.totalWei ? later(a.first, b.first) : a.totalWei > b.totalWei ? -1 : 1));
    const rank = new Map(ranked.map((row, index) => [row.address, index + 1]));
    const top = ranked.slice(0, TOP), latestGifts = [...state.gifts].sort(later).reverse().slice(0, LATEST);
    await names([...new Set([...top.map(row => row.address), ...latestGifts.map(gift => gift.minter)])].filter(address => !hidden(address)));
    const board = {
      live: true, checkedAt: now(), chainId, collection: target, block: latest,
      donors: donors.size, gifts: state.gifts.length, nfts, raisedWei: String(raised),
      top: await Promise.all(top.map(async row => ({ rank: rank.get(row.address), totalWei: String(row.totalWei), nfts: row.nfts, gifts: row.gifts, firstAt: row.first.time, lastAt: row.last.time, ...await face(row.address, row.last) }))),
      latest: await Promise.all(latestGifts.map(async gift => ({ time: gift.time, amountWei: gift.amountWei, nfts: gift.quantity, rank: rank.get(gift.minter), ...await face(gift.minter, gift) }))),
    };
    await save(file, state);
    return board;
  }

  async function view() {
    if (cached && now() - cached.time < maxAge) return cached.value;
    running ??= refresh().then(value => { cached = { time: now(), value }; return value; }).finally(() => { running = undefined; });
    try { return await running; }
    catch (error) {
      // An older board stays useful while a node is down; the page says when it was read.
      if (cached) return { ...cached.value, stale: true };
      throw error instanceof ProofError ? error : new ProofError('The donor board could not be read right now.');
    }
  }

  /** Whether this wallet signed the message. A contract wallet, such as a smart account, answers for itself on Ink. */
  async function signedBy(wallet, message, signature) {
    try { if (lower(verifyMessage(message, signature)) === wallet) return true; } catch { /* Not a plain key: maybe a contract wallet. */ }
    try {
      if ((await ink.rpc('eth_getCode', [wallet, 'latest'])) === '0x') return false;
      return lower(await ink.call(wallet, SIGNER, 'isValidSignature', [hashMessage(message), signature])).slice(0, 10) === MAGIC;
    } catch (error) {
      if (error.refused) return false;
      fail(503, 'Ink did not answer, so the signature could not be checked. Try again in a moment.');
    }
  }
  // Choices are written one after the other, and the board is read again after each.
  const change = job => { const run = queue.then(job); queue = run.catch(() => {}); return run; };
  function record(wallet, choice) {
    visibility[wallet] = choice;
    cached = undefined;
    info('donors.visibility', { wallet: walletTag(wallet), hidden: choice.hidden, by: choice.by });
    return save(choices, visibility, 0o600);
  }
  const answer = async choice => ({ hidden: choice.hidden, board: await view().catch(() => null) });
  function readWallet(address, wanted) {
    const wallet = lower(address);
    if (typeof address !== 'string' || !ADDRESS.test(wallet)) fail(400, 'Invalid wallet.');
    if (typeof wanted !== 'boolean') fail(400, 'Say whether to hide the wallet or show it.');
    return wallet;
  }

  return {
    view,
    /** What one wallet gave through the mint, all recaps together. Null when it has not minted yet. */
    async givenBy(address) {
      const wallet = lower(address);
      if (!target || !ADDRESS.test(wallet)) return null;
      await view();
      let totalWei = 0n, nfts = 0;
      for (const gift of state?.gifts ?? []) if (gift.minter === wallet) { totalWei += BigInt(gift.amountWei); nfts += gift.quantity; }
      return nfts ? { totalWei: String(totalWei), nfts } : null;
    },
    /** A choice signed by the wallet itself. */
    async setVisibility({ address, hidden: wanted, signedAt, signature } = {}) {
      const wallet = readWallet(address, wanted), time = typeof signedAt === 'string' ? Date.parse(signedAt) : NaN;
      if (!Number.isFinite(time) || new Date(time).toISOString() !== signedAt) fail(400, 'Invalid signing time.');
      if (time < now() - SIGN_WINDOW || time > now() + AHEAD) fail(400, 'This signature has expired. Please sign again.');
      if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130,4096}$/.test(signature)) fail(400, 'Invalid signature.');
      const minute = Math.floor(now() / MINUTE);
      if (budget.minute !== minute) Object.assign(budget, { minute, used: 0 });
      if (++budget.used > CHANGES_A_MINUTE) fail(429, 'Too many requests. Please try again in a minute.');
      if (!await signedBy(wallet, boardMessage(wallet, wanted, signedAt), signature)) fail(403, 'This signature is not from this wallet.');
      return change(async () => {
        const list = await readChoices(), saved = list[wallet];
        if (saved?.by === 'admin' && saved.hidden) fail(403, 'This wallet was taken off the board by the site. Write to us to change that.');
        if (saved && time <= saved.at) fail(409, 'A newer choice is already saved for this wallet.');
        if (!saved && !wanted) return answer({ hidden: false });
        if (!saved && Object.keys(list).length >= MOST_CHOICES) fail(503, 'The board cannot take more choices right now.');
        const choice = { hidden: wanted, at: time, by: 'wallet' };
        await record(wallet, choice);
        return answer(choice);
      });
    },
    /** For a name that should not be shown. Only the site's key opens it, and the wallet cannot undo it. */
    async setByAdmin({ address, hidden: wanted } = {}) {
      const wallet = readWallet(address, wanted);
      return change(async () => {
        await readChoices();
        const choice = { hidden: wanted, at: now(), by: 'admin' };
        await record(wallet, choice);
        return answer(choice);
      });
    },
  };
}
