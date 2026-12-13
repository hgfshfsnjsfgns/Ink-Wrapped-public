import { demoTydro } from './tydro.js';
export const YEAR = 2026;
export const START = Date.UTC(YEAR, 0, 1);
export const END = Date.UTC(YEAR + 1, 0, 1);

const DAY = 86_400_000;
const ADDRESS = /^0x[0-9a-f]{40}$/i;

export function isAddress(value) {
  return typeof value === 'string' && ADDRESS.test(value.trim());
}

export function addressHash(value) {
  return isAddress(value) ? value.trim().toLowerCase() : null;
}

// Precompiles, the burn address, OP Stack predeploys and the deposit sender belong to the chain, not to a person.
const SYSTEM = /^0x(?:0{37}[0-9a-f]{3}|0{36}dead|42000{33}[0-9a-f]{3}|(?:dead){9}[0-9a-f]{4})$/i;
export function isSystemAddress(value) {
  return isAddress(value) && SYSTEM.test(value.trim());
}

export function shortAddress(value) {
  if (!isAddress(value)) return value;
  const address = value.trim();
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

// Count, days and streak are exact, even when only the latest transactions were read one by one.
export const txCounted = report => report.txComplete === true || report.txExact === true;

export function busiestMonths(months) {
  const peak = Math.max(...months);
  return peak > 0 ? months.flatMap((count, month) => count === peak ? [month] : []) : [];
}

// Calendar boundaries are UTC. A run or busiest day tied with an earlier one keeps the earlier date.
function calendar(rows, start) {
  const year = new Date(start).getUTCFullYear();
  const daily = Array((Date.UTC(year + 1, 0, 1) - start) / DAY).fill(0);
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0);
  const months = Array(12).fill(0);
  let first = null;
  let last = null;
  for (const { timestamp } of rows) {
    const day = Math.floor((timestamp - start) / DAY);
    if (!Number.isInteger(day) || day < 0 || day >= daily.length) throw new RangeError('Transaction outside the season.');
    const time = new Date(timestamp);
    daily[day]++;
    hours[time.getUTCHours()]++;
    weekdays[(time.getUTCDay() + 6) % 7]++;
    months[time.getUTCMonth()]++;
    first = first === null ? timestamp : Math.min(first, timestamp);
    last = last === null ? timestamp : Math.max(last, timestamp);
  }

  const peakMonths = busiestMonths(months);
  return { daily, hours, weekdays, months, peakMonth: peakMonths[0] ?? null, peakMonths, first, last, ...runs(daily, start) };
}

function runs(daily, start) {
  let streak = 0;
  let streakStart = null;
  let streakEnd = null;
  let peakDay = null;
  let activeDays = 0;
  let run = 0;
  for (const [index, count] of daily.entries()) {
    if (!count) { run = 0; continue; }
    const timestamp = start + index * DAY;
    activeDays++;
    run++;
    if (run > streak) {
      streak = run;
      streakEnd = timestamp;
      streakStart = timestamp - (run - 1) * DAY;
    }
    if (!peakDay || count > peakDay.count) peakDay = { timestamp, count };
  }
  return { activeDays, peakDay, streak, streakStart, streakEnd };
}

/** The same calendar from exact daily counts, for wallets with too many transactions to read one by one. */
export function dailyCalendar(daily, start) {
  const weekdays = Array(7).fill(0);
  const months = Array(12).fill(0);
  for (const [index, count] of daily.entries()) {
    if (!count) continue;
    const time = new Date(start + index * DAY);
    weekdays[(time.getUTCDay() + 6) % 7] += count;
    months[time.getUTCMonth()] += count;
  }
  const peakMonths = busiestMonths(months);
  return { daily, weekdays, months, peakMonth: peakMonths[0] ?? null, peakMonths, ...runs(daily, start) };
}

function leaders(counts) {
  return [...counts.values()].sort((a, b) => b.count - a.count || a.address.localeCompare(b.address)
    || (a.kind ?? '').localeCompare(b.kind ?? '')).slice(0, 6);
}

// A token's indexed symbol is display metadata. Its address and standard identify the asset.
export function assetSymbol(value) {
  if (typeof value !== 'string' || value.length > 32) return undefined;
  const symbol = value.trim();
  return /^[A-Za-z0-9$][A-Za-z0-9._+$-]{0,15}$/.test(symbol) ? symbol : undefined;
}

// Season facts the index already returns with each transaction.
function activityFacts(rows) {
  const actions = new Map();
  const apps = new Map();
  let failed = 0;
  let valueWei = 0n;
  let feeUsd = 0;
  let opening = null;
  for (const row of rows) {
    const action = row.action ?? 'other';
    actions.set(action, (actions.get(action) ?? 0) + 1);
    if (row.failed) failed++;
    else valueWei += row.valueWei ?? 0n;
    if (feeUsd !== null) feeUsd = row.rate && row.fee.value !== null ? feeUsd + Number(row.fee.value) / 1e18 * row.rate : null;
    if (!opening || row.timestamp < opening.timestamp) opening = { timestamp: row.timestamp, action, app: row.app ?? null };
    // An approval is paperwork for the next call, so it does not make an app a favourite.
    if (!row.contract || action === 'approve') continue;
    const key = row.app ?? row.contract;
    const entry = apps.get(key);
    if (entry) { entry.count++; entry.first = Math.min(entry.first, row.timestamp); }
    else apps.set(key, { address: row.contract, name: row.app ?? null, count: 1, first: row.timestamp });
  }
  const ranked = [...apps.values()].sort((a, b) => b.count - a.count || a.address.localeCompare(b.address));
  return {
    actions: [...actions].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
    apps: ranked.slice(0, 5).map(({ first, ...row }) => row),
    stamps: ranked.filter(row => row.name).slice(0, 24).map(({ name, first }) => ({ name, first })),
    failed, valueWei: String(valueWei), feeUsd, opening,
  };
}

// One image per collection first, then the remaining ones, newest first.
function galleryOf(rows) {
  const seen = new Set();
  const perToken = new Set();
  const lead = [], rest = [];
  for (const { image, tokenName, token, from, to } of rows) {
    if (!image || from === to || seen.has(image)) continue;
    seen.add(image);
    (perToken.has(token) ? rest : lead).push({ image, name: tokenName ?? null });
    perToken.add(token);
  }
  return [...lead, ...rest].slice(0, 12);
}

export function provenance(records, empty = null) {
  const sources = new Set(records.filter(Boolean));
  if (sources.has('mixed') || sources.size > 1) return 'mixed';
  return sources.values().next().value ?? empty;
}

export function summarizeTransactions({ rows, complete, pages }, anchorSource, start = START) {
  const available = complete || pages > 0 || rows.length > 0;
  const contracts = new Map();
  let gasWei = 0n;
  let allFeesKnown = true;
  for (const { contract, fee } of rows) {
    if (contract) {
      const entry = contracts.get(contract);
      if (entry) entry.count++;
      else contracts.set(contract, { address: contract, count: 1 });
    }
    if (fee.value !== null) gasWei += fee.value;
    if (!fee.complete) allFeesKnown = false;
  }

  const empty = complete && rows.length === 0 ? anchorSource : null;
  const rhythm = calendar(rows, start);
  return {
    ...rhythm,
    daily: available ? rhythm.daily : null,
    hours: available ? rhythm.hours : null,
    weekdays: available ? rhythm.weekdays : null,
    txComplete: complete,
    txCount: rows.length,
    contracts: contracts.size,
    topContracts: available ? leaders(contracts) : null,
    gasWei,
    feeComplete: complete && allFeesKnown,
    ...(available ? activityFacts(rows) : {}),
    verification: {
      transactions: provenance(rows.map((row) => row.proof), empty),
      contracts: provenance(rows.filter((row) => row.contract).map((row) => row.contractProof), rows.length ? 'index' : empty),
      fees: provenance(rows.map((row) => row.fee.proof), empty),
    },
  };
}

export function summarizeTransfers({ rows, pages, complete }, address, anchorSource) {
  const available = pages > 0 || complete;
  const tokens = new Set();
  const collections = new Set();
  const receivedCollections = new Set();
  const assets = new Map();
  const incomingMonths = Array(12).fill(0);
  let tokenTransfers = 0;
  let nftTransfers = 0;
  let incomingTransfers = 0;
  let outgoingTransfers = 0;
  let selfTransfers = 0;
  let receivedNftTransfers = 0;
  let firstNftReceived = null;

  for (const { kind, token, symbol: label, from, to, timestamp, transaction, logIndex } of rows) {
    const key = `${kind}:${token}`;
    const symbol = assetSymbol(label);
    const entry = assets.get(key);
    if (entry) {
      entry.count++;
      // Conflicting labels across pages are omitted, independently of the scan order.
      if (symbol && entry.symbol !== null) entry.symbol = entry.symbol && entry.symbol !== symbol ? null : symbol;
    } else assets.set(key, { address: token, kind, count: 1, symbol });
    if (kind === 'ERC-20') {
      tokenTransfers += 1;
      tokens.add(token);
    } else {
      nftTransfers += 1;
      collections.add(token);
    }
    if (from === address) outgoingTransfers += 1;
    if (to !== address) continue;
    incomingTransfers += 1;
    if (Number.isFinite(timestamp)) incomingMonths[new Date(timestamp).getUTCMonth()] += 1;
    if (from === address) {
      selfTransfers += 1;
    } else if (kind !== 'ERC-20') {
      receivedNftTransfers += 1;
      receivedCollections.add(token);
      if (Number.isFinite(timestamp) && (
        !firstNftReceived || timestamp < firstNftReceived.timestamp
        || (timestamp === firstNftReceived.timestamp && (transaction < firstNftReceived.transaction
          || (transaction === firstNftReceived.transaction && logIndex < firstNftReceived.logIndex)))
      )) firstNftReceived = { timestamp, transaction, logIndex, kind, token };
    }
  }

  return {
    transfersComplete: complete,
    topAssets: available ? leaders(assets).map(({ symbol, ...asset }) => symbol ? { ...asset, symbol } : asset) : null,
    tokenTransfers: available ? tokenTransfers : null,
    nftTransfers: available ? nftTransfers : null,
    tokens: available ? tokens.size : null,
    collections: available ? collections.size : null,
    incomingTransfers: available ? incomingTransfers : null,
    outgoingTransfers: available ? outgoingTransfers : null,
    incomingMonths: available ? incomingMonths : null,
    selfTransfers: available ? selfTransfers : null,
    receivedNftTransfers: available ? receivedNftTransfers : null,
    receivedCollections: available ? receivedCollections.size : null,
    firstNftReceived,
    gallery: galleryOf(rows),
    verification: provenance(rows.map((row) => row.proof), complete ? anchorSource : null),
  };
}

// The sample histograms, dates and streak all come from the same 346 example transactions.
function demoCalendar() {
  const schedule = [
    { total: 12, days: [5, 11, 20, 28] }, { total: 18, days: [2, 8, 12, 19, 25] },
    { total: 14, days: [2, 6, 13, 22, 28] }, { total: 30, days: [1, 5, 8, 13, 18, 23, 29] },
    { total: 27, days: [3, 7, 11, 15, 19, 23, 29] }, { total: 42, days: [2, 5, 9, 13, 17, 20, 23, 26, 29] },
    { total: 38, days: [2, 5, 9, 12, 14, 18, 22, 26, 30] }, { total: 33, days: [2, 6, 9, 13, 16, 19, 24, 28] },
    { total: 45, days: [2, 8, 9, 10, 11, 12, 13, 14, 18, 22, 27] }, { total: 34, days: [1, 4, 8, 12, 16, 20, 24, 29] },
    { total: 41, days: [1, 3, 7, 10, 12, 15, 18, 21, 24, 27, 29] }, { total: 12, days: [1, 2, 3, 4, 5] },
  ];
  const sampleHours = [8, 18, 13, 16, 17, 20, 11, 12, 21, 15, 18, 14, 19, 9, 23, 18, 10, 7, 22, 12, 18, 16, 15, 11, 21, 2, 17, 18, 3, 13, 1, 6, 5];
  const first = Date.UTC(YEAR, 0, 5, 14, 52);
  const last = Date.UTC(YEAR, 11, 5, 19, 21);
  const rows = [];
  for (const [month, { total, days }] of schedule.entries()) {
    for (let visit = 0; visit < total; visit++) {
      const burst = month === 8 && visit >= days.length && visit < days.length + 8;
      const day = burst ? 14 : days[visit % days.length];
      const hour = sampleHours[(rows.length * 7 + month) % sampleHours.length];
      const timestamp = Date.UTC(YEAR, month, day, hour, (visit * 19) % 60);
      rows.push({ timestamp: month === 11 && visit === 4 ? last : Math.max(first, Math.min(last, timestamp)) });
    }
  }
  return { ...calendar(rows, START), txCount: rows.length };
}

export function demoReport() {
  const sampleAddress = id => `0x2026${id.toString(16).padStart(36, '0')}`;
  return {
    ...demoCalendar(),
    address: 'Demo wallet',
    demo: true,
    source: null,
    asOfBlock: null,
    start: START,
    end: Date.UTC(YEAR, 11, 6),
    txComplete: true,
    transfersComplete: true,
    contracts: 28,
    topContracts: [[1, 82], [2, 54], [3, 33]].map(([id, count]) => ({ address: sampleAddress(id), count })),
    topAssets: [
      { address: '0x0200c29006150606b650577bbe7b6248f58470c1', kind: 'ERC-20', symbol: 'USDT0', count: 93 },
      { address: '0x4200000000000000000000000000000000000006', kind: 'ERC-20', symbol: 'WETH', count: 77 },
      { address: '0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98', kind: 'ERC-20', symbol: 'kBTC', count: 31 },
      { address: '0xfc421ad3c883bf9e7c4f42de845c4e4405799e73', kind: 'ERC-20', symbol: 'GHO', count: 18 },
      { address: sampleAddress(103), kind: 'ERC-721', symbol: 'INKPASS', count: 12 },
      { address: '0x0606fc632ee812ba970af72f8489baaa443c4b98', kind: 'ERC-20', symbol: 'ANITA', count: 9 },
    ],
    actions: [['swap', 118], ['gm', 64], ['bridge', 41], ['approve', 39], ['earn', 36], ['mint', 27], ['send', 21]].map(([key, count]) => ({ key, count })),
    apps: [['Velodrome', 82], ['DailyGM', 64], ['Relay', 41], ['Tydro', 29], ['OpenSea', 12]].map(([name, count], i) => ({ address: sampleAddress(i + 1), name, count })),
    stamps: [['Velodrome', 0, 5], ['DailyGM', 0, 11], ['Relay', 1, 8], ['Tydro', 3, 13], ['OpenSea', 5, 20], ['Nado', 8, 12]].map(([name, month, day]) => ({ name, first: Date.UTC(YEAR, month, day, 12) })),
    tydro: demoTydro(),
    failed: 4,
    valueWei: '3284000000000000000',
    feeUsd: 5.62,
    opening: { timestamp: Date.UTC(YEAR, 0, 5, 14, 52), action: 'swap', app: 'Velodrome' },
    gallery: [],
    gasWei: 1_940_030_924_000_000n,
    feeComplete: true,
    tokenTransfers: 238,
    nftTransfers: 19,
    tokens: 14,
    collections: 6,
    incomingTransfers: 127,
    outgoingTransfers: 141,
    incomingMonths: [4, 8, 6, 11, 12, 14, 11, 12, 19, 13, 14, 3],
    selfTransfers: 11,
    receivedNftTransfers: 12,
    receivedCollections: 4,
    firstNftReceived: { timestamp: Date.UTC(YEAR, 1, 8, 13), kind: 'ERC-721', transaction: null },
    verification: { transactions: null, contracts: null, transfers: null, fees: null },
  };
}
