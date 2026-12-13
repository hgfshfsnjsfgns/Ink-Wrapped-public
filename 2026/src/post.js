import { dollars, usd } from './memories.js';
import { personaOf, rankOf } from './persona.js';
import { proudRank as proud } from './nado.js';
import { YEAR, txCounted } from './season.js';
import { CALL } from './share.js';

/** The account that announces mints and donations. */
export const X_HANDLE = 'Coinpetency';

const number = value => value.toLocaleString('en-US');
const month = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Lines for a post about one card, best first. Every figure comes from the recap. */
export function postLines(report, moment, { nado = null, tydro = null, ranks = null } = {}) {
  if (report.demo) return [`Ink Wrapped ${YEAR} is here. What did your year on @inkonchain look like?`];
  const own = [], more = [], tx = report.txCount, persona = personaOf(report), rank = rankOf(report);
  const complete = txCounted(report), spot = (id, line) => (moment.id === id ? own : more).push(line);
  if (nado) {
    spot('nado', `${dollars(nado.volume)} traded on Nado in ${YEAR}. My thumbs need a holiday.`);
    if (moment.id === 'nado' && ranks?.nado) own.unshift(`Top ${ranks.nado}% of Nado points. ${dollars(nado.volume)} traded in ${YEAR}.`);
    if (moment.id === 'nado') own.push(`${number(nado.fills)} ${nado.fills === 1 ? 'fill' : 'fills'} on Nado this year. Best day: ${dollars(nado.best.volume)}.`);
  }
  if (tydro) {
    spot('tydro', `${dollars(tydro.supplied)} set in motion on Tydro in ${YEAR}.`);
    if (moment.id === 'tydro' && ranks?.tydro) own.unshift(`Top ${ranks.tydro}% of Tydro points. ${dollars(tydro.supplied)} set in motion in ${YEAR}.`);
    if (moment.id === 'tydro' && tydro.tide) own.push(`High tide on Tydro: ${dollars(tydro.tide.peak)} on ${month.format(tydro.tide.timestamp)}.`);
    if (moment.id === 'tydro' && tydro.earned >= 1) own.push(`Tydro paid me ${usd(tydro.earned)} to do nothing.`);
  }
  if (report.streak > 2 && complete) spot('streak', `${report.streak} days in a row on @inkonchain. Send help.`);
  if (tx > 0 && complete) {
    spot('persona', `That’s my ${YEAR}. What’s yours?`);
    spot('overview', `My ${YEAR} on Ink, wrapped.`);
    if (rank !== null && rank <= 25) spot('persona', 'Mum, I made it.');
    if (report.feeUsd > 0 && report.feeUsd < 25 && report.feeComplete) more.push(`A whole year of gas on @inkonchain: ${usd(report.feeUsd)}.`);
    if (tx >= 20 && report.hours) { const peak = report.hours.indexOf(Math.max(...report.hours)); more.push(`My peak hour on @inkonchain is ${String(peak).padStart(2, '0')}:00 UTC. ${peak < 5 || peak > 21 ? 'Sleep is optional.' : 'Right on time.'}`); }
  }
  if (moment.id === 'peak' || moment.id === 'receipt') own.push(`${moment.title.replace(/\byour\b/g, 'my').replace(/^You received/, 'I received').replace(/[.!]$/, '')}. My ${YEAR} on @inkonchain.`);
  const lines = [...own, ...more];
  return lines.length ? [...new Set(lines)] : [`${persona.title}. My ${YEAR} on @inkonchain, wrapped.`];
}

// One emoji a line, so the post reads at a glance on X. The type has its own.
const TYPE_EMOJI = { magnet: '🧲', drop: '💧', chain: '🔗', sun: '🌅', trader: '📊', voyager: '🧭', collector: '🖼️', grower: '🌱', builder: '🛠️', moon: '🦉', explorer: '🔭' };

/**
 * Length as X counts it: a link is 23, an emoji 2, an accented letter or common punctuation 1, other scripts 2.
 * The emoji presentation selector adds nothing.
 */
export function xLength(text) {
  let total = 0;
  for (const part of String(text).split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) { total += 23; continue; }
    for (const char of part) {
      const code = char.codePointAt(0);
      if (code === 0xfe0f) continue;
      const light = code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247);
      total += light ? 1 : 2;
    }
  }
  return total;
}

/**
 * Last year's post, which brought the mints: the title, then the rank and the figures one per line, each with its
 * emoji. `level` takes the least telling lines out when the post would be too long: 1 drops the streak, 2 Tydro,
 * 3 Nado, 4 the active days. Null when the recap is incomplete.
 */
export function postSpecs(report, { nado = null, tydro = null, ranks = null } = {}, level = 0) {
  if (report.demo || !txCounted(report) || !(report.txCount > 0)) return null;
  const rank = rankOf(report), tx = report.txCount, days = report.activeDays, persona = personaOf(report);
  const top = share => (proud(share) ? ` (Top ${share}%)` : '');
  const nadoLine = nado?.volume >= 1000 ? `📈 Nado: ${dollars(nado.volume)} traded${top(ranks?.nado)}` : proud(ranks?.nado) ? `📈 Nado: Top ${ranks.nado}%` : '';
  const tydroLine = tydro?.earned >= 1 ? `🌊 Tydro: ${usd(tydro.earned)} earned${top(ranks?.tydro)}` : proud(ranks?.tydro) ? `🌊 Tydro: Top ${ranks.tydro}%` : '';
  const lines = [rank !== null ? `🏆 Rank: Top ${rank}% (${persona.title})` : `${TYPE_EMOJI[persona.id] ?? '✨'} ${persona.title}`,
    `💸 ${number(tx)} ${tx === 1 ? 'Transaction' : 'Transactions'}`, level < 4 && `📅 ${number(days)} Active ${days === 1 ? 'day' : 'days'}`,
    level < 1 && report.streak >= 3 && `🔥 ${report.streak}-day streak`, level < 3 && nadoLine, level < 2 && tydroLine].filter(Boolean);
  return `My Ink Wrapped ${YEAR} ✍️\n\n${lines.join('\n')}`;
}

/**
 * Where the money goes, said by its cause: people share a fight against childhood cancer more readily than a fee.
 * Empty while the mint is closed and the person has not minted.
 */
export function causeLine({ minted = false, open = false } = {}) {
  if (minted) return '🎗️ I donated to fight childhood cancer with St. Jude';
  return open ? '🎗️ 100% of mints go to St. Jude to fight childhood cancer' : '';
}

/** Last year's tags, kept: people search them. */
export const HASHTAGS = '#INK #InkWrapped #Airdrop';
// The last lines of every post (`withSite`): the call and the link, which X counts as 23.
const LINK_ROOM = xLength(`\n\n${CALL}\n`) + 23;

/**
 * Figures first, then the cause, then the tags; the call and the link come after (`withSite`). Under `limit` as X
 * counts it, link included: the least telling figures go first. The cause stays. Without figures, the card's line.
 */
export function postFor(report, line, { cause = '', limit = 275, nado = null, tydro = null, ranks = null } = {}) {
  const tail = `${cause ? `\n\n${cause}` : ''}\n\n${HASHTAGS}`, options = { nado, tydro, ranks };
  const specs = level => postSpecs(report, options, level);
  const choices = specs(0) ? [0, 1, 2, 3, 4].map(level => `${specs(level)}${tail}`) : [`${line}${tail}`, `${cause || line}\n\n${HASHTAGS}`];
  return choices.find(text => xLength(text) + LINK_ROOM <= limit) ?? choices.at(-1);
}
