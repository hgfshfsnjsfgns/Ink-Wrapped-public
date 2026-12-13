import { shortAddress } from './season.js';
import { getMemories, getRibbon } from './memories.js';
import { personaOf, rankOf } from './persona.js';
import { NADO, TYDRO } from './brands.js';
import { logoShapes } from './logo.js';
import { charities } from './charities.js';
import { proudRank } from './nado.js';

const LOGO = [512, 512, null];

export const FORMATS = Object.freeze({
  portrait: Object.freeze({ label: 'Story', width: 1080, height: 1920 }),
  square: Object.freeze({ label: 'Square', width: 1080, height: 1080 }),
  landscape: Object.freeze({ label: 'Wide', width: 1200, height: 630 }),
});
const THEMES = {
  ink: { ground: '#09080b', type: '#ffffff', dim: '#bcaeea', accent: '#9e70ff', title: "Satoshi, 'Plus Jakarta Sans', Arial, sans-serif", weight: 700, tracking: -.035, mono: "'Departure Mono', monospace", letter: .64, mark: LOGO, tall: 1.14 },
  nado: { ground: '#ededed', type: '#17171a', dim: '#5f5f66', accent: '#12a34a', title: "Inter, Arial, sans-serif", weight: 600, tracking: -.05, mono: "'IBM Plex Mono Medium', monospace", letter: .6, mark: NADO, tall: .72 },
  tydro: { ground: '#2b2f27', type: '#e4eadf', dim: '#b3bdac', accent: '#b9d3d8', title: "'Newsreader 16pt', Georgia, serif", weight: 500, tracking: -.03, mono: "'IBM Plex Mono Medium', monospace", letter: .6, mark: TYDRO, tall: 1.06 },
};
let theme = THEMES.ink;
// The rendered mark (a PNG or WebP data URL) when the caller has it; the traced outline otherwise.
let picture = null;
const isPicture = value => typeof value === 'string' && /^data:image\/(?:png|webp);base64,[\w+/]+=*$/.test(value);
const INITIALS = 'JFMAMJJASOND';

export function escapeSvg(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
function rect(x, y, w, h, color, radius = 0, opacity = 1) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}/>`;
}
const round = value => +value.toFixed(2);
function type(value, x, y, size, { weight = theme.weight, fill = theme.type, anchor = 'start', tracking = 0, opacity = 1, mono = false } = {}) {
  if (mono) { weight = theme.mono.startsWith("'Dep") ? 400 : 500; tracking = 0; }
  return `<text x="${x}" y="${y}" font-family="${mono ? theme.mono : theme.title}" font-size="${size}" font-weight="${weight}" fill="${fill}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''} text-anchor="${anchor}" letter-spacing="${tracking}">${escapeSvg(value)}</text>`;
}

// A conservative advance estimate keeps both rasterizers within the same line breaks.
function advance(value, bold = false) {
  let width = 0;
  for (const char of String(value).normalize('NFC')) {
    if (/\s/.test(char)) width += .29;
    else if (/[ilI.,:;'!|]/.test(char)) width += .30;
    else if (/[ftjr()]/.test(char)) width += .43;
    else if (/[wmMW@%&]/.test(char)) width += .94;
    else if (/[A-Z0-9]/.test(char)) width += .72;
    else if (char.codePointAt(0) > 0x2fff) width += 1.02;
    else width += .62;
  }
  return width * (bold ? 1.04 : 1);
}
function oneLine(value, x, y, maxWidth, initial, options = {}) {
  const size = Math.min(initial, maxWidth / Math.max(options.mono ? [...String(value)].length * theme.letter : advance(value, (options.weight ?? theme.weight) >= 700), 1));
  return type(value, x, y, +size.toFixed(2), options);
}
function linesFor(text, width, size, bold, mono = false) {
  const words = String(text).trim().split(/ +/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && (mono ? [...next].length * theme.letter : advance(next, bold)) * size > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
function typeBlock(value, x, top, width, height, initial, { fill = theme.type, weight = theme.weight, maxLines = 2, tracking = 0, leading = 1.1, mono = false } = {}) {
  let size = initial;
  for (; size > 1; size--) {
    const lines = linesFor(value, width, size, weight >= 700, mono);
    if (lines.length > maxLines || lines.length * size * leading > height || (mono && lines.some(row => [...row].length * theme.letter * size > width))) continue;
    return lines.map((line, i) => oneLine(line, x, +(top + size + i * size * leading).toFixed(2), width, size, { weight, fill, tracking: round(tracking * size), mono })).join('');
  }
  return '';
}

// A share card belongs to a wallet that gave: it says so. The NFT keeps the cause alone, the same on every token.
function charityMark(support, given = true) {
  if (support?.confirmed !== true || typeof support.charityName !== 'string' || !support.charityName.trim()) return null;
  if (typeof support.donationWei !== 'string' || !/^[1-9]\d{0,77}$/.test(support.donationWei)) return null;
  // A charity with a known cause says the cause: it is what people recognise and share.
  const name = support.charityName.trim(), cause = charities.find(charity => charity.name === name)?.cause;
  return { label: cause ? `${given ? 'DONATED TO FIGHT' : 'FIGHTING'} ${cause.toUpperCase()}` : 'SUPPORTS', name };
}
const EDITION = 'Second edition';
// The edition follows the name when there is room for it.
function brand(x, y, size, year, limit, small, tail = EDITION, tailFill = theme.dim) {
  // Ink Wrapped's own mark in its colours; a partner's mark in the card's ink.
  const [w, h, path] = theme.mark, tall = size * theme.tall, scale = tall / h, own = theme.mark === LOGO, name = `Ink Wrapped ${year}`, letter = size * (own ? .56 : .5);
  const left = x + w * scale + size * .34, after = round(left + advance(name, theme.weight >= 700) * letter + size * .3), line = round(y + size * .72);
  const shape = own ? (picture ? `<image href="${picture}" width="512" height="512"/>` : logoShapes()) : `<path d="${path}" fill="${theme.type}" fill-rule="evenodd"/>`;
  return `<g transform="translate(${x} ${round(y + (size - tall) / 2)}) scale(${scale.toFixed(5)})">${shape}</g>${type(name, round(left), line, letter, { fill: own ? theme.type : theme.dim, tracking: -size * .01 })}${limit ? oneLine(tail, after, line, limit - after, small, { fill: tailFill, mono: true }) : ''}`;
}
const identity = (d, right, y, width, size) => { const text = [d.identity, d.status].filter(Boolean).join(' · '); return text ? oneLine(text, right, y, width, size, { anchor: 'end', mono: true, fill: theme.dim }) : ''; };
// The picture fills the card and keeps a calm area for the words. Without it, the mark stands in.
function backdrop(d, width, height) {
  if (d.art) return `<image href="${escapeSvg(d.art)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>`;
  const size = Math.min(width, height) * .44, left = width > height ? width * .76 - size / 2 : (width - size) / 2, top = width > height ? (height - size) / 2 : height * .27 - size / 2;
  return `<g transform="translate(${round(left)} ${round(top)}) scale(${round(size / 512)})">${logoShapes()}</g>`;
}
function charityBand(mark, x, y, width, height, right = false) {
  if (!mark) return '';
  const size = height * .52, gap = height * 1.02, name = height * .37, wide = Math.min(width, Math.max(advance(mark.name, true) * name, mark.label.length * height * .2 * theme.letter) * .97 + gap + height * .4), at = right ? x + width - wide : x, left = round(at + gap);
  return `<g class="charity-mark">${rect(round(at), y, round(wide), height, '#35df8d', height * .3)}<g transform="translate(${round(at + height * .32)} ${round(y + (height - size) / 2 + height * .02)}) scale(${round(size / 48)})"><path d="M24 43C19 39 4 29 4 16.500C4 9.500 9 5 15 5c4 0 7 2 9 5.500C26 7 29 5 33 5c6 0 11 4.500 11 11.500C44 29 29 39 24 43Z" fill="#000000"/></g>${type(mark.label, left, round(y + height * .37), round(height * .2), { fill: '#000000', mono: true })}${oneLine(mark.name, left, round(y + height * .74), wide - gap - height * .3, name, { fill: '#000000', tracking: round(name * -.01) })}</g>`;
}
function stats(d, x, y, width, initial) {
  const w = width / d.stats.length, room = w - initial * .36, size = Math.min(initial, ...d.stats.map(item => room / advance(item.value, theme.weight >= 700)));
  const small = Math.min(initial * .4, ...d.stats.map(item => Math.max(initial * .33, room / (item.label.length * theme.letter))));
  return d.stats.map(({ label, value }, i) => { const left = round(x + i * w);
    return `${type(value, left, round(y + initial * .8), round(size), { tracking: round(size * theme.tracking) })}${typeBlock(label, left, round(y + initial * 1.04), room, initial, small, { fill: theme.dim, maxLines: 2, mono: true, leading: 1.16 })}`; }).join('');
}
// A title, and the line that goes with a profile.
function headline(d, x, y, width, height, size, rows = 2) {
  const line = d.moment.id === 'persona' ? d.moment.detail : '';
  return `${typeBlock(d.moment.title, x - size * .04, y, width, line ? size * 1.1 : height, size, { tracking: theme.tracking, leading: 1.02, maxLines: line ? 1 : rows })}${line ? typeBlock(line, x, round(y + size * 1.14), width, size * .5, size * .25, { fill: theme.dim, weight: 500, maxLines: 1 }) : ''}`;
}
// Partner cards show their own weeks. Every other card shows the months on Ink.
function weeks(list, x, y, width, height) {
  const step = width / list.length, w = round(step * .62), top = Math.max(...list);
  return `<g class="weeks">${list.map((value, i) => { const h = Math.max(3, value * height); return rect(round(x + i * step), round(y + height - h), w, round(h), value && value === top ? theme.accent : theme.type, round(w * .2), value ? 1 : .3); }).join('')}</g>`;
}
function months(d, x, y, width, height, labels = true) {
  if (Array.isArray(d.moment.art) && d.moment.art.length > 12) return weeks(d.moment.art, x, y, width, height);
  const max = Math.max(1, ...d.ribbon.months.map(m => m.count ?? 0)), step = width / 12, size = Math.min(step * .3, 22), full = labels ? height - size * 1.7 : height, w = Math.min(step * .46, full * .38);
  return `<g class="months">${d.ribbon.months.map(({ count, state }, i) => {
    const h = count ? Math.max(w * .3, full * count / max) : w * .2, left = x + i * step + (step - w) / 2, faint = state === 'future' || count === null;
    return `${rect(round(left), round(y + full - h), round(w), round(h), d.ribbon.peaks.includes(i) ? theme.accent : theme.type, round(Math.min(w * .24, h / 2)), faint ? .14 : count ? 1 : .3)}${labels ? type(INITIALS[i], round(left + w / 2), round(y + height), size, { mono: true, fill: theme.dim, anchor: 'middle' }) : ''}`;
  }).join('')}</g>`;
}
// Every shared picture says where it comes from, so whoever sees it can make their own.
const SITE = 'ink-wrapped.com';
const address = (at, y, size, anchor = 'end') => type(SITE, at, y, size, { mono: true, fill: theme.accent, anchor });
function portrait(d) {
  const x = 72, w = 936;
  return `${brand(x, 1034, 60, d.year)}${type(EDITION, x + w, d.identity || d.status ? 1053 : 1074, 27, { anchor: 'end', mono: true, fill: theme.dim })}${identity(d, x + w, 1091, 470, 27)}${headline(d, x, 1112, w, 270, 176)}${stats(d, x, 1448, w, 80)}
    ${months(d, x, 1618, w, d.mark ? 60 : 140, !d.mark)}${charityBand(d.mark, x, 1704, w, 92)}${address(x, 1844, 28, 'start')}`;
}
function square(d) {
  const x = 52, w = 976;
  return `${brand(x, 588, 46, d.year, 670, 22)}${identity(d, x + w, 620, 480, 22)}${headline(d, x, 644, w, 176, 112)}${stats(d, x, 860, w, 54)}
    ${d.mark ? charityBand(d.mark, x, 960, w, 62) : months(d, x, 958, w, 50, false)}${address(x, 1050, 22, 'start')}`;
}
// X covers the lower left corner of a link preview with its title, so nothing that matters sits there.
function landscape(d) {
  const x = 50, w = 590;
  return `${brand(x, 40, 48, d.year, 670, 22, SITE, theme.accent)}${headline(d, x, 118, 616, 262, 124, 3)}${stats(d, x, 424, w, 58)}${charityBand(d.mark, 700, 28, 472, 72, true)}
    ${oneLine([d.identity, d.status].filter(Boolean).join(' · '), x, 588, w, 18, { fill: theme.dim, mono: true })}`;
}
// The NFT is one picture per person: their profile, their year day by day, their hours and their own figures.
const DAY = 86_400_000;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const whole = value => Number(value ?? 0).toLocaleString('en-US');
// Spelled out by hand: some engines write "Sept", others "Sep".
const onDay = value => { const day = new Date(value); return Number.isFinite(value) ? `${day.getUTCDate()} ${MONTH_NAMES[day.getUTCMonth()]}` : '—'; };
export function feesPaid(report) {
  const at = report.feeComplete === false ? '≥' : '', usd = Number(report.feeUsd);
  if (Number.isFinite(usd) && usd > 0) return `${at}$${usd >= 1 ? usd.toFixed(2) : usd >= .01 ? usd.toFixed(3) : usd.toPrecision(2)}`;
  const raw = String(report.gasWei ?? '').replace(/n$/, ''), eth = /^\d+$/.test(raw) ? Number(BigInt(raw)) / 1e18 : 0;
  return eth > 0 ? `${at}${eth >= .001 ? eth.toFixed(4) : eth.toPrecision(2)} ETH` : '—';
}
const peakOf = list => { const max = Math.max(0, ...(list ?? [])); return max ? list.indexOf(max) : -1; };
export function nftFigures(report) {
  const at = report.txComplete === false ? '≥' : '', topContract = report.topContracts?.[0]?.address;
  if (!report.txCount) {
    const month = peakOf(report.incomingMonths), arrival = report.firstNftReceived?.timestamp, asset = report.topAssets?.find(item => item?.symbol)?.symbol;
    return {
      stats: [
        { label: 'transfers received', value: whole(report.incomingTransfers) },
        { label: 'NFTs received', value: whole(report.receivedNftTransfers) },
        { label: 'collections', value: whole(report.receivedCollections) },
        { label: 'transactions sent', value: '0' },
      ],
      facts: [
        { label: 'First NFT', value: onDay(arrival) },
        { label: 'Most received', value: asset ?? '—' },
        { label: 'Busiest month', value: month >= 0 ? MONTH_NAMES[month] : '—' },
        { label: 'Fees paid', value: 'None' },
      ],
    };
  }
  return {
    stats: [
      { label: 'transactions', value: `${at}${whole(report.txCount)}` },
      { label: 'active days', value: whole(report.activeDays) },
      { label: 'longest streak', value: report.streak ? `${report.streak} ${report.streak === 1 ? 'day' : 'days'}` : '—' },
      report.receivedNftTransfers ? { label: 'NFTs received', value: whole(report.receivedNftTransfers) } : { label: 'contracts used', value: whole(report.contracts) },
    ],
    facts: [
      { label: 'First move', value: onDay(report.first) },
      { label: 'Favourite app', value: report.apps?.[0]?.name ?? (topContract ? shortAddress(topContract) : '—') },
      { label: 'Busiest month', value: Number.isInteger(report.peakMonth) && report.months?.[report.peakMonth] ? MONTH_NAMES[report.peakMonth] : '—' },
      { label: 'Fees paid', value: feesPaid(report) },
    ],
  };
}
// 53 weeks of 7 days, Monday on top. The busiest day is white and a line runs under the longest streak.
function yearGrid(r, x, y, width) {
  const daily = Array.isArray(r.daily) ? r.daily : [], offset = (new Date(r.start).getUTCDay() + 6) % 7;
  const pitch = width / Math.max(53, Math.ceil((daily.length + offset) / 7)), cell = round(pitch * .8), radius = round(cell * .28), max = Math.max(1, ...daily);
  const at = time => Number.isFinite(time) ? Math.floor((time - r.start) / DAY) : -1, elapsed = Math.ceil((r.end - r.start) / DAY);
  const peak = at(r.peakDay?.timestamp), run = r.streak > 1 ? [at(r.streakStart), at(r.streakEnd)] : null, column = i => round(x + Math.floor((i + offset) / 7) * pitch);
  const cells = daily.map((value, i) => {
    const left = column(i), top = round(y + (i + offset) % 7 * pitch);
    if (i >= elapsed) return rect(left, top, cell, cell, theme.type, radius, .05);
    if (!value) return rect(left, top, cell, cell, theme.type, radius, .11);
    if (i === peak) return rect(left, top, cell, cell, '#ffffff', radius);
    return rect(left, top, cell, cell, theme.accent, radius, [.4, .6, .8, 1][Math.max(1, Math.ceil(4 * Math.log1p(value) / Math.log1p(max))) - 1]);
  }).join('');
  const year = new Date(r.start).getUTCFullYear();
  const labels = MONTH_NAMES.map((name, month) => type(name, column(at(Date.UTC(year, month, 1))), round(y - 11), 13, { mono: true, fill: theme.dim })).join('');
  const under = run && run[0] >= 0 ? rect(column(run[0]), round(y + 7 * pitch + 3), round(column(run[1]) - column(run[0]) + cell), 4, '#ffffff', 2, .9) : '';
  return `<g class="year">${labels}${cells}${under}</g>`;
}
// Twenty-four bars: when this wallet is awake, in UTC. The busiest hour takes the accent.
function dayClock(r, x, y, width, height) {
  const hours = Array.isArray(r.hours) && r.hours.length === 24 ? r.hours : Array(24).fill(0), max = Math.max(...hours), top = max ? hours.indexOf(max) : -1;
  const step = width / 24, w = round(step * .64);
  const bars = hours.map((value, i) => { const h = value ? Math.max(4, value / max * height) : 3;
    return rect(round(x + i * step), round(y + height - h), w, round(h), i === top ? theme.accent : theme.dim, round(w * .3), i === top ? 1 : value ? .62 : .2); }).join('');
  const ticks = [0, 6, 12, 18].map(i => type(String(i).padStart(2, '0'), round(x + i * step), round(y + height + 19), 13, { mono: true, fill: theme.dim })).join('');
  return `<g class="hours">${type(top >= 0 ? `MOST ACTIVE ${String(top).padStart(2, '0')}:00` : 'HOURS', x, round(y - 14), 13, { mono: true, fill: theme.dim })}${bars}${ticks}</g>`;
}
// When only monthly totals are known, the year is told month by month.
function monthBars(r, x, y, width, height, months = r.months) {
  const list = Array.isArray(months) && months.length === 12 ? months : Array(12).fill(0), max = Math.max(1, ...list), step = width / 12, w = round(step * .72), room = height - 24, top = peakOf(list);
  const future = month => Date.UTC(new Date(r.start).getUTCFullYear(), month, 1) >= r.end;
  return `<g class="year">${list.map((value, i) => { const h = value ? Math.max(6, value / max * room) : 4, left = round(x + i * step), peak = i === top;
    return `${rect(left, round(y + room - h), w, round(h), peak ? theme.accent : theme.dim, round(Math.min(10, h / 2)), peak ? 1 : future(i) ? .08 : value ? .62 : .2)}${type(MONTH_NAMES[i], left, round(y + height), 13, { mono: true, fill: theme.dim })}`; }).join('')}</g>`;
}
// Without an hourly clock, the apps this wallet used most take its place.
// A wallet that sent nothing shows what reached it most instead.
function topApps(r, x, y, width) {
  const received = !r.txCount, apps = (received ? (r.topAssets ?? []).map(item => ({ name: item?.symbol, count: item?.count })) : Array.isArray(r.apps) ? r.apps : []).filter(app => app?.name && app.count > 0).slice(0, 3);
  if (!apps.length) return '';
  const max = Math.max(...apps.map(app => app.count));
  return `<g class="apps">${type(received ? 'MOST RECEIVED' : 'MOST USED APPS', x, round(y - 14), 13, { mono: true, fill: theme.dim })}${apps.map((app, i) => { const top = y + i * 33;
    return `${oneLine(app.name, x, top + 19, width - 64, 20)}${type(whole(app.count), x + width, top + 19, 14, { mono: true, fill: theme.dim, anchor: 'end' })}${rect(x, top + 26, round(Math.max(4, app.count / max * width)), 3, i ? theme.dim : theme.accent, 1.5, i ? .55 : 1)}`; }).join('')}</g>`;
}
function facts(list, x, y, width) {
  const w = width / list.length;
  return list.map(({ label, value }, i) => { const left = round(x + i * w);
    return `${type(label.toUpperCase(), left, y, 13, { mono: true, fill: theme.dim })}${oneLine(value, left, round(y + 31), w - 22, 26)}`; }).join('');
}
function tag(text, right, y, strong) {
  const width = round([...text].length * 13 * theme.letter + 32);
  return `${rect(round(right - width), y, width, 34, strong ? theme.accent : '#09080b', 17, strong ? 1 : .78)}${type(text, round(right - width / 2), y + 22, 13, { mono: true, fill: strong ? '#ffffff' : theme.dim, anchor: 'middle' })}`;
}
function nft(d) {
  const r = d.report, persona = personaOf(r), share = rankOf(r), x = 52, w = 976;
  const art = d.art ? `<image href="${escapeSvg(d.art)}" x="40" y="14" width="1000" height="1000" preserveAspectRatio="xMidYMin slice" clip-path="url(#nft-window)"/>`
    : `<g clip-path="url(#nft-window)">${rect(40, 40, 1000, 412, '#15111d')}<g transform="translate(436 142) scale(.41)">${logoShapes()}</g></g>`;
  const through = new Date(Math.max(r.start, r.end - 1)).getTime();
  // The chapter the person chose adds one sentence when it says something the picture does not.
  const chapter = { peak: m => m.title, streak: m => m.title, receipt: () => r.receivedNftTransfers ? `${whole(r.receivedNftTransfers)} ${r.receivedNftTransfers === 1 ? 'NFT' : 'NFTs'} came your way.` : '',
    tydro: m => `${m.title.replace(/\.$/, '')} on Tydro.`, nado: m => `${m.title.replace(/\.$/, '')} on Nado.` }[d.moment.id]?.(d.moment) ?? '';
  const line = [persona.line, chapter].filter(Boolean).join(' '), received = !r.txCount;
  const legend = received ? `${whole(r.incomingTransfers)} ${r.incomingTransfers === 1 ? 'transfer' : 'transfers'} received in ${d.year}  ·  nothing sent` : [`${whole(r.activeDays)} active ${r.activeDays === 1 ? 'day' : 'days'} in ${d.year}`,
    r.streak > 1 && Number.isFinite(r.streakStart) ? `longest streak ${onDay(r.streakStart)} – ${onDay(r.streakEnd)}` : '',
    r.peakDay?.count ? `busiest day ${onDay(r.peakDay.timestamp)}, ${whole(r.peakDay.count)} tx` : ''].filter(Boolean).join('  ·  ');
  const tags = [share !== null ? [`TOP ${share}% OF INK WALLETS`, true] : null, d.status ? [d.status, false] : null].filter(Boolean);
  let right = 1020;
  const chips = tags.map(([text, strong]) => { const chip = tag(text, right, 398, strong); right -= [...text].length * 13 * theme.letter + 44; return chip; }).join('');
  return `<defs><clipPath id="nft-window"><rect x="40" y="40" width="1000" height="412" rx="30"/></clipPath>
    <linearGradient id="nft-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".6" stop-color="#09080b" stop-opacity="0"/><stop offset="1" stop-color="#09080b" stop-opacity=".6"/></linearGradient></defs>
    ${art}<rect x="40" y="40" width="1000" height="412" rx="30" fill="url(#nft-fade)"/><rect x="40.5" y="40.5" width="999" height="411" rx="29.5" fill="none" stroke="#ffffff" stroke-opacity=".14"/>
    ${rect(60, 60, 506, 62, '#09080b', 31, .72)}${brand(80, 70, 42, d.year, 560, 18)}${chips}
    ${typeBlock(persona.title, x - 3, 466, 660, 92, 84, { tracking: theme.tracking, maxLines: 1 })}
    ${typeBlock(line, x, 566, 650, 66, 26, { fill: theme.dim, weight: 500, maxLines: 2, leading: 1.2 })}
    ${Array.isArray(r.hours) && r.hours.some(Boolean) ? dayClock(r, 752, 512, 276, 88) : topApps(r, 752, 512, 276)}
    ${received ? monthBars(r, x, 660, w, 148, r.incomingMonths) : Array.isArray(r.daily) && r.daily.length ? yearGrid(r, x, 676, w) : monthBars(r, x, 660, w, 148)}${oneLine(legend, x, 836, w, 15, { mono: true, fill: theme.dim })}
    ${stats(d, x, 856, w, 42)}${facts(d.facts, x, 950, w)}
    ${d.mark ? charityBand(d.mark, x, 994, 600, 42) : ''}${address(x + w, 1011, 16)}
    ${oneLine(`${onDay(r.start)} – ${onDay(through)} ${d.year} · ${r.demo ? 'Sample data' : 'Ink Mainnet'}`, x + w, 1033, 360, 12, { mono: true, fill: theme.dim, anchor: 'end' })}`;
}
function cardDetails(report, options) {
  const saved = options.moment;
  const storedMoment = saved && ['id', 'label', 'title', 'detail'].every(key => typeof saved[key] === 'string')
    && Array.isArray(saved.metrics) && saved.metrics.length === 3
    && saved.metrics.every(item => typeof item.label === 'string' && typeof item.value === 'string');
  const memories = storedMoment ? null : getMemories(report);
  const id = typeof saved === 'string' ? saved : saved?.id;
  const moment = storedMoment ? saved : (memories.find(item => item.id === id) ?? memories[0]);
  return { report, moment, look: Object.hasOwn(THEMES, moment.theme ?? '') ? moment.theme : 'ink', art: options.art ?? null,
    ribbon: getRibbon(report, moment.id === 'receipt' ? 'incoming' : undefined),
    identity: report.demo ? 'Demo wallet' : options.hidden || report.hidden ? '' : shortAddress(report.address), year: new Date(report.start).getUTCFullYear(),
    mark: charityMark(options.support), status: report.demo ? 'SAMPLE DATA' : '' };
}
// The NFT is square like the share card but is not offered as a share format.
const NFT = Object.freeze({ label: 'NFT', width: 1080, height: 1080 });
function dimensions(format) {
  if (format === 'nft') return NFT;
  if (!Object.hasOwn(FORMATS, format)) throw new TypeError('Unknown card format.');
  return FORMATS[format];
}

// Only the wallet's verified support state is passed here. Intent, provider and form
// values are not inputs to a real mark. The sample design is explicitly labelled.
export function cardSvg(report, format = 'portrait', options = {}) {
  const { width, height } = dimensions(format);
  const d = cardDetails(report, options);
  // The NFT always wears Ink's own look, whatever chapter it was minted from.
  if (format === 'nft') { d.look = 'ink'; d.mark = charityMark(options.support, false); }
  theme = THEMES[d.look];
  picture = isPicture(options.logo) ? options.logo : null;
  // A good rank is what people want to show: the type card and the year card both carry it.
  // Nado and Tydro cards carry the points rank instead, when it is one to be proud of.
  const partner = { nado: 'Nado', tydro: 'Tydro' }[d.moment.id], points = partner ? options.ranks?.[d.moment.id] : null;
  const share = ['persona', 'overview'].includes(d.moment.id) ? rankOf(report) : null;
  const top = share !== null ? { label: 'of Ink wallets', value: `Top ${share}%` } : proudRank(points) ? { label: `${partner} points`, value: `Top ${points}%` } : null;
  if (format === 'nft') Object.assign(d, nftFigures(report));
  else d.stats = top ? [...d.moment.metrics.slice(0, 2), top] : d.moment.metrics;
  // The card is partial only when a figure it shows is a lower bound or unknown.
  if (!report.demo) d.status = d.stats.some(item => /^(≥|—)/.test(item.value)) ? 'PARTIAL DATA' : '';
  const width2 = options.scale > 1 ? round(width * options.scale) : width, height2 = options.scale > 1 ? round(height * options.scale) : height;
  const title = format === 'nft' ? `Ink Wrapped ${d.year} · ${personaOf(report).title}` : `Ink Wrapped ${d.year} · ${d.moment.title}`;
  const body = format === 'nft' ? nft(d) : `${backdrop(d, width, height)}${{ portrait, square, landscape }[format](d)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width2}" height="${height2}" viewBox="0 0 ${width} ${height}" role="img"><title>${escapeSvg(title)}</title>${rect(0, 0, width, height, theme.ground)}${body}</svg>`;
}
export const TAILS = { portrait: '-tall', square: '', landscape: '-wide', nft: '' };
// A card shows its chapter's picture; the NFT always shows the person's own profile.
export const artFile = (report, moment, format) => `${format !== 'nft' && Object.hasOwn(THEMES, moment?.theme ?? '') ? moment.theme : personaOf(report).id}${TAILS[format]}.jpg`;

const artwork = new Map();
const dataUrl = async response => { const blob = await response.blob(); return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); }); };
function browserArt(report, moment, format) {
  const file = artFile(report, moment, format);
  if (!artwork.has(file)) artwork.set(file, fetch(new URL(`../assets/ink/${file}`, import.meta.url)).then(response => {
    if (!response.ok) throw new Error('Picture unavailable.');
    return dataUrl(response);
  }).catch(() => { artwork.delete(file); return null; }));
  return artwork.get(file);
}

// An SVG image has its own font context, so the faces travel inside it. Without them a system font takes over.
const FACES = {
  ink: [['Satoshi', '300 900', 'Satoshi-Variable'], ['Departure Mono', '400', 'DepartureMono-Regular'], ['Plus Jakarta Sans', '200 800', 'PlusJakartaSans-Variable']],
  nado: [['Inter', '600', 'Inter-SemiBold'], ['IBM Plex Mono Medium', '500', 'IBMPlexMono-Medium']],
  tydro: [['Newsreader 16pt', '500', 'Newsreader-Display'], ['IBM Plex Mono Medium', '500', 'IBMPlexMono-Medium']],
};
const faces = new Map();
function browserFonts(look) {
  if (!faces.has(look)) faces.set(look, Promise.all(FACES[look].map(async ([family, weight, file]) => {
    try {
      const response = await fetch(new URL(`../assets/fonts/${file}.woff2`, import.meta.url), { signal: globalThis.AbortSignal?.timeout?.(2500) });
      if (!response.ok) return '';
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(${(await dataUrl(response)).replace(/^data:[^;]*/, 'data:font/woff2')}) format('woff2')}`;
    } catch { return ''; }
  })).then(list => `<style>${list.join('')}</style>`));
  return faces.get(look);
}
let logoRequest = null;
const browserLogo = () => (logoRequest ??= fetch(new URL('../assets/icon.png', import.meta.url)).then(response => {
  if (!response.ok) throw new Error('Mark unavailable.');
  return dataUrl(response);
}).catch(() => { logoRequest = null; return null; }));
export async function makeCard(report, format = 'square', options = {}) {
  const { width, height } = dimensions(format);
  const [art, fonts, logo] = await Promise.all([browserArt(report, options.moment, format), browserFonts(format !== 'nft' && Object.hasOwn(THEMES, options.moment?.theme ?? '') ? options.moment.theme : 'ink'), browserLogo()]);
  const svg = cardSvg(report, format, { ...options, art, logo }).replace('</title>', `</title>${fonts}`);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = options.scale > 1 ? options.scale : 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable.');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
export async function cardBlob(report, format = 'square', options = {}) {
  const canvas = await makeCard(report, format, options);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG export failed.');
  return blob;
}
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
