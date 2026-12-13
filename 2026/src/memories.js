import { YEAR, busiestMonths, txCounted } from './season.js';
import { personaOf } from './persona.js';
import { readNado } from './nado.js';
import { readTydro } from './tydro.js';

const numbers = new Intl.NumberFormat('en-US');
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const lists = new Intl.ListFormat('en', { type: 'conjunction' });
const monthNames = Array.from({ length: 12 }, (_, index) => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, index)));
const count = value => Number.isSafeInteger(value) && value >= 0;
const plural = (value, one, many = `${one}s`) => value === 1 ? one : many;

export function usd(value) {
  if (value === 0) return '$0';
  if (value < .01) return 'under 1¢';
  if (value < 1) return `${Math.round(value * 100)}¢`;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: value < 1000 ? 2 : 0, maximumFractionDigits: value < 1000 ? 2 : 0 })}`;
}
export function dollars(value) {
  const [size, unit] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']].find(([n]) => value >= n * .9995) ?? [1, ''];
  return `$${(value / size).toLocaleString('en-US', { maximumFractionDigits: unit && value / size < 100 ? 1 : 0 })}${unit}`;
}
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shares = list => { const top = Math.max(...list, 1); return list.map(value => Math.round((value ?? 0) / top * 100) / 100); };

// Nado and Tydro each get a card in their own colours. `art` holds the shape of the year, never the amounts.
function partnerMoments(report, nado) {
  const list = [], trades = readNado(nado), loans = readTydro(report.tydro);
  if (trades) list.push({ id: 'nado', theme: 'nado', label: 'Nado', title: `${dollars(trades.volume)} traded.`, detail: `Traded on Nado in ${YEAR}.`, art: shares(trades.weeks),
    metrics: [{ label: plural(trades.fills, 'fill'), value: numbers.format(trades.fills) }, { label: plural(trades.days, 'trading day'), value: numbers.format(trades.days) }, { label: `best day, ${dayMonth.format(trades.best.timestamp).replace(' ', '\u00a0')}`, value: dollars(trades.best.volume) }] });
  if (loans && report.transfersComplete) list.push({ id: 'tydro', theme: 'tydro', label: 'Tydro', title: `${dollars(loans.supplied)} set in motion.`, detail: `Supplied to Tydro in ${YEAR}, at today’s prices.`, art: loans.tide ? shares(loans.tide.supply) : [],
    metrics: [loans.earned >= .01 ? { label: 'interest earned', value: usd(loans.earned) } : { label: 'borrowed', value: loans.borrowed >= 1 ? dollars(loans.borrowed) : '$0' },
      loans.tide ? { label: `high tide, ${dayMonth.format(loans.tide.timestamp).replace(' ', '\u00a0')}`, value: dollars(loans.tide.peak) } : { label: plural(loans.assets.length, 'asset'), value: String(loans.assets.length) }, { label: plural(loans.moves, 'move'), value: numbers.format(loans.moves) }] });
  return list;
}

function metric(label, value, complete) {
  if (!count(value) || (!complete && value === 0)) return { label, value: '—' };
  return { label, value: `${complete ? '' : '≥ '}${numbers.format(value)}` };
}

export function getRibbon(report, basis = report.ribbon?.basis ?? (report.txCount === 0 && report.incomingTransfers > 0 ? 'incoming' : 'transactions')) {
  // Comparison summaries carry the already aligned series for their selected direction.
  if (report.ribbon?.basis === basis && report.ribbon.months?.length === 12) return report.ribbon;
  const incoming = basis === 'incoming';
  const values = incoming ? report.incomingMonths : report.months;
  const complete = incoming ? report.transfersComplete : txCounted(report);
  const empty = complete && (incoming ? report.incomingTransfers : report.txCount) === 0;
  const year = new Date(report.start).getUTCFullYear();
  const months = Array.from({ length: 12 }, (_, index) => {
    if (Date.UTC(year, index, 1) >= report.end) return { count: null, state: 'future' };
    const value = values?.[index] ?? (empty ? 0 : null);
    if (!count(value)) return { count: null, state: 'partial' };
    if (!complete) return { count: value > 0 ? value : null, state: 'partial' };
    return { count: value, state: 'observed' };
  });
  const peaks = busiestMonths(months.map(month => month.count ?? 0));
  return { basis, months, peaks };
}

function peakMoment(report, ribbon) {
  const { peaks, months } = ribbon;
  if (!peaks.length) return null;
  const complete = txCounted(report);
  const observed = complete ? '' : ' observed';
  const total = months[peaks[0]].count;
  const names = peaks.map(index => monthNames[index]);
  const countText = numbers.format(total);
  const title = names.length === 1 ? `${names[0]} was your busiest${observed} month.`
    : names.length === 2 ? `${names.join(' and ')} shared your${observed} peak.` : `${names.length} months shared your${observed} peak.`;
  const detail = names.length === 1
    ? `${countText} of your ${numbers.format(report.txCount)}${observed} outgoing transactions fell in ${names[0]}.`
    : `${names.length > 3 ? 'Each highlighted month recorded' : `${lists.format(names)} each recorded`} ${countText}${observed} outgoing ${plural(total, 'transaction')}.`;
  return { id: 'peak', label: 'Peak month', title, detail, metrics: [
    metric(names.length === 1 ? `in ${names[0]}` : 'per peak month', total, complete), metric('transactions', report.txCount, complete),
    metric('active days', report.activeDays, complete),
  ] };
}

function receiptMoment(report) {
  if (!count(report.incomingTransfers) || report.incomingTransfers === 0) return null;
  const complete = report.transfersComplete;
  const nftCount = report.receivedNftTransfers;
  const first = report.firstNftReceived;
  const date = first && Number.isSafeInteger(first.timestamp) && first.timestamp >= report.start && first.timestamp < report.end
    ? dates.format(first.timestamp) : null;
  const dateText = date ? `${complete ? 'First' : 'Earliest observed'} incoming NFT transfer on ${date} UTC.` : null;
  const linkedTx = !report.demo && date && /^0x[\da-f]{64}$/i.test(first.transaction ?? '') ? first.transaction.toLowerCase() : null;
  if (count(nftCount) && nftCount > 0) {
    const title = first?.kind === 'ERC-721' && nftCount === 1 ? 'You received an NFT.' : 'NFT transfers received.';
    return { id: 'receipt', label: 'NFT received', title,
      detail: dateText ?? `${numbers.format(nftCount)} incoming NFT ${plural(nftCount, 'transfer')} observed from other addresses.`,
      metrics: [metric('NFTs received', nftCount, complete), metric('collections', report.receivedCollections, complete), metric('transfers in', report.incomingTransfers, complete)],
      ...(linkedTx ? { links: [{ label: 'View transaction', href: `https://inkexplorer.xyz/tx/${linkedTx}` }] } : {}),
    };
  }
  const allSelf = report.selfTransfers === report.incomingTransfers;
  const observed = complete ? '' : ' observed';
  return { id: 'receipt', label: 'Incoming transfers', title: allSelf ? 'Transfers to yourself' : 'Incoming transfers',
    detail: allSelf ? 'These transfers went back to the same address.'
      : `${numbers.format(report.incomingTransfers)} incoming ${plural(report.incomingTransfers, 'transfer')} ${complete ? 'recorded' : 'observed'} on Ink.`,
    metrics: [metric(`Incoming transfers${observed}`, report.incomingTransfers, complete), metric('ERC-20 tokens', report.tokens, complete), metric('NFT collections', report.collections, complete)],
  };
}

// The season type always comes last, so stored moment ids keep their meaning.
export function getMemories(report, { nado = null } = {}) {
  const list = getMoments(report);
  const persona = personaOf(report);
  const base = report.txCount > 0 ? [metric('transactions', report.txCount, txCounted(report)), metric('active days', report.activeDays, txCounted(report)), metric('contracts', report.contracts, report.txComplete)] : list[0].metrics;
  return [...list, ...partnerMoments(report, nado), { id: 'persona', label: 'Your type', title: persona.title, detail: persona.line, metrics: base }];
}

function getMoments(report) {
  const tx = report.txCount > 0;
  const receipt = receiptMoment(report);
  const overview = { id: 'overview', label: 'Season overview', title: `Your ${new Date(report.start).getUTCFullYear()} on Ink.`,
    detail: txCounted(report) ? 'Confirmed outgoing transactions in the covered period.' : 'Outgoing transactions found in the available history.',
    metrics: [metric('transactions', report.txCount, txCounted(report)), metric('active days', report.activeDays, txCounted(report)), metric('contracts', report.contracts, report.txComplete)],
  };
  if (!tx && receipt) return [receipt];
  if (!tx && report.outgoingTransfers > 0) return [{ id: 'overview', label: 'Transfer activity', title: 'Outgoing transfers',
    detail: 'Token and NFT transfers from this address.',
    metrics: [metric('Outgoing transfers', report.outgoingTransfers, report.transfersComplete), metric('ERC-20 tokens', report.tokens, report.transfersComplete), metric('NFT collections', report.collections, report.transfersComplete)],
  }];
  if (!tx) return [overview];
  const peak = peakMoment(report, getRibbon(report));
  const streak = report.streak > 1 ? { id: 'streak', label: 'Longest streak', title: `${numbers.format(report.streak)} active days in a row.`,
    detail: `Your longest${txCounted(report) ? '' : ' observed'} run of consecutive UTC days with an outgoing transaction.`,
    metrics: [metric('days in a row', report.streak, txCounted(report)), metric('active days', report.activeDays, txCounted(report)), metric('transactions', report.txCount, txCounted(report))],
  } : null;
  return [peak, streak, receipt, overview].filter(Boolean);
}

export function comparisonPeriod(report, basis) {
  return { year: new Date(report.start).getUTCFullYear(), start: report.start, end: report.end, asOfBlock: report.asOfBlock ?? null,
    txCount: report.txCount, activeDays: report.activeDays, contracts: report.contracts, incomingTransfers: report.incomingTransfers,
    ribbon: getRibbon(report, basis) };
}

export function getDemoComparison(report) {
  if (!report.demo) throw new TypeError('A sample report is required.');
  const year = YEAR - 1;
  const months = [4, 12, 9, 16, 19, 21, 31, 16, 23, 21, 27, 6];
  const end = new Date(report.end);
  end.setUTCFullYear(end.getUTCFullYear() - 1);
  const basis = 'transactions';
  const previous = { start: Date.UTC(year, 0), end: end.getTime(), months, txComplete: true, transfersComplete: true,
    txCount: months.reduce((total, value) => total + value, 0), activeDays: 52, contracts: 17, incomingTransfers: 71 };
  return { demo: true, comparable: true, reason: null, basis, current: comparisonPeriod(report, basis), previous: comparisonPeriod(previous, basis) };
}
