import { END, START } from '../src/season.js';

// Nado trades settle off the transaction list, so they come from Nado Explorer's API.
const DEFAULT_NADO = 'http://127.0.0.1:3000';
const DAY = 86_400_000;
const amount = value => Number.isFinite(value) && value > 0 ? value : 0;

export function summarizeNado(reply, now = Date.now()) {
  // Anything but real daily rows is an estimate on the Nado side, and is left out.
  if (reply?.dataSource !== 'daily' || !Array.isArray(reply.points)) return null;
  const weeks = Array(53).fill(0), months = Array.from({ length: 12 }, () => ({ volume: 0, maker: 0, taker: 0 }));
  let volume = 0, fills = 0, days = 0, best = null, earliest = Infinity;
  for (const point of reply.points) {
    const time = Date.parse(`${point?.day}T00:00:00Z`);
    if (!Number.isFinite(time)) continue;
    earliest = Math.min(earliest, time);
    if (time < START || time >= END) continue;
    const traded = amount(point.volumeUsd);
    volume += traded; fills += amount(point.fills); days += point.fills > 0 ? 1 : 0;
    const month = months[new Date(time).getUTCMonth()];
    month.volume += traded; month.maker += amount(point.makerFills); month.taker += amount(point.takerFills);
    weeks[Math.floor((time - START) / DAY / 7)] += traded;
    if (traded > (best?.volume ?? 0)) best = { timestamp: time, volume: traded };
  }
  // The API returns the last 365 days. In 2027 that window starts after 1 January 2026.
  if (earliest > START && now >= END || !best || !fills) return null;
  return { volume, fills, days, best, weeks, months };
}

export function createNado({ url = process.env.NADO_EXPLORER_API || DEFAULT_NADO, fetcher = fetch, now = Date.now } = {}) {
  const cache = new Map();
  return address => {
    const saved = cache.get(address);
    if (saved && now() - saved.time < 5 * 60_000) return saved.job;
    const job = fetcher(`${url.replace(/\/$/, '')}/api/traders/${address}/daily?range=1y`, { signal: AbortSignal.timeout(15_000), redirect: 'error', headers: { accept: 'application/json' } })
      .then(async reply => reply.ok ? summarizeNado(await reply.json(), now()) : Promise.reject(new Error('Nado Explorer unavailable')))
      .catch(() => { if (cache.get(address)?.job === job) cache.delete(address); return null; });
    cache.delete(address); cache.set(address, { job, time: now() });
    if (cache.size > 256) cache.delete(cache.keys().next().value);
    return job;
  };
}
