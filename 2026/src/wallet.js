// Wallets in this browser, found the EIP-6963 way with window.ethereum as a fallback. No relay, no SDK.
// Connecting only reads an address: nothing is signed until the person confirms a mint, or a donor board choice, in the wallet.

const ADDRESS = /^0x[0-9a-f]{40}$/;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const ICON = /^data:image\/(?:png|svg\+xml|webp|jpeg|gif);base64,[a-z0-9+/=]+$/i;
const MEMORY = 'ink-wrapped:wallet';

const found = new Map();
const watchers = new Set();
const bound = new WeakSet();
let listening = false;
let session = null;

function legacyName(provider) {
  if (provider.isRabby) return 'Rabby';
  if (provider.isRainbow) return 'Rainbow';
  if (provider.isCoinbaseWallet) return 'Coinbase Wallet';
  if (provider.isBraveWallet) return 'Brave Wallet';
  if (provider.isMetaMask) return 'MetaMask';
  return 'Browser wallet';
}

function announce(event) {
  try {
    const { info, provider } = event.detail ?? {};
    if (typeof provider?.request !== 'function' || !UUID.test(info?.uuid ?? '')) return;
    const name = String(info.name ?? '').trim().slice(0, 60);
    if (!name) return;
    for (const [key, wallet] of found) if (wallet.provider === provider) found.delete(key);
    const icon = typeof info.icon === 'string' && info.icon.length < 200_000 && ICON.test(info.icon.replace(/\s/g, '')) ? info.icon.replace(/\s/g, '') : '';
    const rdns = /^[a-z0-9.-]{3,100}$/i.test(info.rdns ?? '') ? info.rdns.toLowerCase() : '';
    found.set(`eip6963:${info.uuid}`, { id: `eip6963:${info.uuid}`, name, icon, rdns, provider });
  } catch { /* A broken announcement never hides the other wallets. */ }
}

/** Every wallet this browser offers, MetaMask, Rabby, Coinbase Wallet and the rest, sorted by name. */
export async function findWallets(wait = 250) {
  if (!listening) { listening = true; window.addEventListener('eip6963:announceProvider', announce); }
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  await new Promise(resolve => setTimeout(resolve, wait));
  // Wallets that announce themselves also sit behind window.ethereum: reading both would list them twice.
  const ethereum = [...found.keys()].some(key => key.startsWith('eip6963:')) ? null : window.ethereum;
  const legacy = Array.isArray(ethereum?.providers) && ethereum.providers.length ? ethereum.providers : ethereum ? [ethereum] : [];
  for (const [index, provider] of legacy.entries()) {
    if (typeof provider?.request !== 'function' || [...found.values()].some(wallet => wallet.provider === provider)) continue;
    found.set(`injected:${index}`, { id: `injected:${index}`, name: legacyName(provider), icon: '', rdns: '', provider });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const walletById = id => found.get(id) ?? null;
/** The connected wallet and its address, or null. */
export const connected = () => session;
export function onWallet(listener) { watchers.add(listener); return () => watchers.delete(listener); }

function remember(next) {
  try {
    if (next) localStorage.setItem(MEMORY, JSON.stringify({ rdns: next.wallet.rdns, name: next.wallet.name }));
    else localStorage.removeItem(MEMORY);
  } catch { /* Private mode keeps the session for this tab only. */ }
}
function set(next, { keep = true } = {}) {
  const changed = next?.address !== session?.address || next?.wallet !== session?.wallet;
  session = next;
  if (keep) remember(next);
  if (changed) for (const listener of watchers) { try { listener(session); } catch { /* One view failing leaves the others. */ } }
}
const first = accounts => { const address = String(accounts?.[0] ?? '').toLowerCase(); return ADDRESS.test(address) ? address : null; };

// The wallet tells the page when its account changes or it locks.
function watch(wallet) {
  const { provider } = wallet;
  if (bound.has(provider) || typeof provider.on !== 'function') return;
  bound.add(provider);
  try {
    provider.on('accountsChanged', accounts => {
      if (session?.wallet.provider !== provider) return;
      const address = first(accounts);
      set(address ? { wallet: session.wallet, address } : null);
    });
    provider.on('disconnect', () => { if (session?.wallet.provider === provider) set(null); });
  } catch { /* Some wallets have no events; each mint checks the account again. */ }
}

/** Asks the wallet for its address. Rejects with code 4001 when the person declines. */
export async function connect(wallet) {
  const address = first(await wallet.provider.request({ method: 'eth_requestAccounts' }));
  if (!address) throw new Error('The wallet shared no address.');
  watch(wallet);
  set({ wallet, address });
  return address;
}

/** Lets the person pick another account, where the wallet supports it. */
export async function switchAccount() {
  const wallet = session?.wallet;
  if (!wallet) throw new Error('Connect a wallet first.');
  try { await wallet.provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }); }
  catch (error) { if (error?.code === 4001) throw error; }
  return connect(wallet);
}

export function disconnect() { set(null); }

/** Reconnects quietly to the wallet used last time, without a prompt. */
export async function restore() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(MEMORY)); } catch { return null; }
  if (!saved || session) return session;
  const wallets = await findWallets();
  const wallet = wallets.find(item => (saved.rdns && item.rdns === saved.rdns) || item.name === saved.name);
  if (!wallet) return null;
  try {
    const address = first(await wallet.provider.request({ method: 'eth_accounts' }));
    if (!address || session) return session;
    watch(wallet);
    set({ wallet, address }, { keep: false });
    return session;
  } catch { return null; }
}

/** Phones without a wallet in the browser open the page inside a wallet app instead. */
export function walletApps(link) {
  const url = new URL(link);
  return [
    { name: 'MetaMask', href: `https://link.metamask.io/dapp/${url.host}${url.pathname}${url.search}` },
    { name: 'Coinbase Wallet', href: `https://go.cb-w.com/dapp?cb_url=${encodeURIComponent(url.href)}` },
  ];
}
