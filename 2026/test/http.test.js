import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createWrappedServer } from '../server/http.mjs';
import { IndexUnavailableError } from '../server/index.mjs';

const address = `0x${'5'.repeat(40)}`;
const api = `/api/wrapped/2026/${address}`;
async function open(t, options) {
  const server = createWrappedServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('serves the UI under a prefix and only valid read operations reach the report', async t => {
  let calls = 0;
  const origin = await open(t, { readReport: async () => ({ gasWei: BigInt(++calls) }) });
  const page = await fetch(`${origin}/2026/?address=${address}&year=2026`);
  assert.match(await page.text(), /Ink Wrapped 2026/);
  assert.equal((await fetch(`${origin}/2026/server/http.mjs`)).status, 404);
  assert.equal((await fetch(`${origin}/api/wrapped/2026/invalid`)).status, 400);
  assert.equal((await fetch(`${origin}${api}`, { method: 'POST' })).status, 405);
  assert.equal(calls, 0);
  assert.deepEqual(await (await fetch(`${origin}/2026${api}`)).json(), { gasWei: '1' });
});

test('the original soundtrack supports playback and seeking under the season prefix', async t => {
  const url = `${await open(t)}/2026/assets/music.mp3`;
  const head = await fetch(url, { method: 'HEAD' });
  const size = Number(head.headers.get('content-length'));
  assert.ok(size > 1024);
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  for (const [range, start] of [['bytes=0-63', 0], ['bytes=-64', size - 64]]) {
    const part = await fetch(url, { headers: { range } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes ${start}-${start + 63}/${size}`);
    assert.equal((await part.arrayBuffer()).byteLength, 64);
  }
  const invalid = await fetch(url, { headers: { range: `bytes=${size}-` } });
  assert.equal(invalid.status, 416);
});

test('artwork, the renderer and the font load from each supported page location', async t => {
  const origin = await open(t);
  for (const prefix of ['', '/2026']) {
    for (const name of ['emblems/moon', 'emblems/chain-tile']) {
      const image = await fetch(`${origin}${prefix}/assets/${name}.webp`);
      assert.equal(image.headers.get('content-type'), 'image/webp');
      assert.equal(Buffer.from(await image.arrayBuffer()).toString('ascii', 8, 12), 'WEBP');
    }
    const module = await fetch(`${origin}${prefix}/assets/stage.js`);
    assert.equal(module.status, 200);
    assert.equal(module.headers.get('content-type'), 'text/javascript');
    const font = await fetch(`${origin}${prefix}/assets/fonts/Satoshi-Variable.woff2`, { redirect: 'manual' });
    if (font.status === 307) {
      assert.equal(new URL(font.headers.get('location')).hostname, 'cdn.fontshare.com');
    } else {
      assert.equal(font.status, 200);
      assert.equal(Buffer.from(await font.arrayBuffer()).toString('ascii', 0, 4), 'wOF2');
    }
  }
});

test('reports real progress, retains the original date on index failure and expires stale cache', async t => {
  let clock = Date.UTC(2026, 11, 6);
  let reads = 0;
  const origin = await open(t, { now: () => clock, readReport: async (_, { onProgress }) => {
    if (++reads !== 1) throw new IndexUnavailableError('index unavailable');
    onProgress({ stage: 'verify' });
    return { gasWei: 12n };
  } });
  const url = `${origin}${api}`;
  const streamed = await fetch(url, { headers: { accept: 'application/x-ndjson' } });
  const events = (await streamed.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events, [{ type: 'progress', stage: 'verify' }, { type: 'report', report: { gasWei: '12' } }]);
  assert.deepEqual(await (await fetch(url)).json(), { gasWei: '12' });
  assert.equal(reads, 1);
  const savedAt = clock;
  clock += 62_000;
  assert.deepEqual(await (await fetch(url)).json(), { gasWei: '12', cachedAt: savedAt });
  clock += 24 * 3_600_000;
  assert.equal((await fetch(url)).status, 503);
});

test('a later partial report preserves the last complete report for an outage', async t => {
  let clock = Date.UTC(2026, 11, 6);
  const savedAt = clock;
  const complete = { txCount: 93, txComplete: true, transfersComplete: true, feeComplete: true };
  const partial = { ...complete, txCount: 50, txComplete: false };
  const remaining = [complete, partial];
  const origin = await open(t, { now: () => clock, readReport: async () => {
    if (remaining.length) return remaining.shift();
    throw new IndexUnavailableError('index unavailable');
  } });
  const read = async () => (await fetch(origin + api)).json();
  assert.deepEqual(await read(), complete);
  clock += 62_000;
  assert.deepEqual(await read(), partial);
  clock += 62_000;
  assert.deepEqual(await read(), { ...complete, cachedAt: savedAt });
  clock = savedAt + 24 * 3_600_000 + 1;
  assert.deepEqual(await read(), { ...partial, cachedAt: savedAt + 62_000 });
});

test('two readers share a scan and the last disconnect cancels upstream work', async t => {
  let reads = 0;
  let cancelled;
  const abortSeen = new Promise(resolve => { cancelled = resolve; });
  const origin = await open(t, { readReport: async (_, { signal }) => {
    reads++;
    await new Promise((_, reject) => signal.addEventListener('abort', () => { cancelled(); reject(signal.reason); }, { once: true }));
  } });
  const first = new AbortController();
  const second = new AbortController();
  const headers = { accept: 'application/x-ndjson' };
  await fetch(`${origin}${api}`, { signal: first.signal, headers });
  await fetch(`${origin}${api}`, { signal: second.signal, headers });
  first.abort();
  second.abort();
  await abortSeen;
  assert.equal(reads, 1);
});

test('broken links get a page, www goes to the main domain and no site can frame the app', async t => {
  const origin = await open(t, { publicOrigin: 'https://ink-wrapped.com' });
  const { request } = await import('node:http');
  const get = (path, headers = {}) => new Promise((resolve, reject) => request(`${origin}${path}`, { headers }, res => { let body = ''; res.on('data', chunk => body += chunk).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); }).on('error', reject).end());
  const page = await get('/no-such-page', { accept: 'text/html' });
  assert.equal(page.status, 404);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.body, /This page doesn’t exist/);
  const share = await get(`/s/${'0'.repeat(64)}`, { accept: 'text/html' });
  assert.equal(share.status, 404);
  assert.match(share.body, /This page doesn’t exist/);
  assert.match((await get('/no-such-page')).headers['content-type'], /json/);
  assert.match((await get('/api/nothing', { accept: 'text/html' })).headers['content-type'], /json/);
  const www = await get('/2026/donations?x=1', { host: 'www.ink-wrapped.com' });
  assert.equal(www.status, 301);
  assert.equal(www.headers.location, 'https://ink-wrapped.com/2026/donations?x=1');
  const plain = await get('/donations?x=1', { host: 'ink-wrapped.com', 'x-forwarded-proto': 'http' });
  assert.deepEqual([plain.status, plain.headers.location], [301, 'https://ink-wrapped.com/donations?x=1']);
  // One address per page for search engines, whichever way it is reached.
  for (const [path, url] of [['/', 'https://ink-wrapped.com/'], ['/2026/', 'https://ink-wrapped.com/'], ['/donations', 'https://ink-wrapped.com/donations'], ['/2026/donations', 'https://ink-wrapped.com/donations']]) {
    const page = await get(path, { host: 'ink-wrapped.com', 'x-forwarded-proto': 'https' });
    assert.equal(page.status, 200);
    assert.equal(page.headers['x-robots-tag'], undefined);
    assert.equal(/<link rel="canonical" href="([^"]+)">/.exec(page.body)[1], url);
    assert.equal(/<meta property="og:url" content="([^"]+)">/.exec(page.body)[1], url);
  }
  assert.equal(JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec((await get('/')).body)[1]).url, 'https://ink-wrapped.com/');
  assert.match((await get('/robots.txt')).body, /^Sitemap: https:\/\/ink-wrapped\.com\/sitemap\.xml$/m);
  assert.deepEqual([...(await get('/sitemap.xml')).body.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]), ['https://ink-wrapped.com/', 'https://ink-wrapped.com/donations']);
  for (const path of [`/s/${'0'.repeat(64)}`, '/api/health']) assert.equal((await get(path)).headers['x-robots-tag'], 'noindex');
  const icon = await get('/favicon.ico');
  assert.deepEqual([icon.status, icon.headers['content-type'], icon.headers['cache-control']], [200, 'image/png', 'public, max-age=86400']);
  const home = await get('/');
  assert.equal(home.headers['x-frame-options'], 'DENY');
  assert.equal(home.headers['content-security-policy'], "frame-ancestors 'none'");
  assert.match(home.headers['strict-transport-security'], /max-age=31536000/);
});

test('the live donation proof is served as read, and a silent node is an error, never zeros', async t => {
  const { createDonationProof } = await import('../server/donation-proof.mjs');
  const offline = async () => { throw new Error('offline'); };
  const closed = await createDonationProof({ contract: '', fetcher: offline }).view();
  assert.deepEqual([closed.live, closed.address.value, closed.address.page.matches, closed.address.ens.matches], [false, '0x92EE2370b56DC32794A6CD72585dC01d4288D314', null, null]);
  const down = createDonationProof({ contract: `0x${'7'.repeat(40)}`, inkRpc: 'http://127.0.0.1:9', fetcher: offline });
  await assert.rejects(down.view(), error => error.status === 503 && /Ink node did not answer/.test(error.message));
  let reading = { live: true, totals: { deliveredWei: '1' } };
  const origin = await open(t, { donationProof: { view: async () => { if (reading instanceof Error) throw reading; return reading; } } });
  assert.deepEqual(await (await fetch(`${origin}/2026/api/donations/proof`)).json(), reading);
  reading = Object.assign(new Error('The Ethereum node did not answer.'), { status: 503 });
  const failed = await fetch(`${origin}/api/donations/proof`);
  assert.deepEqual([failed.status, await failed.json()], [503, { error: 'The Ethereum node did not answer.' }]);
  assert.equal((await fetch(`${origin}/api/donations/proof`, { method: 'POST' })).status, 405);
});

test('the donations page shows the real code and the same address as the contract, the charity list and the configuration', async t => {
  const { readFile } = await import('node:fs/promises'), { DONATION } = await import('../contracts/donation-config.mjs'), { SEASON_CHARITY } = await import('../src/charities.js');
  const origin = await open(t), page = await (await fetch(`${origin}/2026/donations`)).text();
  const plain = text => text.replace(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').split('\n').map(line => line.trim()).filter(Boolean);
  const excerpts = [...page.matchAll(/<pre data-source="(\w+\.sol)"><code>([\s\S]*?)<\/code><\/pre>/g)];
  assert.ok(excerpts.length >= 5);
  for (const [, file, code] of excerpts) {
    const source = await readFile(new URL(`../contracts/${file}`, import.meta.url), 'utf8'), lines = source.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
    // "…" marks skipped lines; everything between two of them is one unbroken piece of the contract.
    for (const piece of plain(code).join('\n').split('\n…\n')) assert.ok(lines.includes(piece), `${file} holds: ${piece}`);
    const served = await fetch(`${origin}/2026/contracts/${file}`);
    assert.equal(served.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(await served.text(), source);
  }
  const bridge = await readFile(new URL('../contracts/InkDonationBridge.sol', import.meta.url), 'utf8');
  assert.deepEqual([...new Set(page.match(/0x[\da-fA-F]{40}/g))].filter(address => address !== '0x8eA015d2EFe5E7DaFac06d34d1F582cDbED9060A'), [DONATION.address]);
  assert.ok(bridge.includes(`address public constant ST_JUDE = ${DONATION.address};`));
  assert.equal(SEASON_CHARITY.name, DONATION.charity);
  for (const href of [DONATION.page, DONATION.archive]) assert.ok(page.includes(href));
  assert.equal((await fetch(`${origin}/2026/contracts/deploy.mjs`)).status, 404);
});

test('every module the pages import is served, so no page breaks on a missing file', async t => {
  const { readFile } = await import('node:fs/promises');
  const origin = await open(t), seen = new Set(), queue = ['src/app.js', 'src/donations.js'];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    // A few modules are shared with the other site and mapped by the server: those are only fetched.
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8').catch(() => '');
    for (const [, path] of source.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+\.js)'/g)) queue.push(new URL(path, `file:///${file}`).pathname.slice(1));
  }
  assert.ok(seen.has('src/log.js') && seen.has('src/celebrate.js'), [...seen].join(' '));
  for (const file of seen) {
    const response = await fetch(`${origin}/2026/${file}`);
    assert.equal(response.status, 200, file);
    assert.match(response.headers.get('content-type'), /javascript/, file);
  }
});
