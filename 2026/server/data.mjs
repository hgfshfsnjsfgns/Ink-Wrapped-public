import { END, START, YEAR, addressHash, busiestMonths, dailyCalendar, provenance, summarizeTransactions, summarizeTransfers } from '../src/season.js';
import { comparisonPeriod, getRibbon } from '../src/memories.js';
import { appName, classify, plainText } from '../src/actions.js';
import { galleryImage, imageId, isAdvert } from './gallery.mjs';
import { DEFAULT_INDEX, IndexUnavailableError, OFFICIAL_INDEX, PREVIOUS_START_BLOCK, START_BLOCK, makeIndex } from './index.mjs';
import { linked } from './limit.mjs';
import { DEFAULT_ARCHIVE, archive } from './nonce.mjs';
import { DEFAULT_RPC, canonicalReceipt, makeRpc, receiptFee, sameBlock, transferLog } from './rpc.mjs';
import { hash, integer, quantity } from './wire.mjs';
import { summarizeTydro } from './tydro.mjs';

export { IndexUnavailableError };

const PAGE_LIMIT = 12;
const VERIFY_LIMIT = 320;
const BUSY_VERIFY_LIMIT = 48;
const VERIFY_TIMEOUT = 10_000;
const MAX_SAFE_LAG = 15 * 60_000;
const DAY = 86_400_000;
// A clock read from fewer days than this, or than half the active days, says more about one week than about the year.
const CLOCK_DAYS = 14;
const TRANSFER_TYPES = new Set(['ERC-20', 'ERC-721', 'ERC-1155']);
const CURRENT_SEASON = { start: START, end: END, openingBlock: START_BLOCK };
const PREVIOUS_SEASON = { start: Date.UTC(YEAR - 1, 0), end: START, openingBlock: PREVIOUS_START_BLOCK };

async function selectAnchor(index, rpc, cutoff, { start, openingBlock }, signal) {
  const recent = (block) => head.timestamp - block.timestamp <= MAX_SAFE_LAG;
  const [head, firstSafe] = await Promise.all([index.head(), rpc.safe()]);
  // A node stuck in the past still answers: another one may be up to date.
  const safe = firstSafe && !recent(firstSafe) ? await rpc.safe(recent) ?? firstSafe : firstSafe;
  const usableSafe = safe && recent(safe);
  const [openingPrevious, opening] = usableSafe ? await rpc.neighbors(openingBlock) : [];
  const verifiedOpening = opening?.number === openingBlock && opening.timestamp === start
    && openingPrevious?.number === openingBlock - 1 && openingPrevious.timestamp < start;
  let indexed = head;
  if (usableSafe && safe.number < head.number) {
    try {
      indexed = await index.at(safe.number);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof IndexUnavailableError)) throw error;
    }
  }
  const bounded = indexed.timestamp >= cutoff;
  let block = indexed;
  let local = null;
  if (bounded) {
    const edge = verifiedOpening ? await rpc.before(cutoff, openingPrevious, safe) : null;
    if (edge && edge.next.number <= indexed.number) {
      try {
        const [previous, next] = await Promise.all([
          index.at(edge.previous.number),
          edge.next.number === indexed.number ? indexed : index.at(edge.next.number),
        ]);
        if (sameBlock(previous, edge.previous) && sameBlock(next, edge.next)) {
          block = previous;
          local = edge.previous;
        }
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof IndexUnavailableError)) throw error;
      }
    }
    if (!local) block = await index.before(cutoff, indexed);
  } else if (verifiedOpening && block.number <= safe.number) {
    local = block.number === safe.number ? safe : await rpc.at(block.number);
  }

  return {
    block,
    start,
    canonical: sameBlock(block, local),
    end: bounded ? cutoff : Math.min(cutoff, block.timestamp + 1),
  };
}

function transactionRows(data, account) {
  const seen = new Map();
  const rows = [];
  let complete = data.complete;
  for (const { item, ...row } of data.rows) {
    const transaction = hash(item.hash);
    if (!transaction || addressHash(item.from?.hash) !== account) {
      complete = false;
      continue;
    }
    if (seen.has(transaction)) {
      if (seen.get(transaction) !== row.block) complete = false;
      continue;
    }
    seen.set(transaction, row.block);
    const contract = addressHash(item.created_contract?.hash)
      || (item.to?.is_contract ? addressHash(item.to.hash) : null);
    const fee = item.fee?.type === 'actual' ? quantity(item.fee.value) : null;
    rows.push({
      ...row,
      transaction,
      blockHash: hash(item.block_hash),
      to: addressHash(item.to?.hash),
      contract,
      contractProof: contract ? 'index' : null,
      app: contract ? appName(contract, item.to?.name ?? item.created_contract?.name, item.to?.implementations) : null,
      action: classify({ method: item.method, name: item.to?.name, created: Boolean(item.created_contract), isContract: Boolean(item.to?.is_contract) }),
      failed: item.status === 'error',
      valueWei: quantity(item.value) ?? 0n,
      rate: Number(item.historic_exchange_rate) > 0 ? Number(item.historic_exchange_rate) : null,
      fee: { value: fee, complete: fee !== null, proof: fee === null ? null : 'index' },
    });
  }
  return { ...data, rows, complete };
}

function transferRows(data, account) {
  const seen = new Map();
  const rows = [];
  let complete = data.complete;
  for (const { item, ...row } of data.rows) {
    const kind = item.token_type || item.token?.type;
    if (typeof kind !== 'string' || !kind) {
      complete = false;
      continue;
    }
    if (!TRANSFER_TYPES.has(kind)) continue;
    const transaction = hash(item.transaction_hash);
    const token = addressHash(item.token?.address_hash);
    const from = addressHash(item.from?.hash);
    const to = addressHash(item.to?.hash);
    const logIndex = integer(item.log_index);
    if (!transaction || !token || !from || !to || (from !== account && to !== account) || logIndex === null) {
      complete = false;
      continue;
    }
    const key = `${transaction}:${logIndex}`;
    const fingerprint = `${row.block}:${token}:${from}:${to}:${kind}`;
    if (seen.has(key)) {
      if (seen.get(key) !== fingerprint) complete = false;
      continue;
    }
    seen.set(key, fingerprint);
    rows.push({ ...row, transaction, blockHash: hash(item.block_hash), logIndex, kind, token, from, to,
      value: kind === 'ERC-20' ? item.total?.value : undefined, symbol: item.token?.symbol, tokenName: plainText(item.token?.name, 48),
      image: kind !== 'ERC-20' && to === account && item.token?.reputation !== 'scam' && !isAdvert(item.token?.name) ? galleryImage(item.total?.token_instance) : null });
  }
  return { ...data, rows, complete };
}

function verifyRow(row, kind, account, block, receipt, { start, end }) {
  if (!block) return row;
  if (block.number !== row.block || (row.blockHash && row.blockHash !== block.hash)
    || !block.transactions.has(row.transaction) || block.timestamp < start || block.timestamp >= end) return null;

  const verified = { ...row, timestamp: block.timestamp, proof: 'mixed' };
  if (!receipt) return verified;
  if (kind === 'transfers') {
    const matches = transferLog(receipt, row);
    if (matches === false) return null;
    if (matches === true) verified.proof = 'rpc';
    return verified;
  }
  if (addressHash(receipt.from) !== account || addressHash(receipt.to) !== row.to) return null;

  verified.proof = 'rpc';
  // The operator fee formula changed during 2025. Comparisons consume activity only.
  if (start === START) {
    const value = receiptFee(receipt);
    if (value !== null) verified.fee = { value, complete: true, proof: 'rpc' };
    else verified.fee = { ...row.fee, complete: false };
  }
  if (row.to === null) {
    verified.contract = addressHash(receipt.contractAddress);
    verified.contractProof = verified.contract ? 'rpc' : null;
  }
  return verified;
}

/** Reads blocks and receipts as soon as the index names them, so the check is nearly over when the last page arrives. */
function readAhead(rpc, signal) {
  const blocks = new Map();
  const receipts = new Map();
  const asked = new Set();
  const open = [];
  const { signal: deadline } = linked(signal, VERIFY_TIMEOUT * 2);
  return {
    blocks, receipts,
    add(rows, limit) {
      const hashes = [], numbers = [];
      for (const { item, block } of rows) {
        const transaction = hash(item.hash ?? item.transaction_hash);
        if (!transaction || asked.has(transaction)) continue;
        if (asked.size >= limit * 2) break; // Hashes and blocks are both counted.
        asked.add(transaction);
        hashes.push(transaction);
        if (!asked.has(block)) { asked.add(block); numbers.push(block); }
      }
      const keep = (target) => (found) => { for (const [key, value] of found) target.set(key, value); };
      if (hashes.length) open.push(rpc.receipts(hashes, deadline).then(keep(receipts)).catch(() => {}));
      if (numbers.length) open.push(rpc.blocks(numbers, deadline).then(keep(blocks)).catch(() => {}));
    },
    settled: () => Promise.all(open),
  };
}

async function verifyHistory(transactions, transfers, account, rpc, anchor, signal, limit, ahead) {
  const deadline = linked(signal, VERIFY_TIMEOUT).signal;
  const recent = [...transactions.rows, ...transfers.rows].sort((a, b) => b.block - a.block);
  const candidates = new Map();
  for (const row of recent) {
    if (!candidates.has(row.transaction)) candidates.set(row.transaction, row.block);
    if (candidates.size >= limit) break;
  }
  const hashes = [...candidates.keys()];
  const numbers = [...new Set(candidates.values())];
  await ahead.settled();
  signal.throwIfAborted();
  const missing = (keys, known) => keys.filter((key) => !known.has(key));
  const [lateBlocks, lateReceipts, current] = await Promise.all([
    rpc.blocks(missing(numbers, ahead.blocks), deadline), rpc.receipts(missing(hashes, ahead.receipts), deadline), rpc.at(anchor.block.number),
  ]);
  signal.throwIfAborted();
  const blocks = new Map([...ahead.blocks, ...lateBlocks]);
  const receipts = new Map([...ahead.receipts, ...lateReceipts]);

  function verifiedData(data, kind) {
    const rows = [];
    let complete = data.complete;
    for (const row of data.rows) {
      const block = blocks.get(row.block);
      const receipt = canonicalReceipt(receipts.get(row.transaction), block, row.transaction);
      const observed = verifyRow(row, kind, account, block, receipt, anchor);
      if (observed) rows.push(observed);
      else complete = false;
    }
    return { ...data, rows, complete };
  }

  if (current && !sameBlock(current, anchor.block)) {
    return { transactions, transfers, canonical: false };
  }
  return {
    transactions: verifiedData(transactions, 'transactions'),
    transfers: verifiedData(transfers, 'transfers'),
    canonical: true,
  };
}

// Too many transactions to read them all: the nonce gives the exact count, days, streak and first day.
// Apps, actions, hours and fees stay those of the latest transactions read, which the story says.
function withCount(tx, exact, start) {
  if (tx.txComplete) return tx;
  const fits = (counts, sample) => exact.total >= tx.txCount && counts.every((count, index) => count >= (sample?.[index] ?? 0));
  if (!exact || !(exact.daily ? fits(exact.daily, tx.daily) : fits(exact.months, tx.months))) {
    return { ...tx, hours: tx.activeDays >= CLOCK_DAYS ? tx.hours : null };
  }
  // A past season is only compared month by month.
  if (!exact.daily) {
    const peakMonths = busiestMonths(exact.months);
    return { ...tx, months: exact.months, peakMonth: peakMonths[0] ?? null, peakMonths, daily: null, weekdays: null, hours: null,
      txCount: exact.total, txExact: true, txSeen: tx.txCount };
  }
  const days = dailyCalendar(exact.daily, start);
  const firstDay = start + exact.daily.findIndex(Boolean) * DAY;
  const opening = exact.opening ?? (exact.total ? { timestamp: firstDay, action: 'other', app: null } : null);
  return {
    ...tx, ...days, txCount: exact.total, txExact: true, txSeen: tx.txCount,
    hours: tx.activeDays >= Math.min(CLOCK_DAYS, Math.ceil(days.activeDays / 2)) ? tx.hours : null,
    first: opening?.timestamp ?? null, opening,
  };
}

function result(address, normalized, anchor, transactions, transfers, exact = null) {
  const anchorSource = anchor.canonical ? 'rpc' : 'index';
  const { verification: txProof, ...sampled } = summarizeTransactions(transactions, 'index', anchor.start);
  const tx = withCount(sampled, exact, anchor.start);
  const { verification: transferProof, ...assets } = summarizeTransfers(transfers, normalized, 'index');
  const verification = { ...txProof, transfers: transferProof, anchor: anchor.block ? anchorSource : null };
  const source = provenance(Object.values(verification), anchorSource);
  return {
    address, demo: false, source, asOfBlock: anchor.block?.number ?? null, start: anchor.start, end: anchor.end,
    ...tx, ...assets, gallery: assets.gallery.map(item => ({ ...item, id: imageId(item.image) })), verification,
  };
}

// A first day this quiet fits on one index page, which then names the wallet's first transaction.
const FIRST_PAGE = 90;

// The day-by-day count from the nonce, and the first transaction of the season when it is cheap to find.
async function countSent(account, season, anchor, index, nonces) {
  if (!anchor.block) return null;
  const days = Math.ceil((season.end - season.start) / DAY);
  const monthly = season !== CURRENT_SEASON;
  const exact = await nonces.calendar(account, { start: season.start, openingBlock: season.openingBlock, days, monthly }, anchor.block);
  const firstDay = exact?.daily ? exact.daily.findIndex(Boolean) : -1;
  if (firstDay === -1 || exact.daily[firstDay] > FIRST_PAGE) return exact;
  try {
    const dayStart = season.start + firstDay * DAY;
    const page = await index.scan('transactions', account, { number: season.openingBlock + (firstDay + 1) * 86_400 - 1 }, anchor.end, {
      start: season.start, openingBlock: season.openingBlock, maxPages: 1, onPage() {},
    });
    const day = transactionRows(page, account).rows.filter((row) => row.timestamp >= dayStart && row.timestamp < dayStart + DAY);
    const first = day.length === exact.daily[firstDay] ? day.at(-1) : null;
    return first ? { ...exact, opening: { timestamp: first.timestamp, action: first.action ?? 'other', app: first.app ?? null } } : exact;
  } catch {
    return exact;
  }
}

async function readSeason(address, season, {
  signal, onProgress, now = Date.now(), fetcher = fetch, indexFetcher = fetcher, rpcFetcher = fetcher,
  // Ink Explorer first, up to the share of its allowance that its visitors can spare. The official index takes the rest.
  indexUrl = `${process.env.INK_EXPLORER_API || DEFAULT_INDEX},${OFFICIAL_INDEX}`, rpcUrl = process.env.INK_RPC || DEFAULT_RPC,
  archiveUrl = process.env.INK_ARCHIVE_RPC || DEFAULT_ARCHIVE, archiveFetcher = rpcFetcher, nonces = archive,
  maxPages = PAGE_LIMIT, verificationLimit = VERIFY_LIMIT, parallel = true,
} = {}) {
  const account = addressHash(address);
  if (!account) throw new TypeError('Enter a valid Ink address.');
  if (!Number.isFinite(now)) throw new TypeError('Invalid report cutoff.');
  signal?.throwIfAborted();

  const cutoff = Math.min(season.end, Math.max(season.start, now));
  if (cutoff === season.start) {
    const empty = { rows: [], pages: 0, complete: true };
    return result(address.trim(), account, { block: null, start: season.start, end: cutoff, canonical: false }, empty, empty);
  }

  const controller = linked(signal);
  const parentSignal = controller.signal;
  const index = makeIndex(indexUrl, indexFetcher, parentSignal);
  const rpc = makeRpc(rpcUrl, rpcFetcher, parentSignal);
  try {
    onProgress?.({ stage: 'rpc' });
    const anchor = await selectAnchor(index, rpc, cutoff, season, parentSignal);
    if (anchor.end <= season.start) throw new IndexUnavailableError('Ink Explorer has no indexed blocks in the season yet.');
    onProgress?.({ stage: 'index' });
    let pages = 0;
    const scanOptions = {
      start: season.start,
      openingBlock: season.openingBlock,
      maxPages: Math.max(1, Math.min(maxPages, PAGE_LIMIT)),
      onPage() {
        pages += 1;
        onProgress?.({ stage: 'index', pages });
      },
    };
    let counting = null;
    const count = () => {
      counting ??= countSent(account, season, anchor, index, nonces(archiveUrl, archiveFetcher, parentSignal));
      counting.catch(() => {});
    };
    const ahead = readAhead(rpc, parentSignal);
    let busy = false;
    const onRows = (rows) => {
      if (anchor.canonical && season === CURRENT_SEASON) ahead.add(rows, Math.min(verificationLimit, busy ? BUSY_VERIFY_LIMIT : VERIFY_LIMIT));
    };
    const [txData, assetData] = await Promise.all([
      index.scan('transactions', account, anchor.block, anchor.end, { ...scanOptions, parallel, onRows, onBusy() { busy = true; count(); } }),
      index.scan('transfers', account, anchor.block, anchor.end, { ...scanOptions, parallel, onRows }),
    ]);
    let transactions = transactionRows(txData, account);
    let transfers = transferRows(assetData, account);
    let canonical = anchor.canonical;
    if (transactions.complete) counting = null;
    else count();
    // A wallet too busy to read in full is counted from its nonce. Its sample gets a light check, and a past
    // season none, which leaves the public RPC's rate limit to the count.
    const limit = Math.min(verificationLimit, VERIFY_LIMIT, counting ? (season === CURRENT_SEASON ? BUSY_VERIFY_LIMIT : 0) : VERIFY_LIMIT);
    if (anchor.canonical && limit > 0) {
      onProgress?.({ stage: 'verify' });
      ({ transactions, transfers, canonical } = await verifyHistory(transactions, transfers, account, rpc, anchor, parentSignal, limit, ahead));
    }
    const exact = await counting;
    parentSignal.throwIfAborted();
    const tydro = season === CURRENT_SEASON ? await summarizeTydro(transfers, account, anchor, season.openingBlock, rpc.read).catch(() => null) : null;
    parentSignal.throwIfAborted();
    return { ...result(address.trim(), account, { ...anchor, canonical }, transactions, transfers, exact), tydro };
  } catch (error) {
    controller.abort();
    throw error;
  }
}

export function getReport(address, options) {
  return readSeason(address, CURRENT_SEASON, options);
}

/**
 * The same period of 2025 by nonce: no page of history to read. Only for a wallet whose nonce gives the same 2026
 * count as its transactions, since a delegated account can also move its nonce without sending any.
 */
async function countedBefore(report, cutoff, { signal = new AbortController().signal, fetcher = fetch, rpcFetcher = fetcher, archiveFetcher = rpcFetcher,
  rpcUrl = process.env.INK_RPC || DEFAULT_RPC, archiveUrl = process.env.INK_ARCHIVE_RPC || DEFAULT_ARCHIVE, nonces = archive } = {}) {
  const account = addressHash(report.address), { start, openingBlock } = PREVIOUS_SEASON;
  if (!Number.isSafeInteger(report.asOfBlock)) return null;
  const rpc = makeRpc(rpcUrl, rpcFetcher, signal), count = nonces(archiveUrl, archiveFetcher, signal);
  const safe = await rpc.safe();
  const [previous, opening] = safe ? await rpc.neighbors(openingBlock) : [];
  if (opening?.timestamp !== start || previous?.number !== openingBlock - 1 || previous.timestamp >= start) return null;
  const edge = await rpc.before(cutoff, previous, safe);
  if (!edge || edge.previous.number < openingBlock) return null;
  const season = { start: START, openingBlock: START_BLOCK, monthly: true };
  const current = await count.calendar(account, season, { number: report.asOfBlock, timestamp: START + (report.asOfBlock - START_BLOCK) * 1000 });
  if (current?.total !== report.txCount) return null;
  const found = await count.calendar(account, { start, openingBlock, monthly: true }, edge.previous);
  return found && { start, end: cutoff, asOfBlock: edge.previous.number, txCount: found.total, txExact: true, txComplete: false, months: found.months,
    transfersComplete: false, activeDays: null, contracts: null, incomingTransfers: null };
}

export async function getComparison(currentReport, options = {}) {
  const { address, start, end } = currentReport;
  if (!addressHash(address) || start !== START || !Number.isSafeInteger(end) || end < START || end > END) {
    throw new TypeError('Expected a 2026 Ink recap.');
  }
  options.signal?.throwIfAborted();
  const { basis } = getRibbon(currentReport);
  const current = comparisonPeriod(currentReport, basis);
  const result = { current, previous: null, basis, comparable: false, reason: 'no-period' };
  if (end === START) return result;
  const cutoff = new Date(end);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  let priorReport = null;
  try {
    if (basis === 'transactions') priorReport = await countedBefore(currentReport, cutoff.getTime(), options);
    priorReport ??= await readSeason(address, PREVIOUS_SEASON, { ...options, now: cutoff.getTime() });
  } catch (error) {
    options.signal?.throwIfAborted();
    if (!(error instanceof IndexUnavailableError)) throw error;
    return { ...result, reason: 'history-unavailable' };
  }
  const previous = comparisonPeriod(priorReport, basis);
  if (priorReport.end !== cutoff.getTime()) return { ...result, previous, reason: 'period-mismatch' };
  const counted = report => basis === 'incoming' ? report.transfersComplete : report.txComplete || report.txExact === true;
  if (![currentReport, priorReport].every(counted)) {
    return { ...result, previous, reason: 'partial-history' };
  }
  return { ...result, previous, comparable: true, reason: null };
}
