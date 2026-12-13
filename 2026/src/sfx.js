// Foley for the story, synthesised on the fly: wood, paper, felt and ink.
// Pitched sounds stay on D F G A C, which fits the soundtrack in D minor.
const SCALE = [0, 3, 5, 7, 10];
const note = step => 146.83 * 2 ** ((SCALE[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5)) / 12);

const shared = new WeakMap();
function buffers(ctx) {
  if (shared.has(ctx)) return shared.get(ctx);
  const rate = ctx.sampleRate, grit = ctx.createBuffer(1, rate * 2, rate), tail = ctx.createBuffer(2, Math.floor(rate * 1.1), rate);
  const samples = grit.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const data = tail.getChannelData(c);
    let low = 0;
    for (let i = 0; i < data.length; i++) { low += (Math.random() * 2 - 1 - low) * .32; data[i] = low * (1 - i / data.length) ** 3.4; }
  }
  shared.set(ctx, { grit, tail });
  return shared.get(ctx);
}

/**
 * Instruments for any audio context, live or offline.
 * A phone speaker plays almost nothing below 400 Hz, so every low sound also has a body above it.
 */
export function createKit(ctx, out) {
  const { grit, tail } = buffers(ctx);
  // A small, soft room.
  const room = ctx.createConvolver(), wet = ctx.createGain();
  room.buffer = tail; wet.gain.value = .3; room.connect(wet).connect(out);

  function voice(t, length, gain, { pan = 0, attack = .003, send = .35, hold = 0 } = {}) {
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain, t + attack);
    if (hold) amp.gain.setValueAtTime(gain, t + attack + hold);
    amp.gain.exponentialRampToValueAtTime(.0004, t + Math.max(attack + hold + .01, length));
    amp.gain.linearRampToValueAtTime(0, t + Math.max(attack + hold + .01, length) + .01);
    let last = amp;
    if (pan && ctx.createStereoPanner) { last = ctx.createStereoPanner(); last.pan.value = pan; amp.connect(last); }
    last.connect(out);
    if (send) { const bus = ctx.createGain(); bus.gain.value = send; last.connect(bus).connect(room); }
    return amp;
  }
  function tone(t, from, length, gain, { to = from, type = 'sine', bend = length, ...shape } = {}) {
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + bend);
    osc.connect(voice(t, length, gain, shape)); osc.start(t); osc.stop(t + length + .05);
  }
  function air(t, length, gain, { from = 1200, to = from, q = .8, type = 'bandpass', ...shape } = {}) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    source.buffer = grit; source.loop = true; filter.type = type; filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, t + length);
    // A narrow band keeps little of the noise, so it is brought back up.
    source.connect(filter).connect(voice(t, length, type === 'bandpass' ? gain * 2.6 : gain * 1.4, shape));
    source.start(t, Math.random() * 1.5); source.stop(t + length + .05);
    return filter;
  }

  const kit = {
    tone, air,
    // Two clay beads touching.
    bead(t, strength = .5, pan = 0) {
      const f = 520 + Math.random() * 900;
      tone(t, f * 1.12, .05 + strength * .04, .07 + strength * .16, { to: f, bend: .02, pan, send: .2 });
      air(t, .016, .03 + strength * .08, { from: f * 3, q: 1.4, pan, send: .1 });
    },
    // A felt mallet on wood.
    mallet(t, step, gain = .16, pan = 0) {
      const f = note(step);
      const low = Math.min(1, 300 / f);
      tone(t, f, .7, gain, { pan, send: .6 }); tone(t, f * 3.93, .09 + low * .13, gain * (.28 + low * .34), { pan, send: .4 }); air(t, .014, gain * .45, { from: 1900, pan });
    },
    thud(t, gain = .4, f = 92, pan = 0) {
      tone(t, f * 2, .24, gain * .86, { to: f * .62, bend: .09, pan, send: .25 }); air(t, .06, gain * .5, { type: 'lowpass', from: 900, to: 200, pan });
      tone(t, 560 + f, .1, gain * .42, { to: 300 + f, bend: .06, pan, send: .3 }); air(t, .035, gain * .3, { from: 1050 + f * 2, q: 1.1, pan, send: .15 });
    },
    paper(t, gain = .14, length = .2, pan = 0) {
      air(t, length, gain, { from: 1500, to: 5200, q: .7, attack: length * .35, pan, send: .2 }); air(t + length * .7, .045, gain * .9, { from: 2600, q: .6, pan });
    },
    whoosh(t, length = .5, gain = .16, from = 260, to = 1500) { air(t, length, gain, { from, to, q: .9, attack: length * .55, send: .5 }); },
    plop(t, f = 420, gain = .2, pan = 0) {
      const low = Math.min(1, 260 / f);
      tone(t, f * .55, .13, gain, { to: f * 1.5, bend: .07, pan, send: .5 }); tone(t + .012, f * 1.5, .11, gain * (.2 + low * .35), { to: f * 3.4, bend: .07, pan, send: .5 });
    },
    click(t, gain = .08, f = 2100) { air(t, .014, gain * 1.25, { from: f, q: 1.8, send: .08 }); tone(t, f * .42, .026, gain * .8, { send: .08 }); },
    coin(t, step, gain = .07, pan = 0) {
      const f = note(step + 15);
      for (const [k, g, l] of [[1, 1, .5], [2.41, .5, .28], [3.87, .25, .14]]) tone(t, f * k, l, gain * g, { pan, send: .5 });
      air(t, .012, gain, { from: 3400, pan });
    },
    wind(t, length, gain) {
      for (const [side, base] of [[-.6, 400], [.6, 660]]) {
        const filter = air(t, length, gain, { from: base, q: 3.2, attack: 1.3, hold: length - 3, pan: side, send: .5 });
        for (let s = .5; s < length; s += .5) filter.frequency.linearRampToValueAtTime(base * (1 + .55 * Math.sin(s * 2.6 + side * 3) + s / length * .5), t + s);
      }
    },
    // A wave coming in, then drawing back over the sand.
    surf(t, length, gain) { air(t, length * .62, gain, { from: 260, to: 1300, q: .6, attack: length * .36, send: .5, pan: -.25 }); air(t + length * .36, length * .64, gain * .55, { from: 2600, to: 700, q: .5, attack: length * .16, send: .4, pan: .3 }); },
    chord(t, steps, gain = .07, length = 2.6) {
      steps.forEach((step, i) => { tone(t + i * .02, note(step), length, gain, { type: 'triangle', attack: .12, send: .9, pan: (i / steps.length - .4) * .7 }); });
    },
  };
  return kit;
}

const spread = (n, from, length, make) => Array.from({ length: n }, (_, i) => [from + (n > 1 ? i / (n - 1) : 0) * length, t => make(t, i)]);
const side = (i, n) => n > 1 ? (i / (n - 1) - .5) * 1.1 : 0;

/** [seconds after the chapter appears, sound]. The times mirror the animations. */
export const SCORE = {
  opening: kit => [[0, t => kit.tone(t, 1150, .5, .035, { to: 300, attack: .1 })], [.48, t => { kit.plop(t, 230, .19); kit.thud(t, .13, 70); kit.air(t, .4, .06, { from: 2800, to: 700 }); }],
    ...spread(9, .62, .95, (t, i) => kit.plop(t, 480 + ((i * 367) % 700), .11, side((i * 5) % 9, 9))), [1, t => kit.chord(t, [0, 8, 11, 15, 17], .042)]],
  // The beads come from the physics itself.
  marbles: () => [],
  city: (kit, { daily = [], peak } = {}) => {
    const active = daily.flatMap((count, day) => count ? [{ count, day }] : []), max = Math.max(1, ...daily), every = Math.ceil(active.length / 54);
    return active.filter((item, i) => i % every === 0 || item.day === peak).map(({ count, day }) => [.45 + day / daily.length * 1.9, t => day === peak ? (kit.mallet(t, 10, .16), kit.mallet(t, 15, .1)) : kit.mallet(t, 3 + Math.round(count / max * 7), .055, (day / daily.length - .5) * .8)]);
  },
  day: kit => [[0, t => kit.whoosh(t, .45)], ...spread(5, .25, .8, (t, i) => kit.paper(t + .12, .17, .2, side(i, 5) * .6)), [1.62, t => { kit.thud(t, .28, 100); kit.mallet(t, 10, .12); }]],
  chain: (kit, { days = 2 } = {}) => { const n = Math.min(48, Math.max(2, days)), every = Math.ceil(n / 24); return Array.from({ length: Math.ceil(n / every) }, (_, i) => [.25 + i * every / n * 1.7 + .16, t => { kit.mallet(t, 5 + Math.round(i * 9 / Math.ceil(n / every)), .12, side(i, n)); kit.click(t, .12, 1600); }]); },
  clock: kit => [...spread(24, .35, 1.1, (t, i) => kit.click(t, i % 6 ? .1 : .16, i % 2 ? 1700 : 2200)), [2, t => { kit.mallet(t, 5, .18); kit.mallet(t + .02, 10, .08); }], ...spread(5, 3, 4, (t, i) => kit.click(t, .1, i % 2 ? 1500 : 2000))],
  mix: (kit, { rows = 5 } = {}) => Array.from({ length: rows }, (_, i) => [[.3 + i * .16, t => kit.air(t, 1.5, .065, { from: 420 + i * 70, to: 1150 + i * 150, q: 4, attack: .3, pan: side(i, rows) })],
    ...spread(4, .5 + i * .16, 1, (t, k) => kit.plop(t + (k * 37 % 11) / 90, 340 + k * 100 + i * 55, .15, side(i, rows)))]).flat(),
  vinyl: kit => [[0, t => kit.whoosh(t, .7, .13)], [.55, t => kit.thud(t, .2, 80)], [1.75, t => { kit.thud(t, .16, 130); kit.click(t, .12, 1200); }],
    ...Array.from({ length: 46 }, (_, i) => [1.85 + i * .13 + (i * 53 % 17) / 130, t => kit.air(t, .009, .05 + (i * 31 % 10) / 110, { from: 2400 + (i * 71 % 30) * 90, q: .7, send: .05, pan: (i % 5 - 2) / 5 })])],
  passport: (kit, { stamps = 6 } = {}) => [[0, t => kit.paper(t, .16, .5)], ...Array.from({ length: stamps }, (_, i) => [.75 + i * .26 + .31, t => { kit.thud(t, .34, 96 + i % 3 * 9, i % 2 ? .25 : -.25); kit.air(t, .05, .12, { from: 1500 }); }])],
  coins: (kit, { assets = [] } = {}) => [[.1, t => kit.whoosh(t, .5, .08, 500, 2400)], ...assets.map((_, i) => [.15 + i * .14 + .6, t => { kit.coin(t, i * 2 % 7, i ? .08 : .12, side(i, assets.length)); kit.coin(t + .085, i * 2 % 7 + 1, .022, side(i, assets.length)); }])],
  nado: kit => [[0, t => kit.wind(t, 7.6, .2)], [.3, t => kit.thud(t, .22, 52)], ...spread(7, .5, 1.5, (t, i) => kit.mallet(t, i + 1, .06, Math.sin(i * 2) * .7))],
  book: kit => [...Array.from({ length: 24 }, (_, i) => [.35 + i * .038, t => { kit.click(t, .1, i % 2 ? 1300 : 2300); }]), ...spread(6, .5, .8, (t, i) => kit.mallet(t, 4 + i, .05, side(i, 6))), [1.5, t => { kit.mallet(t, 10, .13); kit.mallet(t + .09, 13, .1); }], ...spread(12, 2.2, 4.4, (t, i) => kit.click(t + (i * 37 % 11) / 40, .05, 1500 + i % 4 * 350))],
  tydro: kit => [[0, t => kit.surf(t, 3.4, .13)], [.2, t => kit.chord(t, [0, 3, 7, 9], .05, 3.6)], ...spread(7, .6, 1.8, (t, i) => kit.plop(t, 240 + i * 60, .06, side(i, 7))), [3.6, t => kit.surf(t, 3.6, .07)]],
  tide: kit => [[0, t => kit.surf(t, 3, .14)], [1.6, t => { kit.plop(t, 300, .17); kit.mallet(t, 10, .13); kit.mallet(t + .12, 12, .08); }], [3.4, t => kit.surf(t, 3.4, .07)]],
  gallery: kit => [[0, t => kit.whoosh(t, .9, .13, 200, 1100)], ...spread(9, .15, .8, (t, i) => kit.paper(t, .1, .11, side(i, 9)))],
  receipt: kit => [...spread(26, .35, 2.79, (t, i) => { kit.air(t, .055, .15, { from: 1150 + i % 4 * 170, q: 3.5, send: .1 }); kit.click(t + .05, .11, 900); }), [3.35, t => { kit.paper(t, .22, .16); kit.mallet(t + .18, 10, .12); kit.mallet(t + .26, 12, .1); }]],
  race: kit => [...spread(12, .4, 1.9, (t, i) => kit.mallet(t, i, .05 + i * .004, side(i, 12))), [2.4, t => { kit.plop(t, 640, .16); kit.mallet(t, 15, .12); }]],
  podium: kit => [[.6, t => { kit.thud(t, .22, 110, .4); kit.mallet(t, 5, .06, .4); }], [1, t => { kit.thud(t, .24, 92, -.4); kit.mallet(t, 8, .07, -.4); }], [1.4, t => { kit.thud(t, .25, 78); kit.mallet(t, 10, .08); }], [1.75, t => { kit.air(t, .12, .16, { from: 1900, to: 600 }); kit.plop(t, 340, .16); kit.chord(t, [5, 10, 12, 15, 17], .045, 1.9); }],
    ...spread(10, 1.85, .9, (t, i) => kit.paper(t, .025, .07, side(i * 3 % 10, 10)))],
  summit: kit => [[.1, t => kit.air(t, 1.7, .22, { type: 'lowpass', from: 160, to: 420, attack: .5 })], ...spread(26, .3, 1.3, t => kit.bead(t, .12, Math.random() - .5)),
    ...spread(8, 1.6, 1.15, (t, i) => kit.mallet(t, 3 + i, .07)), [3, t => { kit.mallet(t, 15, .16); kit.chord(t, [5, 8, 10], .04, 2.2); }]],
  persona: kit => [[0, t => kit.whoosh(t, .6, .15, 300, 1900)], [.5, t => { kit.thud(t, .26, 78); kit.chord(t, [0, 7, 11, 14, 17], .055, 3.2); }], ...spread(6, .7, .5, (t, i) => kit.mallet(t, [5, 7, 8, 10, 12, 15][i], .085, side(i, 6)))],
  mint: kit => [[.1, t => kit.whoosh(t, .7, .12, 260, 1500)], [.6, t => kit.thud(t, .28, 66)], [.84, t => kit.thud(t, .2, 60)], ...spread(5, 1, .7, (t, i) => kit.mallet(t, [7, 10, 12, 14, 19][i], .09, side(i, 5))), [1.8, t => kit.chord(t, [0, 10, 12, 16, 19], .05, 2.8)]],
  share: kit => [[.1, t => kit.paper(t, .18, .4)], [.72, t => { kit.thud(t, .26, 100); kit.mallet(t, 10, .1); kit.mallet(t + .09, 12, .08); }]],
};

// One key on a soft keyboard: a short tick and a small low thock.
export const TYPE_STEP = .042;
function keystroke(kit, t, weight = 1) {
  kit.air(t, .01, .04 * weight, { from: 2900 + Math.random() * 1600, q: 1.1, send: .04 });
  kit.tone(t, 210 + Math.random() * 70, .028, .03 * weight, { to: 130, bend: .02, send: .02 });
}

export const CUES = {
  dots: kit => t => { for (let i = 0; i < 30; i++) kit.click(t + (i / 30) ** .8 * .62, .03 + i * .0022, 1200 + (i * 677 % 1900)); kit.air(t, .75, .08, { from: 400, to: 2400, attack: .5 }); },
  candles: kit => t => { for (let i = 0; i < 9; i++) kit.mallet(t + i * .045, 5 + (i * 3 % 8), .075, (i / 8 - .5) * 1.2); kit.thud(t + .62, .26, 78); },
  tide: kit => t => kit.surf(t, 1.5, .2),
  wash: kit => t => kit.surf(t, 1.4, .16),
  ink: kit => t => { kit.air(t, .46, .17, { from: 320, to: 1900, q: 1, attack: .2, send: .4 }); kit.plop(t + .02, 290, .16); },
  tap: kit => t => { kit.click(t, .3, 1600); kit.tone(t, 860, .07, .085, { to: 700, bend: .03, send: .3 }); },
  open: kit => t => { kit.paper(t, .11, .16); kit.click(t + .13, .06, 1100); },
  close: kit => t => kit.paper(t, .08, .11),
  // The loading terminal: a quiet keyboard, then small data blips as history comes in.
  key: kit => t => keystroke(kit, t),
  typing: (kit, chars = 22) => t => {
    for (let i = 0; i < chars; i++) keystroke(kit, t + i * TYPE_STEP + Math.random() * .012, i === 0 || i === chars - 1 ? 1.2 : .75 + Math.random() * .5);
    const end = t + chars * TYPE_STEP + .1;
    kit.air(end, .02, .07, { from: 1700, q: 1, send: .06 }); kit.tone(end, 150, .07, .07, { to: 88, bend: .05, send: .05 });
  },
  page: kit => t => { const f = note(15 + Math.floor(Math.random() * 5)); kit.tone(t, f, .035, .022, { type: 'triangle', send: .12, pan: Math.random() * .6 - .3 }); },
  step: kit => t => { kit.tone(t, note(17), .08, .03, { type: 'triangle', send: .2 }); kit.tone(t + .075, note(20), .14, .03, { type: 'triangle', send: .25 }); },
  // The mint panel counts in notes: more NFTs, higher up.
  count: (kit, quantity = 1) => t => { kit.mallet(t, 5 + Math.round(Math.log2(quantity) * 1.6), .1); kit.click(t, .07, 1900); },
  // The confirmation, in step with celebrate.js: ink, cards one by one, the stamp, then the ink draining away.
  flood: (kit, cards = 1) => t => { kit.air(t, .72, .2, { from: 240, to: 1700, q: .9, attack: .42, send: .5 }); kit.plop(t + .03, 250, .18); kit.thud(t + .6, .16, 58); for (let i = 0; i < cards; i++) { kit.paper(t + .52 + i * .055, .09, .12, (i / Math.max(1, cards - 1) - .5) * .9); kit.mallet(t + .6 + i * .055, 5 + i, .07, (i / Math.max(1, cards - 1) - .5) * .9); } },
  stamp: kit => t => { kit.thud(t, .42, 64); for (let i = 0; i < 6; i++) kit.coin(t + .04 + i * .075, [0, 2, 4, 5, 7, 9][i], .06 + i * .006, (i / 5 - .5) * 1.1); kit.chord(t + .3, [5, 10, 12, 14, 17], .05, 3); },
  drain: kit => t => { kit.air(t, .62, .13, { from: 1500, to: 240, q: .9, attack: .12, send: .4 }); kit.plop(t + .56, 520, .1); },
  minted: kit => t => { kit.thud(t, .22, 62); for (let i = 0; i < 5; i++) kit.coin(t + .05 + i * .09, [0, 2, 4, 5, 7][i], .06 + i * .008, (i / 4 - .5) * .9); kit.chord(t + .42, [5, 10, 12, 14], .05, 2.6); },
  saved: kit => t => { kit.click(t, .16, 1000); kit.click(t + .07, .12, 1700); kit.mallet(t + .12, 10, .12); kit.mallet(t + .2, 13, .1); },
};

export function createMaster(ctx) {
  const master = ctx.createDynamicsCompressor(), level = ctx.createGain();
  master.threshold.value = -14; master.ratio.value = 4; master.attack.value = .002; master.release.value = .16;
  level.gain.value = 1.5; master.connect(level).connect(ctx.destination);
  return master;
}

/**
 * Live player. The context is suspended while a chapter is held, so sound and picture stop together.
 * Opening an audio device can take a second: whatever was due by then is skipped, never played late.
 */
export function createSfx(Context = globalThis.AudioContext ?? globalThis.webkitAudioContext, now = () => performance.now() / 1000) {
  let ctx, master, bus, kit, ui, scene, on = false, held = false, waiting = false, lastBead = 0;
  const age = () => (scene.heldAt ?? now()) - scene.start;
  const running = () => ctx?.state === 'running';
  function sync() {
    if (!ctx) return;
    if (on && !held) {
      void Promise.resolve(ctx.resume()).then(() => {
        if (!on || held) sync();
        else if (waiting && running()) play();
      }, () => {});
    } else if (running()) void Promise.resolve(ctx.suspend()).catch(() => {});
  }
  function open() {
    if (ctx || !Context) return;
    try { ctx = new Context({ latencyHint: 'interactive' }); } catch { return; }
    master = createMaster(ctx); ui = createKit(ctx, master);
  }
  function cut() {
    waiting = false;
    if (!bus) return;
    const old = bus; bus = kit = null;
    old.gain.setTargetAtTime(0, ctx.currentTime, .05); setTimeout(() => old.disconnect(), 400);
  }
  function play() {
    cut();
    if (!ctx || !on || !scene) return;
    if (!running()) { waiting = true; return; }
    bus = ctx.createGain(); bus.connect(master); kit = createKit(ctx, bus);
    const from = age(), zero = ctx.currentTime + .02 - from;
    for (const [at, sound] of SCORE[scene.id]?.(kit, scene.data) ?? []) if (at >= from - .03) sound(Math.max(ctx.currentTime, zero + at));
  }
  return {
    set(value) { if (value) open(); if (on === value) return; on = value; if (on) play(); else cut(); sync(); },
    hold(value) {
      if (held === value) return;
      held = value;
      if (scene && held) scene.heldAt = now();
      else if (scene?.heldAt) { scene.start += now() - scene.heldAt; scene.heldAt = undefined; }
      sync();
    },
    chapter(id, data) { held = false; scene = { id, data, start: now() }; play(); sync(); },
    stop() { scene = undefined; cut(); },
    // A cue asked for while the device is still opening plays as soon as it is ready, if that is soon.
    cue(name, ...args) {
      if (!on || held || !ctx) return;
      if (running()) { CUES[name](ui, ...args)(ctx.currentTime + .005); return; }
      const asked = now();
      void Promise.resolve(ctx.resume()).then(() => { if (on && !held && running() && now() - asked < .6) CUES[name](ui, ...args)(ctx.currentTime + .005); }, () => {});
    },
    // At most one bead every 26 ms, so a full pile stays a patter.
    bead(strength, pan) { if (!kit || !on || held || ctx.currentTime - lastBead < .026) return; lastBead = ctx.currentTime; kit.bead(lastBead + .004, strength, pan); },
  };
}
