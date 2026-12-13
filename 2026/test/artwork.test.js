import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardSvg, FORMATS } from '../src/card.js';
import { getMemories } from '../src/memories.js';
import { demoReport, START, END } from '../src/season.js';
import { renderCardPng } from '../server/artwork.mjs';

const report = { ...demoReport(), demo: false, address: `0x${'a'.repeat(40)}`, source: 'rpc' };
const support = { confirmed: true, charityName: 'Local children’s fund', donationWei: '1' };

test('all three card formats share the chosen memory, the site and confirmed support only, without dates or UTC', () => {
  for (const format of Object.keys(FORMATS)) {
    const neutral = cardSvg(report, format, { moment: 'streak' });
    const confirmed = cardSvg(report, format, { moment: 'streak', support });
    assert.match(neutral, /7 active days in a row/);
    assert.doesNotMatch(neutral, /UTC|5 Dec 2026|Explorer index/); assert.match(neutral, /ink-wrapped\.com/);
    assert.doesNotMatch(neutral, /class="charity-mark"/);
    assert.match(confirmed, /class="charity-mark"/);
    assert.match(confirmed, /SUPPORTS/);
    assert.match(confirmed, /Local children’s fund/);
    // A share card belongs to a wallet that gave; the NFT names the cause alone, the same on every token.
    assert.match(cardSvg(report, format, { moment: 'streak', support: { ...support, charityName: 'St. Jude Children’s Research Hospital' } }), /DONATED TO FIGHT CHILDHOOD CANCER/);
    for (const state of [{ ...support, confirmed: false }, { ...support, donationWei: '0' }, { ...support, confirmed: undefined }]) {
      assert.equal(cardSvg(report, format, { moment: 'streak', support: state }), neutral);
    }
  }
});

test('the year card shows the Ink rank, and Nado and Tydro cards a points rank only when it is a proud one', async () => {
  const { demoNado } = await import('../src/nado.js');
  const flat = svg => svg.replace(/<\/text><text [^>]*>/g, ' ');
  assert.match(flat(cardSvg(report, 'portrait', { moment: 'overview' })), /Top 1%/);
  const nado = getMemories(report, { nado: demoNado() }).find(item => item.id === 'nado');
  for (const format of Object.keys(FORMATS)) {
    assert.match(flat(cardSvg(report, format, { moment: nado, ranks: { nado: 0.5, tydro: 40 } })), /Top 0\.5%/);
    assert.match(cardSvg(report, format, { moment: nado, ranks: { nado: 0.5 } }), /NADO POINTS|Nado points/);
    assert.doesNotMatch(cardSvg(report, format, { moment: nado, ranks: { nado: 40 } }), /Top \d/);
    assert.equal(cardSvg(report, format, { moment: nado, ranks: null }), cardSvg(report, format, { moment: nado }));
  }
});

test('a demo card says so, and no name can inject markup', () => {
  const sample = cardSvg(demoReport(), 'square', { support: { ...support, charityName: 'Example <Fund> & Friends' } });
  assert.match(sample, /SAMPLE DATA/);
  assert.match(sample, /Example &lt;Fund&gt; &amp; Friends/);
  assert.doesNotMatch(sample, /<Fund>/);
  assert.doesNotMatch(cardSvg(report, 'square', { moment: { id: 'peak', title: '<script>uhoh</script>' } }), /<script>/);
});

test('unknown, zero and future months stay distinct from active ones on the card', () => {
  const draw = value => cardSvg(value, 'portrait').match(/<g class="months">(.*?)<\/g>/s)[1];
  const season = { ...report, end: Date.UTC(2026, 2), months: [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const observed = draw(season), partial = draw({ ...season, txComplete: false });
  assert.equal((observed.match(/<rect/g) || []).length, 12);
  assert.equal((observed.match(/fill-opacity="0.3"/g) || []).length, 1);
  assert.equal((observed.match(/fill-opacity="0.14"/g) || []).length, 10);
  assert.equal((partial.match(/fill-opacity="0.14"/g) || []).length, 11);
});

test('an incoming NFT memory reaches the artwork', () => {
  const incoming = { ...report, txCount: 0, activeDays: 0, contracts: 0, months: Array(12).fill(0),
    incomingMonths: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], incomingTransfers: 1, outgoingTransfers: 0,
    receivedNftTransfers: 1, receivedCollections: 1, firstNftReceived: { kind: 'ERC-721', timestamp: Date.UTC(2026, 1, 15) } };
  const moment = getMemories(incoming)[0];
  const svg = cardSvg(incoming, 'square', { moment });
  assert.match(svg, /You received an NFT/);
  assert.match(svg, /transfers in/);
  assert.doesNotMatch(svg, /Outgoing transactions|Contracts touched/);
});

test('a frozen period has a reproducible card, and another activity distribution changes it', () => {
  const january = { ...report, start: START, end: END, months: [18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const june = { ...january, months: [0, 0, 0, 0, 0, 18, 0, 0, 0, 0, 0, 0] };
  assert.notEqual(cardSvg(january, 'square'), cardSvg(june, 'square'));
  assert.equal(cardSvg(january, 'square'), cardSvg({ ...january }, 'square'));
  assert.throws(() => cardSvg(report, 'toString'), /Unknown card format/);
});

test('the server produces deterministic PNGs for NFT, social preview and story at their advertised sizes', async () => {
  for (const [format, { width, height }] of Object.entries(FORMATS)) {
    const bytes = await renderCardPng(report, format);
    assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.equal(bytes.readUInt32BE(16), width);
    assert.equal(bytes.readUInt32BE(20), height);
    if (format === 'square') {
      assert.deepEqual(bytes, await renderCardPng({ ...report }, format));
      const updated = await renderCardPng(report, format, { support });
      assert.notDeepEqual(updated, bytes);
    }
  }
});

test('a persisted moment keeps its original title and metrics when story copy changes', () => {
  const moment = { ...getMemories(report)[0], title:'An archived January.', metrics:[{ label:'Archived first metric', value:'18' },{label:'Active days',value:'9'},{label:'Contracts',value:'2'}] };
  const svg = cardSvg(report, 'square', {moment});
  assert.match(svg,/An archived January/);
  assert.match(svg,/Archived first/);
});

test('cards wear the rendered mark when given one, and only a picture', () => {
  const mark = 'data:image/png;base64,iVBORw0KGgo=';
  const plain = cardSvg(report, 'square', { moment: 'streak' });
  assert.doesNotMatch(plain, /<image href="data:image\/png/);
  assert.match(cardSvg(report, 'square', { moment: 'streak', logo: mark }), /<image href="data:image\/png;base64,iVBORw0KGgo=" width="512" height="512"\/>/);
  for (const logo of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,"/><script>', 42]) {
    assert.equal(cardSvg(report, 'square', { moment: 'streak', logo }), plain);
  }
});

test('the NFT is its own picture: the profile, the whole year day by day, the hours and the wallet’s own figures', async () => {
  const { nftFigures, artFile } = await import('../src/card.js');
  const svg = cardSvg(report, 'nft', { moment: 'peak', support, hidden: true });
  assert.ok(!('nft' in FORMATS), 'the NFT is not offered as a share format');
  assert.match(svg, /width="1080" height="1080" viewBox="0 0 1080 1080"/);
  assert.match(svg, /The Trader/); assert.match(svg.replace(/<\/text><text [^>]*>/g, ' '), /Every candle is an invitation\. September was your busiest month\./);
  assert.match(svg, /MOST ACTIVE 18:00</); assert.doesNotMatch(svg, /UTC/); assert.match(svg, /89 active days in 2026/); assert.match(svg, /longest streak 8 Sep – 14 Sep/);
  assert.match(svg, /TOP 1% OF INK WALLETS/); assert.match(svg, /class="charity-mark"/); const jude = cardSvg(report, 'nft', { moment: 'peak', support: { ...support, charityName: 'St. Jude Children’s Research Hospital' }, hidden: true });
  assert.match(jude, />FIGHTING CHILDHOOD CANCER</); assert.doesNotMatch(jude, /DONATED/);
  const grid = /<g class="year">(.*?)<\/g>/s.exec(svg)[1];
  assert.equal((grid.match(/<rect /g) ?? []).length, 365 + 1, 'one square a day, and the line under the longest streak');
  assert.equal((grid.match(/fill="#ffffff"\/>/g) ?? []).length, 1, 'the busiest day is solid white');
  assert.equal((grid.match(/height="4" rx="2" fill="#ffffff" fill-opacity="0.9"/g) ?? []).length, 1, 'a line runs under the longest streak');
  assert.ok(!svg.includes(report.address) && !svg.includes(report.address.slice(0, 6)), 'the address never shows');
  assert.match(cardSvg(report, 'nft', { moment: 'peak', scale: 2 }), /width="2160" height="2160" viewBox="0 0 1080 1080"/);
  // Whatever chapter it came from, it wears Ink's look and the person's own profile.
  const tydro = getMemories(report).find(item => item.id === 'tydro');
  if (tydro) { assert.match(cardSvg(report, 'nft', { moment: tydro }), /fill="#09080b"/); assert.equal(artFile(report, tydro, 'nft'), 'trader.jpg'); }
  assert.deepEqual(nftFigures(report).facts.map(item => item.value), ['5 Jan', 'Velodrome', 'Sep', '$5.62']);
});

test('the NFT keeps a full picture when part of the year is missing or nothing was sent', () => {
  const monthly = cardSvg({ ...report, daily: null, hours: null, weekdays: null }, 'nft', { moment: 'peak' });
  assert.equal((/<g class="year">(.*?)<\/g>/s.exec(monthly)[1].match(/<rect /g) ?? []).length, 12, 'the year is told month by month');
  assert.match(monthly, /MOST USED APPS/); assert.doesNotMatch(monthly, /MOST ACTIVE/);
  const partial = cardSvg({ ...report, txComplete: false }, 'nft', { moment: 'peak' });
  assert.match(partial, /≥346/); assert.match(partial, /PARTIAL DATA/);
  const received = { ...report, txCount: 0, activeDays: 0, streak: 0, streakStart: null, streakEnd: null, peakDay: null, first: null, daily: Array(365).fill(0), hours: Array(24).fill(0), months: Array(12).fill(0), apps: [], topContracts: [], contracts: 0, incomingTransfers: 9, receivedNftTransfers: 4, receivedCollections: 2, incomingMonths: [0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0], topAssets: [{ symbol: 'PASS', count: 4 }], feeUsd: 0, gasWei: '0' };
  const magnet = cardSvg(received, 'nft', { moment: 'receipt' });
  assert.match(magnet, /The Magnet/); assert.match(magnet, /9 transfers received in 2026/); assert.match(magnet, /MOST RECEIVED/); assert.match(magnet, /PASS/);
  assert.doesNotMatch(magnet, /PARTIAL DATA/); assert.doesNotMatch(magnet, /—/);
});

test('NFT metadata tells the wallet’s own year in words and traits, never its address', async () => {
  const { nftMetadata } = await import('../server/editions.mjs');
  const peak = getMemories(report).find(item => item.id === 'peak');
  const metadata = nftMetadata(report, peak, { site: 'https://ink-wrapped.example', id: 'f'.repeat(64) });
  assert.equal(metadata.name, 'Ink Wrapped 2026 · The Trader');
  assert.match(metadata.description, /^The Trader\. Every candle is an invitation\. 346 transactions across 89 active days on Ink in 2026, with a longest streak of 7 days \(8 Sep – 14 Sep\)\. Busiest day: 14 Sep, with 11 transactions\. Favourite app: Velodrome\. Top 1% of Ink wallets\. 100% of mint fees go to St\. Jude/);
  const traits = Object.fromEntries(metadata.attributes.map(item => [item.trait_type, item]));
  assert.deepEqual(traits.Transactions, { trait_type: 'Transactions', value: 346, display_type: 'number' });
  assert.equal(traits['Most active hour (UTC)'].value, '18:00'); assert.equal(traits.Rank.value, 'Top 1%'); assert.equal(traits['First move'].value, '5 Jan');
  assert.equal(metadata.attributes.at(-1).trait_type, 'Supports'); assert.equal(metadata.external_url, `https://ink-wrapped.example/s/${'f'.repeat(64)}`);
  assert.ok(!JSON.stringify(metadata).includes(report.address.slice(2, 12)));
  const partial = nftMetadata({ ...report, txComplete: false }, peak, { site: 'https://x.example', id: 'a' });
  assert.match(partial.description, /At least 346 transactions/); assert.equal(partial.attributes.find(item => item.trait_type === 'Transactions').value, '346+');
  assert.ok(partial.attributes.every(item => item.value !== undefined && item.value !== '—'));
});

test('the minted NFT picture renders sharp at 2160 pixels on the server', async () => {
  const png = await renderCardPng(report, 'nft', { moment: 'peak', hidden: true, support, scale: 2 });
  assert.equal(png.readUInt32BE(16), 2160); assert.equal(png.readUInt32BE(20), 2160);
});
