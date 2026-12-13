// Without WebGL 2 the 3D stage cannot run. Each scene then gets a flat drawing of the same data in the same
// place, so no chapter is left with an empty middle and nothing is told only in 3D (the podium names, the tokens).
// Loaded only on those devices.
import { html } from './collectible-ui.js';

const GREEN = '#35df8d';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const seeded = (seed = 7) => { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const n1 = value => Math.round(value * 10) / 10;
const box = (name, view, body, aspect = 'xMidYMid meet') => `<div class="flat flat-${name}"><svg viewBox="${view}" preserveAspectRatio="${aspect}" aria-hidden="true" focusable="false">${body}</svg></div>`;
let drawings = 0;

// A soft closed shape through jittered points around a centre.
function blob(cx, cy, radius, random, points = 9) {
  const spots = Array.from({ length: points }, (_, i) => {
    const angle = (i / points) * Math.PI * 2, r = radius * (.78 + random() * .36);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r * 1.18];
  });
  let path = '';
  for (let i = 0; i < points; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map(k => spots[(i + k + points) % points]);
    if (!i) path += `M${n1(p1[0])} ${n1(p1[1])}`;
    path += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
  }
  return `${path}Z`;
}

function liquid(id, { text = '', seed = 5 } = {}) {
  const random = seeded(seed * 1000 + 11), shapes = [blob(150, 132, 80, random), blob(256, 280, 76, random)];
  const glow = `<filter id="${id}-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16"/></filter>`;
  // The year reads black on the paper and white on the ink, as in the 3D scene.
  const word = fill => `<text x="200" y="244" text-anchor="middle" font-size="108" font-weight="700" letter-spacing="-4" fill="${fill}">${html(text)}</text>`;
  return `<defs>${glow}<clipPath id="${id}-ink">${shapes.map(d => `<path d="${d}"/>`).join('')}</clipPath></defs>${shapes.map(d => `<path d="${d}" fill="#9e70ff" opacity=".55" filter="url(#${id}-glow)"/>`).join('')}${shapes.map(d => `<path d="${d}" fill="#0b0b0d"/>`).join('')}${text ? `${word('#0b0b0d')}<g clip-path="url(#${id}-ink)">${word('#fff')}</g>` : ''}`;
}

function marbles({ count = 0 }) {
  const n = Math.max(1, Math.min(count, 240)), W = Math.max(320, Math.round(innerWidth)), H = Math.max(160, Math.round(innerHeight * .42));
  const r = Math.max(6, Math.min(H / 2.4, Math.sqrt((W * H * .8) / (n * Math.PI)))), dy = r * Math.sqrt(3), random = seeded(count + 3);
  const tones = ['#0b0b0d', '#6a36e0', '#ffffff', '#0b0b0d', '#e4d9ff', '#ffffff'];
  const faces = ['#3a3a40', '#9b74f5', '#ffffff', '#3a3a40', '#ffffff', '#ffffff'];
  const id = `flat${++drawings}`;
  const defs = tones.map((tone, i) => `<radialGradient id="${id}-${i}" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="${faces[i]}"/><stop offset="1" stop-color="${tone === '#ffffff' ? '#d8d0ee' : tone}"/></radialGradient>`).join('')
    + `<radialGradient id="${id}-g" cx=".36" cy=".3" r=".75"><stop offset="0" stop-color="#9af5c6"/><stop offset="1" stop-color="${GREEN}"/></radialGradient>`;
  const perRow = Math.max(1, Math.floor(W / (2 * r))), balls = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow), col = i % perRow, shift = row % 2 ? r : 0;
    const x = r + shift + col * 2 * r + (random() - .5) * r * .3, y = H - r - row * dy + (random() - .5) * r * .2;
    if (y < r * .6) break;
    balls.push(`<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r * .97)}" fill="url(#${id}-${i === n - 1 ? 'g' : Math.floor(random() * tones.length)})"/>`);
  }
  if (count > 0) balls.push(balls.pop().replace(/url\(#[^)]+\)/, `url(#${id}-g)`));
  return box('marbles', `0 0 ${W} ${H}`, `<defs>${defs}</defs>${balls.join('')}`, 'xMidYMax slice');
}

// The year as twelve small months of towers: a tower per day, taller when busier, today's peak in green.
function city({ daily = [], until = daily.length, peak = -1 }) {
  const max = Math.max(1, ...daily), cell = 11, month = [7 * cell, 6 * cell + 12];
  const mix = (a, b, t) => `#${[0, 2, 4].map(k => Math.round(parseInt(a.slice(1 + k, 3 + k), 16) * (1 - t) + parseInt(b.slice(1 + k, 3 + k), 16) * t).toString(16).padStart(2, '0')).join('')}`;
  let body = '';
  for (let m = 0; m < 12; m++) {
    const ox = (m % 3) * (month[0] + 16), oy = Math.floor(m / 3) * (month[1] + 12);
    body += `<text x="${ox}" y="${oy + 8}" font-size="8" fill="currentColor" opacity=".55" font-family="Departure Mono, monospace">${MONTHS[m]}</text>`;
    const offset = (new Date(Date.UTC(2026, m, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(2026, m + 1, 0)).getUTCDate();
    for (let d = 0; d < days; d++) {
      const index = Math.round((Date.UTC(2026, m, d + 1) - Date.UTC(2026, 0, 1)) / 86_400_000), value = daily[index] ?? 0;
      const slot = offset + d, x = ox + (slot % 7) * cell, y = oy + 12 + Math.floor(slot / 7) * cell;
      const level = Math.sqrt(value / max), fill = index === peak ? GREEN : value ? mix('#d2bfff', '#7a42f0', level) : index < until ? '#dcdce0' : '#f4f4f5';
      // Rows are drawn top to bottom, so a tower stands in front of the days behind it.
      const height = value ? (cell - 2) * (1 + 1.5 * level) : cell - 2;
      body += `<rect x="${x}" y="${n1(y + cell - 2 - height)}" width="${cell - 2}" height="${n1(height)}" rx="1.6" fill="${fill}"/>`
        + (value ? `<rect x="${x}" y="${n1(y + cell - 2 - height)}" width="${cell - 2}" height="2.4" rx="1.2" fill="#fff" opacity=".45"/>` : '');
    }
  }
  return box('city', `-4 -4 ${3 * month[0] + 32 + 8} ${4 * month[1] + 36 + 8}`, body);
}

function chain({ days = 2 }) {
  const links = Math.max(2, Math.min(days, 12)), step = 46, angle = -.36, cos = Math.cos(angle), sin = Math.sin(angle);
  const length = step * (links - 1), width = length * cos + 90, height = -length * sin + 70;
  let body = '';
  for (let i = 0; i < links; i++) {
    const x = 45 + i * step * cos, y = height - 35 + i * step * sin, colour = i % 2 ? '#f2efff' : '#8d5bfb', turn = n1((angle * 180) / Math.PI);
    body += i % 2
      ? `<rect x="${n1(x - 38)}" y="${n1(y - 7)}" width="76" height="14" rx="7" fill="${colour}" transform="rotate(${turn} ${n1(x)} ${n1(y)})"/>`
      : `<rect x="${n1(x - 38)}" y="${n1(y - 19)}" width="76" height="38" rx="19" fill="none" stroke="${colour}" stroke-width="11" transform="rotate(${turn} ${n1(x)} ${n1(y)})"/>`;
  }
  return box('chain', `0 0 ${n1(width)} ${n1(height)}`, body);
}

function coins({ assets = [] }) {
  const spots = [[200, 150, 82], [298, 62, 36], [96, 218, 36], [306, 236, 32], [104, 70, 30], [204, 272, 26]], id = `flat${++drawings}`;
  const body = assets.slice(0, 6).map((asset, i) => {
    const [x, y, r] = spots[i], label = [...asset.symbol].slice(0, 6).join(''), size = r * (label.length < 4 ? .62 : label.length < 5 ? .5 : .38);
    const face = asset.logo
      ? `<clipPath id="${id}-${i}"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath><circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><image href="${html(asset.logo)}" x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" clip-path="url(#${id}-${i})" preserveAspectRatio="xMidYMid slice"/>`
      : `<circle cx="${x}" cy="${y}" r="${r}" fill="${asset.tone}"/><text x="${x}" y="${n1(y + size * .36)}" text-anchor="middle" font-size="${n1(size)}" font-weight="700" fill="#fff">${html(label)}</text>`;
    return `<g>${face}<circle cx="${x}" cy="${y}" r="${r + (i ? 3 : 6)}" fill="none" stroke="${i ? '#f6f2ff' : '#9e70ff'}" stroke-width="${i ? 5 : 11}"/></g>`;
  });
  return box('coins', '0 0 400 300', body.reverse().join(''));
}

// Nado: a funnel of fills, one ring of dots per week, the busiest week in green.
function tornado({ weeks = [] }) {
  const rows = weeks.length ? weeks : Array(26).fill(1), max = Math.max(1, ...rows), busiest = rows.indexOf(Math.max(...rows)), random = seeded(rows.length + 9);
  let body = '';
  rows.forEach((value, k) => {
    const t = k / Math.max(1, rows.length - 1), y = 24 + t * 300, w = 170 - 150 * t ** .75, dots = 12 + Math.round(44 * Math.sqrt(value / max));
    for (let d = 0; d < dots; d++) {
      const a = (d / dots) * Math.PI * 2 + random() * .5, front = Math.sin(a) > 0, spread = w * (.5 + .5 * Math.sqrt(random()));
      body += `<circle cx="${n1(200 + Math.cos(a) * spread)}" cy="${n1(y + Math.sin(a) * spread * .16 + (random() - .5) * 6)}" r="${front ? 2.5 : 1.7}" fill="${k === busiest ? GREEN : '#0b0b0d'}" opacity="${front ? .85 : .4}"/>`;
    }
  });
  return box('tornado', '0 0 400 350', body);
}

// Tydro: one ribbon per asset, as wide as its share of the supply.
function ribbons({ shares = [] }) {
  const parts = shares.length ? shares : [1], tones = ['#dce8df', '#a9c4b1', '#6f907a', '#d2ddd5', '#3f5d4b', '#86a892'];
  let offset = -parts.reduce((sum, share) => sum + share, 0) * 45;
  const body = parts.map((share, i) => {
    const width = Math.max(3, share * 90), middle = offset + width / 2; offset += width;
    return `<path d="M-60 ${n1(430 + middle)} C 320 ${n1(470 + middle)}, 620 ${n1(215 + middle)}, 1060 ${n1(120 + middle)}" fill="none" stroke="${tones[i % tones.length]}" stroke-width="${n1(width)}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  });
  return box('ribbons', '0 0 1000 560', body.join(''), 'none');
}

// The three most used apps on Ink, with a green ball on those this wallet used too.
function podium({ places = [] }) {
  const steps = [[200, 170, '#8d5bfb', '#fff'], [92, 124, '#0b0b0d', '#fff'], [308, 90, '#ffffff', '#0b0b0d']];
  const body = places.slice(0, 3).map((place, i) => {
    const [x, h, colour, ink] = steps[i], top = 286 - h, name = [...place.name].length > 14 ? `${[...place.name].slice(0, 13).join('')}…` : place.name;
    const size = Math.min(19, 150 / Math.max(4, [...name].length));
    return `<ellipse cx="${x}" cy="290" rx="58" ry="7" fill="#0b0b0d" opacity=".12"/>`
      + `<rect x="${x - 52}" y="${top}" width="104" height="${h}" rx="12" fill="${colour}"${colour === '#ffffff' ? ' stroke="#e3dcf3" stroke-width="2"' : ''}/>`
      + `<text x="${x}" y="${top + 58}" text-anchor="middle" font-size="54" font-weight="700" fill="${ink}">${i + 1}</text>`
      + `<text x="${x}" y="${top + 84}" text-anchor="middle" font-size="${n1(size)}" font-weight="700" fill="${ink}">${html(name)}</text>`
      + (place.yours ? `<circle cx="${x}" cy="${top - 22}" r="17" fill="${GREEN}"/>` : '');
  });
  return box('podium', '0 0 400 300', body.join(''));
}

// A mountain of wallets, darker at the foot; the green one is where this wallet stands.
function summit({ share = 50 }) {
  const tones = ['#2c2a33', '#4a3d75', '#7650d8', '#9e70ff', '#f4efff'], random = seeded(5), apex = 28, base = 332;
  let body = '';
  for (let y = base; y > apex + 8; y -= 10.5) {
    const t = (base - y) / (base - apex), half = 158 * (1 - t), colour = tones[Math.min(4, Math.floor(t * 5.2))];
    for (let x = -half; x <= half; x += 11) body += `<circle cx="${n1(200 + x + (random() - .5) * 3)}" cy="${n1(y + (random() - .5) * 3)}" r="5.1" fill="${colour}"/>`;
  }
  const y = apex + 14 + (base - apex - 14) * Math.sqrt(Math.max(0, Math.min(100, share)) / 100);
  body += `<circle cx="200" cy="${n1(y)}" r="14" fill="${GREEN}" opacity=".28"/><circle cx="200" cy="${n1(y)}" r="7.5" fill="${GREEN}"/>`;
  return box('summit', '0 0 400 350', body);
}

const SCENES = {
  cover: () => '<div class="flat flat-cover"></div>',
  opening: () => box('opening', '0 0 400 400', liquid(`flat${++drawings}`, { text: '2026', seed: 5 })),
  persona: data => box('persona', '0 0 400 400', liquid(`flat${++drawings}`, { seed: (Number(data?.seed) || 3) % 97 })),
  marbles, city, chain, coins, tornado, ribbons, podium, summit,
};

/** @returns {string} the flat drawing for a 3D scene, or '' for a scene without one. */
export function flatScene(name, data = {}) {
  try {
    return SCENES[name]?.(data ?? {}) ?? '';
  } catch {
    return '';
  }
}
