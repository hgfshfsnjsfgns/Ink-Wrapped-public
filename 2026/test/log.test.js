import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { createWrappedServer } from '../server/http.mjs';
import { clearLogs, error, info, log, recentLogs, startLog, stopLog, walletTag, warn } from '../server/log.mjs';
import { cleanFields, describe, track } from '../src/log.js';

const wallet = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const folder = () => mkdtempSync(join(tmpdir(), 'wrapped-log-'));
const lines = (directory, day) => readFileSync(join(directory, 'logs', `${day}.jsonl`), 'utf8').trim().split('\n').map(line => JSON.parse(line));
afterEach(() => { stopLog(); startLog({ journal: 'none' }); clearLogs(); });

test('a wallet becomes the same short tag in any case, and nothing else does', () => {
  const tag = walletTag(wallet);
  assert.match(tag, /^w:[0-9a-f]{10}$/);
  assert.equal(walletTag(wallet.toLowerCase()), tag);
  assert.equal(walletTag(wallet.toUpperCase().replace('0X', '0x')), tag);
  assert.equal(walletTag('0x123'), null);
  assert.equal(walletTag(undefined), null);
  assert.notEqual(walletTag(`0x${'1'.repeat(40)}`), tag);
});

test('no address survives in any field, however deep, and long values are shortened', () => {
  const line = info('test.clean', {
    note: `sent from ${wallet} to ${wallet.toLowerCase()}`, nested: { list: [wallet, { deeper: wallet }] },
    hash: `0x${'a'.repeat(64)}`, big: 12n ** 30n, long: 'x'.repeat(5000), nothing: undefined, run: () => {}, ratio: 1 / 3, infinite: Infinity,
    error: Object.assign(new Error(`bad ${wallet}`), { code: -32000, status: 503 }),
  });
  const text = JSON.stringify(line);
  assert.doesNotMatch(text, /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
  assert.equal(line.note, `sent from ${walletTag(wallet)} to ${walletTag(wallet)}`);
  assert.equal(line.nested.list[0], walletTag(wallet));
  assert.equal(line.hash, `0x${'a'.repeat(64)}`, 'a transaction hash is what a fix needs');
  assert.equal(line.big, (12n ** 30n).toString());
  assert.equal(line.long.length, 601);
  assert.equal('nothing' in line || 'run' in line, false);
  assert.equal(line.ratio, 0.333);
  assert.equal(line.infinite, 'Infinity');
  assert.equal(line.error.code, -32000);
  assert.equal(line.error.status, 503);
  assert.match(line.error.message, /^bad w:/);
  assert.ok(line.error.stack.split('\n').length <= 6);
  assert.equal(line.level, 'info');
  assert.equal(line.kind, 'test.clean');
});

test('lines go to a private daily file and the tag stays the same after a restart', () => {
  const directory = folder(), day = Date.UTC(2026, 11, 11, 10);
  startLog({ dataDirectory: directory, journal: 'none', now: () => day });
  const before = walletTag(wallet);
  info('one', { wallet: walletTag(wallet) }); warn('two', { status: 429 }); error('three', { error: new Error('down') });
  const written = lines(directory, '2026-12-11');
  assert.deepEqual(written.map(line => [line.kind, line.level]), [['one', 'info'], ['two', 'warn'], ['three', 'error']]);
  assert.equal(written[0].t, '2026-12-11T10:00:00.000Z');
  assert.equal(statSync(join(directory, 'logs', '2026-12-11.jsonl')).mode & 0o777, 0o600);
  assert.equal(statSync(join(directory, 'logs')).mode & 0o777, 0o700);
  assert.equal(statSync(join(directory, 'logs', '.secret')).mode & 0o777, 0o600);
  stopLog();
  startLog({ dataDirectory: directory, journal: 'none', now: () => day });
  assert.equal(walletTag(wallet), before, 'the secret is kept next to the logs');
  const other = folder(); stopLog(); startLog({ dataDirectory: other, journal: 'none' });
  assert.notEqual(walletTag(wallet), before, 'another server has its own tags');
});

test('files older than the retention are removed when the day changes, others stay', () => {
  const directory = folder(); let now = Date.UTC(2026, 11, 11);
  startLog({ dataDirectory: directory, journal: 'none', days: 30, now: () => now });
  info('first');
  writeFileSync(join(directory, 'logs', '2026-10-01.jsonl'), '{}\n');
  writeFileSync(join(directory, 'logs', '2026-11-20.jsonl'), '{}\n');
  writeFileSync(join(directory, 'logs', 'notes.txt'), 'keep');
  now = Date.UTC(2026, 11, 12);
  info('next day');
  assert.deepEqual(readdirSync(join(directory, 'logs')).filter(name => !name.startsWith('.')).sort(), ['2026-11-20.jsonl', '2026-12-11.jsonl', '2026-12-12.jsonl', 'notes.txt']);
});

test('a runaway loop stops at the daily limit, says so once, and a restart remembers the size', t => {
  const directory = folder(), complaints = t.mock.method(console, 'error', () => {});
  startLog({ dataDirectory: directory, journal: 'none', limit: 2000, now: () => Date.UTC(2026, 11, 11) });
  for (let i = 0; i < 100; i += 1) info('spam', { i, pad: 'x'.repeat(80) });
  const size = statSync(join(directory, 'logs', '2026-12-11.jsonl')).size;
  assert.ok(size < 2300, `${size} bytes`);
  assert.equal(complaints.mock.calls.filter(call => String(call.arguments[0]).includes('log.full')).length, 1);
  assert.equal(recentLogs(line => line.kind === 'spam').length, 100, 'memory still has everything');
  stopLog(); startLog({ dataDirectory: directory, journal: 'none', limit: 2000, now: () => Date.UTC(2026, 11, 11) });
  info('after restart');
  assert.equal(statSync(join(directory, 'logs', '2026-12-11.jsonl')).size, size);
});

test('the journal gets warnings and errors only, and nothing before the server starts', t => {
  const said = t.mock.method(console, 'warn', () => {}), shouted = t.mock.method(console, 'error', () => {});
  stopLog(); startLog({ journal: 'none' });
  warn('quiet'); error('quiet');
  assert.equal(said.mock.callCount() + shouted.mock.callCount(), 0);
  startLog({ journal: 'warn' });
  info('skipped'); log('debug', 'skipped'); warn('shown'); error('shown');
  assert.equal(said.mock.callCount(), 1);
  assert.equal(shouted.mock.callCount(), 1);
  assert.equal(JSON.parse(said.mock.calls[0].arguments[0]).kind, 'shown');
});

async function open(t, options) {
  const server = createWrappedServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
const report = (origin, body, headers = {}) => fetch(`${origin}/api/log`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'text/plain;charset=UTF-8', ...headers } });
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

test('a browser report is checked, flattened and written as client events', async t => {
  const origin = await open(t);
  const response = await report(origin, { session: 'abc123def4', events: [
    { at: 1200, kind: 'mint.submit', level: 'info', quantity: 7, generous: false, note: `from ${wallet}`, nested: { x: 1 }, list: [1], t: 'fake' },
    { kind: 'mint.reverted', level: 'error', hash: `0x${'b'.repeat(64)}`, stack: 'y'.repeat(3000) },
    { kind: 'chapter', level: 'debug', to: 'gas' },
    { kind: 'Bad Kind', level: 'error' }, { kind: 'x'.repeat(60) }, null, [1], { level: 'warn' },
    { kind: 'odd.level', level: 'fatal' },
  ] });
  assert.equal(response.status, 204);
  await settle();
  const client = recentLogs(line => line.kind.startsWith('client.'));
  assert.deepEqual(client.map(line => [line.kind, line.level]), [['client.mint.submit', 'info'], ['client.mint.reverted', 'error'], ['client.chapter', 'debug'], ['client.odd.level', 'info']]);
  const [submit, reverted] = client;
  assert.equal(submit.session, 'abc123def4');
  assert.equal(submit.quantity, 7);
  assert.equal(submit.generous, false);
  assert.equal(submit.note, `from ${walletTag(wallet)}`);
  assert.equal('nested' in submit || 'list' in submit, false);
  assert.notEqual(submit.t, 'fake');
  assert.equal(reverted.stack.length, 601, 'the server limit applies after the browser one');
  assert.equal(recentLogs(line => line.kind === 'http' && line.path === '/api/log').length, 0, 'a good report is not traced twice');
});

test('reports from elsewhere, of the wrong shape or too large are refused', async t => {
  const origin = await open(t);
  assert.equal((await fetch(`${origin}/api/log`)).status, 405);
  assert.equal((await report(origin, { session: 'abc123def4', events: [] }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await report(origin, '{nope')).status, 400);
  assert.equal((await report(origin, { session: 'UPPER', events: [] })).status, 400);
  assert.equal((await report(origin, { session: 'abc123def4', events: 'x' })).status, 400);
  assert.equal((await report(origin, { session: 'abc123def4', events: [{ kind: 'big', pad: 'x'.repeat(70_000) }] })).status, 413);
  assert.equal((await report(origin, { session: 'abc123def4', events: [{ kind: 'fine' }] }, { 'sec-fetch-site': 'same-origin' })).status, 204);
  await settle();
  assert.ok(recentLogs(line => line.kind === 'http' && line.path === '/api/log' && line.status === 413 && line.level === 'warn').length === 1);
});

test('one visitor is limited to 40 reports a minute', async t => {
  const origin = await open(t);
  const statuses = [];
  for (let i = 0; i < 43; i += 1) statuses.push((await report(origin, { session: 'abc123def4', events: [{ kind: 'tick', i }] })).status);
  assert.deepEqual(statuses.slice(38), [204, 204, 429, 429, 429]);
  await settle();
  assert.equal(recentLogs(line => line.kind === 'client.flood').length, 1);
});

test('API calls, missing pages and failures are traced, with the wallet as a tag', async t => {
  const origin = await open(t, { readReport: async () => { throw Object.assign(new Error('index down'), { status: 503 }); } });
  await fetch(`${origin}/api/wrapped/2026/${wallet}`);
  await fetch(`${origin}/no-such-page`, { headers: { accept: 'text/html', referer: `https://example.com/?a=${wallet}` } });
  await fetch(`${origin}/api/health`);
  await settle();
  const http = recentLogs(line => line.kind === 'http');
  const recap = http.find(line => line.path.startsWith('/api/wrapped/'));
  assert.equal(recap.path, `/api/wrapped/2026/${walletTag(wallet)}`);
  assert.ok(recap.status >= 400 && ['warn', 'error'].includes(recap.level), JSON.stringify(recap));
  const missing = http.find(line => line.path === '/no-such-page');
  assert.equal(missing.level, 'warn');
  assert.equal(missing.referer, `https://example.com/?a=${walletTag(wallet)}`);
  assert.equal(http.find(line => line.path === '/api/health').level, 'info');
  assert.doesNotMatch(JSON.stringify(recentLogs()), /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
});

test('the page keeps its events flat and short, without an address', () => {
  const fields = cleanFields({ wallet, note: `x ${wallet}`, n: 1 / 3, big: 10n, yes: true, no: null, gone: undefined, long: 'z'.repeat(400), stack: 's'.repeat(2000), error: new Error('boom'), nan: NaN });
  assert.equal(fields.wallet, '0x…');
  assert.equal(fields.note, 'x 0x…');
  assert.equal(fields.n, 0.33);
  assert.equal(fields.big, '10');
  assert.equal(fields.yes, true);
  assert.equal('no' in fields || 'gone' in fields, false);
  assert.equal(fields.long.length, 301);
  assert.equal(fields.stack.length, 1201);
  assert.equal(fields.error, 'boom');
  assert.equal(fields.nan, 'NaN');
  assert.equal(Object.keys(cleanFields(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i])))).length, 24);
});

test('any thrown thing is described the same way, wallet errors included', () => {
  assert.deepEqual(describe('plain'), { message: 'plain' });
  assert.deepEqual(describe(undefined), { message: 'undefined' });
  const wallet4001 = describe({ code: 4001, message: 'User rejected the request.' });
  assert.deepEqual(wallet4001, { code: 4001, message: 'User rejected the request.' });
  const viem = describe(Object.assign(new Error('long text'), { name: 'TransactionExecutionError', shortMessage: 'Execution reverted.' }));
  assert.equal(viem.name, 'TransactionExecutionError');
  assert.equal(viem.message, 'Execution reverted.');
  assert.ok(viem.stack.split('\n').length <= 6);
  assert.equal(describe({ data: { originalError: { code: -32603 } }, message: 'x' }).code, -32603);
  const event = track('mint.test', { wallet, quantity: 3 }, 'warn');
  assert.equal(event.kind, 'mint.test');
  assert.equal(event.level, 'warn');
  assert.equal(event.wallet, '0x…');
  assert.equal(typeof event.at, 'number');
});

test('the log reader follows a mint from the click to the confirmation and groups the problems', async () => {
  const { summarize, render, route, browser, sinceTime, matcher, parseArguments } = await import('../scripts/logs.mjs');
  const at = minute => `2026-12-11T10:${String(minute).padStart(2, '0')}:00.000Z`;
  const lines = [
    { t: at(0), level: 'info', kind: 'client.visit', session: 'aaaaaa', agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1', touch: true, wallet: false },
    { t: at(1), level: 'info', kind: 'client.visit', session: 'bbbbbb', agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', touch: false, wallet: true },
    { t: at(2), level: 'info', kind: 'client.mint.panel', session: 'bbbbbb' },
    { t: at(3), level: 'info', kind: 'client.mint.submit', session: 'bbbbbb', quantity: 7 },
    { t: at(3), level: 'info', kind: 'mint.prepared', ms: 120 },
    { t: at(4), level: 'info', kind: 'client.mint.sent', session: 'bbbbbb', hash: `0x${'c'.repeat(64)}` },
    { t: at(4), level: 'info', kind: 'client.mint.receipt', session: 'bbbbbb', sinceSentMs: 300 },
    { t: at(5), level: 'info', kind: 'client.mint.settled', session: 'bbbbbb', sinceSentMs: 2900 },
    { t: at(5), level: 'info', kind: 'client.effect.end', session: 'bbbbbb', reason: 'auto', webgl: true, median: 17, p95: 22 },
    { t: at(6), level: 'warn', kind: 'client.mint.error', session: 'bbbbbb', stage: 'send', message: 'insufficient funds for gas * price + value: have 1234567 want 99999999' },
    { t: at(7), level: 'warn', kind: 'client.mint.error', session: 'bbbbbb', stage: 'send', message: 'insufficient funds for gas * price + value: have 7654321 want 88888888' },
    { t: at(8), level: 'error', kind: 'http', method: 'GET', path: '/api/wrapped/2026/w:0123456789', status: 503, ms: 9000 },
    { t: at(9), level: 'warn', kind: 'http', method: 'GET', path: '/nope', status: 404, ms: 2 },
  ];
  const summary = summarize(lines);
  assert.deepEqual([summary.funnel.visits, summary.funnel.panels, summary.funnel.submits, summary.funnel.nfts, summary.funnel.prepared, summary.funnel.sent, summary.funnel.receipts, summary.funnel.settled, summary.funnel.failed], [2, 1, 1, 7, 1, 1, 1, 1, 2]);
  assert.equal(summary.mintErrors[0][1], 2, 'the same error with other numbers is one problem');
  assert.equal(summary.problems.find(p => p.key.startsWith('W client.mint.error')).n, 2);
  assert.deepEqual(summary.http.failing, [['503 GET /api/wrapped/2026/:wallet', 1]]);
  assert.deepEqual(summary.http.missing, [['/nope', 1]]);
  assert.equal(summary.timing.settled.p50, 2900);
  assert.deepEqual(summary.browsers.map(([name]) => name).sort(), ['Chrome', 'Safari mobile']);
  assert.match(render(summary), /Mint pressed 1 \(100 %\)/);
  assert.equal(route(`/api/editions/2026/${'f'.repeat(64)}`), '/api/editions/2026/:id');
  assert.equal(browser('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 MetaMaskMobile'), 'Chrome mobile (MetaMask app)');
  const now = Date.parse(at(10));
  assert.equal(sinceTime('2h', now), now - 7_200_000);
  assert.equal(sinceTime('2026-12-11', now), Date.UTC(2026, 11, 11));
  assert.throws(() => sinceTime('yesterday', now));
  const only = matcher({ ...parseArguments(['--since', '1d', '--level', 'warn', '--kind', 'client.']), hash: '' }, now);
  assert.equal(lines.filter(only).length, 2);
  assert.throws(() => parseArguments(['--nope']));
});

test('a shortened address is removed too, and a field never replaces the kind or level', () => {
  const line = warn('mint.error', { message: 'Switch your wallet to 0x816e…fe82, the owner.', other: '0xabcd...ef01', kind: 'fake', level: 'error', t: 'x' });
  assert.equal(line.message, 'Switch your wallet to 0x…, the owner.');
  assert.equal(line.other, '0x…');
  assert.equal(line.kind, 'mint.error');
  assert.equal(line.level, 'warn');
  assert.notEqual(line.t, 'x');
  const event = track('sheet.open', { kind: 'mint', level: 'error', note: 'to 0x816e…fe82' });
  assert.equal(event.kind, 'sheet.open');
  assert.equal(event.level, 'info');
  assert.equal(event.note, 'to 0x…');
});

test('the log reader runs through a link, as from /opt/ink-wrapped/current in production', async () => {
  const { execFileSync } = await import('node:child_process');
  const { symlinkSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const directory = folder(), linked = join(folder(), 'current');
  startLog({ dataDirectory: directory, journal: 'none' }); info('client.visit', { session: 'abcdef123', agent: 'Firefox/140' });
  symlinkSync(fileURLToPath(new URL('..', import.meta.url)), linked);
  const output = execFileSync(process.execPath, [join(linked, 'scripts/logs.mjs'), '--dir', join(directory, 'logs'), '--since', '1h'], { encoding: 'utf8' });
  assert.match(output, /^1 lines, 1 visits seen/);
});
