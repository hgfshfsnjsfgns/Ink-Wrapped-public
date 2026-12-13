import { readFile } from 'node:fs/promises';
import { SEASON_CHARITY } from '../src/charities.js';
import { X_HANDLE } from '../src/post.js';
import { getMemories } from '../src/memories.js';
import { personaOf, rankOf } from '../src/persona.js';
import { nftFigures } from '../src/card.js';
import { getComparison } from './data.mjs';
import { renderCardPng } from './artwork.mjs';
import { createGate } from './gate.mjs';
import { createMintService } from './mint.mjs';
import { createPins } from './pins.mjs';
import { EditionError, jsonText, isSnapshotId } from './snapshots.mjs';

const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fail = (status, message) => { throw new EditionError(status, message); };
const idPattern = '([0-9a-f]{64})';
const snapshotRoute = new RegExp(`^/api/collectibles/${idPattern}(?:/(status|prepare))?$`);
const mediaRoute = new RegExp(`^/media/2026/${idPattern}/(square|landscape|portrait)\\.png$`);
const pageRoute = new RegExp(`^/s/${idPattern}$`);

async function jsonInput(req) {
  if (req.method !== 'POST') fail(405, 'POST required.');
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, 'JSON required.');
  if (req.headers['sec-fetch-site'] === 'cross-site') fail(403, 'Use the recap page.');
  let length = 0;
  const parts = [];
  for await (const part of req) {
    length += part.length;
    if (length > 50000) fail(413, 'Request is too large.');
    parts.push(part);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(parts)); } catch { fail(400, 'Invalid JSON.'); }
  if (!value || Array.isArray(value) || typeof value !== 'object') fail(400, 'Invalid request.');
  return value;
}

function send(req, res, type, body, status = 200) {
  res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body) });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function pageAssets(source) {
  return source.replaceAll('href="./', 'href="/2026/').replaceAll('src="./', 'src="/2026/');
}

import { info, log, walletTag } from './log.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const onDay = time => { const day = new Date(time); return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`; };
/** The words and traits that go with each NFT: the person's own year, never their address. */
export function nftMetadata(report, moment, { site, id }) {
  const persona = personaOf(report), share = rankOf(report), { stats, facts } = nftFigures(report);
  const hours = Array.isArray(report.hours) ? report.hours : [], peak = Math.max(0, ...hours), hour = peak ? hours.indexOf(peak) : -1;
  const exact = report.txComplete !== false, count = value => Number(value ?? 0).toLocaleString('en-US'), plural = (value, word) => `${count(value)} ${word}${value === 1 ? '' : 's'}`;
  const sentences = [
    `${persona.title}. ${persona.line}`,
    report.txCount ? `${exact ? '' : 'At least '}${plural(report.txCount, 'transaction')} across ${plural(report.activeDays, 'active day')} on Ink in 2026${report.streak > 1 && Number.isFinite(report.streakStart) ? `, with a longest streak of ${report.streak} days (${onDay(report.streakStart)} – ${onDay(report.streakEnd)})` : ''}.`
      : `${plural(report.incomingTransfers, 'transfer')} received on Ink in 2026${report.receivedNftTransfers ? `, ${plural(report.receivedNftTransfers, 'NFT')} among them` : ''}.`,
    report.peakDay?.count ? `Busiest day: ${onDay(report.peakDay.timestamp)}, with ${plural(report.peakDay.count, 'transaction')}.` : '',
    report.apps?.[0]?.name ? `Favourite app: ${report.apps[0].name}.` : '',
    share !== null ? `Top ${share}% of Ink wallets.` : '',
    `100% of mint fees go to ${SEASON_CHARITY.name} to fight ${SEASON_CHARITY.cause}, sent by a contract nobody controls.`,
  ];
  const number = (trait_type, value, lower = false) => (lower ? { trait_type, value: `${count(value)}+` } : { trait_type, value: Number(value ?? 0), display_type: 'number' });
  const attributes = [
    { trait_type: 'Season', value: '2026' }, { trait_type: 'Edition', value: 'Second' }, { trait_type: 'Type', value: persona.title }, { trait_type: 'Card', value: moment.label },
    share !== null && { trait_type: 'Rank', value: `Top ${share}%` },
    number('Transactions', report.txCount, !exact),
    ...(report.txCount ? [number('Active days', report.activeDays), number('Longest streak (days)', report.streak ?? 0)] : [number('Transfers received', report.incomingTransfers)]),
    stats.some(item => item.label === 'NFTs received') ? number('NFTs received', report.receivedNftTransfers) : number('Contracts used', report.contracts),
    ...facts.filter(item => item.label !== 'Fees paid' && item.value !== '—').map(item => ({ trait_type: item.label, value: item.value })),
    hour >= 0 && { trait_type: 'Most active hour (UTC)', value: `${String(hour).padStart(2, '0')}:00` },
    { trait_type: 'Cause', value: 'Childhood cancer' }, { trait_type: 'Supports', value: SEASON_CHARITY.name },
  ].filter(Boolean);
  return { name: `Ink Wrapped 2026 · ${persona.title}`, description: sentences.filter(Boolean).join(' '), external_url: `${site}/s/${id}`, attributes };
}
export function readJson(req) { return jsonInput(req); }

export function createEditionRoutes({ store, mintService, pins = createPins(), readComparison = getComparison, nado = async () => null, given = async () => null, publicOrigin = process.env.WRAPPED_PUBLIC_ORIGIN } = {}) {
  const configuredOrigin = publicOrigin && new URL(publicOrigin);
  if (configuredOrigin && (!['http:', 'https:'].includes(configuredOrigin.protocol) || configuredOrigin.username || configuredOrigin.password || configuredOrigin.pathname !== '/' || configuredOrigin.search || configuredOrigin.hash)) throw new Error('Invalid public origin');
  const site = configuredOrigin?.protocol === 'https:' ? configuredOrigin.origin : null;
  // The NFT always carries the charity mark: nobody mints without giving.
  const pin = pins && site && (snapshot => pins(snapshot.id, async () => {
    const moment = memory(snapshot);
    // Drawn at twice its size, so it stays sharp on a large screen or when someone zooms in.
    return { site, png: await renderCardPng(snapshot.report, 'nft', { moment, hidden: true, support: supportOf('1'), scale: 2 }), metadata: nftMetadata(snapshot.report, moment, { site, id: snapshot.id }) };
  }));
  const mint = typeof mintService === 'function' ? mintService(pin) : mintService ?? createMintService({ loadSnapshot: store.get, pin });
  const supportOf = donationWei => ({ confirmed: true, charityName: SEASON_CHARITY.name, donationWei });
  const artworkCache = new Map();
  let artworkBytes = 0;
  // Drawing a card takes a whole processor: two at a time, and once for everyone who asks for the same one.
  const drawing = new Map(), drawGate = createGate(2, 60), compareGate = createGate(3, 60);
  async function raster(snapshot, format, result, moment) {
    const key = `${snapshot.id}:${format}:${result.revision}`;
    if (artworkCache.has(key)) return artworkCache.get(key);
    if (drawing.has(key)) return drawing.get(key);
    if (drawGate.full) fail(429, 'Many cards are being drawn. Try again in a moment.');
    const job = drawGate.run(() => draw(key, snapshot, format, result, moment)).finally(() => drawing.delete(key));
    drawing.set(key, job);
    return job;
  }
  async function draw(key, snapshot, format, result, moment) {
    const bytes = await renderCardPng(snapshot.report, format, { moment, support: result.support });
    if (!artworkCache.has(key)) {
      artworkCache.set(key, bytes); artworkBytes += bytes.byteLength;
      while (artworkBytes > 16000000 && artworkCache.size > 1) {
        const oldest = artworkCache.keys().next().value;
        artworkBytes -= artworkCache.get(oldest).byteLength; artworkCache.delete(oldest);
      }
    }
    return bytes;
  }
  const comparisons = new Map();
  const openComparisons = new Map();

  function origin(req) { return configuredOrigin?.origin || `http://127.0.0.1:${req.socket.localPort}`; }
  const output = (req, res, value) => send(req, res, 'application/json; charset=utf-8', jsonText(value));
  async function verified(call) {
    try { return await call(); } catch { fail(503, 'The Ink node could not verify the collection. Try again.'); }
  }
  let activeCollection;
  async function verifiedConfig() {
    const config = await verified(() => mint.config());
    const identity = config.enabled ? { contract: config.contract.toLowerCase(), chainId: config.chainId } : null;
    await store.bindCollection(identity);
    activeCollection = identity;
    return config;
  }
  async function checkCollection() {
    if (activeCollection === undefined) { await verifiedConfig(); return; }
    // An edition that has issued collectibles must never fall back to a neutral image.
    if (!activeCollection) await store.bindCollection(null);
  }
  const state = token => token ? { token, support: supportOf(token.paidWei), revision: token.tokenId } : { token: null, support: null, revision: '0' };
  async function fromSnapshot(snapshot) {
    if (snapshot.hidden) {
      // The charity mark may follow a private card. The NFT that carries it may not.
      const { support } = snapshot.parent ? await fromSnapshot(await store.get(snapshot.parent)) : { support: null };
      return { token: null, support: support && supportOf('1'), revision: support ? 's' : '0' };
    }
    await checkCollection();
    if (/^0x0{40}$/i.test(snapshot.report.address)) return state(null);
    const [token, gave] = await Promise.all([verified(() => mint.bySnapshot(snapshot.id, snapshot.report.address)), activeCollection ? given(snapshot.report.address) : null]);
    // A wallet that minted another of its recaps gave too: this card says so, without an NFT of its own.
    return token || !gave ? state(token) : { token: null, support: supportOf(gave.totalWei), revision: `g${gave.nfts}` };
  }
  function memory(snapshot) {
    const moment = snapshot.moment ?? getMemories(snapshot.report).find(item => item.id === snapshot.momentId);
    if (!moment) fail(409, 'The stored moment is unavailable.');
    return moment;
  }
  async function compare(input) {
    const snapshot = input.id ? await store.get(input.id) : null;
    if (snapshot?.hidden) return { comparable: false };
    const report = snapshot?.report ?? await store.fromTicket(input.ticket);
    const key = `${report.address}:${report.end}:${report.asOfBlock}:${report.txComplete}:${report.transfersComplete}`;
    const cached = comparisons.get(key);
    if (cached && Date.now() - cached.time < 300000) return cached.value;
    if (openComparisons.has(key)) return openComparisons.get(key);
    if (compareGate.full) fail(429, 'Other comparisons are loading. Try again in a moment.');
    const pending = compareGate.run(() => readComparison(report, { signal: AbortSignal.timeout(90000) })).then(value => {
      if (value.comparable) {
        comparisons.set(key, { value, time: Date.now() });
        if (comparisons.size > 128) comparisons.delete(comparisons.keys().next().value);
      }
      return value;
    }).finally(() => openComparisons.delete(key));
    openComparisons.set(key, pending);
    return pending;
  }
  async function handle(req, res, path) {
    const snap = snapshotRoute.exec(path), media = mediaRoute.exec(path), page = pageRoute.exec(path);
    if (!snap && !media && !page && !['/api/collectibles/config', '/api/collectibles/snapshots', '/api/collectibles/compare'].includes(path)) return false;
    if (path === '/api/collectibles/snapshots') {
      const input = await jsonInput(req);
      const trades = input.momentId === 'nado' ? await nado((await store.fromTicket(input.ticket)).address.toLowerCase()) : null;
      const saved = await store.save(input.ticket, input.momentId, { hidden: input.hidden === true, parent: input.hidden === true && isSnapshotId(input.parent) ? input.parent : null, nado: trades });
      info('snapshot.saved', { snapshot: saved.id, moment: input.momentId, hidden: input.hidden === true });
      output(req, res, saved); return true;
    }
    if (path === '/api/collectibles/compare') { output(req, res, await compare(await jsonInput(req))); return true; }
    if (snap?.[2] === 'prepare') {
      const input = await jsonInput(req);
      const snapshot = await store.get(snap[1]);
      if (snapshot.hidden) fail(409, 'Mint from your own recap.');
      if (typeof input.address !== 'string' || input.address.toLowerCase() !== snapshot.report.address.toLowerCase()) fail(403, 'Use the wallet that owns this recap address.');
      await verifiedConfig();
      const began = Date.now(), facts = { snapshot: snapshot.id, wallet: walletTag(snapshot.report.address), quantity: input.quantity, amountWei: input.amountWei };
      try { output(req, res, await mint.prepare({ snapshotId: snapshot.id, address: snapshot.report.address, amountWei: input.amountWei, quantity: input.quantity })); info('mint.prepared', { ...facts, ms: Date.now() - began }); }
      catch (error) { log(error.status && error.status < 500 ? 'warn' : 'error', 'mint.refused', { ...facts, ms: Date.now() - began, status: error.status, error }); if (!error.status) throw error; fail(error.status, error.message); }
      return true;
    }
    if (!['GET','HEAD'].includes(req.method)) fail(405, 'GET or HEAD required.');
    if (path === '/api/collectibles/config') {
      output(req, res, { ...await verifiedConfig(), handle: process.env.WRAPPED_X_HANDLE || X_HANDLE }); return true;
    }
    const snapshot = await store.get((snap || media || page)[1]);
    if (snap && !snap[2]) { const { salt, parent, ...open } = snapshot; output(req, res, open); return true; }
    let result;
    // When no node answers, a shared link still shows its card, without the charity mark.
    try { result = await fromSnapshot(snapshot); }
    catch (error) { if (snap || error.status !== 503) throw error; result = state(null); }
    if (snap) {
      const shareUrl = configuredOrigin ? `${configuredOrigin.origin}/s/${snapshot.id}?v=${encodeURIComponent(result.revision)}` : null;
      output(req, res, { ...result, shareUrl }); return true;
    }
    const moment = memory(snapshot);
    const base = origin(req);
    const version = encodeURIComponent(result.revision);
    const url = `${base}/s/${snapshot.id}?v=${version}`;
    const description = `${moment.detail}${result.support ? ` · Donated to fight ${SEASON_CHARITY.cause} with ${result.support.charityName}` : ''}`;
    if (media) {
      send(req, res, 'image/png', await raster(snapshot, media[2], result, moment));
    } else {
      const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
      const meta = `<meta property="og:type" content="website"><meta property="og:title" content="${escape(moment.title)} · Ink Wrapped 2026"><meta property="og:description" content="${escape(description)}"><meta property="og:url" content="${escape(url)}"><meta property="og:image" content="${escape(`${base}/media/2026/${snapshot.id}/landscape.png?v=${version}`)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${escape(description)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${escape(`${base}/media/2026/${snapshot.id}/landscape.png?v=${version}`)}">`;
      send(req, res, 'text/html; charset=utf-8', pageAssets(html.replace(/<title>[^<]*/, () => `<title>${escape(moment.title)} · Ink Wrapped 2026`).replace(/<meta property="og:type"[^>]*>[\s\S]*?<meta property="og:description"[^>]*>/, () => meta)));
    }
    return true;
  }
  return handle;
}
