import { ACTIONS, plainText } from './actions.js';
import { assetSymbol, isAddress, START, END } from './season.js';

const metrics = ['txCount', 'activeDays', 'contracts', 'streak'];
const optionalMetrics = ['tokens', 'collections', 'tokenTransfers', 'nftTransfers', 'incomingTransfers', 'outgoingTransfers'];
const count = value => Number.isSafeInteger(value) && value >= 0;
const DAY = 86_400_000;

// A sample, such as the hours of the latest transactions, may hold fewer than the total.
function validHistogram(series, length, total, sample = false) {
  if (series == null) return true;
  const sum = Array.isArray(series) && series.length === length && series.every(count) ? series.reduce((a, n) => a + n, 0) : -1;
  return sample ? sum >= 0 && sum <= total : sum === total;
}

function validLeaders(rows, report, assets) {
  if (rows == null) return true;
  if (!Array.isArray(rows) || rows.length > 6) return false;
  const keys = new Set();
  let tokenEvents = 0, nftEvents = 0, calls = 0;
  for (const row of rows) {
    if (!row || !isAddress(row.address) || row.address !== row.address.trim() || !count(row.count) || row.count === 0) return false;
    if (assets && !['ERC-20', 'ERC-721', 'ERC-1155'].includes(row.kind)) return false;
    const key = row.address.toLowerCase() + (assets ? row.kind : '');
    if (keys.has(key)) return false;
    keys.add(key);
    if (!assets) calls += row.count;
    else if (row.kind === 'ERC-20') tokenEvents += row.count;
    else nftEvents += row.count;
  }
  if (assets) return tokenEvents <= (report.tokenTransfers ?? 0) && nftEvents <= (report.nftTransfers ?? 0);
  return rows.length <= report.contracts && calls <= report.txCount;
}

function validInsights(value) {
  const coveredDay = ts => count(ts) && ts % DAY === 0 && ts >= value.start && ts < value.end;
  if (!validHistogram(value.hours, 24, value.txCount, !value.txComplete) || !validHistogram(value.weekdays, 7, value.txCount)
    || !validHistogram(value.daily, (END - START) / DAY, value.txCount)
    || !validLeaders(value.topContracts, value, false) || !validLeaders(value.topAssets, value, true)) return false;
  if (value.daily?.some((n, i) => n > 0 && value.start + i * DAY >= value.end)) return false;
  if (value.streakStart != null || value.streakEnd != null) {
    if (!coveredDay(value.streakStart) || !coveredDay(value.streakEnd) || value.streak === 0
      || (value.streakEnd - value.streakStart) / DAY + 1 !== value.streak) return false;
  }
  if (value.peakDay != null) {
    const { timestamp, count: n } = value.peakDay;
    if (!coveredDay(timestamp) || !count(n) || n === 0 || n > value.txCount) return false;
    if (value.daily && (value.daily[(timestamp - value.start) / DAY] !== n || value.daily.some(v => v > n))) return false;
  }
  return true;
}

export function readReport(value, address) {
  if (!value || !isAddress(value.address) || value.address.toLowerCase() !== address.toLowerCase()
    || value.demo !== false || value.start !== START || !Number.isSafeInteger(value.end) || value.end < START || value.end > END
    || !['rpc', 'index', 'mixed'].includes(value.source) || typeof value.gasWei !== 'string' || !/^\d{1,100}$/.test(value.gasWei)
    || !metrics.every(name => count(value[name])) || !optionalMetrics.every(name => value[name] === null || count(value[name]))
    || !Array.isArray(value.months) || value.months.length !== 12 || !value.months.every(count)
    || !['txComplete', 'transfersComplete', 'feeComplete'].every(name => typeof value[name] === 'boolean')
    || (value.txExact != null && typeof value.txExact !== 'boolean') || (value.txSeen != null && (!count(value.txSeen) || value.txSeen > value.txCount))
    || (value.peakMonth !== null && (!count(value.peakMonth) || value.peakMonth > 11))
    || ![value.first, value.last, value.cachedAt ?? null].every(time => time === null || (count(time) && time < 8.64e15))
    || !validInsights(value)) {
    throw new Error('Invalid recap response.');
  }
  const report = { ...value, gasWei: BigInt(value.gasWei) };
  if (Array.isArray(value.topAssets)) report.topAssets = value.topAssets.map(({ address, kind, count, symbol }) => {
    const label = assetSymbol(symbol);
    return label ? { address, kind, count, symbol: label } : { address, kind, count };
  });
  return Object.assign(report, readFacts(value));
}

// These fields decorate the story. Anything malformed is dropped and its scene is skipped.
function readFacts(value) {
  const rows = (list, limit, read) => Array.isArray(list) ? list.slice(0, limit).map(read).filter(Boolean) : [];
  const actions = rows(value.actions, 10, row => row && Object.hasOwn(ACTIONS, row.key) && count(row.count) && row.count > 0 ? { key: row.key, count: row.count } : null);
  return {
    // Actions describe the transactions read one by one: all of them, or the latest ones of a very busy wallet.
    actions: actions.reduce((sum, row) => sum + row.count, 0) === (value.txExact === true && count(value.txSeen) ? value.txSeen : value.txCount) ? actions : [],
    apps: rows(value.apps, 5, row => row && isAddress(row.address) && count(row.count) && row.count > 0 ? { address: row.address, name: plainText(row.name), count: row.count } : null),
    stamps: rows(value.stamps, 24, row => row && plainText(row.name) && Number.isSafeInteger(row.first) && row.first >= value.start && row.first < value.end ? { name: plainText(row.name), first: row.first } : null),
    gallery: rows(value.gallery, 12, row => /^https:\/\//.test(row?.image) && row.image.length <= 400 ? { image: row.image, id: /^[0-9a-f]{32}$/.test(row.id) ? row.id : null, name: plainText(row.name, 48) } : null),
    failed: count(value.failed) ? value.failed : null,
    valueWei: typeof value.valueWei === 'string' && /^\d{1,60}$/.test(value.valueWei) ? value.valueWei : null,
    feeUsd: Number.isFinite(value.feeUsd) && value.feeUsd >= 0 ? value.feeUsd : null,
    opening: value.opening && count(value.opening.timestamp) && Object.hasOwn(ACTIONS, value.opening.action)
      ? { timestamp: value.opening.timestamp, action: value.opening.action, app: plainText(value.opening.app) } : null,
  };
}

export async function fetchReport(address, { signal, onProgress }) {
  const url = new URL(`/api/wrapped/2026/${encodeURIComponent(address)}`, location.origin);
  let response;
  // When even the waiting line is full, the page asks again by itself for a few minutes.
  for (let attempt = 0; attempt < 40; attempt++) {
    response = await fetch(url, { signal, headers: { accept: 'application/x-ndjson' }, cache: 'no-store' });
    if (response.status !== 429) break;
    onProgress?.({ stage: 'queue' });
    const seconds = Math.min(30, Math.max(0, Number(response.headers.get('retry-after') ?? 10)));
    await new Promise(resolve => { setTimeout(resolve, seconds * 1000 * (1 + Math.random() / 2)); signal?.addEventListener('abort', resolve, { once: true }); });
  }
  if (!response.ok) throw new Error(response.status === 429 ? 'busy' : 'unavailable');
  if (response.headers.get('content-type')?.includes('application/json')) return readReport(await response.json(), address);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let report;
  function consume(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === 'error') throw new Error('unavailable');
    if (event.type === 'report') report = readReport(event.report, address);
    if (event.type === 'progress') onProgress(event);
  }
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split('\n');
      pending = lines.pop();
      for (const line of lines) consume(line);
      if (done) break;
    }
    consume(pending);
    if (!report) throw new Error('Incomplete response.');
    return report;
  } finally {
    reader.releaseLock();
  }
}
