import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWrappedServer } from '../server/http.mjs';
import { createDonations, readPostHtml, readPostUrl } from '../server/donations.mjs';
import { createSnapshotStore } from '../server/snapshots.mjs';
import { readReport } from '../src/api.js';
import { cardSvg } from '../src/card.js';
import { getMemories } from '../src/memories.js';
import { demoNado } from '../src/nado.js';
import { causeLine, postFor, postLines, postSpecs, xLength } from '../src/post.js';
import { SITE_URL, inWalletApp, shareTargets, withSite } from '../src/share.js';
import { readRanks } from '../src/nado.js';
import { createRanks, topShare } from '../server/ranks.mjs';
import { demoReport } from '../src/season.js';
import { readTydro } from '../src/tydro.js';

const address = `0x${'ab12'.repeat(10)}`;
const report = { ...demoReport(), address, demo: false, source: 'mixed', asOfBlock: 34567890, gallery: [{ image: 'https://nft.example/1.png', id: 'a'.repeat(32), name: 'Rare' }],
  topContracts: null, apps: [{ address: `0x${'c'.repeat(40)}`, name: null, count: 9 }, { address: `0x${'d'.repeat(40)}`, name: 'Velodrome', count: 5 }] };
const send = body => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
async function folder(t) { const path = await mkdtemp(join(tmpdir(), 'wrapped-sharing-')); t.after(() => rm(path, { recursive: true, force: true })); return path; }
async function open(t, options) {
  const server = createWrappedServer(options); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('a private link never carries the wallet, on disk or on the wire', async t => {
  const directory = await folder(t), store = createSnapshotStore(directory), base = await open(t, { store, nado: async () => demoNado(), donations: createDonations({ directory }) });
  const ticket = await store.ticket(report);
  for (const momentId of ['persona', 'nado', 'tydro']) {
    const reply = await fetch(`${base}/api/collectibles/snapshots`, send({ ticket, momentId, hidden: true })), { id } = await reply.json();
    assert.equal(reply.status, 200);
    const stored = await readFile(join(directory, 'snapshots', id.slice(0, 2), `${id}.json`), 'utf8');
    const open = await (await fetch(`${base}/api/collectibles/${id}`)).text(), status = await (await fetch(`${base}/api/collectibles/${id}/status`)).json(), page = await (await fetch(`${base}/s/${id}`)).text();
    for (const text of [stored, open, page]) assert.ok(!text.toLowerCase().includes(address.slice(2)) && !text.includes('nft.example') && !text.includes('c'.repeat(40)));
    assert.equal(status.token, null);
    const value = JSON.parse(open);
    assert.equal(value.salt, undefined); assert.equal(value.report.hidden, true);
    // The story still opens from what is left.
    assert.equal(readReport(value.report, value.report.address).txCount, report.txCount);
    assert.equal((await fetch(`${base}/media/2026/${id}/landscape.png`)).status, 200);
    assert.equal((await fetch(`${base}/api/collectibles/${id}/prepare`, send({ address, amountWei: '1000000000000000' }))).status, 409);
  }
  const [a, b] = await Promise.all([store.save(ticket, 'persona', { hidden: true }), store.save(ticket, 'persona', { hidden: true })]);
  assert.notEqual(a.id, b.id, 'A private id cannot be rebuilt from public data.');
  const stranger = await store.save(await store.ticket({ ...report, address: `0x${'9'.repeat(40)}` }), 'persona');
  await assert.rejects(store.save(ticket, 'persona', { hidden: true, parent: stranger.id }));
});

test('a hidden card has no address in any format, and partner cards wear their own brand', () => {
  const moments = getMemories(report, { nado: demoNado() });
  for (const format of ['portrait', 'square', 'landscape']) for (const moment of moments) {
    assert.ok(cardSvg(report, format, { moment }).includes('0xab12'));
    assert.ok(!cardSvg(report, format, { moment, hidden: true }).includes('0xab12'));
  }
  assert.match(cardSvg(report, 'square', { moment: moments.find(m => m.id === 'nado') }), /fill="#ededed".*Inter/s);
  assert.match(cardSvg(report, 'square', { moment: moments.find(m => m.id === 'tydro') }), /fill="#2b2f27".*Newsreader/s);
  assert.equal(getMemories(report).some(m => m.id === 'nado'), false);
});

test('posts fit on X with their link and never mention the address', () => {
  const nado = demoNado(), tydro = readTydro(report.tydro);
  for (const moment of getMemories(report, { nado })) for (const line of postLines(report, moment, { nado, tydro })) assert.ok(line.length <= 200 && !/0x[0-9a-f]{4}/i.test(line) && !line.includes('undefined'), line);
  assert.match(postLines(report, { id: 'nado' }, { nado, tydro })[0], /Nado/);
  assert.equal(postLines({ ...report, txCount: 0, streak: 0, actions: [], tydro: null }, { id: 'persona', title: 'x' }).length, 1);
  // X counts a link as 23 and an emoji as 2: every post, link line included, stays under 240.
  assert.equal(xLength('🎗️ Hi https://ink-wrapped.com/s/very-long-address'), 2 + 4 + 23);
  for (const minted of [true, false]) for (const moment of getMemories(report, { nado })) for (const line of postLines(report, moment, { nado, tydro, ranks: { nado: 0.5, tydro: 2 } })) {
    const post = withSite(postFor(report, line, { cause: causeLine({ minted, open: true }), nado, tydro, ranks: { nado: 0.5, tydro: 2 } }));
    assert.ok(xLength(post) <= 240, post); assert.match(post, /🎗️ .*childhood cancer/); assert.match(post, /\n\nGet yours 👉 https:\/\/ink-wrapped\.com\/$/);
  }
  assert.match(postLines(report, { id: 'nado' }, { nado, tydro, ranks: { nado: 0.5 } })[0], /^Top 0\.5% of Nado points/);
  assert.match(postLines(report, { id: 'tydro' }, { nado, tydro, ranks: { tydro: 2 } })[0], /^Top 2% of Tydro points/);
  const specs = postSpecs(report);
  assert.ok(specs && specs.includes('@inkonchain') && specs.includes('txs') && !/0x[0-9a-f]{4}/i.test(specs), specs);
  // The post opens on what the person can be proud of, one line each with an emoji: ranks, then figures that only go up.
  assert.match(specs, /^🏆 Top \d+(\.\d+)?% on @inkonchain in 2026\n\n📊 The Trader\n⚡ \d+ txs · \d+ active days\n🔥 \d+-day streak$/);
  const proud = postSpecs(report, { nado, tydro, ranks: { nado: 0.5, tydro: 40 } });
  assert.match(proud, /^🏆 Top \d+(\.\d+)?% on @inkonchain in 2026\n📈 Top 0\.5% on Nado\n\n📊 The Trader\n/); assert.doesNotMatch(proud, /Top 40%/);
  assert.match(proud, /💰 \$[\d.]+K traded on Nado/); assert.equal(postSpecs(report, { ranks: { nado: null } }), specs);
  assert.match(postSpecs({ ...report, txCount: 6, activeDays: 4, streak: 1, actions: [] }), /^.*\n\n💧 The First Drop\n⚡ 6 txs · 4 active days$/);
  // Too long: the card line goes, then the streak, the money and the Nado and Tydro ranks. The cause stays.
  const cause = causeLine({ open: true });
  assert.equal(cause, '🎗️ 100% of mints go to St. Jude to fight childhood cancer'); assert.equal(causeLine({ minted: true }), '🎗️ I donated to fight childhood cancer with St. Jude'); assert.equal(causeLine(), '');
  assert.equal(postFor(report, 'Hello.', { cause }), `${specs}\n\nHello.\n\n${cause}`);
  assert.equal(postFor(report, 'x'.repeat(400), { cause }), `${specs}\n\n${cause}`);
  assert.equal(postFor(report, 'x'.repeat(400), { cause, limit: 150 }), `${postSpecs(report, {}, 1)}\n\n${cause}`);
  assert.equal(postFor(report, 'x'.repeat(400), { cause, limit: 1 }), `${postSpecs(report, {}, 3)}\n\n${cause}`);
  assert.equal(postFor({ ...report, txComplete: false }, 'Hello.', { cause }), `Hello.\n\n${cause}`);
  assert.equal(postFor({ ...report, txComplete: false }, 'Hello.'), 'Hello.');
});

test('every post leads to the site, and wallet browsers get the apps', () => {
  const text = '🏆 Top 3% on @inkonchain in 2026\n\nThat’s my 2026. What’s yours? #1 & more';
  const targets = shareTargets(text);
  assert.equal(SITE_URL, 'https://ink-wrapped.com/');
  assert.equal(withSite(text), `${text}\n\nGet yours 👉 https://ink-wrapped.com/`);
  assert.equal(withSite(text, 'https://a.example/', 'See the proof 👉'), `${text}\n\nSee the proof 👉 https://a.example/`);
  // X: the link is the last line of the text, after the call, on the web page and in the app alike.
  const web = new URL(targets.x.web);
  assert.equal(web.host, 'x.com'); assert.equal(web.searchParams.get('text'), withSite(text)); assert.equal(web.searchParams.get('url'), null);
  assert.ok(targets.x.app.startsWith('twitter://post?message='));
  assert.equal(decodeURIComponent(targets.x.app.slice('twitter://post?message='.length)), withSite(text));
  for (const [name, link] of [['telegram web', targets.telegram.web], ['telegram app', targets.telegram.app], ['farcaster', targets.farcaster.web]]) {
    const parsed = new URL(link);
    assert.equal(parsed.searchParams.get('text'), text, name);
    assert.equal(parsed.searchParams.get('url') ?? parsed.searchParams.get('embeds[]'), SITE_URL, name);
  }
  assert.ok(targets.telegram.web.startsWith('https://t.me/share/url?') && targets.telegram.app.startsWith('tg://msg_url?'));
  assert.ok(targets.farcaster.web.startsWith('https://farcaster.xyz/~/compose?') && !targets.farcaster.app);
  // Wallet apps: a phone with an injected wallet, or a wallet's own user agent. Desktop extensions keep the web pages.
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  assert.equal(inWalletApp({ agent: iphone, coarse: true, ethereum: {} }), true);
  assert.equal(inWalletApp({ agent: `${iphone} MetaMaskMobile`, coarse: true }), true);
  assert.equal(inWalletApp({ agent: 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 Rabby/0.3', coarse: true }), true);
  assert.equal(inWalletApp({ agent: `${iphone} Safari/604.1`, coarse: true }), false);
  assert.equal(inWalletApp({ agent: 'Mozilla/5.0 (Macintosh) MetaMaskMobile', coarse: false, ethereum: {} }), false);
});

test('donation posts are read as plain data', () => {
  assert.deepEqual(readPostUrl('https://twitter.com/Coinpetency/status/123?s=46'), { handle: 'Coinpetency', id: '123' });
  for (const bad of ['https://x.com.evil.example/a/status/1', 'javascript:alert(1)', 'https://x.com/a', '']) assert.equal(readPostUrl(bad), null);
  const html = '<blockquote><p lang="en">Sent 0.05 ETH &amp; done.<br>Proof <a href="https://t.co/AbC">https://t.co/AbC</a> <a href="https://x.com/hashtag/Ink">#Ink</a><img src=x onerror=alert(1)> <a href="javascript:alert(1)">x</a> <a href="https://t.co/pic">pic.twitter.com/zz</a></p></blockquote>';
  assert.deepEqual(readPostHtml(html).filter(part => part.text.trim()), [{ text: 'Sent 0.05 ETH & done.\nProof ' }, { text: 'link', href: 'https://t.co/AbC' }, { text: '#Ink' }, { text: 'x' }]);
});

test('only the owner adds posts, and only from their own account', async t => {
  const directory = await folder(t); let author = 'Coinpetency', calls = 0;
  const fetcher = async url => { calls++; assert.ok(url.startsWith('https://publish.x.com/oembed?')); return Response.json({ author_name: 'Coinpetency', author_url: `https://x.com/${author}`, html: '<p>Sent.</p>' }); };
  const donations = createDonations({ directory, handle: 'Coinpetency', fetcher }), key = await donations.key(), base = await open(t, { store: createSnapshotStore(directory), donations, publicOrigin: 'https://wrapped.example' });
  const add = body => fetch(`${base}/api/donations`, send(body)), url = id => `https://x.com/coinpetency/status/${id}`;
  assert.deepEqual(await (await fetch(`${base}/api/donations`)).json(), { handle: 'Coinpetency', posts: [] });
  assert.equal((await add({ key: 'nope', url: url('1998330000000000000') })).status, 403);
  assert.equal((await add({ key, url: 'https://x.com/someone/status/1998330000000000000' })).status, 400);
  assert.equal(calls, 0);
  author = 'someone';
  assert.equal((await add({ key, url: url('1998330000000000000') })).status, 400);
  author = 'Coinpetency';
  await Promise.all([add({ key, url: url('1998330000000000000'), amount: '120.50', charity: '1' }), add({ key, url: url('1998340000000000000') })]);
  await add({ key, url: url('1998340000000000000') });
  let { posts } = await (await fetch(`${base}/api/donations`)).json();
  assert.deepEqual(posts.map(post => [post.id, post.amount, post.charity]), [['1998340000000000000', null, null], ['1998330000000000000', 120.5, 1]]);
  assert.equal((await add({ key, url: url('1998330000000000000'), amount: 'lots' })).status, 400);
  posts = (await (await fetch(`${base}/api/donations/remove`, send({ key, id: '1998340000000000000' }))).json()).posts;
  assert.equal(posts.length, 1);
  const page = await (await fetch(`${base}/2026/donations`)).text();
  assert.match(page, /twitter:card" content="summary_large_image"/); assert.match(page, /https:\/\/wrapped\.example\/2026\/assets\/og-donations\.png\?v=6/);
  assert.match(await (await fetch(`${base}/2026/`)).text(), /https:\/\/wrapped\.example\/2026\/assets\/og\.png/);
});

test('standings get finer near the top and are read as plain data', async () => {
  assert.equal(topShare(1, 11423), 0.01); assert.equal(topShare(3, 11423), 0.05); assert.equal(topShare(100, 11423), 1);
  assert.equal(topShare(9000, 11423), null); assert.equal(topShare(0, 10), null); assert.equal(topShare(1, 2), 50);
  assert.deepEqual(readRanks({ nado: { top: 0.1, rank: 4 }, tydro: { top: 3.3 } }), { nado: 0.1, tydro: null });
  for (const bad of [null, {}, { nado: { top: '1' } }, { tydro: { top: -1 } }]) assert.equal(readRanks(bad), null);
  const calls = [];
  const reply = body => ({ ok: true, json: async () => body });
  const fetcher = async url => {
    calls.push(String(url));
    assert.ok(!/nado\.xyz/.test(String(url)), 'Nado itself is never asked: Nabot shares its allowance');
    if (String(url).includes('cohort-map')) return reply({ rows: Array.from({ length: 1000 }, (_, i) => ({ walletAddress: i === 2 ? '0xAaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' : `0x${String(i).padStart(40, '0')}`, points: 5000 - i })) });
    if (String(url).endsWith('/count')) return reply({ count: 4 });
    return reply(String(url).includes('page=0') ? [['0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '9'], ['0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '5'], ['0xcccccccccccccccccccccccccccccccccccccccc', '5'], ['0xdddddddddddddddddddddddddddddddddddddddd', '1']].map(([recipient, amount]) => ({ recipient, amount })) : []);
  };
  const ranks = createRanks({ nadoExplorer: 'https://n.example', fetcher });
  const mine = await ranks('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  assert.deepEqual(mine.nado, { rank: 3, top: 0.5 });
  assert.equal(mine.tydro?.rank, 2);
  assert.deepEqual(await ranks('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'), { nado: null, tydro: null });
});
