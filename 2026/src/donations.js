import { charities, charityById } from './charities.js';
import { NETWORKS, collectionApi } from './collectible-ui.js';
import { inWalletApp, openTarget, shareTargets, withSite } from './share.js';
import { boardMessage } from './donor-message.js';
import { connect, connected, findWallets, restore, walletApps } from './wallet.js';

const $ = id => document.getElementById(id);
const form = $('add'), feed = $('feed'), notice = $('notice');
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const cash = value => `$${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
let key = '';
try { key = localStorage.getItem('ink-wrapped:donations-key') ?? ''; } catch { /* Private mode. */ }

function node(tag, className, ...children) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  item.append(...children);
  return item;
}
function link(href, text, className) {
  const item = node('a', className, text);
  item.href = href; item.target = '_blank'; item.rel = 'noopener';
  return item;
}

function draw({ handle, posts }) {
  feed.parentElement.hidden = !posts.length;
  const given = posts.filter(post => post.amount > 0), causes = new Set(posts.map(post => post.charity).filter(Boolean));
  $('totals').hidden = !given.length;
  $('totals').replaceChildren(...[['given', cash(given.reduce((sum, post) => sum + post.amount, 0))], [given.length === 1 ? 'donation' : 'donations', given.length], ...(causes.size ? [[causes.size === 1 ? 'charity' : 'charities', causes.size]] : [])]
    .map(([label, value]) => node('div', '', node('dd', '', String(value)), node('dt', '', label))));
  feed.replaceChildren(...posts.map(post => {
    const words = node('p', 'feed-text', ...post.text.map(part => part.href ? link(part.href, part.text) : part.text));
    const facts = [post.amount ? cash(post.amount) : '', charityById(post.charity)?.name ?? ''].filter(Boolean);
    const foot = node('footer', '', link(post.url, 'Open on X'));
    if (key && !form.hidden) { const drop = node('button', '', 'Remove'); drop.type = 'button'; drop.dataset.id = post.id; foot.append(drop); }
    const time = node('time', '', day.format(post.time)); time.dateTime = new Date(post.time).toISOString();
    return node('li', '', node('article', 'panel', node('header', '', node('strong', '', post.name), node('span', '', `@${handle}`), time), words, ...(facts.length ? [node('p', 'feed-facts', ...facts.map(fact => node('span', '', fact)))] : []), foot));
  }));
  feed.removeAttribute('aria-busy');
}

async function call(path = '', body) {
  const reply = await fetch(`/api/donations${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const value = await reply.json();
  if (!reply.ok) throw Object.assign(new Error(value.error || 'Unavailable.'), { status: reply.status });
  return value;
}
async function change(path, body, done) {
  try {
    const value = await call(path, { ...body, key });
    try { localStorage.setItem('ink-wrapped:donations-key', key); } catch { /* Private mode. */ }
    $('key-field').hidden = true; draw(value); notice.textContent = done;
    return true;
  } catch (error) {
    if (error.status === 403) { key = ''; $('key-field').hidden = false; try { localStorage.removeItem('ink-wrapped:donations-key'); } catch { /* Private mode. */ } }
    notice.textContent = error.message;
    return false;
  }
}

// The private link ends with #add=KEY. A fragment never reaches a server, and it leaves the address bar at once.
function unlock() {
  const match = /^#add(?:=([\w-]+))?$/.exec(location.hash);
  if (!match) return;
  if (match[1]) { key = match[1]; try { localStorage.setItem('ink-wrapped:donations-key', key); } catch { /* Private mode. */ } }
  history.replaceState(null, '', location.pathname);
  showForm();
}
function showForm() {
  form.hidden = false; $('key-field').hidden = Boolean(key); form.key.required = !key;
}
for (const item of charities) { const option = node('option', '', item.name); option.value = item.id; form.charity.append(option); }
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!$('key-field').hidden) key = form.key.value.trim();
  const button = form.querySelector('[type="submit"]'); button.disabled = true; notice.textContent = 'Reading the post…';
  if (await change('', { url: form.url.value, amount: form.amount.value.replace(',', '.').trim(), charity: form.charity.value }, 'Added.')) form.reset();
  button.disabled = false;
});
feed.addEventListener('click', event => { const id = event.target.dataset?.id; if (id) void change('/remove', { id }, 'Removed.'); });
// From a wallet's browser the X app opens with the post, which is also copied.
$('spread').addEventListener('click', () => {
  const text = '🎗️ Every Ink Wrapped mint helps St. Jude fight childhood cancer.\n\n💯 100% of mint fees, sent by a contract nobody controls.\n🔍 The address, the money and the code are all public.';
  const page = new URL('/2026/donations', location.origin).href, inApp = inWalletApp({ agent: navigator.userAgent, coarse: matchMedia('(pointer: coarse)').matches, ethereum: window.ethereum });
  openTarget(shareTargets(text, page, 'See the proof 👉').x, { inApp, copy: withSite(text, page, 'See the proof 👉'), onMissed: () => { $('spread').textContent = 'Post copied'; } });
});
async function load() {
  try { draw(await call()); } catch { feed.removeAttribute('aria-busy'); notice.textContent = 'The timeline is unavailable. Reload in a moment.'; }
}
// What the mints brought in, at the top of the page. What reached St. Jude is only said when the proof was read.
function drawRaised({ raisedWei, minted, totals, holders }) {
  const rows = [['raised by mints', ether(raisedWei)], [minted === 1 ? 'NFT minted' : 'NFTs minted', minted.toLocaleString('en-US')], ...(Number.isInteger(holders) ? [[holders === 1 ? 'holder' : 'holders', holders.toLocaleString('en-US')]] : []), ...(totals ? [['received by St. Jude', ether(totals.deliveredWei)]] : [])];
  $('raised').replaceChildren(...rows.map(([label, value]) => node('div', '', node('dt', '', label), node('dd', '', value))));
  $('raised').hidden = false;
}
async function loadRaised() {
  const config = await collectionApi('config');
  if (config.enabled) { drawRaised(config); drawLinks(config.chainId, config.wallet, config.contract); }
}
// The official explorer rather than ours: the proof must not depend on us.
function drawLinks(chainId, wallet, collection) {
  if ($('proof-links').children.length > 2) return;
  const explorer = chainId === 57073 ? 'https://explorer.inkonchain.com' : NETWORKS[chainId].explorer;
  $('proof-links').append(...[['The donation contract, on Ink ↗', wallet], ['The NFT contract, on Ink ↗', collection]].map(([text, address]) => node('li', '', link(`${explorer}/address/${address}`, text))));
}

// The proof: the address checks, the balances and every transfer, read by the server from stjude.org, Ink and Ethereum.
const ETHERSCAN = 'https://etherscan.io';
const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' });
const ether = wei => { const value = Number(BigInt(wei)) / 1e18; return `${value === 0 ? '0' : value < 0.00001 ? '<0.00001' : value.toLocaleString('en-US', { maximumFractionDigits: 5 })} ETH`; };
const percent = bps => `${bps / 100}%`;
const short = address => `${address.slice(0, 6)}…${address.slice(-4)}`;
const STATUS = {
  delivered: ['Delivered', 'is-given'], 'in-transit': ['On its way', 'is-waiting'],
  expired: ['Not delivered in time', 'is-back'],
};
let proofTimer;

function ago(time) {
  const minutes = Math.round(Math.max(0, Date.now() - time) / 60_000);
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}
function drawAddress({ page, ens }) {
  const show = (id, { matches, checkedAt }, yes, no) => {
    const item = $(id), mark = item.querySelector('.check');
    item.classList.toggle('is-bad', matches === false); item.classList.toggle('is-ok', matches === true);
    mark.textContent = matches === null ? '?' : matches ? '✓' : '!';
    item.querySelector('[data-state]').textContent = matches === null ? 'Our automatic check could not read it just now. Open the link to see for yourself.' : `${matches ? yes : no} Checked ${ago(checkedAt)}.`;
  };
  show('check-page', page, 'The address is on the page.', 'The address is no longer on the page. Do not mint until we explain why.');
  show('check-ens', ens, 'Same address.', 'The name now leads to another address. Do not mint until we explain why.');
}
function drawProof(proof) {
  drawRaised(proof); drawLinks(proof.chainId, proof.bridge.address, proof.collection.address);
  const ink = NETWORKS[proof.chainId]?.explorer ?? NETWORKS[57073].explorer, { totals, rules } = proof, inkAddress = address => `${ink}/address/${address}`;
  $('proof-lead').textContent = 'Read from Ink and Ethereum, not typed by us. Every link opens a public explorer.';
  $('proof-checked').textContent = `${proof.stale ? 'A node is slow. Last read' : 'Read'} ${ago(proof.checkedAt)} · Ink block ${proof.blocks.ink.toLocaleString('en-US')} · Ethereum block ${proof.blocks.ethereum.toLocaleString('en-US')}`;
  const stat = (label, value, detail) => node('div', '', node('dt', '', label), node('dd', '', value), node('p', 'proof-detail', detail));
  const waiting = BigInt(totals.waitingWei), goal = BigInt(rules.sendAtWei), minimum = BigInt(rules.minSendWei), filled = Math.min(100, Number(waiting * 10000n / goal) / 100);
  // The next transfer has no date: it leaves when the contract holds enough, so it is told in ETH and in mints at the price.
  const left = goal > waiting ? goal - waiting : 0n, price = BigInt(proof.priceWei ?? 0), mints = price ? Number((left + price - 1n) / price) : 0;
  const holders = Number.isInteger(proof.holders) ? proof.holders : null;
  $('proof-stats').replaceChildren(
    stat('Received by St. Jude', ether(totals.deliveredWei), `${totals.deliveries} ${totals.deliveries === 1 ? 'transfer' : 'transfers'} delivered`),
    stat('Raised by mints', ether(proof.raisedWei), `${proof.minted.toLocaleString('en-US')} ${proof.minted === 1 ? 'NFT' : 'NFTs'}`),
    stat('Holders', holders === null ? '—' : holders.toLocaleString('en-US'), 'Wallets holding at least one NFT'),
    stat('Next transfer', left ? `${ether(left)} to go` : 'Ready', left ? (mints ? `About ${mints.toLocaleString('en-US')} more ${mints === 1 ? 'NFT' : 'NFTs'} at ${ether(price)}` : 'It leaves by itself when the contract holds enough') : 'The next mint sends it, or anyone can'),
    stat('On its way', ether(totals.inTransitWei), 'Between Ink and Ethereum'),
    stat('Delivery fees', ether(totals.feesWei), 'Kept by Across relayers'),
  );

  const bar = node('i', ''), meter = node('div', 'meter', bar);
  bar.style.width = `${filled}%`; bar.hidden = !waiting;
  for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', '0'], ['aria-valuemax', '100'], ['aria-valuenow', String(Math.round(filled))], ['aria-label', 'Waiting in the donation contract']]) meter.setAttribute(name, value);
  $('proof-waiting').replaceChildren(
    node('p', 'proof-waiting-head', node('strong', '', 'Waiting in the contract'), node('span', '', `${ether(waiting)} of ${ether(goal)}`)), meter,
    node('p', 'proof-detail', waiting >= goal ? 'Ready. The next mint sends it, or anyone can call flush() on ' : waiting >= minimum ? `It leaves by itself at ${ether(goal)}. There is already enough for anyone to send it now, by calling flush() on ` : `It leaves by itself at ${ether(goal)}. From ${ether(minimum)}, anyone can send it sooner by calling flush() on `, link(inkAddress(proof.bridge.address), 'the contract ↗')),
  );

  $('proof-ledger').replaceChildren(...(proof.transfers.length ? proof.transfers.map(row => {
    const [label, tone] = STATUS[row.status] ?? [row.status, ''], time = node('time', '', when.format(row.time * 1000)), amounts = node('p', 'ledger-amounts', node('b', '', ether(row.sentWei)), ' left Ink');
    time.dateTime = new Date(row.time * 1000).toISOString();
    if (row.deliveryTx) amounts.append(', ', node('b', '', ether(row.deliveredWei)), ' reached St. Jude');
    const links = node('p', 'ledger-links', link(`${ink}/tx/${row.tx}`, 'Sent, on Ink ↗'));
    if (row.deliveryTx) links.append(link(`${ETHERSCAN}/tx/${row.deliveryTx}`, 'Received, on Ethereum ↗'));
    return node('li', '', node('header', '', time, node('span', `badge ${tone}`, label)), amounts, ...(row.status === 'expired' ? [node('p', 'proof-detail', 'Across returns it to the contract, then it leaves again.')] : []), links);
  }) : [node('li', 'ledger-empty', `No transfer yet. The first one leaves at ${ether(goal)}.`)]));

  const contract = (ok, title, text, address) => node('li', ok ? 'is-ok' : 'is-bad', node('span', 'check', ok ? '✓' : '!'), node('div', '', node('strong', '', title), node('p', '', ok ? text : 'The deployed code is not the code shown on this page.', ' ', link(inkAddress(address), `${short(address)} ↗`))));
  $('proof-contracts').replaceChildren(
    contract(proof.collection.verified, 'The NFT', 'The code on Ink is the code shown below, byte for byte.', proof.collection.address),
    contract(proof.bridge.verified, 'The donation contract', 'The code on Ink is the code shown below, byte for byte.', proof.bridge.address),
  );
  $('proof-live').hidden = false;
}
async function loadProof() {
  clearTimeout(proofTimer);
  let problem = '';
  try {
    const reply = await fetch('/api/donations/proof', { cache: 'no-store' }), proof = await reply.json();
    if (!reply.ok) throw new Error(proof.error);
    drawAddress(proof.address);
    if (proof.live) drawProof(proof);
    else if (proof.mismatch) { problem = 'The donation contract in use is not the one shown on this page. Do not mint until we explain why.'; void loadRaised().catch(() => {}); }
  } catch {
    problem = 'Ink or Ethereum did not answer, so the numbers could not be read. We try again every 30 seconds.';
    void loadRaised().catch(() => {});
  }
  $('proof-error').textContent = problem; $('proof-error').hidden = !problem;
  proofTimer = setTimeout(loadProof, 30_000);
}
// The donor board, read by the server from the DonationPaid events on Ink. A name is the ENS name a wallet chose for itself.
let donorsTimer, serverOffset = 0, signing = false, picking = null;
const count = (value, one, many) => `${value.toLocaleString('en-US')} ${value === 1 ? one : many}`;
const admin = () => Boolean(key) && !form.hidden;
const say = text => { $('donors-notice').textContent = text; };
function who({ hidden, name, address }, ink) {
  if (hidden) return node('strong', '', 'Anonymous');
  const item = node('strong', '', link(`${ink}/address/${address}`, name ?? short(address)));
  if (name) item.title = address;
  return item;
}
function adminButton(address) {
  const button = node('button', 'donor-admin', 'Take off the board');
  button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const reply = await fetch('/api/donors/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, address, hidden: true }) }), value = await reply.json();
      if (!reply.ok) throw new Error(value.error || 'Unavailable.');
      if (value.board?.live) drawDonors(value.board);
      notice.textContent = 'Taken off the board.';
    } catch (error) { notice.textContent = error.message; button.disabled = false; }
  });
  return button;
}
function drawDonors(board) {
  const ink = NETWORKS[board.chainId]?.explorer ?? NETWORKS[57073].explorer;
  $('donors-checked').textContent = `${board.stale ? 'A node is slow. Last read' : 'Read'} ${ago(board.checkedAt)} · ${count(board.donors, 'donor', 'donors')} · ${count(board.gifts, 'gift', 'gifts')}`;
  $('donors-lead').textContent = board.gifts ? 'The wallets that gave the most through the mint, read from Ink, not typed by us.' : 'No gift yet. The first mint opens the board.';
  $('donors-live').hidden = !board.gifts;
  $('donors-top').replaceChildren(...board.top.map(row => {
    const parts = [row.recap && row.persona ? link(`./s/${row.recap}`, row.persona.title) : null, count(row.nfts, 'NFT', 'NFTs'), row.gifts > 1 ? count(row.gifts, 'gift', 'gifts') : null].filter(Boolean);
    const meta = node('span', 'donor-meta');
    parts.forEach((part, index) => meta.append(...(index ? [' · '] : []), part));
    const item = node('li', row.hidden ? 'is-hidden' : '', node('span', 'donor-rank', String(row.rank)), node('div', 'donor-who', who(row, ink), meta), node('b', 'donor-amount', ether(row.totalWei)));
    if (admin() && !row.hidden) item.append(adminButton(row.address));
    return item;
  }));
  $('donors-latest').replaceChildren(...board.latest.map(gift => {
    const time = node('time', '', when.format(gift.time * 1000));
    time.dateTime = new Date(gift.time * 1000).toISOString();
    const item = node('li', '', node('header', '', time, node('span', 'badge', `Rank ${gift.rank}`)), node('p', 'ledger-amounts', who(gift, ink), ' gave ', node('b', '', ether(gift.amountWei)), ` · ${count(gift.nfts, 'NFT', 'NFTs')}`));
    if (gift.tx) item.append(node('p', 'ledger-links', link(`${ink}/tx/${gift.tx}`, 'The transaction, on Ink ↗')));
    return item;
  }));
}
async function loadDonors() {
  clearTimeout(donorsTimer);
  let problem = '';
  try {
    const reply = await fetch('/api/donors', { cache: 'no-store' }), board = await reply.json();
    // The signature carries the time: the server's clock is the one that counts.
    const date = Date.parse(reply.headers.get('date') ?? '');
    if (Number.isFinite(date)) serverOffset = date - Date.now();
    if (!reply.ok) throw new Error(board.error);
    if (board.live) drawDonors(board);
  } catch {
    problem = 'Ink did not answer, so the board could not be read. We try again every minute.';
  }
  $('donors-error').textContent = problem; $('donors-error').hidden = !problem;
  // Someone who just minted is looking for their name: a fresh board every 20 seconds, the server reads Ink at most every 15.
  donorsTimer = setTimeout(loadDonors, problem ? 60_000 : 20_000);
}

/** The wallet already connected on this site, or the one the person picks. */
async function chooseWallet() {
  const session = connected() ?? await restore();
  if (session) return session;
  const wallets = await findWallets(), list = $('donors-wallets');
  if (!wallets.length) {
    const apps = matchMedia('(pointer: coarse)').matches ? walletApps(location.href) : [];
    list.replaceChildren(...apps.map(app => node('li', '', link(app.href, `Open in ${app.name}`, 'wallet-choice'))));
    list.hidden = !apps.length;
    say(apps.length ? 'Open this page in your wallet app to sign.' : 'No wallet found in this browser. Open this page where the wallet that minted is installed.');
    return null;
  }
  let wallet = wallets[0];
  if (wallets.length > 1) {
    picking?.(null);
    wallet = await new Promise(resolve => {
      picking = resolve;
      list.replaceChildren(...wallets.map(item => {
        const button = node('button', 'wallet-choice');
        if (item.icon) { const icon = node('img', ''); icon.src = item.icon; icon.alt = ''; icon.width = icon.height = 28; button.append(icon); }
        button.append(item.name); button.type = 'button';
        button.addEventListener('click', () => resolve(item));
        return node('li', '', button);
      }));
      list.hidden = false;
      say('Pick the wallet that minted.');
    });
    picking = null; list.hidden = true;
    if (!wallet) return null;
  }
  list.hidden = true;
  return { wallet, address: await connect(wallet) };
}
const utf8Hex = text => `0x${[...new TextEncoder().encode(text)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
async function setVisible(hidden) {
  if (signing) { if (picking) picking(null); return; }
  signing = true;
  const buttons = [$('donors-hide'), $('donors-show')];
  try {
    const session = await chooseWallet();
    if (!session) return;
    buttons.forEach(button => { button.disabled = true; });
    const signedAt = new Date(Date.now() + serverOffset).toISOString(), message = boardMessage(session.address, hidden, signedAt);
    say('Check your wallet: it shows the message to sign.');
    const signature = await session.wallet.provider.request({ method: 'personal_sign', params: [utf8Hex(message), session.address] });
    say('Checking the signature…');
    const reply = await fetch('/api/donors/visibility', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: session.address, hidden, signedAt, signature }) });
    const value = await reply.json();
    if (!reply.ok) throw new Error(value.error || 'The board could not save it. Please try again.');
    if (value.board?.live) drawDonors(value.board);
    say(hidden ? `Done. ${short(session.address)} is hidden from the board.` : `Done. ${short(session.address)} shows on the board again.`);
  } catch (error) {
    say(error?.code === 4001 ? 'Cancelled in the wallet.' : error?.message || 'Something went wrong. Please try again.');
  } finally {
    signing = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}
$('donors-hide').addEventListener('click', () => { void setVisible(true); });
$('donors-show').addEventListener('click', () => { void setVisible(false); });

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('jude').textContent); $('copy').textContent = 'Copied'; }
  catch { getSelection().selectAllChildren($('jude')); $('copy').textContent = 'Selected'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 2000);
});

// A link to a section (#donors from the app) lands before the numbers above it are read. They push the
// section down as they arrive, so it is held under the link until the reader scrolls or 15 seconds pass.
{
  const id = location.hash.slice(1), target = /^[a-z][\w-]*$/.test(id) ? document.getElementById(id) : null;
  if (target) {
    const hold = new ResizeObserver(() => target.scrollIntoView({ block: 'start' }));
    const release = () => { hold.disconnect(); for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(name, release); };
    for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(name, release, { passive: true });
    hold.observe(document.body); setTimeout(release, 15_000);
  }
}
if (key) showForm();
window.addEventListener('hashchange', () => { unlock(); void load(); void loadDonors(); });
unlock();
void load();
void loadProof();
void loadDonors();
