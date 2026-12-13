// Ink Wrapped 2026 soundtrack, composed in code: a lo-fi loop to unwrap a year to.
// node scripts/music.mjs → assets/music.mp3 (seamless loop) and src/beat.js (kick envelope for the 3D stage).
// 78 BPM, swung, in D minor: Bbmaj9 – Am9 – Dm9 – Gm9 C13. Electric piano, round bass, dusty boom-bap, a soft lead, vinyl and tape.
import { writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const SR = 44100, BPM = 78, BEAT = 60 / BPM, BAR = BEAT * 4, S16 = BEAT / 4, SWING = 0.2;
const BARS = 48, LEN = Math.round(BARS * BAR * SR), TAIL = Math.round(4 * BAR * SR), N = LEN + TAIL;
const TAU = Math.PI * 2;
const mtof = m => 440 * 2 ** ((m - 69) / 12);
let seed = 2026;
const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const noise = () => rand() * 2 - 1;
const stem = () => [new Float32Array(N), new Float32Array(N)];
const panGains = p => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];
// A swung sixteenth: every second one sits a little late, like a drummer leaning back.
const at16 = (bar, i) => bar * BAR + i * S16 + (i % 2 ? SWING * S16 : 0);
const human = (amount = 0.006) => noise() * amount;

function svf(cut, q = 0.707) {
  let ic1 = 0, ic2 = 0, g = 0, k = 1 / q, a1 = 0, a2 = 0, a3 = 0, last = -1;
  const set = c => { if (c === last) return; last = c; g = Math.tan(Math.PI * Math.min(c, SR * 0.45) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; };
  set(cut);
  return (x, c) => {
    if (c !== undefined) set(c);
    const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    return { low: v2, band: v1, high: x - k * v1 - v2 };
  };
}

// Harmony: rootless voicings that move by step, roots in the bass.
const CHORDS = {
  Bbmaj9: { keys: [62, 65, 69, 72], bass: 34, fifth: 41 },
  Am9: { keys: [60, 64, 67, 71], bass: 33, fifth: 40 },
  Dm9: { keys: [60, 64, 65, 69], bass: 38, fifth: 45 },
  Gm9: { keys: [58, 62, 65, 69], bass: 31, fifth: 38 },
  C13: { keys: [58, 62, 64, 69], bass: 36, fifth: 43 },
};
// Each bar: [chord, start beat, length in beats].
const harmony = bar => [[['Bbmaj9', 0, 4]], [['Am9', 0, 4]], [['Dm9', 0, 4]], [['Gm9', 0, 2], ['C13', 2, 2]]][bar % 4];

// Sections, in bars. The outro closes back into the intro, so the loop has no seam.
const section = bar => bar < 4 ? 'intro' : bar < 20 ? 'a' : bar < 28 ? 'b' : bar < 36 ? 'a2' : bar < 40 ? 'drop' : bar < 44 ? 'b2' : 'outro';

// The lead, on the D minor pentatonic, over four bars of sixteenths: [start, length, note].
const PHRASE_A = [[0, 6, 81], [6, 2, 79], [8, 8, 77], [18, 2, 74], [20, 4, 77], [24, 6, 79], [30, 2, 77], [32, 10, 74], [44, 2, 72], [46, 2, 74], [48, 6, 77], [54, 2, 79], [56, 8, 81]];
const PHRASE_B = [[0, 4, 84], [4, 4, 81], [8, 6, 79], [14, 2, 77], [16, 8, 81], [26, 2, 79], [28, 4, 77], [32, 6, 74], [38, 2, 72], [40, 8, 74], [50, 2, 77], [52, 4, 79], [56, 8, 77]];

const stems = { kick: stem(), snare: stem(), hats: stem(), bass: stem(), keys: stem(), lead: stem(), vinyl: stem() };
const kicks = [];
function writeTo(target, i, l, r) { if (i >= 0 && i < N) { target[0][i] += l; target[1][i] += r; } }

// A soft, rounded kick with the click filed off.
function kick(t, vel) {
  kicks.push([t, vel]);
  const start = Math.round(t * SR), len = Math.round(0.42 * SR), lp = svf(2400, 0.6);
  let phase = 0;
  for (let n = 0; n < len; n++) {
    const s = n / SR, f = 48 + 75 * Math.exp(-s / 0.04);
    phase += TAU * f / SR;
    const body = Math.sin(phase) * Math.exp(-s / 0.22) * (1 - Math.exp(-s / 0.002));
    const tap = n < 300 ? noise() * 0.18 * (1 - n / 300) : 0;
    const v = Math.tanh(lp(body + tap).low * 1.6) * vel;
    writeTo(stems.kick, start + n, v, v);
  }
}

// A dusty snare: a short tone for the shell and band-limited noise for the wires.
function snare(t, vel, pan = 0.08) {
  const start = Math.round(t * SR), len = Math.round(0.32 * SR), bp = svf(1900, 0.9), lp = svf(5200, 0.7), [gl, gr] = panGains(pan);
  for (let n = 0; n < len; n++) {
    const s = n / SR;
    const shell = Math.sin(TAU * (185 + 40 * Math.exp(-s / 0.02)) * s) * Math.exp(-s / 0.045) * 0.55;
    const wires = lp(bp(noise()).band * 1.8).low * Math.exp(-s / 0.11);
    const v = Math.tanh((shell + wires) * 1.2) * vel;
    writeTo(stems.snare, start + n, v * gl, v * gr);
  }
}

function hat(t, vel, pan = -0.2, open = false) {
  const start = Math.round(t * SR), len = Math.round((open ? 0.24 : 0.05) * SR), hp = svf(7000, 0.8), lp = svf(10500, 0.7), [gl, gr] = panGains(pan);
  for (let n = 0; n < len; n++) {
    const s = n / SR, v = lp(hp(noise()).high).low * Math.exp(-s / (open ? 0.07 : 0.014)) * vel;
    writeTo(stems.hats, start + n, v * gl, v * gr);
  }
}

// Round bass: a sine with a touch of second harmonic, closed down.
function bass(t, dur, midi, vel) {
  const start = Math.round(t * SR), len = Math.round((dur + 0.08) * SR), f = mtof(midi), lp = svf(420, 0.8);
  for (let n = 0; n < len; n++) {
    const s = n / SR, env = Math.min(1, s / 0.012) * (s > dur ? Math.exp(-(s - dur) / 0.03) : 1) * (0.75 + 0.25 * Math.exp(-s / 0.25));
    const v = lp(Math.tanh((Math.sin(TAU * f * s) + 0.22 * Math.sin(TAU * 2 * f * s)) * 1.4)).low * env * vel;
    writeTo(stems.bass, start + n, v, v);
  }
}

// Electric piano: two-operator FM, a tine that fades fast and a stereo tremolo.
function epiano(t, dur, midi, vel, pan) {
  const start = Math.round(t * SR), len = Math.round((dur + 0.6) * SR), f = mtof(midi), [gl, gr] = panGains(pan);
  const bright = 0.35 + 0.65 * vel;
  for (let n = 0; n < len; n++) {
    const s = n / SR;
    const index = (1.25 * Math.exp(-s / 0.35) + 0.18) * bright;
    const env = (1 - Math.exp(-s / 0.003)) * Math.exp(-s / 2.2) * (s > dur ? Math.exp(-(s - dur) / 0.18) : 1);
    const tine = Math.sin(TAU * f * 7.02 * s) * 0.05 * Math.exp(-s / 0.05) * bright;
    const x = (Math.sin(TAU * f * s + index * Math.sin(TAU * f * s)) + tine) * env * vel;
    const trem = 0.14 * Math.sin(TAU * 4.6 * (t + s));
    writeTo(stems.keys, start + n, x * gl * (1 + trem), x * gr * (1 - trem));
  }
}
function chord(t, dur, notes, vel) {
  notes.forEach((m, i) => epiano(t + i * 0.012 + Math.abs(human(0.004)), dur, m, vel * (i === notes.length - 1 ? 0.85 : 1) * (0.92 + rand() * 0.08), (i / (notes.length - 1) - 0.5) * 0.6));
}

// A soft lead, like a muted synth flute: slow attack, late vibrato.
function lead(t, dur, midi, vel) {
  const start = Math.round(t * SR), len = Math.round((dur + 0.35) * SR), f = mtof(midi), lp = svf(2600, 0.7);
  let phase = rand();
  for (let n = 0; n < len; n++) {
    const s = n / SR, vib = 1 + 0.004 * Math.sin(TAU * 5.2 * s) * Math.min(1, Math.max(0, (s - 0.18) / 0.3));
    phase += f * vib / SR; phase -= Math.floor(phase);
    const tri = 1 - 4 * Math.abs(phase - 0.5), env = Math.min(1, s / 0.035) * (s > dur ? Math.exp(-(s - dur) / 0.12) : 1);
    const v = lp(tri * 0.8 + Math.sin(TAU * phase) * 0.4).low * env * vel;
    writeTo(stems.lead, start + n, v * 0.9, v);
  }
}

// Vinyl: a low hiss, crackle and the odd pop, the whole way through.
{
  const hiss = svf(4200, 0.6), crackle = svf(3000, 0.9), [l, r] = stems.vinyl;
  let pop = 0;
  for (let n = 0; n < N; n++) {
    let x = hiss(noise()).low * 0.05;
    if (rand() < 0.0009) pop = (rand() ** 3) * (rand() < 0.5 ? -1 : 1);
    x += crackle(pop).band * 1.6; pop *= 0.82;
    const side = 0.15 * Math.sin(TAU * 0.07 * n / SR);
    l[n] += x * (1 + side); r[n] += x * (1 - side);
  }
}

const keysLevel = { intro: 0.75, a: 0.9, b: 0.85, a2: 0.9, drop: 0.8, b2: 0.85, outro: 0.75 };
for (let bar = 0; bar < BARS; bar++) {
  const sec = section(bar), t = bar * BAR;
  for (const [name, beat, beats] of harmony(bar)) {
    const c = CHORDS[name], on = t + beat * BEAT;
    chord(on + human(), beats === 4 ? BEAT * 1.9 : BEAT * 1.4, c.keys, keysLevel[sec]);
    if (beats === 4) chord(on + 2.5 * BEAT + SWING * S16 + human(), BEAT * 1.2, c.keys, keysLevel[sec] * 0.62);
    if (!['intro', 'outro'].includes(sec)) {
      bass(on + human(0.004), BEAT * (beats === 4 ? 1.6 : 1.2), c.bass, 0.9);
      if (beats === 4) { bass(on + 2.5 * BEAT + SWING * S16, BEAT * 0.8, c.bass, 0.75); bass(on + 3.5 * BEAT + SWING * S16, BEAT * 0.35, c.fifth, 0.6); }
    }
  }

  const drums = ['a', 'b', 'a2', 'b2'].includes(sec);
  if (drums || sec === 'drop') {
    const kicksAt = bar % 4 === 3 ? [0, 7, 10, 14] : bar % 2 ? [0, 7, 10] : [0, 10];
    for (const i of kicksAt) kick(at16(bar, i) + human(0.004), i === 0 ? 0.95 : 0.78);
  }
  if (drums) {
    for (const i of [4, 12]) snare(at16(bar, i) + 0.012 + human(0.004), 0.85);
    if (bar % 4 === 3) snare(at16(bar, 15) + human(0.004), 0.22);
    if (bar % 2 === 0) snare(at16(bar, 9) + human(0.004), 0.12);
    const busy = sec === 'a2' || sec === 'b2';
    for (let i = 0; i < 16; i++) {
      if (!busy && i % 2) continue;
      hat(at16(bar, i) + human(0.005), ([0.5, 0.2, 0.34, 0.24][i % 4]) * (0.85 + rand() * 0.3), i % 2 ? -0.28 : -0.12, i === 14 && bar % 4 === 1);
    }
  }
  if (bar === 3 || bar === 39) for (const i of [12, 14, 15]) snare(at16(bar, i), 0.18 + i * 0.02);

  if (bar % 4 === 0) {
    const play = (phrase, vel, shift = 0) => phrase.forEach(([at, len, note]) => lead(at16(bar, at) + human(0.008), len * S16 * 0.92, note + shift, vel));
    if (sec === 'b' || sec === 'b2') play(bar % 8 === 0 ? PHRASE_A : PHRASE_B, 0.8);
    else if (sec === 'a2') play(bar % 8 === 0 ? PHRASE_B : PHRASE_A, 0.5, -12);
  }
}

// Balance stems by loudness in the body of the song.
const rms = ([l, r], a, b) => { let sum = 0; for (let i = a; i < b; i++) sum += l[i] * l[i] + r[i] * r[i]; return Math.sqrt(sum / (2 * (b - a))) || 1e-9; };
const body = [Math.round(20 * BAR * SR), Math.round(28 * BAR * SR)];
const target = { kick: -13, snare: -18, hats: -29, bass: -15, keys: -16, lead: -21, vinyl: -38 };
const gain = Object.fromEntries(Object.entries(target).map(([name, db]) => [name, 10 ** (db / 20) / rms(stems[name], ...body)]));

// The keys breathe with the kick.
const duck = new Float32Array(N);
for (const [t, vel] of kicks) { const s = Math.round(t * SR); for (let n = 0; n < 0.4 * SR && s + n < N; n++) { const p = n / SR; duck[s + n] = Math.max(duck[s + n], vel * (p < 0.015 ? p / 0.015 : Math.exp(-(p - 0.015) / 0.14))); } }

function freeverb(input, size = 0.82, damp = 0.45) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], alls = [556, 441, 341, 225];
  return [0, 23].map(spread => {
    const out = new Float32Array(N);
    const cb = combs.map(d => ({ buf: new Float32Array(d + spread), i: 0, store: 0 }));
    const ab = alls.map(d => ({ buf: new Float32Array(d + spread), i: 0 }));
    for (let n = 0; n < N; n++) {
      const x = input[n] * 0.015;
      let y = 0;
      for (const c of cb) { const o = c.buf[c.i]; c.store = o * (1 - damp) + c.store * damp; c.buf[c.i] = x + c.store * size; c.i = (c.i + 1) % c.buf.length; y += o; }
      for (const a of ab) { const o = a.buf[a.i]; a.buf[a.i] = y + o * 0.5; a.i = (a.i + 1) % a.buf.length; y = o - y; }
      out[n] = y;
    }
    return out;
  });
}
const send = new Float32Array(N), echoIn = new Float32Array(N);
const sends = { keys: [0.3, 0.12], snare: [0.28, 0], lead: [0.42, 0.35], hats: [0.1, 0] };
for (const [name, [v, e]] of Object.entries(sends)) { const [l, r] = stems[name], g = gain[name]; for (let n = 0; n < N; n++) { const m = (l[n] + r[n]) * 0.5 * g; send[n] += m * v; echoIn[n] += m * e; } }
const echo = [new Float32Array(N), new Float32Array(N)];
{
  const d = Math.round(0.75 * BEAT * SR), lpL = svf(2400), lpR = svf(2400);
  for (let n = 0; n < N; n++) {
    const fromR = n >= d ? echo[1][n - d] : 0, fromL = n >= d ? echo[0][n - d] : 0;
    echo[0][n] = lpL(echoIn[n] + fromR * 0.4).low;
    echo[1][n] = lpR(fromL * 0.85).low;
  }
}
for (let n = 0; n < N; n++) send[n] += (echo[0][n] + echo[1][n]) * 0.3;
const [verbL, verbR] = freeverb(send);

// Mix, then fold the tail onto the start so the loop is seamless.
const mix = [new Float32Array(N), new Float32Array(N)];
for (const [name, [l, r]] of Object.entries(stems)) {
  const g = gain[name], d = name === 'keys' ? 0.28 : name === 'bass' ? 0.35 : name === 'lead' ? 0.15 : 0;
  for (let n = 0; n < N; n++) { const sc = 1 - d * duck[n]; mix[0][n] += l[n] * g * sc; mix[1][n] += r[n] * g * sc; }
}
for (let n = 0; n < N; n++) { mix[0][n] += verbL[n] * 0.85 + echo[0][n] * 0.3; mix[1][n] += verbR[n] * 0.85 + echo[1][n] * 0.3; }
const looped = [new Float32Array(LEN), new Float32Array(LEN)];
for (let n = 0; n < LEN; n++) for (const c of [0, 1]) looped[c][n] = mix[c][n] + (n < TAIL ? mix[c][LEN + n] : 0);

// Tape: a slow wow that completes whole cycles in the loop, a gentle top end and soft saturation.
const out = new Float32Array(LEN * 2);
{
  const cycles = Math.max(1, Math.round(0.45 * LEN / SR)), depth = 22;
  const tone = [svf(7800, 0.6), svf(7800, 0.6)], floor = [svf(32, 0.6), svf(32, 0.6)];
  for (let n = 0; n < LEN; n++) {
    const pos = n + depth * Math.sin(TAU * cycles * n / LEN) + depth * 0.25 * Math.sin(TAU * cycles * 7 * n / LEN);
    const i = Math.floor(pos), frac = pos - i;
    for (const c of [0, 1]) {
      const a = looped[c][((i % LEN) + LEN) % LEN], b = looped[c][(((i + 1) % LEN) + LEN) % LEN];
      const x = floor[c](tone[c](a + (b - a) * frac).low).high;
      out[n * 2 + c] = Math.tanh(x * 1.15) / 1.15;
    }
  }
}

const dir = mkdtempSync(join(tmpdir(), 'ink-music-'));
const raw = join(dir, 'music.f32');
writeFileSync(raw, Buffer.from(out.buffer));
const input = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', raw];
const probe = spawnSync('ffmpeg', ['-hide_banner', ...input, '-af', 'loudnorm=I=-17:TP=-1.5:LRA=7:print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
const stats = JSON.parse(probe.stderr.match(/\{[^{}]*input_i[^{}]*\}/)[0]);
const norm = `loudnorm=I=-17:TP=-1.5:LRA=7:linear=true:measured_I=${stats.input_i}:measured_TP=${stats.input_tp}:measured_LRA=${stats.input_lra}:measured_thresh=${stats.input_thresh}:offset=${stats.target_offset}`;
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...input, '-af', `${norm},aresample=44100`, '-c:a', 'libmp3lame', '-b:a', '160k', join(root, 'assets/music.mp3')]);

// Kick envelope for the stage, 20 samples per second, 0 to 9.
const steps = Math.round(BARS * BAR * 20), envelope = new Array(steps).fill(0);
const shape = [9, 6, 5, 3, 2, 2, 1, 1, 1];
for (const [t, vel] of kicks) shape.forEach((v, i) => { const at = (Math.round(t * 20) + i) % steps; envelope[at] = Math.max(envelope[at], Math.round(v * vel)); });
writeFileSync(join(root, 'src/beat.js'), `// Kick envelope of the soundtrack (scripts/music.mjs), 20 samples per second, 0 to 9. The track loops seamlessly.
const ENVELOPE = '${envelope.join('')}';
export const beatAt = time => Number(ENVELOPE[Math.floor(time * 20) % ENVELOPE.length] ?? 0) / 9;
`);
console.log('music.mp3 and beat.js written', JSON.stringify({ seconds: +(LEN / SR).toFixed(2), input_i: stats.input_i, input_tp: stats.input_tp, gains: Object.fromEntries(Object.entries(gain).map(([k, v]) => [k, +v.toFixed(3)])) }));
