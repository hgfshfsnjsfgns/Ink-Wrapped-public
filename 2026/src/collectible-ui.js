import { SEASON_CHARITY } from './charities.js';
import { connected } from './wallet.js';
import { describe, fail, track } from './log.js';

export const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export async function collectionApi(path, body) {
  const options = { cache: 'no-store', credentials: 'same-origin' };
  if (body !== undefined) Object.assign(options, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const response = await fetch(`/api/collectibles/${path}`, options);
  // A proxy in front of the site answers with a page of its own when the server is down: that is not a message to show.
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Object.assign(new Error(result?.error || 'The collection is unavailable right now. Try again.'), { status: response.status, path: path.replace(/^[0-9a-f]{64}\//, ':id/') });
  return result;
}
/** What to tell someone when their wallet or the site said no, in a sentence they can act on. */
export function mintProblem(error, network = 'Ink') {
  const code = error?.code ?? error?.data?.originalError?.code, text = String(error?.shortMessage ?? error?.message ?? '');
  if (code === 4001 || code === 'ACTION_REJECTED' || /user (rejected|denied|cancel)|rejected by user|request rejected/i.test(text)) return { cancelled: true, message: 'Cancelled in your wallet.' };
  if (code === -32002) return { message: 'Your wallet already has a request open. Open it to answer.' };
  if (/insufficient funds|exceeds (the )?balance|not enough (eth|funds|balance)/i.test(text)) return { message: `Not enough ETH on ${network} for this gift and the network fee.` };
  if (code === 4100) return { message: 'Your wallet did not allow this site. Unlock it and try again.' };
  if (code === 4900 || code === 4901) return { message: `Your wallet is not connected to ${network}. Try again.` };
  if (!text) return { message: 'The transaction was not sent.' };
  return { message: text.length > 180 ? `${text.slice(0, 180)}…` : text };
}

export function toWei(text) {
  if (typeof text !== 'string' || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,18})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const value = BigInt(whole) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
  return value > 0n ? String(value) : null;
}
export function displayEth(wei) {
  const raw = BigInt(wei).toString().padStart(19, '0'), fraction = raw.slice(-18).replace(/0+$/, '');
  return raw.slice(0, -18) + (fraction ? `.${fraction}` : '');
}
export const NETWORKS = {
  57073: { name: 'Ink', rpc: ['https://rpc-gel.inkonchain.com', 'https://rpc-qnd.inkonchain.com', 'https://ink-rpc.publicnode.com'], explorer: 'https://inkexplorer.xyz' },
  763373: { name: 'Ink Sepolia', rpc: ['https://rpc-gel-sepolia.inkonchain.com', 'https://rpc-qnd-sepolia.inkonchain.com'], explorer: 'https://explorer-sepolia.inkonchain.com' },
};
/** The most NFTs in one payment, as in the contract. The same wallet can mint again right after. */
export const MAX_QUANTITY = 300;
const PICKS = [1, 5, 10, 25];
const nfts = count => `${count} ${count === 1 ? 'NFT' : 'NFTs'}`;
/** What every mint gave so far. Empty until the first one. */
export const raisedText = config => config?.enabled && config.minted > 0 ? `${Number(displayEth(config.raisedWei)).toLocaleString('en-US', { maximumFractionDigits: 4 })} ETH raised so far` : '';
const SLOW = 180_000;
const STEPS = ['Card ready', 'Your wallet', 'On Ink'];
function readLocal(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function writeLocal(key, value) { try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch { /* The open tab keeps the operation. */ } }

export class CollectibleSession {
  /** onMinted(gift, reveal): a mint was just confirmed. The panel shows it once reveal() is called. */
  constructor(report, momentId, onArtwork, snapshot = null, onMinted = (gift, reveal) => reveal()) {
    this.report = report; this.momentId = momentId; this.onArtwork = onArtwork; this.onMinted = onMinted;
    this.snapshot = snapshot; this.fixed = Boolean(snapshot); this.state = null;
    this.quantity = 1; this.blank = false; this.amount = '0.001'; this.generous = false;
    this.message = ''; this.busy = false; this.step = 0; this.again = false; this.fan = null; this.gift = null; this.inputs = { typed: 0, stepped: 0, picked: 0 };
    if (snapshot) this.restorePending();
  }
  pendingKey() { return `ink-wrapped:pending:${this.snapshot?.id}`; }
  restorePending() {
    const pending = readLocal(this.pendingKey());
    if (!pending || !/^0x[0-9a-f]{64}$/i.test(pending.hash) || !/^\d{1,27}$/.test(pending.amountWei) || !Number.isSafeInteger(pending.time) || !Number.isSafeInteger(pending.before) || !Number.isSafeInteger(pending.quantity)) return;
    this.pending = pending; track('mint.restored', { ageMs: Date.now() - pending.time, quantity: pending.quantity, hash: pending.hash });
  }
  get support() { return this.state?.support || null; }
  get locked() { return this.fixed || Boolean(this.state?.token || this.pending || this.busy); }
  get unverified() { return Boolean(this.snapshot && !this.state); }
  get network() { return NETWORKS[this.config?.chainId] ?? NETWORKS[57073]; }
  get open() { return Boolean(this.config?.enabled && this.config.mintAvailable); }
  // Only the wallet that owns the recap can mint it, and it has to be connected.
  get owned() { return connected()?.address === this.report.address?.toLowerCase(); }
  close() { this.closed = true; clearTimeout(this.timer); }
  setMoment(id) {
    if (this.locked || this.momentId === id) return;
    this.momentId = id; this.snapshot = null; this.state = null; this.creating = null; this.message = '';
    this.draw();
  }
  async ensureSnapshot() {
    if (this.snapshot) return this.snapshot;
    if (!this.report.ticket || this.report.demo) throw new Error('Open a real recap to create a permanent link.');
    const id = this.momentId;
    this.creating ||= collectionApi('snapshots', { ticket: this.report.ticket, momentId: id });
    const request = this.creating;
    try {
      const snapshot = await request;
      if (this.closed || id !== this.momentId) throw new Error('The selected recap changed.');
      this.snapshot = snapshot;
      this.restorePending();
      return snapshot;
    } finally { if (request === this.creating) this.creating = null; }
  }
  async refresh() {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    let next;
    if (this.statusFlight?.id !== snapshot.id) this.statusFlight = { id: snapshot.id, promise: collectionApi(`${snapshot.id}/status`) };
    const flight = this.statusFlight;
    try { next = await flight.promise; }
    catch (error) {
      if (!this.closed && this.snapshot?.id === snapshot.id) { this.state = null; this.onArtwork(); this.draw(); }
      throw error;
    } finally { if (this.statusFlight === flight) this.statusFlight = null; }
    if (this.closed || this.snapshot?.id !== snapshot.id) return;
    const before = this.state?.revision, minted = this.pending && next.token?.count > this.pending.before;
    this.state = next;
    if (next.token) writeLocal(`ink-wrapped:nft:${this.report.address.toLowerCase()}`, snapshot.id);
    const pending = minted ? this.pending : null;
    if (pending) {
      // The total on screen counts this gift at once. The server reads it again for the next visitor.
      if (this.config?.raisedWei) this.config = { ...this.config, minted: this.config.minted + pending.quantity, raisedWei: String(BigInt(this.config.raisedWei) + BigInt(pending.amountWei)) };
      this.settle(''); this.again = false; this.generous = false; this.setQuantity(1);
    }
    if (before !== next.revision) this.onArtwork();
    if (!pending) { if (!this.gift || this.gift.shown) this.draw(); return; }
    this.confirm(pending); const { gift } = this; gift.settled = true; gift.arrive();
    track('mint.settled', { hash: pending.hash, sinceSentMs: Date.now() - pending.time, quantity: pending.quantity, amountWei: pending.amountWei, total: next.token.count, firstSeenBy: gift.via, misses: pending.misses ?? 0 });
    if (gift.shown) { this.draw(); this.announceMint(gift); }
  }
  // The wallet's node knows about two seconds before the blocks the site reads. The confirmation starts with the first
  // of the two, and the panel only says “Minted” once the site has read the NFTs in a block.
  confirm(pending, via = 'block') {
    if (this.gift?.hash === pending.hash) return;
    let arrive; const { hash, quantity, amountWei, time } = pending, ready = new Promise(resolve => { arrive = resolve; });
    const gift = this.gift = { hash, quantity, amountWei, fresh: Date.now() - time < SLOW, shown: false, settled: false, ready, arrive, via };
    const reveal = () => { if (gift.shown || this.closed) return; gift.shown = true; this.draw(); if (gift.settled) this.announceMint(gift); };
    void Promise.resolve(this.onMinted(gift, reveal)).catch(reveal);
  }
  announceMint({ quantity }) { this.announce(`Minted ${nfts(quantity)}. Thank you.`); }
  settle(message) { this.pending = null; this.message = message; writeLocal(this.pendingKey(), null); clearTimeout(this.timer); }
  async link() {
    const snapshot = await this.ensureSnapshot();
    await this.refresh();
    if (!this.state) throw new Error('The collection is unavailable. Try again.');
    return new URL(this.state.shareUrl || `/s/${snapshot.id}?v=${encodeURIComponent(this.state.revision)}`, location.origin);
  }
  // A private link points to a copy stored without the wallet.
  async privateLink() {
    if (!this.report.ticket) throw new Error('Open your recap again to share it without your address.');
    const parent = this.state?.token ? this.snapshot.id : null, key = `${this.momentId}:${parent}`;
    this.veiled ??= new Map();
    if (!this.veiled.has(key)) this.veiled.set(key, collectionApi('snapshots', { ticket: this.report.ticket, momentId: this.momentId, hidden: true, parent }).catch(error => { this.veiled.delete(key); throw error; }));
    const { id } = await this.veiled.get(key), state = await collectionApi(`${id}/status`);
    return new URL(state.shareUrl || `/s/${id}`, location.origin);
  }
  async mount() {
    this.draw();
    if (this.report.demo || this.closed) return;
    this.loading ||= collectionApi('config').then(value => { this.config = value; this.configError = false; }, error => { this.configError = true; fail('mint.config', error); }).finally(() => { this.loading = null; });
    await this.loading;
    if (this.closed) return;
    if (this.snapshot) await this.refresh().catch(error => track('mint.status', describe(error), 'warn'));
    this.draw(); if (this.pending) void this.poll();
    track('mint.panel', { view: this.view, open: this.open, connected: Boolean(connected()), owned: this.owned, minted: this.state?.token?.count ?? 0, pending: Boolean(this.pending), usd: Boolean(this.config?.ethUsd) });
  }
  // The site reads the chain. The wallet helps to know sooner that the transaction went through, or failed.
  async poll() {
    clearTimeout(this.timer);
    const pending = this.pending;
    if (this.closed || !pending) return;
    void this.watch(pending);
    try { await this.refresh(); } catch (error) { pending.misses = (pending.misses ?? 0) + 1; if (pending.misses <= 3 || pending.misses % 20 === 0) track('mint.status', { misses: pending.misses, ...describe(error) }, 'warn'); }
    if (this.closed || this.pending !== pending) return;
    if (Date.now() - pending.time >= SLOW && !pending.slow) { pending.slow = true; track('mint.slow', { hash: pending.hash, quantity: pending.quantity }, 'warn'); }
    if (Date.now() - pending.time >= SLOW && (!this.gift || this.gift.shown)) this.draw();
    // Ink adds a block every second, so the first answers are asked for quickly.
    const waited = Date.now() - pending.time;
    this.timer = setTimeout(() => this.poll(), waited < 15_000 ? 1000 : waited < SLOW ? 2500 : 15_000);
  }
  async watch(pending) {
    if (this.watching === pending) return;
    this.watching = pending;
    while (!this.closed && this.pending === pending && this.gift?.hash !== pending.hash) {
      const provider = connected()?.wallet.provider ?? window.ethereum;
      const receipt = await Promise.resolve(provider?.request?.({ method: 'eth_getTransactionReceipt', params: [pending.hash] })).catch(error => { if (!pending.receiptError) { pending.receiptError = true; track('mint.receipt', { hash: pending.hash, ...describe(error) }, 'warn'); } return null; });
      if (this.closed || this.pending !== pending) break;
      if (receipt && Number(receipt.status) === 0) { fail('mint.reverted', new Error('The transaction failed on chain.'), { hash: pending.hash, gasUsed: Number(receipt.gasUsed), quantity: pending.quantity, sinceSentMs: Date.now() - pending.time }); this.settle('The transaction failed on Ink. Your gift was not taken, only the network fee.'); this.draw(); break; }
      if (receipt && Number(receipt.status) === 1) { track('mint.receipt', { hash: pending.hash, sinceSentMs: Date.now() - pending.time, block: Number(receipt.blockNumber), gasUsed: Number(receipt.gasUsed) }); this.confirm(pending, 'receipt'); break; }
      const waited = Date.now() - pending.time;
      await new Promise(resolve => setTimeout(resolve, waited < 10_000 ? 400 : waited < SLOW ? 2500 : 15_000));
    }
    if (this.watching === pending) this.watching = null;
  }
  get minimum() { return BigInt(this.config?.priceWei ?? 10n ** 15n) * BigInt(this.quantity); }
  canSubmit() {
    const wei = toWei(this.amount);
    return !this.report.demo && this.open && this.owned && !this.busy && !this.pending && !this.unverified && (!this.state?.token || this.again) && !this.blank && wei !== null && BigInt(wei) >= this.minimum;
  }
  change(field) {
    if (this.busy || this.pending) return;
    if (field.id === 'mint-quantity') { this.inputs.typed += 1; this.typeQuantity(field); return; }
    if (field.id !== 'mint-amount') return;
    this.amount = field.value.trim().replace(',', '.'); this.generous = true;
    this.sync(field);
  }
  // Leaving a field puts back the last number that can be minted.
  leave(field) {
    if (this.busy || this.pending) return;
    if (field.id === 'mint-quantity') { this.blank = false; this.note = ''; }
    else if (field.id === 'mint-amount' && (toWei(this.amount) === null || BigInt(toWei(this.amount)) < this.minimum)) { this.generous = false; this.amount = displayEth(this.minimum); }
    this.sync();
  }
  typeQuantity(field) {
    const digits = field.value.replace(/\D/g, '').replace(/^0+/, '');
    this.blank = !digits; this.note = '';
    if (!digits) { this.sync(field); return; }
    const asked = Number(digits), value = Math.min(MAX_QUANTITY, asked);
    this.setQuantity(value);
    if (asked > MAX_QUANTITY) { this.note = `${MAX_QUANTITY} at a time. You can mint more right after.`; this.sync(); this.announce(this.note); track('mint.limit', { asked: Math.min(asked, 1e9) }); }
  }
  // Each NFT gives at least the price. A larger gift typed by hand stays as long as it covers them all.
  setQuantity(value) {
    if (this.busy || this.pending || !Number.isInteger(value) || value < 1 || value > MAX_QUANTITY) return false;
    this.quantity = value; this.blank = false; this.note = '';
    const wei = toWei(this.amount);
    if (!this.generous || wei === null || BigInt(wei) < this.minimum) { this.generous = false; this.amount = displayEth(this.minimum); }
    this.sync();
    return true;
  }
  /** One more or one less. False at either end. */
  stepQuantity(by) { this.inputs.stepped += 1; const next = Math.min(MAX_QUANTITY, Math.max(1, this.quantity + by)); return next !== this.quantity && this.setQuantity(next); }
  mintMore() { if (this.state?.token && !this.pending) { this.again = true; this.message = ''; this.draw(); } }
  // Closing the panel is the way back from “Mint more”.
  rest() { if (this.again && !this.busy && !this.pending) { this.again = false; this.message = ''; this.draw(); } }
  label() { return this.blank ? 'How many NFTs?' : toWei(this.amount) ? `Mint ${this.quantity === 1 ? '' : `${this.quantity} `}for ${this.amount} ETH` : 'Mint'; }
  // A slow transaction can still go through, so the panel says to check the wallet before starting again.
  retry() { if (this.pending && Date.now() - this.pending.time >= SLOW) { track('mint.retry', { hash: this.pending.hash, ageMs: Date.now() - this.pending.time }, 'warn'); this.settle(''); this.draw(); } }
  async submit() {
    if (!this.canSubmit()) return;
    const provider = connected()?.wallet.provider, amountWei = toWei(this.amount), quantity = this.quantity, address = this.report.address.toLowerCase(), { chainId, contract } = this.config, hex = `0x${chainId.toString(16)}`;
    const began = performance.now(), ms = () => Math.round(performance.now() - began), wallet = connected()?.wallet; let stage = 'snapshot';
    track('mint.submit', { quantity, amountWei, generous: this.generous, again: this.again, chainId, wallet: wallet?.name, rdns: wallet?.rdns, ...this.inputs });
    this.busy = true; this.step = 0; this.message = ''; this.note = ''; this.draw(); this.announce('Preparing your NFT.');
    try {
      const snapshot = await this.ensureSnapshot();
      await this.refresh();
      if (this.closed || (this.state?.token && !this.again) || this.pending) return;
      if (!provider?.request) throw new Error('Connect your wallet to mint.');
      stage = 'accounts';
      const active = (await provider.request({ method: 'eth_requestAccounts' }))?.[0]?.toLowerCase();
      if (active !== address) throw new Error(`Switch your wallet to ${address.slice(0, 6)}…${address.slice(-4)}, the owner of this recap.`);
      const from = Number(await provider.request({ method: 'eth_chainId' }));
      if (from !== chainId) {
        stage = 'switch'; track('mint.switch', { from, to: chainId, ms: ms() });
        try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] }); }
        catch (error) {
          if (error.code !== 4902 && error.data?.originalError?.code !== 4902) throw error;
          stage = 'add-network'; track('mint.add-network', { chainId, ms: ms() });
          await provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: hex, chainName: this.network.name, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: this.network.rpc, blockExplorerUrls: [this.network.explorer] }] });
        }
      }
      stage = 'prepare';
      const tx = await collectionApi(`${snapshot.id}/prepare`, { address, amountWei, quantity });
      track('mint.prepared', { ms: ms(), snapshot: snapshot.id });
      stage = 'check';
      const [chain, accounts] = await Promise.all([provider.request({ method: 'eth_chainId' }), provider.request({ method: 'eth_accounts' })]);
      if (Number(chain) !== chainId || accounts?.[0]?.toLowerCase() !== address || tx.from.toLowerCase() !== address || tx.to.toLowerCase() !== contract || BigInt(tx.value) !== BigInt(amountWei)) throw new Error('The wallet or network changed. Try again.');
      if (this.closed) return;
      this.step = 1; this.draw(); this.announce('Confirm in your wallet.'); stage = 'send';
      const hash = await provider.request({ method: 'eth_sendTransaction', params: [tx] });
      if (!/^0x[0-9a-f]{64}$/i.test(hash)) { track('mint.hash', { type: typeof hash, length: String(hash).length }, 'warn'); throw new Error('The wallet did not return a transaction. Check its activity.'); }
      track('mint.sent', { hash, ms: ms(), quantity, amountWei, snapshot: snapshot.id });
      this.pending = { hash, amountWei, quantity, before: this.state?.token?.count ?? 0, time: Date.now() };
      writeLocal(this.pendingKey(), this.pending); writeLocal(`ink-wrapped:nft:${address}`, snapshot.id);
      if (this.closed) return;
      history.replaceState(history.state, '', `/s/${snapshot.id}`);
      this.announce('Sent. Waiting for Ink.');
      void this.watch(this.pending); this.timer = setTimeout(() => this.poll(), 900);
    } catch (error) {
      const problem = mintProblem(error, this.network.name), code = error?.code ?? error?.data?.originalError?.code;
      // A refusal from the wallet or the site is a warning. An error is the server failing, or a bug in the page.
      const bug = error instanceof TypeError || error instanceof ReferenceError || error instanceof SyntaxError;
      if (problem.cancelled) track('mint.cancelled', { stage, ms: ms(), code });
      else track('mint.error', { stage, ms: ms(), status: error?.status, path: error?.path, shown: problem.message, ...describe(error) }, error?.status >= 500 || bug ? 'error' : 'warn');
      if (!this.closed) this.message = problem.message;
    } finally { this.busy = false; if (!this.closed) this.draw(); }
  }
  // Screen readers hear each stage, because this line stays in place while the panel changes.
  announce(text) { const live = globalThis.document?.getElementById('mint-live'); if (live) live.textContent = text; }
  dollars() {
    const wei = toWei(this.amount);
    if (!this.config?.ethUsd || wei === null) return '';
    const value = Number(wei) / 1e18 * this.config.ethUsd;
    return `about $${value.toLocaleString('en-US', value < 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
  }
  // Counting up or typing changes the numbers in place, so the cursor, the focus and the held button all stay.
  sync(typing = null) {
    const panel = globalThis.document?.getElementById('collectible-panel'), find = id => panel?.querySelector(`#${id}`), count = find('mint-quantity'), gift = find('mint-amount'), button = find('submit-mint');
    if (!count || !gift) return;
    if (count !== typing) count.value = this.quantity;
    if (gift !== typing) gift.value = this.amount;
    count.setAttribute('aria-valuenow', this.quantity);
    for (const step of panel.querySelectorAll('[data-step]')) step.setAttribute('aria-disabled', String(Number(step.dataset.step) < 0 ? this.quantity === 1 : this.quantity === MAX_QUANTITY));
    for (const pick of panel.querySelectorAll('[data-action="quantity"]')) pick.setAttribute('aria-pressed', String(Number(pick.value) === this.quantity && !this.blank));
    const wei = toWei(this.amount), low = wei === null || BigInt(wei) < this.minimum;
    gift.setAttribute('aria-invalid', String(low));
    find('mint-minimum').textContent = low ? `At least ${displayEth(this.minimum)} ETH for ${nfts(this.quantity)}` : this.dollars() || (this.generous ? 'Thank you for giving more' : 'Give more if you like');
    find('mint-minimum').classList.toggle('is-low', low);
    find('quantity-note').textContent = this.note || `Up to ${MAX_QUANTITY} at a time`;
    // Safari drops a tap when the text under the finger is replaced, even by the same words.
    if (button) { button.disabled = !this.canSubmit(); if (button.textContent !== this.label()) button.textContent = this.label(); }
    this.fan?.show(this.quantity);
  }
  draw() {
    const panel = document.getElementById('collectible-panel'), cta = document.getElementById('mint-cta'), { token } = this.state ?? {};
    if (this.closed) return;
    const soon = this.config && !this.open && !token && !this.configError, { explorer } = this.network, moving = this.busy || Boolean(this.pending);
    if (cta) cta.textContent = moving ? 'Minting…' : token ? `View your ${token.count === 1 ? 'NFT' : 'NFTs'}` : this.open ? 'Mint to fight cancer' : 'Mint NFT · Soon';
    // A shared link can be on screen before the network said whether the mint is open.
    const offer = document.querySelector('.mint-offer'); if (offer && this.config) offer.textContent = this.open ? 'Mint to fight cancer' : 'Mint NFT · Soon';
    if (!panel) return;
    if (!panel.querySelector('.mint-body')) panel.innerHTML = '<div class="fan-slot"></div><div class="mint-body"></div><p class="visually-hidden" id="mint-live" role="status"></p>';
    const body = panel.querySelector('.mint-body'), slot = panel.querySelector('.fan-slot'), link = (href, text) => `<a href="${html(href)}" target="_blank" rel="noopener">${text} ↗</a>`;
    if (this.fan && this.fan.element.parentElement !== slot) slot.replaceChildren(this.fan.element);
    const raised = raisedText(this.config), status = `<p class="mint-feedback" role="status">${html(this.message)}</p>`, cause = html(SEASON_CHARITY.name);
    const view = this.report.demo ? 'demo' : soon ? 'soon' : moving ? 'moving' : token && !this.again ? 'minted' : 'form';
    // Only the steps change while a mint is on its way, so their line keeps flowing.
    if (view === 'moving' && body.dataset.view === 'moving') { this.drawSteps(body); return; }
    const active = body.contains(document.activeElement) ? document.activeElement : null, focus = active?.id ?? '', caret = active?.matches('#mint-quantity, #mint-amount') ? [active.selectionStart, active.selectionEnd] : null;
    const changed = body.dataset.view && body.dataset.view !== view; body.dataset.view = view; this.view = view;
    if (view === 'demo') {
      body.innerHTML = `<p class="mint-summary">Your card becomes an NFT. 100% of mint fees go to ${cause}. A contract sends them, and nobody can redirect them.</p><div class="goo share-main"><button type="button" class="button solid" data-action="reset">Open my recap</button><a class="button" href="/2026/donations">Donations</a></div>`;
      this.fan?.show(1);
    } else if (view === 'soon') {
      const handle = html(this.config.handle);
      body.innerHTML = `<div class="collectible-heading"><h2>Mint NFT · Soon</h2></div><p class="mint-summary">Your card becomes an NFT. 100% of mint fees go to ${cause}. A contract sends them, and nobody can redirect them.</p><div class="goo share-main"><a class="button solid" href="https://x.com/intent/follow?screen_name=${handle}" target="_blank" rel="noopener">Follow @${handle}</a><a class="button" href="/2026/donations">Donations</a></div>`;
      this.fan?.show(1);
    } else if (view === 'minted') {
      body.innerHTML = `<div class="collectible-heading"><p class="mono">${token.count === 1 ? `NFT #${html(token.tokenId)}` : nfts(token.count)} · ${this.network.name}</p><h2 tabindex="-1">Minted. Thank you.</h2></div><p class="mint-summary">${html(displayEth(token.paidWei))} ETH for ${cause}. Your card now carries its mark.</p>
        <div class="goo share-main"><button type="button" class="button solid" data-action="share-options">Share it</button>${this.open ? '<button type="button" class="button" id="mint-more" data-action="mint-more">Mint more</button>' : ''}</div><p class="mint-note">${raised ? `${raised}. ` : ''}<a href="/2026/donations">See all the proof</a> · ${link(`${explorer}/token/${this.config?.contract ?? ''}/instance/${token.tokenId}`, token.count === 1 ? 'View the NFT' : 'View the first NFT')}</p>${status}`;
      this.fan?.show(token.count, { stamped: true });
    } else if (view === 'moving') {
      body.innerHTML = `<div class="collectible-heading"><p class="mono">${this.network.name}</p><h2 tabindex="-1"></h2></div><ol class="mint-steps">${STEPS.map(name => `<li><span>${name}</span></li>`).join('')}</ol><p class="mint-summary"></p><div class="mint-after"></div>`;
      this.drawSteps(body);
    } else {
      const off = this.config ? '' : 'disabled', previous = readLocal(`ink-wrapped:nft:${this.report.address.toLowerCase()}`);
      const now = connected(), owner = this.report.address.toLowerCase(), short = value => `<b class="addr">${value.slice(0, 6)}…${value.slice(-4)}</b>`;
      const walletLine = !now ? `<p class="wallet-state">Only the wallet of this recap<span class="who"><span>, ${short(owner)},</span><span></span></span> can mint it.</p>`
        : this.owned ? `<p class="wallet-state is-on"><i class="live" aria-hidden="true"></i><span>${short(now.address)} connected</span></p>`
        : `<p class="wallet-state is-off">${short(now.address)} is another account. Switch to <span class="who"><span>${short(owner)}</span><span>this recap’s wallet</span></span> in ${html(now.wallet.name)} to mint.</p>`;
      const primary = !now ? '<button id="connect-mint" type="button" class="button solid" data-action="connect-wallet">Connect wallet</button>'
        : !this.owned ? '<button id="connect-mint" type="button" class="button solid" data-action="switch-wallet">Use another account</button>'
        : `<button id="submit-mint" type="button" class="button solid" data-action="mint" ${this.canSubmit() ? '' : 'disabled'}>${html(this.label())}</button>`;
      const step = (by, name, path) => `<button type="button" class="step" data-action="step" data-step="${by}" aria-label="${name}" ${off}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="${path}"/></svg></button>`;
      body.innerHTML = `<div class="mint-field"><p><label for="mint-quantity">How many NFTs?</label><span id="quantity-note"></span></p>
          <div class="stepper">${step(-1, 'One less', 'M6 12h12')}<input id="mint-quantity" type="text" role="spinbutton" inputmode="numeric" enterkeyhint="done" autocomplete="off" maxlength="4" aria-valuemin="1" aria-valuemax="${MAX_QUANTITY}" aria-valuenow="${this.quantity}" aria-describedby="quantity-note" value="${this.blank ? '' : this.quantity}" ${off}>${step(1, 'One more', 'M6 12h12M12 6v12')}</div></div>
        <div class="amounts" role="group" aria-label="Quick choices">${PICKS.map(value => `<button type="button" class="tag" id="quantity-${value}" data-action="quantity" value="${value}" aria-label="${nfts(value)}" ${off}>${value}</button>`).join('')}</div>
        <div class="mint-field"><p><label for="mint-amount">Your gift</label><span id="mint-minimum"></span></p><div class="gift"><input id="mint-amount" inputmode="decimal" type="text" enterkeyhint="done" autocomplete="off" aria-describedby="mint-minimum" value="${html(this.amount)}" maxlength="24" ${off}><span aria-hidden="true">ETH</span></div></div>
        ${walletLine}<div class="actions mint-actions">${primary}${this.configError || this.unverified ? '<button type="button" data-action="check-mint" class="button outline">Try again</button>' : ''}</div>
        <p class="mint-feedback" role="status">${html(this.message || (this.configError ? 'The collection is unavailable right now.' : ''))}</p>
        <p class="mint-note">100% goes to ${cause}, in the wallet they publish on stjude.org. Gas is extra, usually a cent or less. ${raised ? `${raised}. ` : ''}<a href="/2026/donations">See all the proof</a>${this.config?.wallet ? ` · ${link(`${explorer}/address/${this.config.wallet}`, 'Donation contract')}` : ''}${/^[0-9a-f]{64}$/.test(previous) && previous !== this.snapshot?.id ? ` · <a href="/s/${previous}">Your last NFT</a>` : ''}</p>`;
      this.sync(caret && active.value === '' ? document.getElementById(focus) : null);
    }
    if (changed && body.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) body.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    if (changed) panel.closest('.sheet-scroll').scrollTop = 0;
    if (!active) return;
    const target = (focus && document.getElementById(focus)) || body.querySelector('h2[tabindex]') || body.querySelector('#submit-mint:enabled, #connect-mint');
    target?.focus({ preventScroll: true }); if (caret && target?.id === focus) target.setSelectionRange(...caret);
  }
  // Three steps: the picture is stored, the wallet confirms, the chain answers.
  drawSteps(body) {
    const { pending } = this, at = pending ? 2 : this.step, wei = pending?.amountWei ?? toWei(this.amount), quantity = pending?.quantity ?? this.quantity, slow = pending && Date.now() - pending.time >= SLOW;
    body.querySelector('h2').textContent = ['Preparing your NFT…', 'Confirm in your wallet', 'Minting…'][at];
    const steps = body.querySelector('.mint-steps'); steps.style.setProperty('--at', at);
    [...steps.children].forEach((item, i) => { item.className = i < at ? 'done' : i === at ? 'on' : ''; if (i === at) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current'); });
    body.querySelector('.mint-summary').textContent = `${displayEth(wei)} ETH for ${SEASON_CHARITY.name}, with ${nfts(quantity)}.${slow ? ' This is taking longer than usual. Check your wallet first: the payment can still go through.' : ''}`;
    const after = pending ? `<p class="mint-note"><a href="${this.network.explorer}/tx/${pending.hash}" target="_blank" rel="noopener">View the transaction ↗</a></p>${slow ? '<div class="actions mint-actions"><button type="button" class="button outline" data-action="retry-mint">Start again</button></div>' : ''}` : '';
    const rest = body.querySelector('.mint-after'); if (rest.innerHTML !== after) rest.innerHTML = after;
    this.fan?.show(quantity, { gathered: true });
  }
}
