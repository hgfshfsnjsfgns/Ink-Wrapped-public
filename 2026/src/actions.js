// What a transaction did, read from its method name and the indexed contract name.
export const ACTIONS = Object.freeze({
  swap: 'Swaps', bridge: 'Bridges', gm: 'GMs', mint: 'Mints', earn: 'DeFi', nft: 'NFT trades',
  send: 'Transfers', approve: 'Approvals', deploy: 'Deploys', other: 'Other calls',
});

const BRIDGES = /relay|bridge|spoke|bungee|stargate|across|hop\b|remotehop|oft|jumper|lifi|squid|orbiter|gaszip/i;
const rules = [
  ['approve', /^(approve|setApprovalForAll|permit|increaseAllowance|decreaseAllowance|revoke)/i],
  ['gm', /^(say)?g[mn]([A-Z_]|$)|^(sayG[MN]|checkIn|dailyCheck)/],
  ['mint', /mint/i],
  ['nft', /^(fulfill|buyNft|acceptOffer|matchOrders|matchAdvanced|listItem)/i],
  ['swap', /swap|exactInput|exactOutput|^0x2213bc0b$|processRoute/i],
  ['earn', /supply|borrow|repay|deposit|withdraw|stake|liquidit|reward|claim|collect|redeem|vault|harvest|wrap/i],
  ['send', /^(transfer|safeTransfer|safeBatchTransfer|transferFrom|multisend|disperse)/i],
];

export function classify({ method, name, created, isContract }) {
  if (created) return 'deploy';
  const call = typeof method === 'string' ? method : '';
  if (rules[0][1].test(call)) return 'approve';
  if (/^sendOFT|^bridge/i.test(call) || (name && BRIDGES.test(name) && !/^transfer$/i.test(call))) return 'bridge';
  if (!call) return name && /router/i.test(name) ? 'swap' : 'send';
  for (const [key, test] of rules) if (test.test(call)) return key;
  if (name && /seaport|marketplace/i.test(name)) return 'nft';
  if (name && /router/i.test(name)) return 'swap';
  return isContract ? 'other' : 'send';
}

const KNOWN = {
  '0xccc88a9d1b4ed6b0eaba998850414b24f1c315be': 'Relay', '0xbbbfd134e9b44bfb5123898ba36b01de7ab93d98': 'Relay',
  '0xb92fe925dc43a0ecde6c8b1a2709c170ec4fff4f': 'Relay', '0xf5042e6ffac5a625d4e7848e0b01373d8eb9e222': 'Relay',
  '0x9f500d075118272b3564ac6ef2c70a9067fd2d3f': 'DailyGM', '0x05ec92d78ed421f3d3ada77ffde167106565974e': 'Nado',
  '0x2816cf15f6d2a220e789aa011d5ee4eb6c47feba': 'Tydro', '0x0000000000001ff3684f28c67538d4d072c22734': '0x',
  '0x89415a82d909a7238d69094c3dd1dcc1acbda85c': 'Across', '0xef684c38f94f48775959ecf2012d7e864ffb9dd4': 'Across',
  '0xe18dfefce7a5d18d39ce6fc925f102286fa96fdc': 'Bungee', '0x0000000000000068f116a894984e2db1123eb395': 'OpenSea',
  '0xa8c1c38ff57428e5c3a34e0899be5cb385476507': 'Uniswap', '0x864b314d4c5a0399368609581d3e8933a63b9232': 'LI.FI',
  '0x5839389261d1f38aac7c8e91dcda85646becb414': 'SuperSwap', '0x4200000000000000000000000000000000000006': 'WETH',
  '0x1195cf65f83b3a5768f3c496d3a05ad6412c64b7': 'Layer3', '0x00005ea00ac477b1030ce78506496e8c2de24bf5': 'OpenSea',
  '0x4cd00e387622c35bddb9b4c962c136462338bc31': 'Relay',
};
export const knownApp = address => Object.hasOwn(KNOWN, address) ? KNOWN[address] : null;
const GENERIC = /proxy|^diamond$|^implementation$|^router$/i;

export function plainText(value, limit = 40) {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const letters = [...text];
  return letters.length > limit ? `${letters.slice(0, limit - 1).join('').trimEnd()}…` : text;
}

// "TransparentUpgradeableProxy" says nothing about an app, so its implementation name is preferred.
export function appName(address, name, implementations = []) {
  if (Object.hasOwn(KNOWN, address)) return KNOWN[address];
  const own = plainText(name);
  if (own && !GENERIC.test(own)) return own;
  const inner = (Array.isArray(implementations) ? implementations : []).map(item => plainText(item?.name)).find(item => item && !GENERIC.test(item));
  return inner ?? null;
}
