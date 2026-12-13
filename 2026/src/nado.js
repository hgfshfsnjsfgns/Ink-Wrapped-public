import { START, END, YEAR } from './season.js';

// Nado Explorer totals for the season. Anything malformed drops the chapter.
export function readNado(value) {
  const ok = n => Number.isFinite(n) && n >= 0;
  if (!value || ![value.volume, value.fills, value.days, value.best?.volume].every(ok) || !value.fills || !value.volume) return null;
  if (!Array.isArray(value.weeks) || value.weeks.length !== 53 || !value.weeks.every(ok)) return null;
  if (!(value.best.timestamp >= START && value.best.timestamp < END)) return null;
  const months = Array.isArray(value.months) && value.months.length === 12 && value.months.every(m => m && [m.volume, m.maker, m.taker].every(ok)) ? value.months : null;
  return { months, volume: value.volume, fills: value.fills, days: value.days, best: { timestamp: value.best.timestamp, volume: value.best.volume }, weeks: value.weeks };
}

export function demoNado() {
  const weeks = Array.from({ length: 53 }, (_, i) => i < 5 || i > 48 ? 0 : Math.round(9000 * (1 + Math.sin(i * .55)) * (1 + i / 30)) + (i === 36 ? 61_000 : 0));
  const months = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => { const volume = weeks.slice(Math.round(i * 4.4), Math.round((i + 1) * 4.4)).reduce((a, b) => a + b, 0), fills = [0, 60, 110, 190, 240, 260, 230, 310, 620, 420, 400, 0][i], maker = Math.round(fills * (.5 + .34 * Math.sin(i * 1.3 + 1) ** 2)); return { volume, maker, taker: fills - maker }; });
  return { months, volume: weeks.reduce((a, b) => a + b, 0), fills: 2840, days: 71, best: { timestamp: Date.UTC(YEAR, 8, 14), volume: 48_200 }, weeks };
}

// Top shares from the server (Nado points rank, Tydro points on Merkl). Only known steps are shown.
const SHARES = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 4, 5, 7, 10, 15, 20, 25, 30, 40, 50];
export function readRanks(value) {
  const pick = entry => SHARES.includes(entry?.top) ? entry.top : null;
  const ranks = { nado: pick(value?.nado), tydro: pick(value?.tydro) };
  return ranks.nado || ranks.tydro ? ranks : null;
}
/** A rank worth showing off: people share a top quarter, not a top half. */
export const proudRank = share => Number.isFinite(share) && share > 0 && share <= 25;
