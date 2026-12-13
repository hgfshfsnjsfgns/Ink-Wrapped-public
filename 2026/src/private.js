import { getMemories } from './memories.js';

const DAY = 86_400_000, NOBODY = `0x${'0'.repeat(40)}`;
const round = (wei, digits) => { const unit = 10n ** BigInt(18 - digits); return String((BigInt(wei) + unit / 2n) / unit * unit); };
const day = time => Number.isSafeInteger(time) ? Math.floor(time / DAY) * DAY : null;
const money = value => Number.isFinite(value) ? Number(value.toPrecision(3)) : value;

/** A recap without its wallet: no address, no NFT, no exact time, amounts rounded to what the story shows. */
export function withoutWallet(report) {
  const { ticket, gallery, firstNftReceived, verification, topContracts, ...rest } = report;
  const copy = { ...rest, hidden: true, address: NOBODY, first: day(report.first), last: day(report.last), gasWei: round(report.gasWei ?? 0, 6), gallery: [] };
  if (report.valueWei) copy.valueWei = round(report.valueWei, 4);
  if (report.opening) copy.opening = { ...report.opening, timestamp: day(report.opening.timestamp) };
  // A contract without a public name may be the wallet's own.
  if (report.apps) copy.apps = report.apps.map(row => row.name ? row : { ...row, address: NOBODY });
  if (report.stamps) copy.stamps = report.stamps.map(row => ({ ...row, first: Math.max(report.start, day(row.first)) }));
  if (Number.isFinite(report.feeUsd)) copy.feeUsd = Math.round(report.feeUsd * 100) / 100;
  if (report.tydro) copy.tydro = { ...report.tydro, supplied: money(report.tydro.supplied), borrowed: money(report.tydro.borrowed), earned: money(report.tydro.earned),
    assets: report.tydro.assets.map(row => ({ symbol: row.symbol, value: money(row.value) })), tide: report.tydro.tide && { ...report.tydro.tide, peak: money(report.tydro.tide.peak), supply: report.tydro.tide.supply.map(money), debt: report.tydro.tide.debt.map(money) } };
  return copy;
}

export function privateMoment(report, momentId, nado) {
  const moment = getMemories(withoutWallet(report), { nado }).find(item => item.id === momentId);
  if (!moment) return null;
  const { links, ...rest } = moment;
  return rest;
}
