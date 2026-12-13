import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { getReport } from './data.mjs';
import { IndexUnavailableError } from './index.mjs';
import { isAddress, isSystemAddress } from '../src/season.js';
import { createSnapshotStore, EditionError } from './snapshots.mjs';
import { createEditionRoutes, readJson } from './editions.mjs';
import { createDonations } from './donations.mjs';
import { createDonationProof } from './donation-proof.mjs';
import { createDonorBoard } from './donors.mjs';
import { createNado } from './nado.mjs';
import { createRanks } from './ranks.mjs';
import { createGallery } from './gallery.mjs';
import { createGate } from './gate.mjs';
import { readPinned } from './pins.mjs';
import { serverHealth } from './nodes.mjs';
import { dataDirectory } from './snapshots.mjs';
import { error as logError, info, log, startLog, walletTag, warn } from './log.mjs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const emblems = ['magnet', 'drop', 'chain', 'sun', 'trader', 'voyager', 'collector', 'grower', 'builder', 'moon', 'explorer'];
const logos = ['ACRED.png', 'ak47.webp', 'anita.png', 'brBTC.png', 'cat.png', 'frxUSD.png', 'gho.png', 'kBTC.png', 'link.png', 'ousdt.jpg', 'purple.png', 'shroomy.jpg', 'solvBTC.png', 'uniBTC.png',
  'usdc.png', 'usdg.png', 'usdt0.png', 'weETH.png', 'weth.png', 'wgc.png', 'xSolvBTC.png', 'xaut.png'];
const pages = { '/': 'index.html', '/index.html': 'index.html', '/donations': 'donations.html' };
const publicFiles = new Map([
  ['/app.css', ['app.css', 'text/css']],
  ['/nojs.css', ['nojs.css', 'text/css']],
  ...['app.js', 'api.js', 'season.js', 'card.js', 'logo.js', 'memories.js', 'charities.js', 'collectible-ui.js', 'fan.js', 'celebrate.js', 'wallet.js', 'actions.js', 'chapters.js', 'persona.js', 'rank-data.js', 'trending-data.js', 'nado.js', 'tydro.js', 'veil.js', 'sfx.js', 'beat.js', 'post.js', 'share.js', 'brands.js', 'private.js', 'donations.js', 'donor-message.js', 'flat.js', 'log.js'].map(name => [`/src/${name}`, [`src/${name}`, 'text/javascript']]),
  ['/stage/ink.js', ['stage/ink.js', 'text/javascript']],
  ['/assets/stage.js', ['assets/stage.js', 'text/javascript']],
  ...emblems.flatMap(name => [[`/assets/emblems/${name}.webp`, [`assets/emblems/${name}.webp`, 'image/webp']], [`/assets/emblems/${name}-tile.webp`, [`assets/emblems/${name}-tile.webp`, 'image/webp']]]),
  ...logos.map(name => [`/assets/logo/${name}`, [`../public/logo/${name}`, `image/${name.split('.')[1].replace('jpg', 'jpeg')}`]]),
  ...['grain', 'static', 'snow', 'og', 'og-donations'].map(name => [`/assets/${name}.png`, [`assets/${name}.png`, 'image/png']]),
  ...[...emblems, 'nado', 'tydro'].flatMap(name => ['', '-wide', '-tall'].map(tail => [`/assets/ink/${name}${tail}.jpg`, [`assets/ink/${name}${tail}.jpg`, 'image/jpeg']])),
  ['/favicon.ico', ['assets/icon.png', 'image/png']],
  ['/assets/icon.png', ['assets/icon.png', 'image/png']],
  ['/assets/apple-touch-icon.png', ['assets/apple-touch-icon.png', 'image/png']],
  ['/assets/logo.svg', ['assets/logo.svg', 'image/svg+xml']],
  ['/assets/logo.webp', ['assets/logo.webp', 'image/webp']],
  ['/assets/liquid.webp', ['assets/liquid.webp', 'image/webp']],
  ['/assets/icon-512.png', ['assets/icon-512.png', 'image/png']],
  ['/assets/icon-maskable-512.png', ['assets/icon-maskable-512.png', 'image/png']],
  // The source of the contracts, for anyone who wants to read it whole.
  ...['InkDonationBridge', 'InkWrapped2026'].map(name => [`/contracts/${name}.sol`, [`contracts/${name}.sol`, 'text/plain; charset=utf-8']]),
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/src/story-player.js', ['../app/rewind/story-player.mjs', 'text/javascript']],
  ['/assets/music.mp3', ['assets/music.mp3', 'audio/mpeg']],
  ['/assets/fonts/DepartureMono-Regular.woff2', ['assets/fonts/DepartureMono-Regular.woff2', 'font/woff2']],
  ['/assets/fonts/PlusJakartaSans-Variable.woff2', ['assets/fonts/PlusJakartaSans-Variable.woff2', 'font/woff2']],
  ...['Inter-SemiBold', 'IBMPlexMono-Medium', 'Newsreader-Display'].map(name => [`/assets/fonts/${name}.woff2`, [`assets/fonts/${name}.woff2`, 'font/woff2']]),
  ...['nado', 'tydro'].map(name => [`/assets/brand/${name}.svg`, [`assets/brand/${name}.svg`, 'image/svg+xml']]),
  ['/assets/fonts/Satoshi-Variable.woff2', ['assets/fonts/Satoshi-Variable.woff2', 'font/woff2']],
]);
const satoshiCdn = 'https://cdn.fontshare.com/wf/NWBQYJIM7GCZ5XWD7D26ARB3VDY55ZRT/K63EV2KZIGKLE7RANQ2U42S6SVHU5RJ7/X6XYTKIVDUW7GZTZPZNN4EUM5KH54KHF.woff2';
const minute = 60_000;
const maxCacheAge = 24 * 60 * minute;
const cacheSize = 512;
// The public index allows 180 pages a minute and a recap reads 5 to 50: more at once would only wait on it.
const maxConcurrent = 10;
const maxWaiting = 150;
const maxPerClient = 6;
const longestRead = 150_000;
const encode = value => JSON.stringify(value, (_, field) => typeof field === 'bigint' ? field.toString() : field);

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(encode(value));
}

// Safari requests byte ranges before playing the original Rewind soundtrack.
async function sendAudio(req, res, file) {
  const { size } = await stat(file);
  res.setHeader('content-type', 'audio/mpeg');
  res.setHeader('accept-ranges', 'bytes');
  const range = req.headers.range;
  let start = 0, end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || (!match[1] && !match[2]) || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` });
      res.end();
      return;
    }
    res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
  }
  res.writeHead(range ? 206 : 200, { 'content-length': end - start + 1 });
  if (req.method === 'HEAD') res.end();
  else await pipeline(createReadStream(file, { start, end }), res);
}

const packed = new Map();
function sendAsset(req, res, type, body) {
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 24)}"`;
  // Pictures and fonts keep for a day. Scripts and styles have no version in their name, so they are always checked.
  res.setHeader('cache-control', /^(image|font)\//.test(type) ? 'public, max-age=86400' : 'no-cache');
  res.setHeader('etag', etag);
  res.setHeader('vary', 'accept-encoding');
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }
  if (type.startsWith('text/') && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    if (!packed.has(etag)) { if (packed.size > 60) packed.clear(); packed.set(etag, gzipSync(body)); }
    body = packed.get(etag);
    res.setHeader('content-encoding', 'gzip');
  }
  res.writeHead(200, { 'content-type': type, 'content-length': body.byteLength });
  res.end(req.method === 'HEAD' ? undefined : body);
}

export function createWrappedServer({ readReport = getReport, now = Date.now, store = createSnapshotStore(), gallery = createGallery(), nado = createNado(), ranks = createRanks({ warm: process.env.NODE_ENV === 'production' }), donations = createDonations(), donationProof = createDonationProof(), donors = createDonorBoard({ store }), ...editionOptions } = {}) {
  const origin = editionOptions.publicOrigin ?? process.env.WRAPPED_PUBLIC_ORIGIN;
  const given = address => (donors.givenBy ? donors.givenBy(address) : Promise.resolve(null)).catch(() => null);
  const editions = createEditionRoutes({ store: { ...store, async get(id) { const snapshot = await store.get(id); gallery.remember(snapshot.report); return snapshot; } }, nado, given, ...editionOptions });
  // Link previews need absolute addresses.
  async function sendPage(req, res, path) {
    let page = await readFile(new URL(`../${pages[path]}`, import.meta.url), 'utf8');
    if (origin) {
      const root = new URL(origin).origin, giving = path === '/donations', url = `${root}${giving ? path : '/'}`;
      const image = `${root}/2026/assets/${giving ? 'og-donations' : 'og'}.png?v=6`; // A new version, so X draws the cancer message.
      // The same page answers with and without /2026: search engines are told which address to keep.
      const site = giving ? '' : `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Ink Wrapped', alternateName: 'Ink Wrapped 2026', url })}</script>`;
      page = page.replace('<meta property="og:type"', `<link rel="canonical" href="${url}">${site}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${image}"><meta property="og:site_name" content="Ink Wrapped"><meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${giving ? 'Ink Wrapped mints help St. Jude fight childhood cancer' : 'Ink Wrapped 2026, your year on Ink as a story. Every mint helps St. Jude fight childhood cancer'}"><meta property="og:url" content="${url}">$&`);
    }
    sendAsset(req, res, 'text/html', Buffer.from(page));
  }
  async function serveDonations(req, res, path) {
    if (req.method === 'GET' && path === '/api/donations') { sendJson(res, 200, await donations.view()); return; }
    const input = await readJson(req);
    await donations.check(input.key);
    if (path === '/api/donations/remove') await donations.remove(input.id); else await donations.add(input);
    sendJson(res, 200, await donations.view());
  }
  async function forClient(report) {
    if (report.demo !== false || !isAddress(report.address)) return report;
    gallery.remember(report);
    return { ...report, ticket: await store.ticket(report) };
  }
  const cache = new Map();
  const running = new Map();
  const gate = createGate(maxConcurrent, maxWaiting);
  const clients = new Map();

  function start(address, client) {
    const controller = new AbortController();
    const job = { controller, listeners: new Set(), latest: null, promise: null };
    const report = event => {
      job.latest = event;
      for (const listener of job.listeners) listener(event);
    };
    let late = false; const began = now(), who = walletTag(address);
    info('recap.start', { wallet: who, waiting: gate.waiting, running: gate.active });
    clients.set(client, (clients.get(client) ?? 0) + 1);
    running.set(address, job);
    job.promise = gate.run(async () => {
      // A read that hangs must not keep its place.
      const timer = setTimeout(() => { late = true; controller.abort(); }, longestRead);
      try {
        // Alone, a recap is read as fast as possible. With people waiting, it is read with as few calls as possible.
        return await readReport(address, { signal: controller.signal, onProgress: report, parallel: gate.waiting === 0 });
      } finally { clearTimeout(timer); }
    }, { signal: controller.signal, onWait: ahead => report({ stage: 'queue', ahead }) }).then(report => {
      controller.signal.throwIfAborted();
      const current = { savedAt: now(), report };
      const previous = cache.get(address);
      const complete = report.txComplete && report.transfersComplete && report.feeComplete;
      const lastComplete = complete ? current : previous?.lastComplete;
      cache.delete(address);
      cache.set(address, { ...current, lastComplete });
      if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
      info('recap.done', { wallet: who, ms: now() - began, source: report.source, complete, tx: report.txCount, transfers: report.tokenTransfers, stage: job.latest?.stage, pages: job.latest?.pages });
      return report;
    }).catch(error => {
      const saved = cache.get(address);
      log(controller.signal.aborted && !late ? 'info' : 'warn', 'recap.failed', { wallet: who, ms: now() - began, late, aborted: controller.signal.aborted, fallback: Boolean(saved), error, stage: job.latest?.stage, pages: job.latest?.pages });
      if (!(late || error instanceof IndexUnavailableError && !controller.signal.aborted) || !saved || now() - saved.savedAt > maxCacheAge) throw error;
      const fallback = saved.lastComplete && now() - saved.lastComplete.savedAt <= maxCacheAge ? saved.lastComplete : saved;
      return { ...fallback.report, cachedAt: fallback.savedAt };
    }).finally(() => {
      if (running.get(address) === job) running.delete(address);
      const open = clients.get(client) - 1;
      if (open) clients.set(client, open); else clients.delete(client);
    });
    return job;
  }

  async function serveReport(req, res, address) {
    const saved = cache.get(address);
    // While others wait, a recap read a few minutes ago is served again.
    const fresh = saved && now() - saved.savedAt < (gate.busy ? 15 * minute : minute);
    const client = req.headers['cf-connecting-ip'] ?? ''; // Set by the Cloudflare tunnel, the only way in.
    if (!fresh && !running.has(address) && (gate.full || client && clients.get(client) >= maxPerClient)) {
      res.setHeader('retry-after', '10');
      sendJson(res, 429, { error: 'Busy. Please try again in a moment.' });
      warn('recap.busy', { wallet: walletTag(address), full: gate.full, waiting: gate.waiting });
      return;
    }
    const stream = (req.headers.accept || '').includes('application/x-ndjson');
    if (stream) {
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'x-accel-buffering': 'no' });
      res.flushHeaders();
    }
    const emit = event => {
      if (!res.destroyed) res.write(`${encode(event)}\n`);
    };
    if (fresh) {
      const report = await forClient(saved.report);
      if (stream) { emit({ type: 'report', report }); res.end(); }
      else sendJson(res, 200, report);
      return;
    }
    const job = running.get(address) || start(address, client);
    const onProgress = progress => { if (stream) emit({ type: 'progress', ...progress }); };
    job.listeners.add(onProgress);
    if (job.latest) onProgress(job.latest);
    const detach = () => {
      job.listeners.delete(onProgress);
      if (!job.listeners.size && running.get(address) === job) {
        running.delete(address);
        job.controller.abort();
      }
    };
    res.once('close', detach);
    // An empty line now and then keeps the connection open while someone waits in line.
    const beat = stream && setInterval(() => { if (!res.destroyed) res.write('\n'); }, 15_000);
    try {
      const report = await forClient(await job.promise);
      if (res.destroyed) return;
      if (stream) { emit({ type: 'report', report }); res.end(); }
      else sendJson(res, 200, report);
    } catch {
      if (res.destroyed) return;
      const error = 'Activity history is temporarily unavailable.';
      if (stream) { emit({ type: 'error', error }); res.end(); }
      else sendJson(res, 503, { error });
    } finally {
      clearInterval(beat);
      res.off('close', detach);
      detach();
    }
  }

  const canonical = origin ? new URL(origin) : null;
  // People who follow a broken link get a page, scripts and APIs keep their JSON.
  async function sendMissing(req, res, path, status = 404, message = 'Not found.') {
    if (req.method !== 'GET' || path.startsWith('/api/') || !/text\/html/.test(req.headers.accept ?? '')) { sendJson(res, status, { error: message }); return; }
    const body = await readFile(new URL('../404.html', import.meta.url)).catch(() => null);
    if (!body) { sendJson(res, status, { error: message }); return; }
    res.writeHead(404, { 'content-type': 'text/html; charset=utf-8', 'content-length': body.byteLength });
    res.end(body);
  }

  // Every API call, every failure and every missing page leaves a line. Pictures, scripts and styles only when they fail.
  function trace(req, res, began) {
    res.once('close', () => {
      const path = (req.url ?? '').split('?')[0].replace(/^\/2026\//, '/'), status = res.statusCode, ms = Date.now() - began;
      if (path === '/api/log' && status < 400) return;
      // A missing NFT picture is the picture's host, not the site: gallery.failed says why.
      const api = path.startsWith('/api/'), picture = status === 404 && path.startsWith('/api/wrapped/2026/image/') && ms <= 8000;
      const level = status >= 500 ? 'error' : !picture && (status === 404 || status === 429 || (api && status >= 400) || ms > 8000) ? 'warn' : api ? 'info' : null;
      if (!level) return;
      log(level, 'http', { method: req.method, path: path.length > 160 ? path.slice(0, 160) : path, status, ms, aborted: !res.writableFinished, agent: api ? undefined : req.headers['user-agent']?.slice(0, 120), referer: status === 404 ? req.headers.referer : undefined });
    });
  }
  // The browsers' own account of a visit. Small, flat, and only from this site.
  const reporters = new Map(), budget = { day: '', bytes: 0 };
  async function receiveLog(req, res) {
    const key = req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? '', minute = Math.floor(Date.now() / 60_000), seen = reporters.get(key);
    const count = seen?.minute === minute ? seen.count + 1 : 1;
    reporters.set(key, { minute, count }); if (reporters.size > 5000) reporters.clear();
    if (req.method !== 'POST') { res.setHeader('allow', 'POST'); sendJson(res, 405, { error: 'POST required.' }); return; }
    if (req.headers['sec-fetch-site'] === 'cross-site') { sendJson(res, 403, { error: 'Same site only.' }); return; }
    if (count > 40) { if (count === 41) warn('client.flood', { minute }); sendJson(res, 429, { error: 'Too many reports.' }); return; }
    let length = 0; const parts = [];
    for await (const part of req) { length += part.length; if (length > 64_000) { sendJson(res, 413, { error: 'Too large.' }); return; } parts.push(part); }
    // A refused report says why, so a browser that sends something odd can be understood.
    const refuse = reason => { warn('client.refused', { reason, length, type: req.headers['content-type'], start: Buffer.concat(parts).subarray(0, 80).toString('utf8').replace(/[^\x20-\x7e]/g, '?') }); sendJson(res, 400, { error: reason }); };
    let body; try { body = JSON.parse(Buffer.concat(parts)); } catch { refuse('Invalid JSON.'); return; }
    const session = typeof body?.session === 'string' && /^[a-z0-9]{6,24}$/.test(body.session) ? body.session : null, events = Array.isArray(body?.events) ? body.events.slice(0, 60) : null;
    if (!session || !events) { refuse(session ? 'Invalid events.' : 'Invalid session.'); return; }
    // Visitors may write 24 MB a day at most, so the server's own lines always have room.
    const today = new Date(now()).toISOString().slice(0, 10); if (budget.day !== today) Object.assign(budget, { day: today, bytes: 0 });
    if (budget.bytes > 24e6) { if (!budget.full) { budget.full = true; warn('client.full', { bytes: budget.bytes }); } res.writeHead(204); res.end(); return; }
    budget.bytes += length; budget.full = false;
    for (const event of events) {
      if (!event || typeof event !== 'object' || Array.isArray(event) || typeof event.kind !== 'string' || !/^[a-z][a-z0-9.-]{0,40}$/.test(event.kind)) continue;
      const fields = Object.fromEntries(Object.entries(event).slice(0, 26).filter(([name, value]) => /^[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(name) && !['kind', 'level', 't'].includes(name) && ['string', 'number', 'boolean'].includes(typeof value)).map(([name, value]) => [name, typeof value === 'string' ? value.slice(0, name === 'stack' ? 1200 : 300) : value]));
      log(['debug', 'info', 'warn', 'error'].includes(event.level) ? event.level : 'info', `client.${event.kind}`, { session, ...fields });
    }
    res.writeHead(204); res.end();
  }

  return createServer(async (req, res) => {
    trace(req, res, Date.now());
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('cache-control', 'no-store');
    // No framing: the mint and share buttons cannot be overlaid by another site.
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    if (canonical?.protocol === 'https:') res.setHeader('strict-transport-security', 'max-age=31536000');
    let path = '/';
    try {
      const url = new URL(req.url, 'http://localhost');
      const insecure = canonical?.protocol === 'https:' && req.headers['x-forwarded-proto'] === 'http' && req.headers.host === canonical.host;
      if (insecure || canonical && req.headers.host === `www.${canonical.host}`) {
        res.writeHead(301, { location: `${canonical.origin}${url.pathname}${url.search}` }); res.end(); return;
      }
      if (url.pathname === '/2026') {
        res.writeHead(308, { location: `/2026/${url.search}` }); res.end(); return;
      }
      path = url.pathname.replace(/^\/2026\//, '/');
      // A shared recap is for the people who get its link, not for search results.
      if (/^\/(s|media|api|ipfs)\//.test(path)) res.setHeader('x-robots-tag', 'noindex');
      if (path.startsWith('/api/wrapped/2026/')) {
        if (req.method !== 'GET') { res.setHeader('allow', 'GET'); sendJson(res, 405, { error: 'GET required.' }); return; }
        const picture = /^\/api\/wrapped\/2026\/image\/([0-9a-f]{32})$/.exec(path)?.[1];
        if (picture) {
          const bytes = await gallery.get(picture);
          if (!bytes) { sendJson(res, 404, { error: 'Image unavailable.' }); return; }
          res.writeHead(200, { 'content-type': 'image/webp', 'content-length': bytes.byteLength, 'cache-control': 'private, max-age=86400' });
          res.end(bytes);
          return;
        }
        const trader = /^\/api\/wrapped\/2026\/nado\/(0x[0-9a-fA-F]{40})$/.exec(path)?.[1];
        if (trader) { const id = trader.toLowerCase(); const [trades, standing] = await Promise.all([nado(id), Promise.race([ranks(id), new Promise(resolve => setTimeout(resolve, 6000, null))]).catch(() => null)]); sendJson(res, 200, { nado: trades, ranks: standing }); return; }
        const address = path.slice('/api/wrapped/2026/'.length);
        if (!isAddress(address)) { sendJson(res, 400, { error: 'Invalid address.' }); return; }
        if (isSystemAddress(address)) { sendJson(res, 400, { error: 'This is an Ink system address, not a wallet.' }); return; }
        await serveReport(req, res, address.toLowerCase());
        return;
      }
      if (path === '/api/log') { await receiveLog(req, res); return; }
      if (path === '/api/health' && ['GET', 'HEAD'].includes(req.method)) {
        sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage.rss() / 1e6), recaps: { running: gate.active, waiting: gate.waiting, saved: cache.size }, servers: serverHealth() });
        return;
      }
      if (path === '/api/donations/proof' && ['GET', 'HEAD'].includes(req.method)) {
        // Read from Ink and Ethereum. A node that does not answer is reported as such, never as zeros.
        try { sendJson(res, 200, await donationProof.view()); } catch (error) { warn('donations.proof', { error }); sendJson(res, error.status ?? 503, { error: error.status ? error.message : 'The proof could not be read right now.' }); }
        return;
      }
      if (path === '/api/donations' || path === '/api/donations/remove') { await serveDonations(req, res, path); return; }
      if (path === '/api/donors' && ['GET', 'HEAD'].includes(req.method)) {
        try { sendJson(res, 200, await donors.view()); } catch (error) { warn('donors.board', { error }); sendJson(res, error.status ?? 503, { error: error.status ? error.message : 'The donor board could not be read right now.' }); }
        return;
      }
      // What a wallet gave through the mint, read from the chain: its recap says it fights childhood cancer.
      const donor = /^\/api\/donors\/(0x[0-9a-fA-F]{40})$/.exec(path);
      if (donor && ['GET', 'HEAD'].includes(req.method)) { res.setHeader('cache-control', 'no-store'); sendJson(res, 200, { given: await given(donor[1]) }); return; }
      // A donor leaves the board, or comes back, with a signature. The site's key can also take a name off.
      if (path === '/api/donors/visibility') { sendJson(res, 200, await donors.setVisibility(await readJson(req))); return; }
      if (path === '/api/donors/admin') { const input = await readJson(req); await donations.check(input.key); sendJson(res, 200, await donors.setByAdmin(input)); return; }
      if (await editions(req, res, path)) return;
      if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('allow', 'GET, HEAD'); sendJson(res, 405, { error: 'GET or HEAD required.' }); return; }
      if (path.startsWith('/ipfs/')) {
        const file = await readPinned(path.slice(6));
        if (!file) { sendJson(res, 404, { error: 'File unavailable.' }); return; }
        // The name is the fingerprint of the file, so it never changes. Any wallet or explorer may show it.
        res.writeHead(200, { 'content-type': file.type, 'content-length': file.bytes.byteLength, 'cache-control': 'public, max-age=31536000, immutable', 'access-control-allow-origin': '*' });
        res.end(req.method === 'HEAD' ? undefined : file.bytes); return;
      }
      if (Object.hasOwn(pages, path)) { await sendPage(req, res, path); return; }
      if (canonical && path === '/robots.txt') { sendAsset(req, res, 'text/plain; charset=utf-8', Buffer.from(`User-agent: *\nAllow: /\n\nSitemap: ${canonical.origin}/sitemap.xml\n`)); return; }
      if (canonical && path === '/sitemap.xml') { sendAsset(req, res, 'text/xml; charset=utf-8', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/donations'].map(page => `<url><loc>${canonical.origin}${page}</loc></url>`).join('')}</urlset>\n`)); return; }
      const asset = publicFiles.get(path);
      if (!asset) { await sendMissing(req, res, path); return; }
      const file = new URL(`../${asset[0]}`, import.meta.url);
      if (asset[1] === 'audio/mpeg') { await sendAudio(req, res, file); return; }
      let body;
      try {
        body = await readFile(file);
      } catch (error) {
        if (error.code === 'ENOENT' && asset[0] === 'assets/fonts/Satoshi-Variable.woff2') {
          res.writeHead(307, { location: satoshiCdn });
          res.end();
          return;
        }
        throw error;
      }
      sendAsset(req, res, asset[1], body);
    } catch (error) {
      if (!(error instanceof EditionError) || error.status >= 500) log(error.status === 503 ? 'warn' : 'error', 'http.error', { method: req.method, path, error });
      if (!res.headersSent && error instanceof EditionError && error.status === 404) await sendMissing(req, res, path, 404, error.message);
      else if (!res.headersSent && error instanceof EditionError) sendJson(res, error.status, { error: error.message });
      else if (!res.headersSent) sendJson(res, 500, { error: 'Request could not be completed.' });
      else res.end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.WRAPPED_PORT || 4176);
  startLog({ dataDirectory: process.env.WRAPPED_DATA_DIR || dataDirectory });
  process.on('uncaughtException', failure => { logError('process.crash', { error: failure }); process.exit(1); });
  process.on('unhandledRejection', reason => { logError('process.rejection', { error: reason }); });
  process.on('SIGTERM', () => { info('server.stop', { uptime: Math.round(process.uptime()) }); process.exit(0); });
  const release = (() => { try { return new URL('.', import.meta.url).pathname.match(/releases\/([^/]+)/)?.[1] ?? 'local'; } catch { return 'local'; } })();
  info('server.start', { release, node: process.version, port, origin: process.env.WRAPPED_PUBLIC_ORIGIN, chainId: Number(process.env.WRAPPED_CHAIN_ID || 57073), contract: process.env.WRAPPED_MINT_CONTRACT || null, rpc: process.env.INK_RPC });
  createWrappedServer().listen(port, '127.0.0.1', () => {
    console.log(`Ink Wrapped 2026 · http://127.0.0.1:${port}/`);
  });
}
