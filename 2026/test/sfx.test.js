import assert from 'node:assert/strict';
import test from 'node:test';
import { SCORE, createSfx } from '../src/sfx.js';
import { buildChapters } from '../src/chapters.js';
import { demoReport } from '../src/season.js';

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(value) { assert.ok(value > 0); }, setTargetAtTime() {} });
function fakeAudio() {
  const starts = [];
  const node = () => ({ connect: next => next, disconnect() {}, gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(), attack: param(), release: param(), start(at) { assert.ok(Number.isFinite(at) && at >= 0); starts.push(at); }, stop(at) { assert.ok(Number.isFinite(at)); } });
  let last;
  class Context {
    sampleRate = 800; currentTime = 0; state = 'suspended'; destination = node();
    constructor() { last = this; for (const name of ['Gain', 'Convolver', 'Oscillator', 'BufferSource', 'BiquadFilter', 'StereoPanner', 'DynamicsCompressor']) this[`create${name}`] = node; }
    createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: i => data[i] }; }
    async resume() { await this.ready; this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
  }
  return { Context, starts, get ctx() { return last; } };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

test('every chapter has a score that fits inside its screen time', async () => {
  const audio = fakeAudio(), sfx = createSfx(audio.Context, () => 0);
  sfx.set(true); await settle();
  for (const chapter of buildChapters(demoReport())) {
    assert.ok(SCORE[chapter.id], chapter.id);
    audio.starts.length = 0;
    sfx.chapter(chapter.id, { ...chapter.data, ...chapter.sound });
    if (chapter.id !== 'marbles') assert.ok(audio.starts.length, chapter.id);
    assert.ok(Math.max(0, ...audio.starts) < (chapter.seconds || 8) + .2, chapter.id);
  }
});

test('a slow audio device joins the chapter instead of playing it late', async () => {
  const audio = fakeAudio();
  let time = 10, ready;
  const sfx = createSfx(audio.Context, () => time);
  audio.Context.prototype.ready = new Promise(resolve => { ready = resolve; });
  sfx.chapter('podium', {}); sfx.set(true); await settle();
  assert.equal(audio.starts.length, 0);
  time = 11.2; ready(); await settle();
  assert.ok(Math.abs(Math.min(...audio.starts) - .22) < .01);
});

test('holding a chapter suspends its sound and muting stays silent', async () => {
  const audio = fakeAudio(), sfx = createSfx(audio.Context, () => 0);
  sfx.chapter('day', {}); sfx.set(true); await settle();
  const scheduled = audio.starts.length;
  sfx.hold(true); await settle(); assert.equal(audio.ctx.state, 'suspended');
  sfx.cue('tap'); sfx.bead(1, 0); assert.equal(audio.starts.length, scheduled);
  sfx.hold(false); await settle(); assert.equal(audio.ctx.state, 'running'); assert.equal(audio.starts.length, scheduled);
  sfx.set(false); await settle(); sfx.chapter('city', { daily: [1, 2], peak: 1 }); sfx.cue('ink');
  assert.equal(audio.ctx.state, 'suspended'); assert.equal(audio.starts.length, scheduled);
});

test('a browser without Web Audio still plays the story', () => {
  const sfx = createSfx(null);
  sfx.set(true); sfx.chapter('opening'); sfx.cue('ink'); sfx.bead(1, 0); sfx.hold(true); sfx.stop();
});

test('the loading command types with the keyboard, even while the audio device opens', async () => {
  const { TYPE_STEP } = await import('../src/sfx.js');
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../app.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`calc(var(--chars, 22) * ${String(TYPE_STEP).replace(/^0/, '')}s)`), 'The keys and the letters keep the same pace');
  let time = 0, ready;
  const audio = fakeAudio(), sfx = createSfx(audio.Context, () => time);
  audio.Context.prototype.ready = new Promise(resolve => { ready = resolve; });
  sfx.set(true); sfx.cue('typing', 22);
  assert.equal(audio.starts.length, 0);
  time = .3; ready(); await settle();
  // Each key has a tick and a thock; Enter has both too.
  assert.equal(audio.starts.length, 2 * 22 + 2);
  assert.ok(Math.max(...audio.starts) < 22 * TYPE_STEP + .2);
  const late = fakeAudio(), quiet = createSfx(late.Context, () => time);
  let open; late.Context.prototype.ready = new Promise(resolve => { open = resolve; });
  time = 0; quiet.set(true); quiet.cue('typing', 22); time = 2; open(); await settle();
  assert.equal(late.starts.length, 0, 'A cue never plays seconds late');
  quiet.cue('page'); quiet.cue('step'); assert.ok(late.starts.length >= 3);
});
