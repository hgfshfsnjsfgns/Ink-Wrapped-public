import assert from 'node:assert/strict';
import test from 'node:test';
import { readReport } from '../src/api.js';
import { START, assetSymbol, demoReport, summarizeTransactions, summarizeTransfers } from '../src/season.js';

const day = 86_400_000;
const address = n => '0x' + n.toString(16).padStart(40, '0');
const total = values => values.reduce((sum, n) => sum + n, 0);
const tx = (timestamp, n) => ({ timestamp, contract: n ? address(n) : null, fee: { value: 0n, complete: true } });

test('UTC histograms and earliest tied streak and day use the same normalized events', () => {
  const utc = (d, hour) => Date.UTC(2026, 0, d, hour);
  const rows = [tx(utc(4,23),1), tx(utc(5,0),2), tx(utc(5,18),1), tx(utc(6,3),3),
    tx(utc(10,23),4), tx(utc(11,18),1), tx(utc(11,23),2), tx(utc(12,0),4)].reverse();
  const result = summarizeTransactions({ rows, pages: 1, complete: false }, 'index');
  assert.equal(result.txComplete, false);
  assert.equal(result.daily.length, 365);
  assert.deepEqual(result.daily.slice(3, 12), [1,2,1,0,0,0,1,2,1]);
  assert.deepEqual(result.weekdays, [3,1,0,0,0,1,3]);
  assert.deepEqual([total(result.hours), result.hours[0], result.hours[23]], [8,2,3]);
  assert.equal(result.streak, 3);
  assert.deepEqual([result.streakStart, result.streakEnd], [utc(4,0), utc(6,0)]);
  assert.deepEqual(result.peakDay, { timestamp: utc(5,0), count: 2 });
  assert.deepEqual(result.topContracts.slice(0, 3), [{address:address(1), count:3}, {address:address(2), count:2}, {address:address(4), count:2}]);
  const leap = Date.UTC(2024, 0, 1);
  const leapReport = summarizeTransactions({ rows:[tx(Date.UTC(2024, 1, 29))], complete:true }, 'rpc', leap);
  assert.equal(leapReport.daily.length, 366);
  assert.equal(leapReport.daily[59], 1);
  assert.equal(leapReport.weekdays[3], 1);
});

test('missing history and a scanned empty history have different availability', () => {
  const missing = { rows:[], pages:0, complete:false };
  const full = { ...missing, complete:true };
  for (const field of ['hours', 'weekdays', 'daily', 'topContracts']) {
    assert.equal(summarizeTransactions(missing, 'index')[field], null);
    assert.ok(Array.isArray(summarizeTransactions(full, 'index')[field]));
  }
  assert.equal(summarizeTransactions(full, 'index').streakStart, null);
  assert.equal(summarizeTransactions(full, 'index').peakDay, null);
  assert.equal(summarizeTransfers(missing, address(1), 'index').topAssets, null);
  assert.deepEqual(summarizeTransfers(full, address(1), 'index').topAssets, []);
});

test('asset rank groups by contract and standard, counts a self-transfer once and omits conflicting symbols', () => {
  const transfer = (n, kind, symbol) => ({token:address(n), kind, symbol, from:address(1), to:address(1), timestamp:START});
  const rows = [transfer(2,'ERC-20','X'), transfer(2,'ERC-20','Y'), transfer(2,'ERC-20','X'),
    transfer(3,'ERC-721','ABC'), transfer(3,'ERC-721',null), transfer(2,'ERC-1155','<script>'),
    transfer(4,'ERC-20','ABC'), transfer(4,'ERC-20','ABC')];
  const result = summarizeTransfers({rows, pages:1, complete:true}, address(1), 'index');
  const expected = [{address:address(2), kind:'ERC-20', count:3},
    {address:address(3), kind:'ERC-721', symbol:'ABC', count:2}, {address:address(4), kind:'ERC-20', symbol:'ABC', count:2}];
  assert.deepEqual(result.topAssets.slice(0, 3), expected);
  assert.deepEqual(summarizeTransfers({rows:[...rows].reverse(), pages:1, complete:true}, address(1), 'index').topAssets.slice(0, 3), expected);
  assert.equal(result.selfTransfers, rows.length);
  assert.equal(assetSymbol('USDC.e'), 'USDC.e');
  for (const label of ['<script>', 'ABC\u202e', 'A'.repeat(100)]) assert.equal(assetSymbol(label), undefined);
});

function sampleWire() {
  const sample = demoReport();
  return { ...sample, address:address(9), source:'index', demo:false, gasWei:String(sample.gasWei) };
}

test('demo calendar can reconstruct every weekday, month, busiest day and streak', () => {
  const r = sampleWire();
  const weekdays = Array(7).fill(0);
  const months = Array(12).fill(0);
  r.daily.forEach((count,index) => {
    const date = new Date(r.start + index * day);
    weekdays[(date.getUTCDay()+6)%7] += count;
    months[date.getUTCMonth()] += count;
  });
  assert.deepEqual(weekdays,r.weekdays);
  assert.deepEqual(months,r.months);
  assert.equal(total(r.hours), r.txCount);
  assert.equal(r.txCount, 346);
  assert.equal(r.daily.filter(n=>n>0).length, r.activeDays);
  assert.equal(r.streakStart, Date.UTC(2026,8,8));
  assert.equal(r.streakEnd, Date.UTC(2026,8,14));
  assert.equal((r.streakEnd - r.streakStart) / day + 1, r.streak);
  assert.deepEqual(r.peakDay, {timestamp:Date.UTC(2026,8,14),count:Math.max(...r.daily)});
  assert.equal(r.hours.indexOf(Math.max(...r.hours)), 18);
  assert.equal(readReport(r, r.address).topAssets[0].symbol, 'USDT0');
});

test('old snapshots still open, new optional dimensions reject invalid wire data', () => {
  const r = sampleWire();
  const legacy = { ...r };
  for (const field of ['daily','hours','weekdays','peakDay','streakStart','streakEnd','topContracts','topAssets']) delete legacy[field];
  const reopened = readReport(legacy,legacy.address);
  assert.ok(!('hours' in reopened));
  const top = r.topAssets[0];
  const damagedSymbol = readReport({...r, topAssets:[{...top, symbol:'<b>X</b>'}]},r.address);
  assert.ok(!('symbol' in damagedSymbol.topAssets[0]));
  const future = [...r.daily];
  future[364] += future[4]; future[4] = 0;
  for (const change of [{hours:[1]}, {weekdays:Array(7).fill(0)}, {daily:future}, {streakStart:r.streakStart+day},
    {peakDay:{timestamp:START+1,count:0}}, {topAssets:[top,top]}, {topAssets:[{...top, kind:'ERC20'}]},
    {topContracts:[{address:'bad',count:1}]}, {topContracts:[{address:address(1),count:r.txCount+1}]}]) {
    assert.throws(() => readReport({...r,...change},r.address), /Invalid recap response/);
  }
});
