import { RANK } from './rank-data.js';
import { txCounted } from './season.js';

// The emblem is the trait that stands out most in the season. Scores compare each trait with a strong wallet.
export const PERSONAS = Object.freeze({
  magnet: { title: 'The Magnet', line: 'You sent nothing. It all came to you.', seed: 1.3 },
  drop: { title: 'The First Drop', line: 'A few transactions. Every ocean starts there.', seed: 2.6 },
  chain: { title: 'The Unbroken', line: 'Day after day, you came back.', seed: 3.9 },
  sun: { title: 'The Early Bird', line: 'GM is a lifestyle.', seed: 4.7 },
  trader: { title: 'The Trader', line: 'Every candle is an invitation.', seed: 6.2 },
  voyager: { title: 'The Voyager', line: 'No chain holds you for long.', seed: 7.4 },
  collector: { title: 'The Collector', line: 'If it mints, it’s yours.', seed: 8.1 },
  grower: { title: 'The Grower', line: 'You plant tokens and wait.', seed: 9.8 },
  builder: { title: 'The Builder', line: 'You left contracts behind.', seed: 11.2 },
  moon: { title: 'The Night Owl', line: 'Ink never sleeps. Neither do you.', seed: 12.5 },
  explorer: { title: 'The Explorer', line: 'You click every new contract.', seed: 14.1 },
});

export function personaOf(report) {
  const pick = id => ({ id, ...PERSONAS[id] });
  const total = report.txCount;
  if (!total) return pick('magnet');
  if (total < 10) return pick('drop');
  // Shares come from the transactions read one by one, which may be only the latest ones.
  const counts = Object.fromEntries((report.actions ?? []).map(row => [row.key, row.count]));
  const read = (report.actions ?? []).reduce((sum, row) => sum + row.count, 0) || total;
  const active = Math.max(1, read - (counts.approve ?? 0));
  const share = key => (counts[key] ?? 0) / active;
  const hours = report.hours ?? [];
  const clocked = hours.reduce((a, b) => a + b, 0);
  const night = hours.length === 24 && clocked ? (hours.slice(0, 5).reduce((a, b) => a + b, 0) + hours.slice(22).reduce((a, b) => a + b, 0)) / clocked : 0;
  const scores = [
    ['chain', (report.streak ?? 0) / 24], ['sun', share('gm') / .42], ['trader', share('swap') / .42], ['voyager', share('bridge') / .34],
    ['collector', (share('mint') + share('nft')) / .36], ['grower', share('earn') / .42], ['builder', (counts.deploy ?? 0) / 4],
    ['moon', night / .62], ['explorer', (report.contracts ?? 0) / 75],
  ];
  return pick(scores.reduce((best, row) => row[1] > best[1] ? row : best)[0]);
}

// Share of active 2026 wallets that sent at least as many transactions.
export function rankOf(report) {
  if (!txCounted(report) || report.txCount < 1) return null;
  const step = RANK.steps.find(([, minimum]) => report.txCount >= minimum);
  return step ? step[0] : null;
}
export { RANK };
