import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appName, classify, plainText } from '../src/actions.js';
import { buildChapters, usd } from '../src/chapters.js';
import { personaOf, rankOf, RANK } from '../src/persona.js';
import { readReport } from '../src/api.js';
import { demoReport } from '../src/season.js';
import { demoNado, readNado } from '../src/nado.js';
import { RESERVES, demoTydro, readTydro } from '../src/tydro.js';
import { summarizeTydro } from '../server/tydro.mjs';
import { createNado, summarizeNado } from '../server/nado.mjs';
import { getDemoComparison } from '../src/memories.js';
import { postSpecs } from '../src/post.js';
import { makeIndex } from '../server/index.mjs';
import { createGallery, galleryImage, imageId, isAdvert, isPublicIp } from '../server/gallery.mjs';

const demo = demoReport();
const address = `0x${'a'.repeat(40)}`;

test('transactions are sorted by what they did', () => {
  for (const [input, expected] of [
    [{ method: 'approve', name: 'RelayApprovalProxyV3' }, 'approve'], [{ method: 'gm', name: 'DailyGM', isContract: true }, 'gm'],
    [{ method: 'transferAndMulticall', name: 'RelayApprovalProxyV3' }, 'bridge'], [{ method: 'swapExactETHForTokens', isContract: true }, 'swap'],
    [{ method: 'mintPublic', name: 'SeaDrop' }, 'mint'], [{ method: 'supply', isContract: true }, 'earn'], [{ method: null }, 'send'],
    [{ method: 'anything', created: true }, 'deploy'], [{ method: '0xc8173c44', isContract: true }, 'other'],
  ]) assert.equal(classify(input), expected, JSON.stringify(input));
  assert.equal(appName(address, 'TransparentUpgradeableProxy', [{ name: 'GameHub' }]), 'GameHub');
  assert.equal(appName(address, 'TransparentUpgradeableProxy'), null);
  assert.equal(plainText('<b>x\u202e</b>'), 'bx/b');
});

test('the demo totals agree with each other', () => {
  assert.equal(demo.actions.reduce((sum, row) => sum + row.count, 0), demo.txCount);
  assert.equal(demo.txCount, demo.daily.reduce((a, b) => a + b, 0));
});

test('chapters follow the data and never print a missing value', () => {
  const tiles = [{ src: '/a.webp' }, { src: '/b.webp' }];
  const full = buildChapters(demo, { comparison: getDemoComparison(demo), gallery: tiles, nado: demoNado() });
  assert.deepEqual(full.map(item => item.id), ['opening', 'marbles', 'city', 'day', 'chain', 'clock', 'mix', 'vinyl', 'passport', 'coins', 'nado', 'book', 'tydro', 'tide', 'gallery', 'receipt', 'race', 'podium', 'summit', 'persona', 'mint', 'share']);
  const received = { ...demo, txCount: 0, activeDays: 0, contracts: 0, streak: 0, peakDay: null, opening: null, apps: [], actions: [], gasWei: 0n, feeUsd: 0, tydro: null };
  assert.deepEqual(buildChapters(received, { gallery: tiles }).map(item => item.id), ['opening', 'coins', 'gallery', 'persona', 'mint', 'share']);
  const sparse = { ...demo, hours: null, daily: null, peakDay: null, topAssets: null, apps: undefined, actions: undefined, feeUsd: null, txComplete: false, streakStart: null, opening: null, gallery: undefined };
  for (const item of [...full, ...buildChapters(sparse)]) assert.doesNotMatch(item.front, /undefined|NaN|Invalid Date|null/, item.id);
  assert.ok(!buildChapters({ ...demo, txComplete: false }).some(item => item.id === 'passport'), 'A partial history has no first visits');
  const hostile = buildChapters({ ...demo, apps: [{ address, name: '<img src=x>', count: 9 }], stamps: Array(3).fill({ name: '<img src=x>', first: demo.start }) });
  assert.doesNotMatch(hostile.map(item => item.front).join(''), /<img src=x>/);
});

test('a wallet that minted says it fights childhood cancer from the first chapter, and the mint chapter thanks it', () => {
  const chapter = (list, id) => list.find(item => item.id === id).front;
  const before = buildChapters(demo, { mintOpen: true });
  assert.doesNotMatch(chapter(before, 'opening'), /Fights childhood cancer/); assert.match(chapter(before, 'mint'), /This holiday season/);
  const after = buildChapters(demo, { mintOpen: true, given: { totalWei: '3000000000000000', nfts: 3 } });
  assert.match(chapter(after, 'opening'), /class="chip given".*Fights childhood cancer/);
  assert.match(chapter(after, 'mint'), /Thank you/); assert.match(chapter(after, 'mint'), /You gave 0\.003 ETH to St\. Jude to fight childhood cancer\./);
  assert.doesNotMatch(chapter(buildChapters(demo, { given: { totalWei: 'lots', nfts: 3 } }), 'opening'), /Fights childhood cancer/);
});

test('rank and type come from the season', () => {
  assert.equal(rankOf({ txComplete: true, txCount: 1e9 }), RANK.steps[0][0]);
  assert.equal(rankOf({ txComplete: true, txCount: 1 }), null);
  assert.equal(rankOf({ txComplete: false, txCount: 500 }), null);
  for (const [i, step] of RANK.steps.entries()) if (i) assert.ok(step[0] > RANK.steps[i - 1][0] && step[1] < RANK.steps[i - 1][1]);
  assert.equal(personaOf({ txCount: 0 }).id, 'magnet');
  assert.equal(personaOf({ txCount: 4 }).id, 'drop');
  assert.equal(personaOf({ txCount: 100, streak: 60, actions: [] }).id, 'chain');
  assert.equal(personaOf({ txCount: 100, streak: 2, actions: [{ key: 'deploy', count: 9 }, { key: 'swap', count: 20 }] }).id, 'builder');
  assert.deepEqual([usd(0), usd(.004), usd(.02), usd(5.6)], ['$0', 'under 1¢', '2¢', '$5.60']);
});

test('a wallet too busy to read in full keeps exact counts, an honest sample and its rank', () => {
  const wire = { ...demo, address, demo: false, source: 'index', asOfBlock: 1, gasWei: String(demo.gasWei) };
  const hours = demo.hours.map(n => Math.floor(n / 2)), actions = demo.actions.map(row => ({ ...row, count: Math.ceil(row.count / 2) }));
  const busy = readReport({ ...wire, txComplete: false, feeComplete: false, txExact: true, txSeen: actions.reduce((a, row) => a + row.count, 0), actions, hours }, address);
  assert.deepEqual(busy.actions, actions);
  assert.equal(rankOf(busy), rankOf({ ...demo, txComplete: true }));
  assert.match(postSpecs(busy), /Transactions/);
  const chapters = buildChapters(busy);
  const ids = chapters.map(item => item.id);
  for (const id of ['city', 'day', 'chain', 'clock', 'mix', 'vinyl']) assert.ok(ids.includes(id), id);
  const text = id => chapters.find(item => item.id === id).front;
  assert.match(text('mix'), /latest/);
  assert.doesNotMatch(text('marbles') + text('city') + text('chain'), /at least/);
  assert.match(text('vinyl'), /In your latest/);
  assert.match(text('receipt'), /Itemised/);
  assert.throws(() => readReport({ ...wire, hours: demo.hours.map(n => n + 1) }, address), /Invalid recap/);
  assert.throws(() => readReport({ ...wire, txComplete: false, txSeen: demo.txCount + 1 }, address), /Invalid recap/);

  // Without an exact count, the calendar chapters would describe only the latest transactions.
  const sampled = buildChapters({ ...busy, txExact: false });
  const kept = sampled.map(item => item.id);
  for (const id of ['city', 'day']) assert.ok(!kept.includes(id), id);
  assert.doesNotMatch(sampled[0].front, /It started/);
  assert.equal(rankOf({ ...busy, txExact: false }), null);
  assert.equal(postSpecs({ ...busy, txExact: false }), null);
});

test('malformed story facts are dropped without losing the recap', () => {
  const wire = { ...demo, address, demo: false, source: 'index', asOfBlock: 1, gasWei: String(demo.gasWei) };
  const read = readReport({ ...wire, actions: [{ key: 'swap', count: 3 }], apps: [{ address: 'bad', count: 2 }], gallery: [{ image: 'http://x/y.png' }], feeUsd: 'free', opening: 4 }, address);
  assert.deepEqual([read.actions, read.apps, read.gallery, read.feeUsd, read.opening], [[], [], [], null, null]);
});

test('the image proxy only reads known public HTTPS images', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '100.116.105.71', '169.254.169.254', '192.168.1.4', '172.20.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '2002:7f00:1::', 'x']) assert.equal(isPublicIp(ip), false, ip);
  assert.ok(isPublicIp('1.1.1.1') && isPublicIp('2606:4700::1111'));
  for (const url of ['http://a.com/x.png', 'https://127.0.0.1/x.png', 'https://[::1]/x.png', 'https://a.com:8545/x.png', 'https://u:p@a.com/x.png', 'data:image/png;base64,AA', `https://a.com/${'x'.repeat(500)}`, 'https://a.com/x.mp4', null]) assert.equal(galleryImage({ image_url: url }), null);
  assert.equal(galleryImage({ image_url: 'ipfs://Qm1/2.png' }), 'https://ipfs.io/ipfs/Qm1/2.png');
  assert.deepEqual(['Nado INK Miner', 'Guardians of Aethel: Light of Polaris', 'DinoX', 'Claim at ink-drop.xyz', '$500 voucher', 'I’m saving up to buy a house. Would you support me?'].map(isAdvert), [false, false, false, true, true, true]);
  const asked = [];
  const gallery = createGallery({ read: async source => { asked.push(source); return Buffer.from('x'); } });
  const known = 'https://a.com/x.png';
  assert.equal(await gallery.get(imageId(known)), null);
  gallery.remember({ gallery: [{ image: known }, { image: 'https://127.0.0.1/admin' }] });
  assert.ok(await gallery.get(imageId(known)));
  assert.equal(await gallery.get(imageId('https://127.0.0.1/admin')), null);
  assert.deepEqual(asked, [known]);
});

test('a rate-limited index call resumes when the window reopens', async () => {
  let calls = 0;
  const block = { height: 9, hash: `0x${'1'.repeat(64)}`, timestamp: '2026-01-02T00:00:00Z' };
  const index = makeIndex('https://index.test', async () => ++calls === 1
    ? new Response('{}', { status: 429, headers: { 'retry-after': '0' } }) : Response.json({ items: [block] }), new AbortController().signal);
  assert.equal((await index.head()).number, 9);
  assert.equal(calls, 2);
});

test('Nado totals keep the season and refuse estimated days', async () => {
  const point = (day, volumeUsd, fills) => ({ day, volumeUsd, fills });
  const reply = { dataSource: 'daily', points: [point('2025-12-31', 900, 9), point('2026-01-01', 10, 1), point('2026-03-02', 30, 2), point('2026-03-03', 0, 0)] };
  const found = summarizeNado(reply, Date.UTC(2026, 11, 8));
  assert.deepEqual([found.volume, found.fills, found.days, found.best.volume, found.weeks[0]], [40, 3, 2, 30, 10]);
  assert.deepEqual(readNado(JSON.parse(JSON.stringify(found))), found);
  assert.equal(summarizeNado({ ...reply, dataSource: 'period_fallback' }), null);
  assert.equal(summarizeNado({ ...reply, points: reply.points.slice(2) }, Date.UTC(2027, 1, 1)), null, 'A window that lost January is incomplete');
  let calls = 0;
  const nado = createNado({ fetcher: async () => ++calls === 1 ? new Response('{}', { status: 500 }) : Response.json(reply) });
  assert.equal(await nado(address), null);
  assert.equal((await nado(address)).fills, 3);
  await nado(address); assert.equal(calls, 2);
});

test('Tydro totals come from receipts, without counting interest as a deposit', async () => {
  const [asset, , , receipt, loan] = RESERVES.find(row => row[1] === 'USDC'), zero = `0x${'0'.repeat(40)}`, day = 86_400_000, start = Date.UTC(2026, 0, 1);
  const row = (transaction, at, token, from, to, dollars) => ({ transaction, timestamp: start + at * day + 5, token, from, to, value: String(Math.round(dollars * 1e6)) });
  const rows = [row('a', 10, receipt, zero, address, 100), row('a', 10, asset, address, receipt, 100),
    row('b', 40, receipt, zero, address, 52), row('b', 40, asset, address, receipt, 50),
    row('c', 50, loan, zero, address, 30), row('c', 50, asset, receipt, address, 30),
    row('d', 60, receipt, address, zero, 99), row('d', 60, asset, receipt, address, 100)];
  const hex = n => `0x${Math.round(n).toString(16).padStart(64, '0')}`;
  const chain = history => async calls => calls.map(({ params: [{ to, data }, block] }) => data.startsWith('0xb3596f07') ? hex(1e8) : block === '0x1' ? history : hex(to === receipt ? 54e6 : 30e6));
  const anchor = { block: { number: 99 }, end: start + 70 * day };
  const found = await summarizeTydro({ rows, complete: true }, address, anchor, 1, chain('0x'));
  assert.deepEqual([found.supplied, found.borrowed, found.moves, found.earned], [150, 30, 4, 4]);
  assert.deepEqual([found.tide.peak, found.tide.timestamp, found.tide.supply[9], found.tide.supply[10]], [152, start + 40 * day, 53, null]);
  assert.equal((await summarizeTydro({ rows, complete: true }, address, anchor, 1, chain(null))).earned, null, 'Interest needs the balance on 1 January');
  assert.equal((await summarizeTydro({ rows, complete: false }, address, anchor, 1, chain('0x'))).tide, null);
  assert.equal(await summarizeTydro({ rows, complete: true }, address, anchor, 1, async calls => calls.map(() => null)), null);
  assert.equal(await summarizeTydro({ rows: [], complete: true }, address, anchor, 1, assert.fail), null);
  assert.ok(readTydro(demoTydro()).tide); assert.equal(readTydro({ supplied: 'x' }), null);
  assert.ok(!buildChapters({ ...demo, transfersComplete: false }).some(item => item.id === 'tide'));
});
