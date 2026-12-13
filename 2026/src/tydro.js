import { END, START, YEAR } from './season.js';

// Tydro reserves: asset, symbol, decimals, deposit receipt, debt receipt.
export const RESERVES = [
  ['0x4200000000000000000000000000000000000006', 'WETH', 18, '0x2b35ef056728baffac103e3b81cb029788006ef9', '0xc1457acfbad2332b07b7651a4da3176e8f3bc9e4'],
  ['0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98', 'kBTC', 8, '0xc712c3a5624de08ea593fb23270804b47942564e', '0x47d9b89775958f0b5c7734c5570565ce575e7e94'],
  ['0x0200c29006150606b650577bbe7b6248f58470c1', 'USDT0', 6, '0x99cbf1ff4527675ed3301671105c9f7748fb8a04', '0xa5d61ef3d06234371507e54fb709f401e590719a'],
  ['0xe343167631d89b6ffc58b88d6b7fb0228795491d', 'USDG', 6, '0x4cd13ce4edbb5523fd4849252b5f1bf215129d10', '0x08443163427bae789774f45198315f6eaefe566c'],
  ['0xfc421ad3c883bf9e7c4f42de845c4e4405799e73', 'GHO', 18, '0xc629140a8aa21f8f319a21f41b2dc1b0431693c1', '0x45b30e3f687eec15702dff29069f24173cb69af4'],
  ['0x2d270e6886d130d724215a266106e6832161eaed', 'USDC', 6, '0x70a38b0c90441e991346b7a0cd98c8528dd1c234', '0x305c03f74dbb8c6052b7667aabee21dc7c1f0b29'],
  ['0xa3d68b74bf0528fdd07263c60d6488749044914b', 'weETH', 18, '0x7789888e302bc3288a78a182efe6dfe91da756ec', '0xf498bfc4439e91042eedb9736767f770f48da474'],
  ['0x9f0a74a92287e323eb95c1cd9ecdbeb0e397cae4', 'wrsETH', 18, '0x98f6a9b82799813447e6c00e51af5b325976199a', '0x33d3f390f266a21b0467efd559dc5fecd17db52c'],
  ['0x2416092f143378750bb29b79ed961ab195cceea5', 'ezETH', 18, '0xd596b3c15e28795aabf0481daa0ff4ebaa42c5f2', '0x522e93245c2df28904b86103af69bc27ae80fa46'],
  ['0x211cc4dd073734da055fbf44a2b4667d5e5fe5d2', 'sUSDe', 18, '0x24c1fac3447c45137e5f1c2c54fe9ed3f1edea61', '0xd02245a1cd906ad9336600e037345a4c5242b141'],
  ['0x5d3a1ff2b6bab83b63cd9ad0787074081a52ef34', 'USDe', 18, '0x726d965f0d759a0489d178365f00b4c3c3207bb7', '0x52d5096a7df365c3870a7767a5024d59ed44d814'],
  ['0xae4efbc7736f963982aacb17efa37fcbab924cb3', 'SolvBTC', 18, '0x0373715a7e8f77354b4af002c6f9f33c79f4f92a', '0x986d7bee5cc6ef52607ead71fdd9b61aa153271b'],
  ['0x8a76fe7fa6da27f85a626c5c53730b38d13603d7', 'syrupUSDT', 6, '0x9d97196e7e6652e82c2f0fe93a9b3876e3d8528e', '0x58514b6c52a3515ccbbf459bfdb4fc2aba8462b2'],
  ['0xad09cd20e513e4d8cb78036f77ab9afde8555929', 'kHYPE', 18, '0x49411839511dcb473e9ecd5471b7add47ea1082e', '0x335c7ea0b40b14e6dd31fb52532d2db70cf77878'],
];
const receipts = new Set(RESERVES.flatMap(row => [row[3], row[4]]));
export const isReceipt = address => receipts.has(String(address).toLowerCase());

/** Season totals computed by the server, in dollars at today's prices. Anything malformed drops the chapters. */
export function readTydro(value) {
  const ok = n => Number.isFinite(n) && n >= 0;
  if (!value || ![value.supplied, value.borrowed, value.moves].every(ok) || value.supplied < 1) return null;
  const assets = Array.isArray(value.assets) ? value.assets.filter(row => typeof row?.symbol === 'string' && row.symbol.length <= 12 && ok(row.value) && row.value > 0).slice(0, 4) : [];
  if (!assets.length) return null;
  const { tide } = value;
  const curve = list => Array.isArray(list) && list.length === 53 && list.every(n => n === null || ok(n));
  const good = tide && ok(tide.peak) && tide.peak >= 1 && tide.timestamp >= START && tide.timestamp < END && curve(tide.supply) && curve(tide.debt);
  return { supplied: value.supplied, borrowed: value.borrowed, moves: value.moves, assets, earned: ok(value.earned) ? value.earned : null, tide: good ? tide : null };
}

export function demoTydro() {
  const until = 48, supply = Array(53).fill(null), debt = Array(53).fill(null);
  for (let i = 0; i <= until; i++) {
    supply[i] = i < 14 ? 0 : i < 22 ? 4200 : i < 29 ? 9800 : i < 36 ? 14_600 : i === 36 ? 18_400 : i < 43 ? 15_900 : 11_200;
    debt[i] = i < 24 ? 0 : i < 33 ? 2400 : i < 41 ? 5100 : 1800;
  }
  return { supplied: 27_300, borrowed: 6100, moves: 29, earned: 212.4, assets: [['USDT0', 14_900], ['WETH', 7600], ['kBTC', 3400], ['GHO', 1400]].map(([symbol, amount]) => ({ symbol, value: amount })),
    tide: { peak: 18_400, timestamp: Date.UTC(YEAR, 8, 14), supply, debt } };
}
