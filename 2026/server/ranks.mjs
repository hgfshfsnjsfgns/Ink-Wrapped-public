// Where a wallet stands on Nado (official all-time points) and Tydro (TydroInkPoints on Merkl).
// The higher the rank, the finer the share: top 50% … top 1%, 0.5%, 0.1%, 0.01%.
export const SHARES = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 3, 4, 5, 7, 10, 15, 20, 25, 30, 40, 50];
export function topShare(rank, total) {
  if (!Number.isSafeInteger(rank) || !Number.isSafeInteger(total) || rank < 1 || total < 1) return null;
  const share = rank / Math.max(total, rank) * 100;
  return SHARES.find(step => share <= step) ?? null;
}

const MERKL = 'https://api.merkl.xyz/v4';
const TYDRO_POINTS = '0x40aBd730Cc9dA34a8EE9823fEaBDBa35E50c4ac7';
const INK = 57073;
const HOUR = 3_600_000;

export function createRanks({ nadoExplorer = process.env.NADO_EXPLORER_API || 'http://127.0.0.1:3000', fetcher = fetch, now = Date.now, warm = false } = {}) {
  const json = (url, init = {}) => fetcher(url, { signal: AbortSignal.timeout(20_000), redirect: 'error', ...init, headers: { accept: 'application/json', ...init.headers } })
    .then(reply => reply.ok ? reply.json() : Promise.reject(new Error(`${reply.status} ${url}`)));
  // Serves the last good value while a fresh one loads in the background.
  const memo = (load, ttl) => {
    let good = null, pending = null;
    const refresh = () => pending ??= load().then(value => { good = { value, time: now() }; return value; }).finally(() => { pending = null; });
    return () => {
      if (good && now() - good.time >= ttl) refresh().catch(() => {});
      return good ? Promise.resolve(good.value) : refresh();
    };
  };

  // Nado: the official points of every wallet, read at once from Nado Explorer. Asking Nado for each visitor would use
  // the allowance of this server's address, which Nabot trades with. A few wallets missing from the list move a rank by under 2%.
  const nadoBoard = memo(async () => {
    const { rows } = await json(`${nadoExplorer.replace(/\/$/, '')}/api/points/cohort-map?full=1`);
    const points = new Map((Array.isArray(rows) ? rows : []).filter(row => Number(row?.points) > 0).map(row => [String(row.walletAddress).toLowerCase(), Number(row.points)]));
    if (!points.size) throw new Error('No Nado points');
    return new Map([...points].sort((a, b) => b[1] - a[1]).map(([address], index) => [address, index + 1]));
  }, 6 * HOUR);
  async function nado(address) {
    const board = await nadoBoard(), rank = board.get(address);
    return rank ? { rank, top: topShare(rank, board.size) } : null;
  }

  // Tydro: Merkl lists every holder of TydroInkPoints, largest first.
  const tydroBoard = memo(async () => {
    const amounts = new Map();
    for (let page = 0; page < 200; page++) {
      const rows = await json(`${MERKL}/rewards/token?chainId=${INK}&address=${TYDRO_POINTS}&items=1000&page=${page}`);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const row of rows) {
        const amount = /^\d+$/.test(row?.amount ?? '') ? BigInt(row.amount) : 0n, who = String(row?.recipient ?? '').toLowerCase();
        if (amount > 0n && /^0x[0-9a-f]{40}$/.test(who)) amounts.set(who, (amounts.get(who) ?? 0n) + amount);
      }
      if (rows.length < 1000) break;
    }
    if (!amounts.size) throw new Error('No Tydro points');
    return { amounts, sorted: [...amounts.values()].sort((a, b) => (a > b ? -1 : a < b ? 1 : 0)) };
  }, 6 * HOUR);
  async function tydro(address) {
    const { amounts, sorted } = await tydroBoard();
    const mine = amounts.get(address);
    if (!mine) return null;
    let low = 0, high = sorted.length;
    while (low < high) { const mid = (low + high) >> 1; if (sorted[mid] > mine) low = mid + 1; else high = mid; }
    return { rank: low + 1, top: topShare(low + 1, sorted.length) };
  }

  if (warm) { tydroBoard().catch(() => {}); nadoBoard().catch(() => {}); }
  return async address => {
    const [n, t] = await Promise.allSettled([nado(address), tydro(address)]);
    return { nado: n.status === 'fulfilled' ? n.value : null, tydro: t.status === 'fulfilled' ? t.value : null };
  };
}
