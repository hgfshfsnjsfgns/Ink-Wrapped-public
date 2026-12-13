import { YEAR, isAddress, isSystemAddress, shortAddress, demoReport } from './season.js';
import { cardBlob, makeCard, saveBlob, FORMATS } from './card.js';
import { causeLine, postFor, postLines } from './post.js';
import { CALL, SITE_URL, copyText, inWalletApp, openTarget, shareTargets, withSite } from './share.js';
import { readTydro } from './tydro.js';
import { fetchReport, readReport } from './api.js';
import { getMemories, getDemoComparison } from './memories.js';
import { readNado, demoNado, readRanks } from './nado.js';
import { SEASON_CHARITY } from './charities.js';
import { personaOf } from './persona.js';
import { CollectibleSession, collectionApi, displayEth, html, mintProblem, raisedText } from './collectible-ui.js';
import { GIVEN_CHIP, X, buildChapters, number } from './chapters.js';
import { beatAt } from './beat.js';
import { createFan } from './fan.js';
import { describe, fail as logFail, track } from './log.js';
import { createSfx } from './sfx.js';
import { hasVeil, playVeil } from './veil.js';
import { bindStoryPlayer } from './story-player.js';
import { connect, connected, disconnect, findWallets, onWallet, restore, switchAccount, walletApps, walletById } from './wallet.js';

// The Ink Wrapped mark, resolved from this module so it holds on any page path.
const LOGO = `<img class="logo" src="${new URL('../assets/logo.webp', import.meta.url).href}" alt="" width="28" height="28">`;

const $ = (id) => document.getElementById(id);
const form = $('wallet-form');
const wallet = $('wallet');
const walletError = $('wallet-error');
const story = $('story');
const main = $('main');
const backdrop = $('backdrop');
const veil = $('veil');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// A phone keyboard must not reflow the page: keep the height it had before the keyboard opened.
const typing = () => Boolean(document.activeElement?.matches('input, textarea, select'));
let fullHeight = innerHeight, fullWidth = innerWidth;
function holdHeight() {
  if (typing() && innerWidth === fullWidth && innerHeight < fullHeight) { main.style.height = `${fullHeight}px`; document.activeElement.scrollIntoView({ block: 'nearest' }); return; }
  fullHeight = innerHeight; fullWidth = innerWidth; main.style.removeProperty('height');
}
addEventListener('resize', holdHeight);
document.addEventListener('focusout', () => setTimeout(() => { if (typing()) return; holdHeight(); if (scrollX || scrollY) scrollTo(0, 0); }, 150));
const utcDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
let stage;
let controller;
let report;
let chapters = [];
let gallery = [];
let comparison;
let nado = null;
let ranks = null;
// What this wallet gave through the mint, all its recaps together, read from the chain. Null until it minted.
let given = null;
// Whether the NFT can be minted yet. Read once at start, long before the story reaches the offer.
let mintOpen = false, raised = '';
void collectionApi('config').then(config => {
  mintOpen = Boolean(config?.enabled && config.mintAvailable); raised = raisedText(config);
  if (mintOpen) for (const state of document.querySelectorAll('.mint-state')) state.textContent = raised ? `${raised}.` : 'Mint open.';
}, () => {});
let step = 0;
let format = 'portrait';
let line = 0;
let prepared;
let hidden = false;
try { hidden = localStorage.getItem('ink-wrapped:private') === '1'; } catch { /* Private mode. */ }
let edition;
let moments = [];
let memory;
let detachGestures;
let soundtrack;
let soundOn = false;
let mixer;
const sfx = createSfx();
let panelParentUrl;
let ownsFullscreen = false;
let paused = false;
let holding = false;
let moving = false;
let queued = null;
let timer;
const snapshotPath = /^\/(?:2026\/)?s\/([0-9a-f]{64})$/;
const sourceNames = { rpc: 'RPC checked', index: 'Index only', mixed: 'Partly RPC checked' };

function date(value) {
  return value == null ? '—' : utcDate.format(value);
}

function range(start, end) {
  return `${date(start)} – ${date(Math.max(start, end - 1))} UTC`;
}

// Hiding the address covers the page, its link, the cards and everything shared.
function setPrivate(value, keep = true) {
  hidden = value;
  if (keep) try { localStorage.setItem('ink-wrapped:private', hidden ? '1' : '0'); } catch { /* Private mode. */ }
  document.documentElement.classList.toggle('is-private', hidden);
  for (const control of document.querySelectorAll('[data-action="private"]')) {
    control.setAttribute('aria-checked', String(hidden));
    if (control.classList.contains('eye')) { control.innerHTML = icon(hidden ? 'closed' : 'eye'); control.title = hidden ? 'Show address' : 'Hide address'; }
  }
  if (hidden && new URLSearchParams(location.search).has('address')) setUrl(undefined, { state: { ...history.state, wrappedAddress: wallet.value.trim() } });
  if (report && !story.hidden) showCards();
}
const isHidden = () => hidden || Boolean(report?.hidden);

// On the cover and while loading, the live ink fills the panel kept for it.
function placeStage() {
  const box = document.querySelector('.screen:not([hidden]) .window')?.getBoundingClientRect();
  if (!box) return;
  const at = main.getBoundingClientRect();
  for (const [name, value] of [['--px', box.left - at.left], ['--py', box.top - at.top], ['--pw', box.width], ['--ph', box.height]]) main.style.setProperty(name, `${value}px`);
}
new ResizeObserver(() => requestAnimationFrame(placeStage)).observe($('landing').querySelector('.window'));
new ResizeObserver(() => requestAnimationFrame(placeStage)).observe($('loading').querySelector('.window'));
for (const screen of document.querySelectorAll('.screen')) screen.addEventListener('scroll', placeStage, { passive: true });

function show(id, focusId) {
  for (const name of ['landing', 'loading', 'outcome', 'story']) $(name).hidden = name !== id;
  document.body.dataset.screen = id;
  if (id !== 'story') {
    detachGestures?.();
    $('story-sheet')?.close();
    sfx.stop();
    if (id !== 'loading') { soundOn = false; soundtrack?.pause(); sfx.set(false); }
    if (ownsFullscreen && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    $('chapter-announcement').textContent = '';
  }
  if (id !== 'story') {
    main.dataset.chapter = id; main.dataset.tone = 'light'; main.dataset.variant = ''; main.style.removeProperty('--ground'); backdrop.innerHTML = ''; placeStage();
    if (id === 'landing' || id === 'loading') setScene('cover');
    else stage?.hide();
  }
  if (focusId) {
    $(focusId).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

// The scene follows the chapter. Without WebGL every chapter keeps its text and 2D artwork.
let sceneName;
let sceneData;
void import('../assets/stage.js').then(({ createStage }) => {
  stage = createStage($('stage'), { beat: () => soundOn && soundtrack && !soundtrack.paused ? beatAt(soundtrack.currentTime) : 0, hit: (strength, pan) => sfx.bead(strength, pan) });
  if (sceneName) stage.show(sceneName, sceneData, { reduced: calm.matches });
}).catch(error => {
  document.documentElement.classList.add('no-webgl'); track('webgl.missing', describe(error), 'warn');
  void import('./flat.js').then(({ flatScene }) => { drawFlat = flatScene; if (sceneName) $('flat').innerHTML = flatScene(sceneName, sceneData); }).catch(() => {});
});
// Without WebGL 2, a flat drawing of the same data takes the scene's place.
let drawFlat = null;
function setScene(name, data) {
  if (name === 'cover' && sceneName === 'cover') return;
  sceneName = name; sceneData = data;
  if (drawFlat) $('flat').innerHTML = name ? drawFlat(name, data) : '';
  if (name) stage?.show(name, data, { reduced: calm.matches });
  else stage?.hide();
}

function setUrl(address, { demo = false, push = false, state = history.state } = {}) {
  const url = new URL(location.href);
  if (snapshotPath.test(url.pathname)) { url.pathname = '/2026/'; url.search = ''; }
  url.searchParams.delete('address');
  url.searchParams.delete('year');
  url.searchParams.delete('demo');
  url.hash = '';
  if (address) {
    url.searchParams.set('address', address);
    url.searchParams.set('year', YEAR);
  }
  if (demo) url.searchParams.set('demo', '1');
  if (push) history.pushState({ ...state, wrappedEntry: true }, '', url);
  else history.replaceState(state, '', url);
}

function clearError() {
  walletError.hidden = true;
  wallet.removeAttribute('aria-invalid');
}

function reset(clearAddress = true, updateUrl = true) {
  controller?.abort();
  controller = undefined;
  edition?.close(); edition = undefined;
  report = undefined;
  step = 0;
  if (updateUrl) setUrl(undefined, { state: null });
  clearError();
  if (clearAddress) wallet.value = '';
  show('landing', 'page-title');
}

function outcome(label, title, message, retry, kind = 'error') {
  $('outcome').dataset.kind = kind;
  $('outcome-label').textContent = label;
  $('outcome-title').textContent = title;
  $('outcome-message').textContent = message;
  $('retry').hidden = !retry;
  $('retry').textContent = kind === 'edition' ? 'Open 2026 recap' : 'Try again';
  show('outcome', 'outcome-title');
}

function present(value, atEnd = false, snapshot = null) {
  edition?.close(); report = value;
  moments = getMemories(report); line = 0; prepared = null;
  memory = snapshot?.moment || moments.find(item => item.id === 'persona') || moments[0];
  edition = new CollectibleSession(report, memory.id, updateArtwork, snapshot, celebrateMint);
  edition.fan = createFan();
  comparison = null; nado = null; ranks = null; given = null; gallery = []; paused = false; format = 'portrait';
  if (snapshot && !moments.some(item => item.id === memory.id)) moments = [memory, ...moments];
  chapters = buildChapters(report, { shared: Boolean(snapshot) });
  const savedPanel = history.state?.wrappedPanel, kept = history.state?.wrappedChapter;
  // A reload (or Safari bringing a discarded tab back) reopens the chapter the reader was on.
  const resumed = kept?.address === report.address ? chapters.findIndex(chapter => chapter.id === kept.id) : -1;
  step = atEnd || savedPanel?.kind === 'mint' ? chapters.length - 1 : Math.max(0, resumed);
  show('story');
  renderStory();
  $('chapter-title').focus({ preventScroll: true });
  if (savedPanel) openSheet(savedPanel.kind, true);
  void enrich(value);
}

// NFT images and last year's activity join the story while its first chapters play.
async function enrich(value) {
  const refresh = () => {
    if (report !== value) return;
    const current = chapters[step].id;
    const next = buildChapters(report, { comparison, gallery, nado, ranks, given, mintOpen, raised, shared: edition.fixed });
    const at = next.findIndex(item => item.id === current);
    if (at < 0) return;
    chapters = next; step = at; drawTabs();
    if (!edition.fixed) moments = getMemories(report, { nado });
  };
  const pictures = (value.demo
    ? ['collector', 'moon', 'voyager', 'sun', 'drop', 'explorer', 'magnet', 'builder', 'grower'].map(id => ({ src: new URL(`../assets/emblems/${id}-tile.webp`, import.meta.url).href }))
    : (value.gallery ?? []).filter(item => item.id).map(({ id }) => ({ src: `/api/wrapped/2026/image/${id}` }))
  ).map(async item => {
    const image = new Image(); image.src = item.src;
    await image.decode();
    return item;
  });
  void (value.demo ? Promise.resolve({ nado: demoNado(), ranks: readRanks({ nado: { top: 0.5 }, tydro: { top: 2 } }) }) : value.hidden ? Promise.resolve(null) : fetch(`/api/wrapped/2026/nado/${value.address}`).then(reply => reply.json()).then(body => ({ nado: readNado(body?.nado), ranks: readRanks(body?.ranks) })))
    .then(found => {
      if (!found || report !== value) return;
      ranks = found.ranks;
      if (found.nado) nado = found.nado;
      if (found.nado || ranks) { refresh(); if (!$('story-sheet')?.open) showCards(); }
    }, () => { /* The story goes on without Nado. */ });
  if (!value.demo && !value.hidden && value.address) void fetch(`/api/donors/${value.address}`).then(reply => reply.ok ? reply.json() : null).then(body => {
    const gave = body?.given;
    if (report !== value || !gave || !/^[1-9]\d{0,30}$/.test(gave.totalWei) || !(Number.isSafeInteger(gave.nfts) && gave.nfts > 0)) return;
    given = { totalWei: gave.totalWei, nfts: gave.nfts };
    refresh(); if (!$('story-sheet')?.open) showCards();
    // The opening may already be on screen: the chip joins it without restarting the chapter.
    if (story.dataset.scene === 'opening' && !story.querySelector('.chip.given')) story.querySelector('.scene p.static')?.insertAdjacentHTML('beforeend', GIVEN_CHIP);
  }, () => { /* Without the board, the story simply does not say it. */ });
  let timeout;
  void Promise.race([Promise.allSettled(pictures), new Promise(resolve => { timeout = setTimeout(resolve, 15_000); })]).then(async () => {
    clearTimeout(timeout);
    const settled = await Promise.all(pictures.map(job => Promise.race([job.catch(() => null), new Promise(resolve => setTimeout(resolve, 0, null))])));
    gallery = settled.filter(Boolean); if (gallery.length) refresh();
  });
  try {
    const result = value.demo ? getDemoComparison(value) : await collectionApi('compare', edition.snapshot ? { id: edition.snapshot.id } : { ticket: value.ticket });
    if (report === value) { comparison = result; refresh(); }
  } catch { /* The story goes on without the 2025 chapter. */ }
}
// Pages read are the only measurable step, so the bar closes in on 80% and the node check ends it.
function markLoading(stage, pages = 0, ahead) {
  const share = { queue: .02, rpc: .06, index: .12 + .66 * (1 - Math.exp(-pages / 6)), verify: .88 }[stage];
  if (share === undefined) return;
  const steps = [...document.querySelectorAll('.terminal li')], at = steps.findIndex(item => item.dataset.step === stage), filled = Math.round(share * 24);
  steps.forEach((item, i) => { item.className = i === at ? 'on' : i < at ? 'done' : ''; });
  $('load-bar').textContent = `${'#'.repeat(filled)}${'.'.repeat(24 - filled)} ${Math.round(share * 100)}%`;
  $('load-progress').textContent = { queue: ahead ? `Many people are here. ${ahead} ${ahead === 1 ? 'recap' : 'recaps'} before yours` : ahead === 0 ? 'Many people are here. You are next' : 'Many people are here. Your turn is coming', rpc: 'Finding the latest block…', index: pages ? `${pages} ${pages === 1 ? 'page' : 'pages'} of history read` : 'Opening your history…', verify: 'Checking it against an Ink node…' }[stage];
}

// The command types itself out, one key at a time, with the keyboard heard under the music.
let loadStage = '', loadPages = 0, lastBlip = 0;
function typeCommand(addressChars) {
  const title = $('loading-title'), chars = 11 + addressChars;
  loadStage = 'rpc'; loadPages = 0;
  title.style.setProperty('--chars', chars);
  title.classList.remove('typing'); void title.offsetWidth; title.classList.add('typing');
  sfx.cue('typing', chars);
}

async function startReport(address, { keepLink = false, enter = false } = {}) {
  if (!isAddress(address) || isSystemAddress(address)) {
    show('landing');
    walletError.textContent = isAddress(address) ? 'That address belongs to Ink itself, not to a wallet. Try yours.'
      : /\.[a-z]{2,}$/i.test(address) ? 'Names like .eth don’t work here yet. Paste the wallet’s 0x address.' : 'Use 0x followed by 40 hexadecimal characters.';
    walletError.hidden = false;
    wallet.setAttribute('aria-invalid', 'true');
    wallet.focus();
    return;
  }

  edition?.close();
  controller?.abort();
  const request = new AbortController();
  controller = request;
  wallet.value = address;
  clearError();
  $('load-wallet').innerHTML = `<span class="who"><span>${html(shortAddress(address))}</span><span>0x••••</span></span>`;
  setUrl(keepLink && !hidden ? address : undefined, { push: enter, state: enter || hidden ? { ...(enter ? {} : history.state), wrappedAddress: address } : history.state });
  markLoading('rpc');
  show('loading', 'loading-title');
  typeCommand(hidden ? 6 : shortAddress(address).length);
  const began = performance.now(), took = () => Math.round(performance.now() - began);
  track('recap.start', { link: keepLink, enter, hidden });
  try {
    const result = await fetchReport(address, {
      signal: request.signal,
      onProgress({ stage, pages, ahead }) {
        if (controller !== request) return;
        if (stage !== loadStage && ['index', 'verify'].includes(stage)) sfx.cue('step');
        if (pages > loadPages && performance.now() - lastBlip > 70) { lastBlip = performance.now(); sfx.cue('page'); }
        loadStage = stage; loadPages = Math.max(loadPages, pages ?? 0);
        markLoading(stage, pages, ahead);
      },
    });
    if (controller !== request) return;
    if (!result.txCount && !result.tokenTransfers && !result.nftTransfers && result.txComplete && result.transfersComplete) {
      const cached = result.cachedAt ? ` Saved ${new Date(result.cachedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC.` : '';
      const block = Number.isSafeInteger(result.asOfBlock) ? ` Through block ${number(result.asOfBlock)}.` : '';
      track('recap.empty', { ms: took(), source: result.source });
      outcome(sourceNames[result.source], 'No activity found', `No outgoing transactions, token transfers or NFT transfers. ${range(result.start, result.end)}.${block}${cached}`, false, 'empty');
      return;
    }
    track('recap.ready', { ms: took(), source: result.source, tx: result.txCount, complete: Boolean(result.txComplete && result.transfersComplete), cached: Boolean(result.cachedAt), stage: loadStage, pages: loadPages });
    present(result);
  } catch (error) {
    if (controller !== request || request.signal.aborted) { track('recap.cancelled', { ms: took(), stage: loadStage }); return; }
    track('recap.failed', { ms: took(), stage: loadStage, pages: loadPages, ...describe(error) }, error.message === 'busy' ? 'warn' : 'error');
    const message = error.message === 'busy' ? 'Other recaps are being prepared. Try again in a moment.' : 'Activity history is temporarily unavailable. Try again in a moment.';
    outcome('Ink Mainnet', 'We couldn’t load your recap.', message, true);
  } finally {
    if (controller === request) controller = undefined;
  }
}

function showDemo(fromLink = false) {
  controller?.abort();
  controller = undefined;
  if (!fromLink) setUrl(undefined, { demo: true, push: !$('landing').hidden });
  present(demoReport());
}

function metrics(entries, className = 'metric-list') {
  return `<dl class="${className}">${entries.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

// The post shown in the panel is the one that opens on X.
const lines = () => postLines(report, memory, { nado, tydro: readTydro(report.tydro), ranks });
function postText() {
  const list = lines();
  return postFor(report, list[line % list.length], { cause: causeLine({ minted: Boolean(edition.support || given), open: mintOpen }), nado, tydro: readTydro(report.tydro), ranks });
}
// Another line only matters when the post has room for one.
const canShuffle = () => { const list = lines(); return list.length > 1 && list.some(item => postText().includes(item)); };
const SITE = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? new URL('/', location.origin).href : SITE_URL;
// Asked at each tap: some wallets add their provider after the page has loaded.
const walletApp = () => inWalletApp({ agent: navigator.userAgent, coarse: coarse.matches, ethereum: window.ethereum });
async function postLink() {
  if (report.demo) return new URL('/2026/', location.origin);
  return hidden && !report.hidden ? edition.privateLink() : edition.link();
}
// Phones hand the picture straight to X, Messages or the photo library.
const canSend = (() => { try { return matchMedia('(pointer: coarse)').matches && navigator.canShare({ files: [new File([''], 'card.png', { type: 'image/png' })] }); } catch { return false; } })();
const sendLabel = canSend ? 'Share image' : 'Save image';

const CARDS = { day: 'peak', chain: 'streak', nado: 'nado', book: 'nado', tydro: 'tydro', tide: 'tydro', gallery: 'receipt', marbles: 'overview', city: 'overview' };
function drawShare() {
  const area = story.querySelector('[data-sheet-content="share"]');
  if (!area) return;
  area.innerHTML = `<figure class="post"><figcaption><p id="post-text">${html(postText())}</p>${canShuffle() ? `<button type="button" class="icon-key" data-action="shuffle" aria-label="Another line" title="Another line">${icon('dice')}</button>` : ''}</figcaption><p class="post-site">${html(CALL)} ${html(new URL(SITE).host)}</p><div id="post-card" class="post-card"></div></figure>
    <div class="goo share-main"><a class="button solid" data-action="x" href="https://x.com/intent/post">${X}Post</a><button type="button" class="button" data-action="send">${sendLabel}</button></div>
    ${walletApp() ? '<p class="sheet-note">Post opens the X app. Your post is copied too, ready to paste if X opens empty.</p>' : ''}
    <p id="share-feedback" role="status"></p>
    <a id="share-web" class="text-button" target="_blank" rel="noopener" hidden></a>
    <div class="share-pair"><label for="share-moment">Card<select id="share-moment" ${edition.locked || moments.length === 1 ? 'disabled' : ''}>${moments.map(m => `<option value="${html(m.id)}" ${memory.id === m.id ? 'selected' : ''}>${html(m.label)}</option>`).join('')}</select></label>
    <fieldset class="format-picker"><legend>Image size</legend>${Object.entries(FORMATS).map(([key, spec]) => `<label><input type="radio" name="format" value="${key}" ${key === format ? 'checked' : ''}><span>${spec.label}</span></label>`).join('')}</fieldset></div>
    ${report.demo || report.hidden ? '' : `<button type="button" class="switch" role="switch" data-action="private" aria-checked="${hidden}">Hide my address</button><p class="sheet-note">${'<span class="who"><span>The card and its link show your address.</span><span>No address on the card or behind its link. Exact figures can still be matched onchain.</span></span>'}</p>`}
    <div class="extras"><button type="button" data-action="copy-post">Copy post</button>${report.demo ? '' : '<button type="button" data-action="copy">Copy link</button>'}${globalThis.ClipboardItem ? '<button type="button" data-action="copy-image">Copy image</button>' : ''}</div>
    <div class="extras networks"><span>Also on</span><a data-action="telegram" href="https://t.me/share/url">Telegram</a><a data-action="farcaster" href="https://farcaster.xyz/~/compose">Farcaster</a></div>
    <label id="share-fallback" hidden>Recap link<input id="share-url" type="url" readonly></label>
    <label id="share-text-fallback" hidden>Your post<textarea id="share-text" rows="4" readonly></textarea></label>`;
  void paintCard($('post-card'), 'landscape');
}

function coverageNotice() {
  const notes = [];
  const missing = [];
  const counted = !report.txComplete && report.txExact === true && Number.isSafeInteger(report.txSeen);
  if (!report.txComplete && !counted) missing.push('transactions');
  if (!report.transfersComplete) missing.push('transfers');
  if (!report.feeComplete && !counted) missing.push('fees');
  if (counted) notes.push(`Transactions, days and streaks are counted exactly on chain. Apps, hours and fees come from your latest ${number(report.txSeen)}.`);
  if (missing.length) notes.push(`Incomplete data for ${new Intl.ListFormat('en').format(missing)}.`);
  if (report.cachedAt) notes.push(`The index is unavailable. Showing the recap saved ${new Date(report.cachedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC.`);
  return notes.length ? `<p class="notice">${notes.join(' ')}</p>` : '';
}

function sourceDetails() {
  if (report.demo) return '';
  const statuses = report.verification || {};
  const groups = [['anchor', 'Reference block'], ['transactions', 'Transactions'], ['contracts', 'Contracts'], ['transfers', 'Transfers'], ['fees', 'Fees']];
  const cutoff = new Date(report.end - 1).toISOString().slice(0, 19).replace('T', ' ');
  const block = Number.isSafeInteger(report.asOfBlock) ? ` · block ${number(report.asOfBlock)}` : '';
  return `<details class="source-details"><summary>${sourceNames[report.source]} · Data sources</summary><p>Ink Explorer history, checked against an Ink node, through ${cutoff} UTC${block}.</p>
    ${metrics(groups.map(([key, label]) => [label, sourceNames[statuses[key]] || 'Unavailable']))}</details>`;
}

const iconPaths = {
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  previous: '<path d="m14 6-6 6 6 6"/>',
  next: '<path d="m10 6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  note: '<path d="M11 5 6 9H3v6h3l5 4z"/>',
  waves: '<path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="m15 9 6 6m0-6-6 6"/>',
  expand: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  shrink: '<path d="M9 4v5H4m11-5v5h5m0 6h-5v5m-6 0v-5H4"/>',
  detail: '<path d="M5 8h14M5 12h10M5 16h6"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  closed: '<path d="M3 9.500c2 3 5.200 4.800 9 4.800s7-1.800 9-4.800M5.800 12.700 4 15.500m8-1.200v3.500m6.200-5.100 1.800 2.800"/>',
  send: '<path d="M12 15V4m0 0L7.500 8.500M12 4l4.500 4.500M5 13v6h14v-6"/>',
  dice: '<path d="M4 8h3c5 0 5 8 10 8h3m0 0-3-3m3 3-3 3M4 16h3c1.600 0 2.700-.8 3.600-1.900M13.400 9.900C14.300 8.800 15.400 8 17 8h3m0 0-3-3m3 3-3 3"/>',
  replay: '<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3"/><path d="M4 7.5V17a2 2 0 0 0 2 2h14V8H6.5A2.5 2.5 0 0 1 4 7.5Z"/><path d="M16.5 13.5h.01"/>',
};
function icon(...names) {
  return `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${names.map(name => iconPaths[name]).join('')}</svg>`;
}

function syncSoundControl() {
  const button = story.querySelector('[data-action="sound"]');
  if (!button) return;
  button.setAttribute('aria-pressed', String(soundOn));
  button.title = soundOn ? 'Mute' : 'Play sound';
  button.innerHTML = icon('note', soundOn ? 'waves' : 'mute');
}

function syncFullscreenControl() {
  const button = story.querySelector('[data-action="fullscreen"]');
  if (!button) return;
  const active = Boolean(document.fullscreenElement);
  button.setAttribute('aria-pressed', String(active));
  button.title = active ? 'Exit full screen' : 'Enter full screen';
  button.innerHTML = icon(active ? 'shrink' : 'expand');
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      ownsFullscreen = true;
      if (story.hidden) await document.exitFullscreen();
    }
  } catch {
    $('chapter-announcement').textContent = 'Full screen is unavailable in this browser.';
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) ownsFullscreen = false;
  syncFullscreenControl();
});

function syncAudio(starting = false) {
  // Like any video started by a tap, the story keeps its sound when an iPhone is set to silent.
  if (soundOn && navigator.audioSession) navigator.audioSession.type = 'playback';
  sfx.set(soundOn && !document.hidden);
  if (!soundOn || document.hidden || (story.hidden && starting !== true && $('loading').hidden)) { soundtrack?.pause(); return; }
  if (!soundtrack) {
    soundtrack = new Audio(new URL('../assets/music.mp3', import.meta.url).href);
    soundtrack.loop = true;
    // iPhones ignore an element's volume, so the music goes through a gain and leaves room for the foley.
    try {
      mixer = new (window.AudioContext ?? window.webkitAudioContext)();
      const level = mixer.createGain(); level.gain.value = .4;
      mixer.createMediaElementSource(soundtrack).connect(level).connect(mixer.destination);
    } catch { mixer = undefined; soundtrack.volume = .4; }
  }
  void mixer?.resume().catch(() => {});
  soundtrack.play().catch(() => {
    if (!soundOn || document.hidden || !soundtrack.paused) return;
    soundOn = false;
    sfx.set(false);
    syncSoundControl();
    $('chapter-announcement').textContent = 'Soundtrack unavailable.'; track('sound.unavailable', {}, 'warn');
  });
}

// Starting a recap is a deliberate tap, so the soundtrack may begin. The mute choice is kept.
function startSound() {
  let muted = false;
  try { muted = localStorage.getItem('ink-wrapped:muted') === '1'; } catch { /* Private mode. */ }
  if (!muted) { soundOn = true; syncAudio(true); }
}

// Connecting a wallet fills in its address. Pasting any address still works without one.
const coarse = matchMedia('(pointer: coarse)');
function drawConnect() {
  const row = $('connect-row'), now = connected();
  if (!row) return;
  row.innerHTML = now
    ? `<span class="hint">or</span><button type="button" class="button connect is-on" data-action="use-wallet"><i class="live" aria-hidden="true"></i>Unwrap <span class="who"><span>${html(shortAddress(now.address))}</span><span>my wallet</span></span></button><button type="button" class="text-button" data-action="disconnect-wallet">Disconnect</button>`
    : `<span class="hint">or</span><button type="button" class="button connect" data-action="connect-wallet">${icon('wallet')}Connect wallet</button>`;
}

let picking = null;
const walletProblem = error => { const problem = mintProblem(error); return problem.cancelled || /request open|did not allow|not connected/.test(problem.message) ? problem.message : 'The wallet did not connect. Try again.'; };
function drawPicker() {
  const job = picking, body = $('picker-body');
  if (!job || !body) return;
  const focused = body.contains(document.activeElement) ? document.activeElement.value || document.activeElement.dataset.action : '';
  let markup;
  if (!job.wallets) markup = '<p class="picker-note" role="status">Looking for wallets…</p>';
  else if (job.wallets.length) {
    markup = `<ul class="wallet-list" aria-label="Wallets in this browser">${job.wallets.map(item => `<li><button type="button" class="wallet-choice" data-action="pick-wallet" value="${html(item.id)}" ${job.busy ? 'disabled' : ''}>${item.icon ? `<img src="${html(item.icon)}" alt="" width="36" height="36">` : `<span class="wallet-glyph">${icon('wallet')}</span>`}<span>${html(item.name)}</span>${job.busy === item.id ? '<small>Check your wallet…</small>' : ''}</button></li>`).join('')}</ul>
      <p class="picker-note">Connecting only shares your address. Nothing is signed${job.purpose === 'mint' ? ' until you confirm the mint' : ''}.</p>`;
  } else if (coarse.matches) {
    markup = `<p>No wallet in this browser. Open Ink Wrapped in your wallet app:</p>
      ${job.apps ? `<ul class="wallet-list">${job.apps.map(app => `<li><a class="wallet-choice" href="${html(app.href)}" rel="noopener"><span class="wallet-glyph">${icon('wallet')}</span><span>${html(app.name)}</span></a></li>`).join('')}</ul>` : ''}
      <p class="picker-note">Kraken Wallet or another app: open its browser, then paste the link.</p>
      <div class="actions"><button type="button" class="button" data-action="copy-site">Copy link</button></div>`;
  } else {
    markup = `<p>No wallet found in this browser.</p>
      <p class="picker-note">Add a wallet extension such as <a href="https://metamask.io/download/" target="_blank" rel="noopener">MetaMask</a> or <a href="https://rabby.io/" target="_blank" rel="noopener">Rabby</a>, then reload this page.${job.purpose === 'recap' ? ' You can also paste any address.' : ''}</p>`;
  }
  body.innerHTML = `${markup}<p class="mint-feedback" role="status">${html(job.message)}</p>`;
  if (focused) body.querySelector(`[value="${CSS.escape(focused)}"], [data-action="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}
/** Opens the wallet list and resolves with the connected address, or null when closed. */
async function chooseWallet({ purpose = 'recap', link = async () => location.href } = {}) {
  const picker = $('wallet-picker');
  if (picker.open) return null;
  const job = { purpose, link, wallets: null, apps: null, busy: '', message: '' };
  const done = new Promise(resolve => { job.resolve = resolve; });
  picking = job; drawPicker();
  picker.showModal(); sfx.cue('open'); $('picker-title').focus({ preventScroll: true });
  const wallets = await findWallets();
  if (picking !== job) return done;
  job.wallets = wallets;
  track('wallet.list', { purpose, count: wallets.length, names: wallets.map(item => item.rdns || item.name).join(' ').slice(0, 200), touch: coarse.matches });
  if (!wallets.length && coarse.matches) { try { job.link = await link(); job.apps = walletApps(job.link); } catch (error) { job.message = error.message; } }
  drawPicker();
  // With a single wallet there is nothing to choose: its own prompt opens straight away.
  if (wallets.length === 1) void pickWallet(wallets[0].id);
  return done;
}
async function pickWallet(id) {
  const job = picking, choice = walletById(id);
  if (!job || !choice || job.busy) return;
  job.busy = id; job.message = ''; drawPicker();
  const began = performance.now();
  try {
    const address = await connect(choice);
    track('wallet.connected', { name: choice.name, rdns: choice.rdns, ms: Math.round(performance.now() - began), purpose: job.purpose });
    if (picking === job) closePicker(address);
  } catch (error) {
    track('wallet.refused', { name: choice.name, rdns: choice.rdns, ms: Math.round(performance.now() - began), ...describe(error) }, mintProblem(error).cancelled ? 'info' : 'warn');
    if (picking !== job) return;
    job.busy = ''; job.message = walletProblem(error); drawPicker();
  }
}
function closePicker(address = null) {
  const job = picking;
  picking = null;
  if ($('wallet-picker').open) $('wallet-picker').close();
  job?.resolve(address);
}
$('wallet-picker').addEventListener('close', () => { if (picking) closePicker(); });
async function copySite() {
  const job = picking;
  if (!job) return;
  try { await navigator.clipboard.writeText(typeof job.link === 'string' ? job.link : location.href); job.message = 'Link copied. Paste it in your wallet’s browser.'; }
  catch { job.message = `Open ${location.host} in your wallet’s browser.`; }
  drawPicker();
}
async function connectForRecap() {
  const address = await chooseWallet({ purpose: 'recap' });
  if (!address) return;
  wallet.value = address; clearError();
  if (navigator.userActivation?.isActive) startSound();
  void startReport(address, { enter: true });
}
async function connectForMint() {
  const session = edition;
  const address = await chooseWallet({ purpose: 'mint', link: async () => new URL(`/s/${(await session.ensureSnapshot()).id}`, location.origin).href });
  if (address && session === edition) { sfx.cue('tap'); edition.draw(); ($('submit-mint') ?? $('connect-mint'))?.focus({ preventScroll: true }); }
}
onWallet(() => { drawConnect(); edition?.draw(); });
drawConnect();
void restore();

function openSheet(kind, fromHistory = false) {
  const sheet = $('story-sheet');
  if (!sheet || !['details', 'share', 'mint', 'chapters'].includes(kind) || !sheet.querySelector(`[data-sheet-content="${kind}"]`)) return;
  if (!sheet.open) {
    panelParentUrl = fromHistory ? history.state.wrappedPanel.parent : location.href;
    if (!fromHistory) history.pushState({ ...history.state, wrappedPanel: { kind, parent: panelParentUrl } }, '', location.href);
  }
  if (kind === 'share') drawShare();
  if (kind === 'chapters') sheet.querySelector('.chapter-list').innerHTML = chapters.map((item, i) => `<li><button type="button" data-pick-chapter="${i}" ${i === step ? 'aria-current="step"' : ''}><span>${i + 1}</span>${html(item.label)}</button></li>`).join('');
  sheet.querySelectorAll('[data-sheet-content]').forEach(section => { section.hidden = section.dataset.sheetContent !== kind; });
  $('sheet-title').textContent = { details: 'About this recap', share: 'Share', mint: 'Mint to fight cancer', chapters: 'Chapters' }[kind];
  if (!sheet.open) { sheet.showModal(); sfx.cue('open'); track('sheet.open', { panel: kind, chapter: chapters[step]?.id }); }
  const scroller = sheet.querySelector('.sheet-scroll'), here = kind === 'chapters' && scroller.querySelector('.chapter-list [aria-current]');
  scroller.scrollTop = 0;
  // The list opens on the chapter being read. Measured against the panel, which is still sliding in.
  if (here) scroller.scrollTop = here.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (scroller.clientHeight - here.offsetHeight) / 2;
  $('sheet-title').focus({ preventScroll: true });
  if (kind === 'mint') { edition.rest(); void paintFan(); if (mintOpen && !report.demo && !calm.matches) void loadEffect(); }
}

function dismissSheet() {
  if (party) { party.skip('closed'); return; }
  sfx.cue('close');
  if (history.state?.wrappedPanel) history.back();
  else $('story-sheet')?.close();
}

function drawTabs() {
  const tabs = story.querySelector('.story-tabs');
  if (!tabs) return;
  tabs.innerHTML = chapters.map((item, i) => `<button type="button" class="pill ${i < step ? 'seen' : ''}" data-chapter="${i}" data-target-scene="${item.id}" aria-label="${i + 1} of ${chapters.length}, ${html(item.label)}" ${i === step ? 'aria-current="step"' : ''}><span><i></i></span></button>`).join('')
    + `<button type="button" class="tabs-key" data-action="chapters" aria-haspopup="dialog" aria-label="Chapters, ${step + 1} of ${chapters.length}"></button>`;
  crowdTabs();
  startTimer(elapsed);
}

// Under 24px a segment is too thin for a finger: on touch screens the whole bar then opens the chapter list (app.css).
function crowdTabs() {
  const tabs = story.querySelector('.story-tabs'), pill = tabs?.querySelector('.pill');
  if (pill) tabs.classList.toggle('crowded', pill.getBoundingClientRect().width < 24);
}
new ResizeObserver(crowdTabs).observe(story);

// The progress bar is the clock: holding the screen, a panel or a hidden tab stops both.
let elapsed = 0;
let tick = 0;
const automatic = () => !calm.matches && chapters[step]?.seconds > 0;
function startTimer(from = 0) {
  elapsed = from; tick = performance.now(); cancelAnimationFrame(timer);
  const bar = story.querySelector('.pill[aria-current] i');
  if (!bar) return;
  if (!automatic()) { bar.style.transform = 'none'; return; }
  const length = chapters[step].seconds * 1000;
  (function run(now) {
    const stopped = paused || holding || moving || party || document.hidden || story.hidden || $('story-sheet')?.open;
    if (!stopped) elapsed += Math.min(100, Math.max(0, now - tick));
    tick = now;
    bar.style.transform = `scaleX(${Math.min(1, elapsed / length)})`;
    story.classList.toggle('is-held', paused || holding);
    sfx.hold(paused || holding);
    if (stage) stage.running = !(paused || holding);
    if (elapsed >= length) { goToChapter(step + 1); return; }
    timer = requestAnimationFrame(run);
  })(tick);
}

function renderStory() {
  detachGestures?.();
  cancelAnimationFrame(timer);
  holding = false;
  const chapter = chapters[step];
  const last = step === chapters.length - 1, offers = last || chapter.id === 'mint';
  const notice = coverageNotice();
  story.dataset.scene = main.dataset.chapter = chapter.id;
  main.dataset.tone = chapter.tone;
  main.dataset.variant = chapter.variant ?? '';
  if (chapter.ground) main.style.setProperty('--ground', chapter.ground); else main.style.removeProperty('--ground');
  backdrop.innerHTML = chapter.back ?? '';
  setScene(chapter.gl, chapter.data);
  story.innerHTML = `
    <header class="reader-head">
      <nav class="story-tabs" aria-label="Story chapters"></nav>
      <div class="reader-bar"><div class="reader-who"><button type="button" class="reader-id" data-action="details" aria-label="About this recap">${LOGO}<span>${report.demo ? 'Demo' : report.hidden ? 'Hidden' : `<span class="who"><span>${html(shortAddress(report.address))}</span><span>Hidden</span></span>`}${notice ? '<span class="partial-tag"> · partial</span>' : ''}</span></button>
          ${report.demo || report.hidden ? '' : `<button type="button" class="icon-key eye" role="switch" data-action="private" aria-label="Hide my address" aria-checked="${hidden}" title="${hidden ? 'Show address' : 'Hide address'}">${icon(hidden ? 'closed' : 'eye')}</button>`}</div>
        <div class="reader-tools">
          ${calm.matches || !chapter.seconds ? '' : '<button type="button" class="icon-key" data-action="pause"></button>'}
          ${last ? '' : `<button type="button" class="icon-key" data-action="share-chapter" aria-label="Share" title="Share">${icon('send')}</button>`}
          <button type="button" class="icon-key" data-action="sound" aria-label="Soundtrack"></button>
          ${document.fullscreenEnabled ? '<button type="button" class="icon-key only-wide" data-action="fullscreen" aria-label="Full screen"></button>' : ''}
          <button type="button" class="icon-key" data-action="exit" aria-label="Close story" title="Close story">${icon('close')}</button>
        </div>
      </div>
    </header>
    <div class="scene">${chapter.front}</div>
    <div class="frame-controls" role="group" aria-label="Story navigation">
      <button type="button" class="frame-nav" data-action="previous" aria-label="Previous chapter" ${step === 0 ? 'disabled' : ''}>${icon('previous')}</button>
      ${last ? `<button type="button" class="frame-nav" data-action="replay" aria-label="Replay story" title="Replay">${icon('replay')}</button>` : `<button type="button" class="frame-nav" data-action="next" aria-label="Next chapter">${icon('next')}</button>`}
    </div>
    <dialog id="story-sheet" aria-labelledby="sheet-title">
      <header class="sheet-head"><h2 id="sheet-title" tabindex="-1"></h2><button class="icon-key" type="button" data-action="close-sheet" aria-label="Close panel">${icon('close')}</button></header>
      <div class="sheet-scroll" tabindex="0" role="region" aria-labelledby="sheet-title">
        <div data-sheet-content="details" hidden><p class="edition">${LOGO}Ink Wrapped ${YEAR}</p><p>${range(report.start, report.end)}</p>${notice}${report.demo ? '<p>Sample data.</p>' : ''}${sourceDetails()}</div>
        <div data-sheet-content="share" hidden></div>
        <div data-sheet-content="chapters" hidden><ol class="chapter-list"></ol></div>
        ${offers && !report.hidden ? `<div data-sheet-content="mint" hidden><section class="collectible-panel" id="collectible-panel" aria-label="Mint and charity"></section></div>` : ''}
      </div>
    </dialog>`;
  const heading = story.querySelector('h1');
  heading.id = 'chapter-title'; heading.tabIndex = -1;
  elapsed = 0; drawTabs();
  try { history.replaceState({ ...history.state, wrappedChapter: { address: report.address, id: chapter.id } }, ''); } catch {}
  syncPauseControl();
  syncSoundControl();
  syncFullscreenControl();
  $('story-sheet').addEventListener('cancel', event => { event.preventDefault(); dismissSheet(); });
  // Back, or anything else that closes the panel, ends the confirmation shown inside it: hidden, it would still hold the keyboard.
  $('story-sheet').addEventListener('close', () => { if (party) party.end(); });
  // Safari keeps Escape to itself while a menu field has focus.
  $('story-sheet').addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismissSheet(); } });
  detachGestures = bindStoryPlayer(story, { previous: () => goToChapter(step - 1), next: () => goToChapter(step + 1), zone: () => story.querySelector('.scene') });
  if (calm.matches) sfx.stop(); else sfx.chapter(chapter.id, { ...chapter.data, ...chapter.sound });
  for (const control of story.querySelectorAll('.card-privacy')) control.setAttribute('aria-checked', String(hidden));
  if (offers) { const send = story.querySelector('.finale [data-action="send"]'); if (send) send.textContent = sendLabel; showCards(); if (!report.hidden) void edition.mount(); else void edition.refresh().catch(() => {}); }
}

function syncPauseControl() {
  const button = story.querySelector('[data-action="pause"]');
  if (!button) return;
  button.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  button.innerHTML = icon(paused ? 'play' : 'pause');
}

// Ink spreads from the tap in the colour of the next chapter.
let origin = [.5, .6];
async function goToChapter(target, { wait = false } = {}) {
  if (moving && wait) queued = target;
  if (moving || !Number.isInteger(target) || target < 0 || target >= chapters.length || target === step || $('story-sheet')?.open) return;
  moving = true; paused = false;
  track('chapter', { from: chapters[step]?.id, to: chapters[target].id, step: target, of: chapters.length }, 'debug');
  const arrival = chapters[target].veil;
  sfx.hold(false); sfx.cue(arrival ?? 'ink');
  try {
    if (!calm.matches && hasVeil(arrival)) {
      $('tide').hidden = false;
      await playVeil($('tide'), arrival, origin);
    } else if (!calm.matches) {
      const next = chapters[target];
      veil.dataset.chapter = next.id; veil.dataset.variant = next.variant ?? '';
      if (next.ground) veil.style.setProperty('--ground', next.ground); else veil.style.removeProperty('--ground');
      const [x, y] = origin; const reach = Math.hypot(Math.max(x, 1 - x) * innerWidth, Math.max(y, 1 - y) * innerHeight) * 1.16;
      veil.style.setProperty('--x', `${x * 100}%`); veil.style.setProperty('--y', `${y * 100}%`);
      veil.hidden = false;
      await veil.animate([{ '--r': '0px' }, { '--r': `${reach}px` }], { duration: 420, easing: 'cubic-bezier(.4,.15,.4,1)', fill: 'forwards' }).finished;
    }
    if (story.hidden || !chapters[target]) return;
    step = target; origin = [.5, .6];
    renderStory();
    const title = $('chapter-title');
    title.focus({ preventScroll: true });
    $('chapter-announcement').textContent = `${step + 1} of ${chapters.length}. ${title.textContent}`;
  } finally {
    moving = false;
    $('tide').hidden = true; veil.hidden = true; for (const animation of veil.getAnimations()) animation.cancel();
    const next = queued; queued = null;
    if (next !== null && !story.hidden) void goToChapter(next);
  }
}

// One small picture of the NFT serves the panel and the confirmation.
let art = { key: '', url: Promise.resolve('') };
function nftArt() {
  const key = `${report.address}:${memory.id}`;
  if (art.key !== key) art = { key, url: makeCard(report, 'nft', nftOptions()).then(canvas => {
    const small = document.createElement('canvas'); small.width = small.height = 640; const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, 640, 640);
    return small.toDataURL('image/webp', .9);
  }).catch(() => '') };
  return art.url;
}
async function paintFan() { const { fan } = edition, url = await nftArt(); if (url && edition?.fan === fan) fan.paint(url); }

// The confirmation takes the whole screen for a moment, only when the mint was made just now and someone is there to see it.
let party = null, effect = null;
const loadEffect = () => effect ??= import('./celebrate.js').catch(() => { effect = null; return null; });
async function celebrateMint(gift, reveal) {
  const session = edition, again = () => session === edition && !story.hidden && gift.fresh;
  if (!again() || calm.matches) { if (again()) sfx.cue('minted'); track('effect.none', { reason: !gift.fresh ? 'old mint' : calm.matches ? 'reduced motion' : story.hidden ? 'story closed' : 'another recap', quantity: gift.quantity }); reveal(); return; }
  const waited = document.hidden;
  if (waited) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, { once: true }));
  const [scene, picture] = await Promise.all([loadEffect(), nftArt()]);
  if (!scene || !picture || party || !again()) { track('effect.none', { reason: !scene ? 'module failed' : !picture ? 'no picture' : party ? 'already playing' : 'changed' }, scene && picture ? 'info' : 'warn'); reveal(); return; }
  const sheet = $('story-sheet'), open = sheet?.open, from = (open ? edition.fan.element : $('mint-cta') ?? main).getBoundingClientRect();
  const panelFan = () => sheet?.open && sheet.isConnected && edition === session && session.fan.element.isConnected ? session.fan : null;
  party = scene.celebrate({
    host: open ? sheet : document.body, art: picture, quantity: gift.quantity, cue: (name, ...args) => sfx.cue(name, ...args),
    origin: [from.x + from.width / 2, from.y + from.height / 2], ready: gift.ready,
    words: { count: total => `${total} ${total === 1 ? 'NFT' : 'NFTs'} on ${session.network.name}`, gift: `${displayEth(gift.amountWei)} ETH on its way to ${SEASON_CHARITY.name}.` },
    reveal() { reveal(); if (open) sheet.querySelector('.sheet-scroll').scrollTop = 0; panelFan()?.away(gift.quantity); },
    landing: () => { const fan = panelFan(); return fan ? { box: () => fan.element.getBoundingClientRect(), arrive() { fan.arrive(session.state?.token?.count ?? gift.quantity); if (!gift.settled) session.draw(); } } : null; },
  });
  track('effect.start', { quantity: gift.quantity, sheet: Boolean(open), via: gift.via, waited });
  track('effect.end', await party.done); party = null;
  if (open && sheet.open) sheet.querySelector('.mint-body h2')?.focus({ preventScroll: true });
}

function updateArtwork() {
  if (!report || !($('card-preview') || $('mint-card'))) return;
  const picker = $('share-moment'); if (picker) picker.disabled = edition.locked || moments.length === 1;
  showCards();
}

// A wallet that gave through another of its recaps wears the mark too: the gift is read from the chain.
const givenSupport = () => given ? { confirmed: true, charityName: SEASON_CHARITY.name, donationWei: given.totalWei } : null;
const cardOptions = () => ({ moment: memory, hidden: isHidden(), support: edition.support ?? givenSupport(), ranks });
// The NFT as it will be minted: with the charity mark, without the address.
const nftOptions = () => ({ moment: memory, hidden: true, support: { confirmed: true, charityName: SEASON_CHARITY.name, donationWei: '1' } });
async function paintCard(container, selected, options = cardOptions()) {
  if (!container) return;
  const version = container.version = (container.version ?? 0) + 1, stale = () => container.version !== version || !container.isConnected;
  container.dataset.format = selected;
  if (edition.unverified) { container.textContent = 'Checking NFT status…'; return; }
  container.setAttribute('aria-busy', 'true');
  try {
    const canvas = await makeCard(report, selected, options);
    if (stale()) return;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', selected === 'nft' ? `Your NFT: ${personaOf(report).title}, with your year on Ink day by day. Supports ${options.support.charityName}.` : `${memory.title} ${memory.detail}${options.support ? ` Supports ${options.support.charityName}.` : ''}`);
    container.replaceChildren(canvas);
  } catch (error) {
    logFail('card.error', error, { format: selected });
    if (!stale()) container.textContent = 'The card preview is unavailable.';
  } finally {
    if (!stale()) container.removeAttribute('aria-busy');
  }
}
function showCards() {
  prepared = null;
  void paintCard($('card-preview'), format);
  void paintCard($('mint-card'), 'nft', nftOptions());
  void paintCard($('post-card'), 'landscape');
  if ($('post-text')) $('post-text').textContent = postText();
  // A phone only opens its share panel right after a tap, so the file is made ready first.
  if (canSend && ($('card-preview') || $('post-card')) && !edition.unverified) prepared = cardBlob(report, format, cardOptions()).catch(() => null);
}
const say = text => { const output = $('share-feedback'); if (output) output.textContent = text; $('chapter-announcement').textContent = text; };

async function sendCard(button) {
  button.disabled = true;
  const selected = format, session = edition;
  try {
    if (session.snapshot && !canSend) await session.refresh();
    if (session !== edition || session.unverified) throw new Error('Unverified image.');
    const blob = await prepared ?? await cardBlob(report, selected, cardOptions()), name = `ink-wrapped-${YEAR}-${selected}.png`;
    if (canSend) await navigator.share({ files: [new File([blob], name, { type: 'image/png' })], text: withSite(postText(), SITE) });
    else saveBlob(blob, name);
    sfx.cue('saved');
    say(canSend ? '' : 'Image saved.');
  } catch (error) {
    if (error.name !== 'AbortError') { say(canSend ? 'Sharing failed. Try again.' : 'Download failed. Try again.'); track('share.failed', { share: canSend, format: selected, ...describe(error) }, 'warn'); }
  } finally { button.disabled = false; }
}

async function copyImage() {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardBlob(report, format, cardOptions()) })]);
    sfx.cue('saved'); say('Image copied. Paste it in your post.');
  } catch (error) { say('This browser can’t copy images. Save it instead.'); track('share.copy-image', describe(error), 'warn'); }
}

const NETWORKS = { x: 'X', telegram: 'Telegram', farcaster: 'Farcaster' };
/** Opens the post on a network. X gets the site, never the wallet or its recap: the post itself carries the figures. */
function openShare(network) {
  const text = postText(), target = shareTargets(text, SITE)[network], inApp = walletApp();
  track('share.open', { network, inApp, format, moment: memory.id });
  const via = openTarget(target, { inApp, copy: withSite(text, SITE), onMissed: () => offerWeb(network, target.web) });
  if (inApp && via === 'web') say(`Your post is copied, in case ${NETWORKS[network]} asks for it.`);
}
/**
 * iOS and Android open the X or Telegram app only when someone taps a real link to x.com or t.me: a page opened by
 * script stays in the browser. So the link gets its address during the tap and the browser follows it, in the same tab
 * on a phone so the app can take it. A wallet's browser keeps such links to itself: there the app is asked directly.
 */
function followShare(link, network, event) {
  if (walletApp() || link.tagName !== 'A') { event.preventDefault(); openShare(network); return; }
  link.href = shareTargets(postText(), SITE)[network].web;
  if (coarse.matches) link.removeAttribute('target'); else { link.target = '_blank'; link.rel = 'noopener'; }
  track('share.open', { network, inApp: false, format, moment: memory.id, via: 'link' });
}
// The wallet may not open other apps: the copied post and the web page are still there.
function offerWeb(network, web) {
  const link = $('share-web');
  if (!link) return;
  say(`${NETWORKS[network]} did not open? Your post is copied: open the app and paste it.`);
  link.href = web; link.textContent = `Or post on ${new URL(web).host}`; link.hidden = false;
}

async function copyPost() {
  const text = withSite(postText(), SITE);
  track('share.copy-post', { inApp: walletApp(), moment: memory.id });
  if (await copyText(text)) { say('Post copied. Paste it in X, Telegram or Discord.'); sfx.cue('saved'); return; }
  const fallback = $('share-text-fallback'), field = $('share-text');
  if (!fallback || !field) return;
  say('Select and copy your post below.');
  fallback.hidden = false; field.value = text; field.focus(); field.select();
}

async function copyLink() {
  const output = $('share-feedback');
  const fallback = $('share-fallback');
  const field = $('share-url');
  let link;
  try { link = await postLink(); }
  catch (error) { output.textContent = error.message; return; }
  if (!field.isConnected) return;
  try {
    await navigator.clipboard.writeText(link.href);
    output.textContent = 'Link copied.'; sfx.cue('saved');
  } catch {
    if (!field.isConnected) return;
    output.textContent = 'Select and copy the recap link below.';
    fallback.hidden = false;
    field.value = link.href;
    field.focus();
    field.select();
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (isAddress(wallet.value)) startSound();
  void startReport(wallet.value.trim(), { enter: true });
});
// A complete address is as good as sent: the server starts reading while the button is still being reached.
let sentAhead = '';
wallet.addEventListener('input', () => {
  clearError();
  const address = wallet.value.trim().toLowerCase();
  if (!isAddress(address) || isSystemAddress(address) || address === sentAhead) return;
  sentAhead = address;
  fetch(`/api/wrapped/2026/${address}`, { cache: 'no-store' }).then(reply => reply.text()).catch(() => {});
});
story.addEventListener('change', (event) => {
  if (event.target.id === 'share-moment' && !edition.locked) {
    const next = moments.find(item => item.id === event.target.value);
    if (next) { sfx.cue('tap'); memory = next; line = 0; edition.setMoment(next.id); showCards(); }
    return;
  }
  if (event.target.name !== 'format' || !Object.hasOwn(FORMATS, event.target.value)) return;
  format = event.target.value; sfx.cue('tap');
  showCards();
});
const MINT_FIELDS = '#mint-quantity, #mint-amount';
story.addEventListener('input', event => { if (event.target.matches(MINT_FIELDS)) edition.change(event.target); });
story.addEventListener('focusout', event => { if (event.target.matches?.(MINT_FIELDS)) edition?.leave(event.target); });
// A tap on a number selects it, so typing replaces it.
story.addEventListener('focusin', event => { if (event.target.matches(MINT_FIELDS)) requestAnimationFrame(() => { if (document.activeElement === event.target) event.target.select(); }); });
story.addEventListener('keydown', event => {
  if (!event.target.matches?.(MINT_FIELDS)) return;
  if (event.key === 'Enter') { event.preventDefault(); event.target.blur(); if (!coarse.matches) story.querySelector('#submit-mint, #connect-mint')?.focus(); return; }
  const by = event.target.id === 'mint-quantity' && { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10, Home: -1000, End: 1000 }[event.key];
  if (by && !(event.shiftKey || event.metaKey || event.ctrlKey || event.altKey)) { event.preventDefault(); countBy(by); }
});
// A press that lasts on − or + keeps counting, faster and faster.
let countTimer, counted = false;
function countBy(by) { if (!edition?.stepQuantity(by)) return false; sfx.cue('count', edition.quantity); return true; }
story.addEventListener('pointerdown', event => {
  const button = event.target.closest('[data-step]');
  if (!button || event.button) return;
  counted = false; let wait = 400;
  const run = () => { counted = true; if (!countBy(Number(button.dataset.step))) return; wait = Math.max(45, (wait === 400 ? 170 : wait) * .88); countTimer = setTimeout(run, wait); };
  clearTimeout(countTimer); countTimer = setTimeout(run, wait);
});
for (const name of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(name, () => { clearTimeout(countTimer); setTimeout(() => { counted = false; }, 120); });
// A press that lasts pauses the chapter, as in any story app. Moving over the scene stirs it.
let holdTimer;
story.addEventListener('pointerdown', event => {
  origin = [event.clientX / innerWidth, event.clientY / innerHeight];
  if (event.target.closest('button,a,input,select,dialog')) return;
  clearTimeout(holdTimer); holdTimer = setTimeout(() => { holding = true; }, 220);
});
for (const name of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(name, () => { clearTimeout(holdTimer); holding = false; if (name !== 'pointerup') stage?.point(null, null); });
main.addEventListener('pointermove', event => { const box = main.getBoundingClientRect(); stage?.point(event.clientX - box.left, event.clientY - box.top); });
main.addEventListener('pointerleave', () => stage?.point(null, null));
main.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') stage?.point(null, null); });
window.addEventListener('deviceorientation', event => { if (event.gamma !== null) stage?.tilt(Math.max(-1, Math.min(1, event.gamma / 32))); });

function togglePause() { if (moving) return; if (!paused) sfx.cue('tap'); paused = !paused; syncPauseControl(); }

function leaveStory() {
  if (history.state?.wrappedEntry) history.back();
  else reset();
}
document.addEventListener('keydown', event => {
  if (story.hidden || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
      $('story-sheet')?.open) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else leaveStory();
    return;
  }
  if (event.target.closest('input, select, textarea, [contenteditable="true"]')) return;
  if (event.key === ' ' && !event.target.closest('button,a')) { event.preventDefault(); togglePause(); return; }
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    if (!event.repeat) goToChapter(step + (event.key === 'ArrowRight' ? 1 : -1));
  }
});
document.addEventListener('click', (event) => {
  const picker = $('wallet-picker');
  if (picker.open && event.target === picker) {
    const bounds = picker.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closePicker();
    return;
  }
  const sheet = $('story-sheet');
  if (sheet?.open && event.target === sheet) {
    const bounds = sheet.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dismissSheet();
    return;
  }
  // Buttons, and the share links, which the browser follows itself once their address is set below.
  const button = event.target.closest('button, a[data-action]');
  if (!button) return;
  if (button.hasAttribute('data-chapter')) {
    goToChapter(Number(button.dataset.chapter), { wait: true });
    return;
  }
  if (button.hasAttribute('data-pick-chapter')) {
    const target = Number(button.dataset.pickChapter);
    $('story-sheet').addEventListener('close', () => goToChapter(target, { wait: true }), { once: true });
    dismissSheet();
    return;
  }
  switch (button.dataset.action) {
    case 'cancel': if (history.state?.wrappedEntry) history.back(); else reset(false); break;
    case 'reset':
    case 'exit': leaveStory(); break;
    case 'previous': goToChapter(step - 1); break;
    case 'next': goToChapter(step + 1); break;
    case 'replay': goToChapter(0); break;
    case 'sound': soundOn = !soundOn; try { localStorage.setItem('ink-wrapped:muted', soundOn ? '0' : '1'); } catch { /* Private mode. */ } syncSoundControl(); syncAudio(); break;
    case 'pause': togglePause(); break;
    case 'fullscreen': void toggleFullscreen(); break;
    case 'details': openSheet('details'); break;
    case 'chapters': openSheet('chapters'); break;
    case 'share-options': openSheet('share'); break;
    case 'mint-options': openSheet('mint'); break;
    case 'close-sheet': dismissSheet(); break;
    case 'retry': void startReport(wallet.value.trim(), { keepLink: new URLSearchParams(location.search).has('address') }); break;
    case 'mint': sfx.cue('tap'); void edition.submit(); break;
    case 'retry-mint': edition.retry(); break;
    case 'quantity': edition.inputs.picked += 1; edition.setQuantity(Number(button.value)); sfx.cue('count', edition.quantity); break;
    case 'step': if (!counted) countBy(Number(button.dataset.step)); counted = false; break;
    case 'mint-more': sfx.cue('tap'); edition.mintMore(); break;
    case 'check-mint': void edition.mount(); break;
    case 'x':
    case 'telegram':
    case 'farcaster': followShare(button, button.dataset.action, event); break;
    case 'copy-post': void copyPost(); break;
    case 'send': void sendCard(button); break;
    case 'copy-image': void copyImage(); break;
    case 'private': sfx.cue('tap'); setPrivate(!hidden); break;
    case 'shuffle': line += 1; sfx.cue('tap'); $('post-text').textContent = postText(); break;
    case 'share-chapter': {
      const card = moments.find(item => item.id === (CARDS[chapters[step].id] ?? 'persona'));
      if (card && !edition.locked && card !== memory) { memory = card; line = 0; edition.setMoment(card.id); }
      openSheet('share'); break;
    }
    case 'copy': void copyLink(); break;
    case 'connect-wallet': if (button.closest('#story')) void connectForMint(); else void connectForRecap(); break;
    case 'use-wallet': if (connected()) { wallet.value = connected().address; clearError(); startSound(); void startReport(wallet.value, { enter: true }); } break;
    case 'disconnect-wallet': sfx.cue('tap'); disconnect(); break;
    case 'switch-wallet': void switchAccount().catch(error => { track('wallet.switch', describe(error), 'warn'); if (edition) { edition.message = walletProblem(error); edition.draw(); } }); break;
    case 'pick-wallet': void pickWallet(button.value); break;
    case 'close-picker': closePicker(); break;
    case 'copy-site': void copySite(); break;
  }
});

function refreshVisibleCollectible() {
  if (!document.hidden && step === chapters.length - 1 && edition?.snapshot && !edition.closed) {
    void edition.refresh().catch(() => { say('The collectible could not be verified. Check status to try again.'); });
  }
}
window.addEventListener('focus', refreshVisibleCollectible);
window.addEventListener('pageshow', event => { if (event.persisted) refreshVisibleCollectible(); });
document.addEventListener('visibilitychange', refreshVisibleCollectible);
document.addEventListener('visibilitychange', syncAudio);
window.addEventListener('pagehide', () => soundtrack?.pause());
window.addEventListener('pageshow', event => { if (event.persisted) syncAudio(); });
function openLocation(initial = false) {
  controller?.abort();
  controller = undefined;
  edition?.close();
  edition = undefined;
  const params = new URLSearchParams(location.search);
  const address = params.get('address');
  const year = params.get('year');
  const snapshotId = snapshotPath.exec(location.pathname)?.[1];
  if (snapshotId) {
    show('loading', 'loading-title');
    $('load-progress').textContent = 'Opening the saved recap…';
    const request = new AbortController();
    controller = request;
    void collectionApi(snapshotId).then(snapshot => {
      if (controller === request) present(readReport(snapshot.report, snapshot.report.address), true, snapshot);
    }).catch(() => {
      if (controller === request) outcome('Saved recap', 'This recap is unavailable.', 'Check the shared link or open a new recap.', false);
    }).finally(() => { if (controller === request) controller = undefined; });
  } else if (address !== null) {
    wallet.value = address;
    if (!year || year === String(YEAR)) void startReport(address.trim(), { keepLink: true });
    else outcome('Ink Wrapped 2026', 'This link is for another edition.', 'Open the 2026 recap for this public address to see its current-season activity.', isAddress(address), 'edition');
  } else if (params.get('demo') === '1' && localHost) showDemo(true);
  else if (isAddress(history.state?.wrappedAddress)) void startReport(history.state.wrappedAddress);
  else if (initial) show('landing');
  else reset(true, false);
}

window.addEventListener('popstate', () => {
  const panel = history.state?.wrappedPanel;
  const sheet = $('story-sheet');
  if (sheet?.open && !panel && location.href === panelParentUrl) {
    sheet.close();
    if (edition?.snapshot && (edition.pending || edition.state?.token)) {
      history.replaceState(history.state, '', `/s/${edition.snapshot.id}`);
    }
  } else if (!story.hidden && panel && panel.parent === panelParentUrl) {
    if (panel.kind === 'mint') { step = chapters.length - 1; renderStory(); }
    openSheet(panel.kind, true);
  } else openLocation();
});
setPrivate(hidden, false);
void document.fonts.load('20px "Departure Mono"').catch(() => {});
openLocation(true);
