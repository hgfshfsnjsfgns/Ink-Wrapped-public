import { ACTIONS } from './actions.js';
import { personaOf, rankOf } from './persona.js';
import { YEAR, shortAddress, txCounted } from './season.js';
import { TRENDING } from './trending-data.js';
import { isReceipt, readTydro } from './tydro.js';
import { dollars, usd } from './memories.js';

export { dollars, usd };

const DAY = 86_400_000;
const numbers = new Intl.NumberFormat('en-US');
export const number = value => numbers.format(value);
export const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const format = options => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }); return value => f.format(value); };
const dayMonth = format({ day: 'numeric', month: 'short' });
const monthName = format({ month: 'long' });
const weekday = format({ weekday: 'long' });
const s = (n, one, many = `${one}s`) => n === 1 ? one : many;
const asset = file => new URL(`../assets/${file}`, import.meta.url).href;
const atLeast = complete => complete ? '' : '<small class="least">at least</small>';

export function eth(wei, digits = 4) {
  const value = Number(wei) / 1e18;
  if (!value) return '0';
  if (value >= 1000) return Math.round(value).toLocaleString('en-US');
  return value >= 10 ** -digits ? value.toLocaleString('en-US', { maximumFractionDigits: digits }) : value.toLocaleString('en-US', { maximumSignificantDigits: 2, maximumFractionDigits: 12 });
}

// Digits roll into place like a counter. Screen readers get the plain number.
export function roll(value, delay = .2) {
  const text = number(value);
  return `<span class="roll" aria-hidden="true">${[...text].map((char, i) => /\d/.test(char)
    ? `<span class="reel" style="--n:${char};--d:${(delay + i * .09).toFixed(2)}s"><span>${'0123456789'.split('').map(d => `<i>${d}</i>`).join('')}</span></span>` : `<span class="sep">${char}</span>`).join('')}</span><span class="visually-hidden">${text}</span>`;
}
// Each line rises out of its own mask.
const lines = (rows, delay = .1) => rows.map((row, i) => `<span class="line"><span style="--d:${(delay + i * .1).toFixed(2)}s">${row}</span></span>`).join(' ');
const fit = (text, wide = 9) => `--len:${Math.max(wide, [...String(text)].length)}`;
const note = (text, delay = .9) => `<p class="note rise" style="--d:${delay}s">${text}</p>`;

function daypart(hour) {
  if (hour >= 5 && hour < 11) return ['morning', 'Up with the sun.'];
  if (hour >= 11 && hour < 17) return ['day', 'Broad daylight.'];
  if (hour >= 17 && hour < 22) return ['evening', 'After hours.'];
  return ['night', 'Night shift.'];
}

function clock(hours) {
  const max = Math.max(...hours), peak = hours.indexOf(max), C = 200;
  const at = (hour, r) => { const a = (hour / 24) * Math.PI * 2 - Math.PI / 2; return [C + Math.cos(a) * r, C + Math.sin(a) * r]; };
  const petals = hours.map((value, i) => {
    const length = 82 + 78 * (value / max) ** .75;
    const [x1, y1] = at(i, 72), [x2, y2] = at(i, value ? length : 76);
    return `<line class="petal${i === peak ? ' is-peak' : ''}${value ? '' : ' is-idle'}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" pathLength="1" style="--d:${(.35 + i * .045).toFixed(2)}s"/>`;
  }).join('');
  const marks = [0, 6, 12, 18].map(hour => { const [x, y] = at(hour, 190); return `<text x="${x.toFixed(0)}" y="${(y + 6).toFixed(0)}">${String(hour).padStart(2, '0')}</text>`; }).join('');
  return { peak, svg: `<svg class="clock" viewBox="0 0 400 400" aria-hidden="true">${petals}${marks}<g class="hand" style="--turn:${peak * 15 + 720}deg"><line x1="200" y1="200" x2="200" y2="150"/><circle cx="200" cy="200" r="9"/></g></svg>` };
}

const TONES = ['#9e70ff', '#0a0a0b', '#35df8d', '#d6c5ff', '#a3a3a8'];
function vials(rows, total) {
  const max = rows[0].count;
  return `<ul class="vials" style="--n:${rows.length}">${rows.map((row, i) => `<li style="--fill:${Math.max(.07, row.count / max).toFixed(3)};--ink:${TONES[i % 5]};--d:${(.3 + i * .16).toFixed(2)}s">
    <strong>${Math.round(row.count / total * 100) || '<1'}%</strong><span class="vial"><span class="liquid"><svg viewBox="0 0 240 20" preserveAspectRatio="none" aria-hidden="true"><path d="M0 10Q30-2 60 10T120 10T180 10T240 10V20H0Z"/></svg><b></b><b></b><b></b></span></span><em>${row.label}</em></li>`).join('')}</ul>`;
}

function barcode(text) {
  let x = 0, path = '';
  for (const char of text.toLowerCase().replace(/[^0-9a-f]/g, '').padEnd(40, '7').slice(0, 40)) { const v = parseInt(char, 16); const w = 1 + (v & 3); path += `M${x} 0h${w}v40h-${w}z`; x += w + 1 + (v >> 2); }
  return `<svg class="barcode" viewBox="0 0 ${x} 40" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>`;
}

function race({ previous, current, basis }) {
  const sum = item => { let n = 0; return item.ribbon.months.map(m => m.state === 'future' ? null : (n += m.count ?? 0)).filter(n => n !== null); };
  const a = sum(previous), b = sum(current), max = Math.max(1, ...a, ...b);
  const draw = list => { const p = [0, ...list].map((v, i) => [20 + i / 12 * 330, 285 - v / max * 250]); return { d: `M${p.map(q => q.map(n => n.toFixed(1)).join(' ')).join('L')}`, end: p.at(-1) }; };
  const [x, y] = [draw(a), draw(b)];
  const values = basis === 'incoming' ? [previous.incomingTransfers, current.incomingTransfers] : [previous.txCount, current.txCount];
  return { values, svg: `<svg class="race" viewBox="0 0 375 320" aria-hidden="true"><path class="grid" d="M20 285H350M20 201H350M20 118H350M20 35H350"/>
    <path class="area" d="${y.d}L${y.end[0].toFixed(1)} 285L20 285Z"/><path class="run old" pathLength="1" d="${x.d}"/><path class="run new" pathLength="1" d="${y.d}"/>
    <circle class="head old" cx="${x.end[0]}" cy="${x.end[1]}" r="8"/><circle class="head new" cx="${y.end[0]}" cy="${y.end[1]}" r="12"/><text x="20" y="312">Jan</text><text x="350" y="312" text-anchor="end">Dec</text></svg>` };
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const tideDay = format({ day: 'numeric', month: 'long' });

// The year's balance drawn as water: softened into a swell, with lines that follow the surface like Tydro's own waves.
function water({ supply, debt, peak }) {
  const known = supply.filter(v => v !== null).length, W = 400, crest = 318, floor = 486, steps = 64;
  const soft = list => Array.from({ length: steps + 1 }, (_, n) => {
    const at = n / steps * (known - 1); let sum = 0, weight = 0;
    for (let i = 0; i < known; i++) { const w = Math.exp(-(((i - at) / 1.9) ** 2)); sum += list[i] * w; weight += w; }
    return sum / weight;
  });
  const high = soft(supply), top = Math.max(...high) || 1, low = soft(debt).map(v => v / peak);
  const ripple = n => Math.sin(n * .62) * 3.2 + Math.sin(n * .27 + 1) * 3;
  const surface = high.map((v, n) => [n / steps * W, floor - v / top * (floor - crest) + ripple(n)]), loan = low.map((v, n) => [n / steps * W, 560 - v * 130 + ripple(n + 5)]);
  const curve = (list, drop = 0, flat = 0) => list.map(([x, y], n) => `${n ? 'L' : 'M'}${x.toFixed(1)} ${(y + drop + (floor - y) * flat).toFixed(1)}`).join('');
  const close = `L${W} 900L0 900Z`, [x, y] = surface[high.indexOf(Math.max(...high))];
  return `<div class="sea" aria-hidden="true"><svg class="water" viewBox="0 0 400 600" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sea" gradientUnits="userSpaceOnUse" x1="0" y1="300" x2="0" y2="590"><stop offset="0" stop-color="#b9d3d8"/><stop offset=".45" stop-color="#718d86"/><stop offset=".85" stop-color="#2e312a"/></linearGradient></defs>
    <g class="swell"><path d="${curve(surface)}${close}" fill="url(#sea)"/>${[1, 2, 3, 4, 5, 6].map(i => `<path class="contour" style="--i:${i}" d="${curve(surface, i * 19, i * .1)}"/>`).join('')}${Math.max(...low) > 0 ? `<path class="loan" d="${curve(loan)}${close}"/>` : ''}<path class="surface" d="${curve(surface)}"/></g></svg>
    <i class="buoy" aria-hidden="true" style="--x:${(Math.min(W - 36, Math.max(36, x)) / W).toFixed(4)};--y:${(y / 600).toFixed(4)}"><b></b></i></div>`;
}

const LOGOS = {
  '0x2d270e6886d130d724215a266106e6832161eaed': 'usdc.png', '0xf1815bd50389c46847f0bda824ec8da914045d14': 'usdc.png', '0x0200c29006150606b650577bbe7b6248f58470c1': 'usdt0.png',
  '0x1217bfe6c773eec6cc4a38b5dc45b92292b6e189': 'ousdt.jpg', '0xe343167631d89b6ffc58b88d6b7fb0228795491d': 'usdg.png', '0x80eede496655fb9047dd39d9f418d5483ed600df': 'frxUSD.png',
  '0xfc421ad3c883bf9e7c4f42de845c4e4405799e73': 'gho.png', '0x4200000000000000000000000000000000000006': 'weth.png', '0xa3d68b74bf0528fdd07263c60d6488749044914b': 'weETH.png',
  '0x73e0c0d45e048d25fc26fa3159b0aa04bfa4db98': 'kBTC.png', '0xae4efbc7736f963982aacb17efa37fcbab924cb3': 'solvBTC.png', '0xc99f5c922dae05b6e2ff83463ce705ef7c91f077': 'xSolvBTC.png',
  '0xd3c8da379d71a33bfee8875f87ac2748beb1d58d': 'uniBTC.png', '0xa161132371c94299d215915d4cbc3b629e2059be': 'brBTC.png', '0x0606fc632ee812ba970af72f8489baaa443c4b98': 'anita.png',
  '0x0c5e2d1c98cd265c751e02f8f3293bc5764f9111': 'shroomy.jpg', '0xd642b49d10cc6e1bc1c6945725667c35e0875f22': 'purple.png', '0x20c69c12abf2b6f8d8ca33604dd25c700c7e70a5': 'cat.png',
  '0x2a1bce657f919ac3f9ab50b2584cfc77563a02ec': 'ak47.webp', '0x3d63825b0d8669307366e6c8202f656b9e91d368': 'wgc.png', '0x71052bae71c25c78e37fd12e5ff1101a71d9018f': 'link.png',
  '0xf50258d3c1dd88946c567920b986a12e65b50dac': 'xaut.png', '0x53ad50d3b6fcacb8965d3a49cb722917c7dae1f3': 'ACRED.png',
};
const ASSET_TONES = ['#7a45e6', '#1c1c20', '#9566f7', '#4c1fb3', '#0f7a57', '#3d3d42'];
export function coinAssets(report) {
  return (report.topAssets ?? []).filter(row => row.kind === 'ERC-20' && !isReceipt(row.address) && (row.symbol || LOGOS[row.address.toLowerCase()])).slice(0, 6).map((row, i) => {
    const file = LOGOS[row.address.toLowerCase()];
    return { symbol: row.symbol ?? (file.startsWith('usdt0') ? 'USDT0' : file.split('.')[0]), count: row.count, tone: ASSET_TONES[i], logo: file ? asset(`logo/${file}`) : null };
  });
}

export const X = '<svg viewBox="0 0 24 24" aria-label="X" role="img"><path fill="currentColor" d="M18.24 2.25h3.31l-7.23 8.26L22.83 21.75h-6.66l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23ZM17.08 19.77h1.83L7.08 4.13H5.12Z"/></svg>';

/** The story adapts to the wallet: a chapter exists only when its data does. */
// Width of a share and its % sign, in the digit widths .mega is sized by: a point is narrow, the sign is wide.
const percentWidth = share => ([...String(share)].reduce((sum, c) => sum + (c === '.' ? .45 : 1), 0) + 1.6).toFixed(2);
const heart = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 20.500C9.500 18.500 3 14.500 3 8.800 3 5.800 5.200 4 7.500 4c2 0 3.500 1.200 4.500 3 1-1.800 2.500-3 4.500-3C18.800 4 21 5.800 21 8.800c0 5.700-6.500 9.700-9 11.700z"/></svg>';
/** Next to the wallet on the opening chapter, once the wallet has minted. */
export const GIVEN_CHIP = `<span class="chip given">${heart}Fights childhood cancer</span>`;

export function buildChapters(report, { comparison, gallery = [], nado = null, ranks = null, given = null, mintOpen = false, raised = '', shared = false } = {}) {
  // A wallet that minted gave to St. Jude: its story says so from the first chapter.
  const gave = given && /^[1-9]\d*$/.test(given.totalWei) ? `${(Number(BigInt(given.totalWei)) / 1e18).toLocaleString('en-US', { maximumFractionDigits: 4 })} ETH` : '';
  // Nado and Tydro standings live in their own chapters, never on the final card.
  const standing = (top, what, delay) => Number.isFinite(top) && top > 0 ? `<p class="standing rise" style="--d:${delay}s"><b>Top ${top}%</b><span>${what}</span></p>` : '';
  const list = [];
  const add = (id, label, tone, content) => list.push({ id, label, tone, seconds: 7, ...content });
  const { txCount: tx, txComplete } = report, counted = txCounted(report);
  // With a very busy wallet only the latest transactions are read one by one. Counts and days stay exact.
  const seen = !txComplete && Number.isSafeInteger(report.txSeen) && report.txSeen < tx ? report.txSeen : null;
  // Without an exact count, the first day, the calendar and the biggest day would only describe the latest transactions read.
  const persona = personaOf(report);
  // Both versions are in the page, so hiding the address never restarts the chapter.
  const wallet = report.demo ? 'Demo wallet' : report.hidden ? 'Hidden wallet' : `<span class="who"><span>${html(shortAddress(report.address))}</span><span>Hidden wallet</span></span>`;

  add('opening', 'Your year', 'light', { gl: 'opening', seconds: 6,
    front: `<div class="top"><p class="static rise" style="--d:.9s"><span class="chip">${wallet}</span>${gave ? GIVEN_CHIP : ''}</p></div><div class="bottom centre"><h1>${lines(['Your year', 'on Ink.'], 1)}</h1>${report.opening && counted ? note(`It started ${dayMonth(report.opening.timestamp)}${report.opening.app ? ` with ${html(report.opening.app)}` : ''}.`, 1.5) : ''}</div>` });

  if (tx > 0) {
    const shown = Math.min(tx, 420);
    add('marbles', 'Transactions', 'light', { gl: 'marbles', data: { count: tx },
      front: `<div class="top"><h1><span class="lead">${lines(['You sent'])}</span>${atLeast(counted)}<strong class="mega" style="${fit(number(tx), 3)}">${roll(tx)}</strong><span class="lead">${lines([`${s(tx, 'transaction')}.`], .5)}</span></h1>${tx > shown ? '' : note(tx === 1 ? 'Here it is.' : 'One ball each.', 1.1)}</div>` });
  }
  if (tx > 1 && counted && report.daily && report.peakDay) {
    const until = Math.ceil((report.end - report.start) / DAY);
    add('city', 'Active days', 'light', { gl: 'city', data: { daily: report.daily, until, peak: (report.peakDay.timestamp - report.start) / DAY },
      front: `<div class="top"><h1><strong class="huge">${roll(report.activeDays)}</strong><span class="lead">${lines([`active ${s(report.activeDays, 'day')}`], .4)}</span></h1></div><div class="bottom">${note('One tower per day. Taller means busier.', 1.2)}</div>` });
  }
  if (tx > 2 && counted && report.peakDay?.count > 1) {
    const { timestamp, count } = report.peakDay, date = new Date(timestamp);
    const pages = [9, 6, 4, 2, 1].map(back => new Date(timestamp - back * DAY));
    const page = (d, i = 0, last = false) => `<div class="page${last ? ' last' : ''}" style="--i:${i};--d:${(.25 + i * .2).toFixed(2)}s"><span>${monthName(d)}</span><b>${d.getUTCDate()}</b><span>${weekday(d)}</span></div>`;
    add('day', 'Biggest day', 'light', { front: `<div class="top"><h1>${lines(['One day', 'stood out.'])}</h1></div><div class="calendar" role="img" aria-label="${weekday(date)} ${date.getUTCDate()} ${monthName(date)}">${page(date, 0, true)}${pages.map((d, i) => page(d, i)).reverse().join('')}<u></u><u></u></div>
      <div class="bottom"><p class="figure rise" style="--d:1.6s"><strong>${number(count)}</strong> transactions in 24 hours</p></div>` });
  }
  if (report.streak > 1) add('chain', 'Streak', 'dark', { gl: 'chain', data: { days: report.streak },
    front: `<div class="top"><h1>${atLeast(counted)}<strong class="mega" style="--len:3">${roll(report.streak)}</strong><span class="lead">${lines(['days in a row.'], .5)}</span></h1>${report.streakStart ? note(`${dayMonth(report.streakStart)} → ${dayMonth(report.streakEnd)}`, 1) : ''}</div>` });
  if (tx >= 5 && report.hours) {
    const dial = clock(report.hours), [part, title] = daypart(dial.peak);
    add('clock', 'Your hour', part === 'night' || part === 'evening' ? 'dark' : 'light', { variant: part,
      front: `<div class="sky" aria-hidden="true"><i class="orb"></i>${Array.from({ length: 34 }, (_, i) => `<s style="left:${(i * 61.8) % 100}%;top:${(i * 37.3) % 72}%;--d:${(i % 9) * .4}s"></s>`).join('')}</div><div class="top"><h1>${lines([title])}</h1></div>${dial.svg}
        <div class="bottom"><p class="figure rise" style="--d:1.5s"><strong>${String(dial.peak).padStart(2, '0')}:00</strong> is your peak hour, UTC</p></div>` });
  }
  // An approval only prepares the next call, so it stays out of the mix.
  const actions = (report.actions ?? []).filter(row => row.key !== 'approve');
  const acted = actions.reduce((sum, row) => sum + row.count, 0);
  const top = actions.filter(row => row.key !== 'other').slice(0, 5).map(row => ({ ...row, label: ACTIONS[row.key] }));
  if (acted >= 5 && top.length > 1) {
    const word = /^(gm|earn|nft)$/.test(top[0].key) ? top[0].label : top[0].label.toLowerCase();
    add('mix', 'Your mix', 'light', { sound: { rows: top.length }, front: `<div class="top"><h1>${lines(top[0].count * 2 > acted ? ['Your ink is', `mostly ${word}.`] : ['Your ink leans', `to ${word}.`])}</h1></div>${vials(top, acted)}<div class="bottom">${note(seen ? `Share of your latest ${number(seen)} calls, approvals aside` : 'Share of your calls, approvals aside', 1.5)}</div>` });
  }
  const apps = (report.apps ?? []);
  if (apps.length && apps[0].count > 1) {
    const label = row => row.name ?? (report.hidden ? 'Unnamed app' : shortAddress(row.address));
    const short = name => [...name].length > 16 ? `${[...name].slice(0, 15).join('').trimEnd()}…` : name;
    add('vinyl', 'On repeat', 'light', { seconds: 8, front: `<div class="top"><h1>${lines(['On repeat'])}</h1>${seen ? note(`In your latest ${number(seen)} transactions`, .7) : ''}</div><div class="deck" aria-hidden="true"><div class="disc"><div class="label"><span style="${fit(short(label(apps[0])), 6)}">${html(short(label(apps[0])))}</span><small>${number(apps[0].count)} plays</small></div></div><div class="shine"></div><div class="arm"><i></i></div></div>
      <ol class="tracks">${apps.map((row, i) => `<li class="rise" style="--d:${(.8 + i * .12).toFixed(2)}s"><span>${html(label(row))}</span><b>${number(row.count)}</b></li>`).join('')}</ol>` });
  }
  // First visits are only known when the whole season was read.
  const stamps = tx > 0 && txComplete ? (report.stamps ?? []) : [];
  if (stamps.length > 2) {
    const shown = stamps.slice(0, 6).sort((a, b) => a.first - b.first);
    add('passport', 'Passport', 'light', { sound: { stamps: shown.length }, front: `<div class="top"><h1><strong class="huge">${roll(report.contracts)}</strong><span class="lead">${lines([`${s(report.contracts, 'contract')} visited`], .4)}</span></h1></div>
      <div class="passport"><header><b>INK</b><span>${wallet}</span></header><ul>${shown.map((row, i) => `<li style="--d:${(.75 + i * .26).toFixed(2)}s;${fit(row.name, 5)}"><strong>${html([...row.name].length > 14 ? `${[...row.name].slice(0, 13).join('')}…` : row.name)}</strong><span>${dayMonth(row.first)}</span></li>`).join('')}</ul></div>
      <div class="bottom">${note('Stamped on your first visit this year', 2.4)}</div>` });
  }
  const assets = coinAssets(report);
  if (assets.length) add('coins', 'Tokens', 'dark', { gl: 'coins', data: { assets },
    front: `<div class="top"><h1>${atLeast(report.transfersComplete)}<strong class="huge">${roll(report.tokens)}</strong><span class="lead">${lines([s(report.tokens, 'token')], .4)}</span></h1></div><div class="bottom centre"><p class="figure rise" style="--d:1.3s"><strong>${html(assets[0].symbol)}</strong> moved most, ${number(assets[0].count)} ${s(assets[0].count, 'time')}</p></div>` });
  if (nado) {
    const total = dollars(nado.volume), brand = '<i class="wordmark nado" role="img" aria-label="Nado"></i>';
    const tape = (nado.months ?? []).map((month, i) => month.volume ? `${MONTHS[i]} ${dollars(month.volume)}` : '').filter(Boolean).join('<b>-</b>');
    add('nado', 'Nado', 'light', { gl: 'tornado', data: { weeks: nado.weeks }, seconds: 8, veil: 'dots',
      front: `<div class="top">${brand}<h1><strong class="mega pop" style="--len:${Math.max(5, total.length) + .7}">${total}</strong><span class="mono rise" style="--d:.6s">Traded in ${YEAR}</span></h1>${standing(ranks?.nado, 'Nado points', .9)}</div>
        <div class="bottom">${tape ? `<div class="tape" aria-hidden="true"><p>${`<span>${tape}<b>-</b></span>`.repeat(4)}</p></div>` : ''}<dl class="cells rise" style="--d:1.5s"><div><dd>${number(nado.fills)}</dd><dt>${s(nado.fills, 'Fill')}</dt></div><div><dd>${number(nado.days)}</dd><dt>${s(nado.days, 'Day')}</dt></div><div><dd>${dollars(nado.best.volume)}</dd><dt>Best day, ${dayMonth(nado.best.timestamp)}</dt></div></dl></div>` });
    const maker = nado.months?.reduce((sum, month) => sum + month.maker, 0) ?? 0, orders = maker + (nado.months?.reduce((sum, month) => sum + month.taker, 0) ?? 0);
    if (orders >= 10) {
      const made = maker * 2 >= orders, most = Math.max(...nado.months.flatMap(month => [month.maker, month.taker]));
      const percent = Math.round((made ? maker : orders - maker) / orders * 100);
      const bar = value => value ? Math.max(.03, Math.sqrt(value / most)).toFixed(3) : 0;
      add('book', 'Maker or taker', 'dark', { veil: 'candles', sound: { rows: 12 },
        front: `<div class="top">${brand}<h1>${lines(made ? ['You make', 'the market.'] : ['You take', 'the market.'])}</h1></div>
          <div class="ladder" aria-hidden="true"><p><span>Maker</span><span></span><span>Taker</span></p>${nado.months.map((month, i) => `<p style="--d:${(.35 + i * .07).toFixed(2)}s"><span style="--w:${bar(month.maker)}">${month.maker ? number(month.maker) : ''}</span><b>${MONTHS[i]}</b><span style="--w:${bar(month.taker)}">${month.taker ? number(month.taker) : ''}</span></p>`).join('')}</div>
          <div class="bottom"><p class="figure rise" style="--d:1.5s"><strong class="${made ? 'bid' : 'ask'}">${percent}%</strong> of your fills were ${made ? 'maker' : 'taker'}</p></div>` });
    }
  }
  const tydro = readTydro(report.tydro);
  if (tydro) {
    const brand = '<i class="wordmark tydro" role="img" aria-label="Tydro"></i>', total = dollars(tydro.supplied), sum = tydro.assets.reduce((n, row) => n + row.value, 0);
    add('tydro', 'Tydro', 'dark', { gl: 'ribbons', data: { shares: tydro.assets.map(row => row.value / sum) }, seconds: 8, veil: 'tide',
      front: `<div class="top">${brand}<h1>${atLeast(report.transfersComplete)}<strong class="mega pop" style="--len:${Math.max(5, total.length)}">${total}</strong><span class="lead">${lines(['set in motion.'], .5)}</span></h1>${standing(ranks?.tydro, 'Tydro points', 1)}</div>
        <div class="bottom"><ul class="streams rise" style="--d:1.6s">${tydro.assets.map(row => `<li><b>${html(row.symbol)}</b>${dollars(row.value)}</li>`).join('')}</ul><p class="mono rise" style="--d:1.9s">Supplied this year, at today’s prices</p></div>` });
    if (tydro.tide && report.transfersComplete) {
      const { tide } = tydro, extras = [tydro.earned >= .01 ? `<div><dd>${usd(tydro.earned)}</dd><dt>Interest earned</dt></div>` : '', tydro.borrowed >= 1 ? `<div><dd>${dollars(tydro.borrowed)}</dd><dt>Borrowed</dt></div>` : '', `<div><dd>${number(tydro.moves)}</dd><dt>${s(tydro.moves, 'Move')}</dt></div>`].filter(Boolean);
      add('tide', 'High tide', 'light', { seconds: 8, veil: 'wash',
        front: `<div class="top">${brand}<h1>${lines([`High tide,`, `${tideDay(tide.timestamp)}.`])}</h1><p class="crest rise" style="--d:.7s">${dollars(tide.peak)}<small class="mono">in Tydro that day</small></p></div>${water(tide)}
          <div class="bottom"><dl class="cells rise" style="--d:1.8s">${extras.join('')}</dl></div>` });
    }
  }
  if (report.receivedNftTransfers > 0 && gallery.length) {
    const pieces = gallery;
    const column = (offset, n) => { const set = Array.from({ length: 7 }, (_, i) => pieces[(i * 3 + offset) % pieces.length]); return `<div class="col" style="--k:${n}">${[...set, ...set].map(item => `<img src="${html(item.src)}" alt="" draggable="false">`).join('')}</div>`; };
    add('gallery', 'NFTs', 'dark', { front: `<div class="wall" aria-hidden="true">${[0, 1, 2].map(i => column(i, i)).join('')}</div><div class="bottom"><h1>${atLeast(report.transfersComplete)}<strong class="huge">${roll(report.receivedNftTransfers)}</strong><span class="lead">${lines([`${s(report.receivedNftTransfers, 'NFT')} in.`], .4)}</span></h1>${note(`From ${number(report.receivedCollections)} ${s(report.receivedCollections, 'collection')}`, 1)}</div>` });
  }
  if (tx > 0 && (report.feeUsd != null || report.gasWei > 0n)) {
    const rows = [['Transactions', number(tx)], ...(seen ? [['Itemised', `latest ${number(seen)}`]] : []), ['Contracts used', number(report.contracts)], ...(report.failed ? [['Failed', number(report.failed)]] : []), ...(report.valueWei && report.valueWei !== '0' ? [['ETH sent', eth(report.valueWei)]] : []), ['Gas', `${eth(report.gasWei, 6)} ETH`]];
    const total = report.feeUsd != null ? usd(report.feeUsd) : eth(report.gasWei, 5), unit = report.feeUsd != null ? '' : '<small>ETH</small>';
    add('receipt', 'Gas', 'light', { seconds: 8, front: `<div class="top"><h1>${lines(report.feeUsd != null && report.feeUsd < 25 ? ['A year of gas.', 'That’s it.'] : ['A year of gas.'])}</h1></div><div class="printer"><i aria-hidden="true"></i><div class="slot"><div class="receipt"><header><b>INK</b><span>${YEAR} · ${wallet}</span></header><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl><p class="total"><span>Total${report.feeComplete ? '' : ' seen'}</span><strong style="--len:${[...total].length + (unit ? 1.8 : 0)}">${total}${unit}</strong></p>${barcode('4c1f9a07be25d83610fa7c42e9b5308d6a1ce274')}<small>${report.feeUsd != null ? 'At the ETH price of each day' : 'Network fees paid'}</small></div></div></div>` });
  }
  if (comparison?.comparable) {
    const chart = race(comparison), [before, now] = chart.values, unit = comparison.basis === 'incoming' ? 'transfers received' : 'transactions';
    if (before > 0 && now > 0) {
      const ratio = now / before, title = ratio >= 2 ? [`${ratio.toFixed(ratio < 10 ? 1 : 0).replace('.0', '')}× your`, '2025.'] : ratio > 1.03 ? [`Up ${Math.round((ratio - 1) * 100)}%`, 'on 2025.'] : ratio >= .97 ? ['Right on', 'your 2025 pace.'] : ['2025 still', 'has the lead.'];
      add('race', '2025 vs 2026', 'light', { front: `<div class="top"><h1>${lines(title)}</h1></div>${chart.svg}<div class="bottom"><dl class="versus rise" style="--d:1.6s"><div><dt>2025</dt><dd>${number(before)}</dd></div><div><dt>2026</dt><dd>${number(now)}</dd></div></dl>${note(`${unit[0].toUpperCase()}${unit.slice(1)}, same dates`, 1.8)}</div>` });
    }
  }
  if (tx > 0) {
    const used = new Set([...(report.stamps ?? []), ...apps].map(row => row.name));
    const places = TRENDING.top.map(([app]) => ({ name: app, yours: used.has(app) })), yours = places.filter(row => row.yours).length;
    add('podium', 'All of Ink', 'light', { gl: 'podium', data: { places },
      front: `<div class="top"><h1>${lines(['Meanwhile,', 'all over Ink.'])}</h1><p class="visually-hidden">${places.map((row, i) => `${i + 1}. ${row.name}`).join(', ')}</p></div><div class="bottom centre"><p class="figure rise" style="--d:2s">${yours === places.length ? 'You used all three.' : yours ? `You used ${places.filter(row => row.yours).map(row => row.name).join(' and ')}.` : 'You went your own way.'}</p><p class="fine rise" style="--d:2.2s">Known apps by wallets, sampled in ${YEAR}</p></div>` });
  }
  const share = rankOf(report);
  if (share !== null) add('summit', 'Rank', 'dark', { gl: 'summit', data: { share },
    front: `<div class="top"><h1><span class="lead">${lines(['Top'], 1.4)}</span><strong class="mega late" style="--len:${percentWidth(share)}">${share}%</strong></h1>${note('of wallets active on Ink this year', 1.9)}</div><div class="bottom"><p class="fine rise" style="--d:2.3s">Estimate by transactions sent</p></div>` });
  add('persona', 'Your type', 'light', { gl: 'persona', data: { seed: persona.seed }, seconds: 8,
    front: `<div class="top"><p class="static rise" style="--d:.2s"><span class="chip">You are</span></p></div><div class="emblem"><img src="${asset(`emblems/${persona.id}.webp`)}" width="900" height="900" alt=""></div><div class="bottom centre"><h1 class="name" style="--len:${persona.title.length}">${lines([persona.title], .7)}</h1>${note(persona.line, 1.1)}</div>` });
  const offer = mintOpen ? 'Mint to fight cancer' : 'Mint NFT · Soon', mint = `<button type="button" class="give-link" data-action="mint-options">${heart}<span class="mint-offer">${offer}</span></button>`;
  // The offer comes before the card, so a confirmed gift is already on it when it is shared.
  if (!shared && !report.hidden) add('mint', 'Fight cancer', 'dark', { seconds: 0, back: '<div class="snow"></div>',
    front: `<div class="top centre"><p class="cause rise" style="--d:.15s">${heart}${gave ? 'Thank you' : 'This holiday season'}</p><h1>${lines(['Mint it.', 'Fight cancer.'], .3)}</h1>${note(gave ? `You gave ${gave} to St. Jude to fight childhood cancer.${raised ? ` ${raised}.` : ''}` : `100% of mint fees go to St. Jude to fight childhood cancer.${raised ? ` ${raised}.` : ''}`, .9)}</div><div class="nft"><div id="mint-card"></div></div><div class="bottom finale"><button type="button" class="button give rise" style="--d:1.3s" id="mint-cta" data-action="mint-options">${offer}</button><div class="extras"><button type="button" data-action="next">Not now</button><a href="/2026/donations">See all the proof</a></div></div>` });
  add('share', shared ? 'The card' : 'Your card', 'light', { seconds: 0, front: `<div class="top"><h1>${lines([shared ? 'A year on Ink.' : 'Show it off.'])}</h1></div><div class="card-preview" id="card-preview"><p>Preparing your card…</p></div><div class="bottom finale">${shared
    ? `<div class="goo"><button type="button" class="button solid" data-action="reset">Get yours</button><button type="button" class="button" data-action="replay">Watch</button></div><div class="extras"><button type="button" data-action="share-options">Share</button>${report.hidden ? '' : mint}</div>`
    : `<div class="goo"><a class="button solid" data-action="x" href="https://x.com/intent/post">${X}Post</a><button type="button" class="button" data-action="send">Save image</button></div>${report.demo || report.hidden ? '' : '<button type="button" class="switch card-privacy" role="switch" data-action="private" aria-checked="false">Hide my address</button>'}<div class="extras"><button type="button" data-action="share-options">Edit card</button>${mint}</div>`}</div>` });
  return list;
}
