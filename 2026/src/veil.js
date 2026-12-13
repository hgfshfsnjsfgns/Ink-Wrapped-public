// Nado and Tydro each arrive in their own way. Every painter ends on a screen fully covered with the next ground.
const clamp = v => Math.min(1, Math.max(0, v));
const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
const noise = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };

const PAINTERS = {
  // A halftone storm: squares grow from the tap until they touch.
  dots: { time: 780, end: .9, paint(g, w, h, t, [ox, oy]) {
    const cell = Math.max(12, Math.round(Math.hypot(w, h) / 68)), far = Math.hypot(Math.max(ox, 1 - ox) * w, Math.max(oy, 1 - oy) * h);
    for (let y = 0, j = 0; y < h; y += cell, j++) for (let x = 0, i = 0; x < w; x += cell, i++) {
      const dx = x - ox * w, dy = y - oy * h, r = Math.hypot(dx, dy) / far, swirl = Math.sin(Math.atan2(dy, dx) * 3 + r * 9) * .07;
      const k = smooth((t * 1.9 - r * .86 - noise(i, j) * .2 + swirl - .08) / .48);
      if (!k) continue;
      const size = Math.ceil(cell * k) + (k === 1 ? 1 : 0);
      g.fillStyle = k < .5 && noise(j, i) > .62 ? '#17171a' : '#ededed';
      g.fillRect(x + (cell - size) / 2, y + (cell - size) / 2, size, size);
    }
  } },
  // Candles open across the screen, then close into the dark of the trading screen.
  candles: { time: 780, paint(g, w, h, t) {
    const n = Math.max(9, Math.round(w / 44)), step = w / n;
    for (let i = 0; i < n; i++) {
      const k = smooth((t * 1.5 - i / n * .5) / .62), shut = smooth((t - .52 - i / n * .18) / .28), mid = h * (.62 - i / n * .26 + (noise(i, 3) - .5) * .22);
      const half = h * (.06 + noise(i, 7) * .14) * k + h * shut, up = noise(i, 11) > .38;
      g.fillStyle = up ? '#59cd78' : '#ff707d';
      if (k) { g.fillRect(i * step + step / 2 - 1, mid - half * 1.5, 2, half * 3); g.fillRect(i * step + step * .16, mid - half, step * .68, half * 2); }
      const cover = smooth((t - .56 - i / n * .2) / .22);
      g.fillStyle = '#0f0f12'; g.fillRect(i * step - .5, h * (1 - cover), step + 1, h * cover + 1);
    }
  } },
  // The tide comes in, one colour of water after another.
  tide: { time: 980, end: .87, paint(g, w, h, t) {
    ['#dbe2d5', '#a9c4c8', '#6f8a80', '#2b2f27'].forEach((tone, i) => wave(g, w, h, smooth((t - i * .1) / .66), tone, t * 5 + i * 1.7, .052 - i * .008));
  } },
  // The water lightens: the same swell in the colours of the shore.
  wash: { time: 900, end: .85, paint(g, w, h, t) {
    const shore = g.createLinearGradient(0, h * .3, 0, h); shore.addColorStop(0, '#f3f0e9'); shore.addColorStop(1, '#d5e6ec');
    ['#8fabac', '#c3d8dc', shore].forEach((tone, i) => wave(g, w, h, smooth((t - i * .13) / .7), tone, 4 - t * 5 + i * 2.1, .06 - i * .012));
  } },
};

function wave(g, w, h, k, tone, phase, size) {
  if (!k) return;
  const a = h * size * (1 - k * .4), y = h + a * 2 - k * (h + a * 4);
  g.fillStyle = tone; g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, y + Math.sin(x / w * 5 + phase) * a + Math.sin(x / w * 11 - phase * 1.4) * a * .3);
  g.lineTo(w + 8, h); g.fill();
}

export const hasVeil = name => Boolean(PAINTERS[name]);

/** Plays a brand transition over the screen. Resolves once the next ground covers everything. */
export function playVeil(canvas, name, origin) {
  const { time, end = 1, paint } = PAINTERS[name], ratio = Math.min(devicePixelRatio || 1, 1.5), w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, g = canvas.getContext('2d');
  canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
  return new Promise(resolve => {
    const start = performance.now();
    // Frames stop in a hidden tab; the timer still lets the story move on.
    const guard = setTimeout(done, time + 600); let ended = false;
    function done() { if (!ended) { ended = true; clearTimeout(guard); resolve(); } }
    (function draw(now) {
      if (ended) return;
      const t = clamp((now - start) / time);
      g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h); paint(g, w, h, t, origin);
      if (t < end) requestAnimationFrame(draw); else done();
    })(start);
  });
}
