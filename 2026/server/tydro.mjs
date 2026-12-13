import { END, START } from '../src/season.js';
import { RESERVES } from '../src/tydro.js';

export const ORACLE = '0x4758213271bfdc72224a7a8742dc865fc97756e1';
const ZERO = `0x${'0'.repeat(40)}`;
const DAY = 86_400_000;
const word = address => address.slice(2).padStart(64, '0');
const call = (to, data, block) => ({ method: 'eth_call', params: [{ to, data }, block] });
const uint = value => /^0x[0-9a-f]{1,64}$/i.test(value ?? '') ? Number(BigInt(value)) : null;
// A receipt created later in the year answers with no data for 1 January.
const before = value => value === '0x' ? 0 : uint(value);
const round = value => Math.round(value * 100) / 100;

/**
 * Deposits and loans read from the wallet's own transfers: Tydro mints a receipt for each.
 * A receipt also carries the interest since the last move, so the asset itself gives the amount moved.
 */
export async function summarizeTydro({ rows, complete }, account, anchor, openingBlock, readChain) {
  const receipts = new Map(RESERVES.flatMap((row, i) => [[row[3], [i, 'supply']], [row[4], [i, 'debt']]]));
  const touched = new Map(), moves = new Map(), transactions = new Set();
  const amount = row => /^\d{1,78}$/.test(row.value ?? '') ? Number(row.value) : null;
  for (const row of rows) {
    const [index, side] = receipts.get(row.token) ?? [];
    const value = index === undefined || row.from === row.to ? null : amount(row);
    if (value === null || !Number.isFinite(row.timestamp)) continue;
    const key = `${row.transaction}:${index}`;
    const move = moves.get(key) ?? { index, time: row.timestamp, supply: 0, debt: 0, minted: { supply: 0, debt: 0 }, sides: new Set(), paid: 0, matched: false };
    move[side] += row.to === account ? value : -value;
    if (row.from === ZERO) move.minted[side] += value;
    move.sides.add(side); moves.set(key, move); touched.set(index, true); transactions.add(row.transaction);
  }
  if (!moves.size) return null;
  for (const row of rows) {
    const index = RESERVES.findIndex(reserve => reserve[0] === row.token), move = moves.get(`${row.transaction}:${index}`), value = amount(row);
    if (!move || value === null || ![row.from, row.to].includes(RESERVES[index][3])) continue;
    move.paid += row.from === account ? value : -value; move.matched = true;
  }

  const used = [...touched.keys()], now = anchor.block ? `0x${anchor.block.number.toString(16)}` : 'latest', opening = `0x${openingBlock.toString(16)}`;
  const balance = (token, block) => call(token, `0x70a08231${word(account)}`, block);
  const replies = await readChain(used.flatMap(i => [call(ORACLE, `0xb3596f07${word(RESERVES[i][0])}`, 'latest'),
    balance(RESERVES[i][3], now), balance(RESERVES[i][4], now), balance(RESERVES[i][3], opening), balance(RESERVES[i][4], opening)]));
  const state = new Map(used.map((i, n) => {
    const reply = replies.slice(n * 5, n * 5 + 5), [price, supply, debt] = reply.map(uint), [supplyBefore, debtBefore] = reply.slice(3).map(before);
    return [i, { rate: price ? price / 1e8 / 10 ** RESERVES[i][2] : null, supply, debt, supplyBefore, debtBefore }];
  }));
  if ([...state.values()].some(item => !item.rate)) return null;

  const byAsset = new Map(); let borrowed = 0, interest = 0;
  const net = new Map(used.map(i => [i, { supply: 0, debt: 0 }]));
  for (const move of moves.values()) {
    const { rate } = state.get(move.index), single = move.sides.size === 1 && move.matched;
    const supplied = move.minted.supply && move.supply > 0 ? single ? Math.max(0, move.paid) : move.minted.supply : 0;
    const loan = move.minted.debt && move.debt > 0 ? single ? Math.max(0, -move.paid) : move.minted.debt : 0;
    byAsset.set(move.index, (byAsset.get(move.index) ?? 0) + supplied * rate); borrowed += loan * rate;
    if (single && move.sides.has('supply')) interest += Math.max(0, move.supply - move.paid) * rate;
    net.get(move.index).supply += move.supply; net.get(move.index).debt += move.debt;
  }
  const assets = [...byAsset].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const supplied = assets.reduce((sum, [, value]) => sum + value, 0);

  // Walk the year forward from the balance held on 1 January. A node without that history gets it from today's balance.
  let tide = null, earned = null;
  if (complete && [...state.values()].every(item => item.supply !== null && item.debt !== null)) {
    const held = new Map(used.map(i => { const s = state.get(i), n = net.get(i); return [i, { supply: s.supplyBefore ?? Math.max(0, s.supply - n.supply), debt: s.debtBefore ?? Math.max(0, s.debt - n.debt) }]; }));
    if ([...state.values()].every(item => item.supplyBefore !== null)) {
      earned = interest;
      for (const i of used) earned += Math.max(0, state.get(i).supply - held.get(i).supply - net.get(i).supply) * state.get(i).rate;
    }
    const days = Math.max(1, Math.ceil((Math.min(anchor.end, END) - START) / DAY)), list = [...moves.values()].sort((a, b) => a.time - b.time);
    const supply = Array(53).fill(null), debt = Array(53).fill(null); let next = 0, peak = 0, best = 0;
    for (let day = 0; day < days; day++) {
      while (next < list.length && list[next].time < START + (day + 1) * DAY) { const move = list[next++], item = held.get(move.index); item.supply = Math.max(0, item.supply + move.supply); item.debt = Math.max(0, item.debt + move.debt); }
      const total = side => used.reduce((sum, i) => sum + held.get(i)[side] * state.get(i).rate, 0), week = Math.min(52, Math.floor(day / 7)), level = total('supply');
      supply[week] = Math.max(supply[week] ?? 0, round(level)); debt[week] = Math.max(debt[week] ?? 0, round(total('debt')));
      if (level > peak) { peak = level; best = day; }
    }
    if (peak >= 1) tide = { peak: round(peak), timestamp: START + best * DAY, supply, debt };
  }
  return { supplied: round(supplied), borrowed: round(borrowed), moves: transactions.size, earned: earned === null ? null : round(earned), assets: assets.slice(0, 5).map(([i, value]) => ({ symbol: RESERVES[i][1], value: round(value) })), tide };
}
