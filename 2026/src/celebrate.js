// The mint is confirmed: ink floods the screen, the cards come out of it, the charity stamps them, and the ink drains away.
// It only moves transforms and opacity over one shader, it can be skipped at any moment, and it never plays with reduced motion.
import { LIQUID } from '../stage/ink.js';
import { HEART, MOST, fanCards, place, pose } from './fan.js';

const clamp = v => Math.min(1, Math.max(0, v));
const OUT = 'cubic-bezier(.16, 1, .3, 1)', BACK = 'cubic-bezier(.3, 1.6, .5, 1)';
const COVERED = 620, CARDS = 400, EACH = 55, STAMP = 1200, LEAVE = 3600, DRAIN = 640;

const FLOOD = `#version 300 es
precision highp float;uniform vec2 size,source;uniform float time,fill,level,hit;out vec4 color;${LIQUID}
void main(){
  float unit=min(size.x,size.y),px=1./unit;vec2 p=gl_FragCoord.xy,from=(p-source)/unit,middle=(p-size*vec2(.5,.57))/unit;
  // The stamp sends one ring of light through the ink.
  float r=length(middle),wave=hit>0.?exp(-pow((r-hit*2.1)*6.,2.))*(1.-smoothstep(.15,.95,hit)):0.;
  vec2 q=(p-.5*size)/unit*1.35+vec2(3.1,1.7)-middle/(r+.001)*wave*.12;
  vec2 body=liquid(q,time*.22);float bend=(body.x+body.y)*.42;
  float far=length(max(source,size-source))/unit;
  float depth=min(fill*(far+1.15)-length(from)-.03+bend*smoothstep(0.,.2,fill),level*(size.y/unit+1.3)-.62-p.y/unit+bend);
  float ink=smoothstep(-px,px*1.6,depth);
  // Away from the cards and the words the ink opens on Ink's own picture: lavender at the edge, white further out.
  vec2 d=(p/size-vec2(.5,.48))/vec2(.62,.5);float f=(body.x+body.y)*1.35+2.15-dot(d,d)*1.9,w=fwidth(f)*.9+.004,open=1.-smoothstep(-w,w,f);
  vec2 fold=ribbon(body*1.35+vec2(2.15-dot(d,d)*1.9,0.),.5,.005,px);
  vec3 black=blackOf(q,time*.22)+vec3(.62,.44,1.)*wave*.6;
  black=mix(black,mix(vec3(.8,.73,1.),vec3(.95,.92,1.),smoothstep(0.,.7,fold.y)),fold.x);
  vec3 tone=mix(black,paperOf(-f*.75)-vec3(.3,.45,0.)*wave*.6,open);
  tone=mix(tone,vec3(.62,.44,1.),exp(-max(0.,depth)*13.)*.95);
  float glow=exp(min(0.,depth)*11.)*.5*smoothstep(0.,.08,fill);
  float alpha=mix(glow,1.,ink);
  color=vec4(mix(vec3(.75,.64,1.),tone,ink)*alpha,alpha);
}`;

/** Draws the flood. Without WebGL 2 the screen simply turns dark. */
function createFlood(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, FLOOD]]) {
    const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const at = Object.fromEntries(['size', 'source', 'time', 'fill', 'level', 'hit'].map(name => [name, gl.getUniformLocation(program, name)]));
  return {
    draw({ ratio, source, time, fill, level, hit }) {
      const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.uniform2f(at.size, w, h); gl.uniform2f(at.source, source[0] * ratio, h - source[1] * ratio);
      gl.uniform1f(at.time, time); gl.uniform1f(at.fill, fill); gl.uniform1f(at.level, level); gl.uniform1f(at.hit, hit);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    free() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

// Pixel hearts, cut from the same grid as the season's snow.
const PIXELS = ['0110110', '1111111', '1111111', '0111110', '0011100', '0001000'];
const TONES = ['#35df8d', '#9e70ff', '#c9b3ff', '#35df8d', '#7a45e8'];
function createHearts(canvas, amount) {
  const g = canvas.getContext('2d'), sprites = TONES.map(tone => {
    const sprite = document.createElement('canvas'), ink = sprite.getContext('2d'); sprite.width = 7; sprite.height = 6; ink.fillStyle = tone;
    PIXELS.forEach((row, y) => [...row].forEach((on, x) => { if (on === '1') ink.fillRect(x, y, 1, 1); }));
    return sprite;
  });
  let hearts = [], before = 0;
  return {
    burst(x, y, reach) {
      hearts = Array.from({ length: amount }, (_, i) => {
        const turn = i / amount * Math.PI * 2 + Math.random() * .4, speed = reach * (1.1 + Math.random() * 2.1);
        return { x, y, vx: Math.cos(turn) * speed, vy: Math.sin(turn) * speed - reach * 1.1, cell: 2 + Math.floor(Math.random() * 3), sway: Math.random() * 6, sprite: sprites[i % sprites.length], age: 0, life: 1.5 + Math.random() * 1.1 };
      });
      before = 0;
    },
    draw(now) {
      if (!hearts.length) return;
      const ratio = Math.min(devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight, step = before ? Math.min(.05, (now - before) / 1000) : 0; before = now;
      if (canvas.width !== Math.round(w * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
      g.setTransform(ratio, 0, 0, ratio, 0, 0); g.clearRect(0, 0, w, h); g.imageSmoothingEnabled = false;
      hearts = hearts.filter(heart => heart.age < heart.life);
      for (const heart of hearts) {
        // Thrown hard, then drifting down like the snow.
        heart.age += step; const drag = Math.exp(-3.2 * step); heart.vx *= drag; heart.vy = heart.vy * drag + 300 * step;
        heart.x += (heart.vx + Math.sin(heart.age * 3 + heart.sway) * 14) * step; heart.y += heart.vy * step;
        g.globalAlpha = clamp((heart.life - heart.age) / .4);
        g.drawImage(heart.sprite, Math.round(heart.x - heart.cell * 3.5), Math.round(heart.y - heart.cell * 3), heart.cell * 7, heart.cell * 6);
      }
      g.globalAlpha = 1;
    },
  };
}

/**
 * Plays the confirmation over everything else.
 * host: an element the visitor can still reach, such as the open panel. origin: [x, y] where the ink starts.
 * ready: settles when the page below can show the result. The ink stays a little longer if it is late.
 * cue(name): the sound of each moment. reveal(): called once the ink hides the page. landing(): the fan the cards come home to.
 */
export function celebrate({ host, art, quantity, words, origin, ready = Promise.resolve(), cue = () => {}, reveal = () => {}, landing = () => null, hurry = 1 }) {
  const root = document.createElement('div'), n = Math.min(MOST, quantity), timers = [], wide = pose(n - 1, n).x;
  root.className = 'party'; root.setAttribute('aria-hidden', 'true'); root.style.setProperty('--spread', (1 + 2 * wide + .2).toFixed(3));
  root.innerHTML = `<canvas class="party-ink"></canvas><canvas class="party-hearts"></canvas><div class="party-stage"><div class="party-fan"><span class="fan-stamp">${HEART}</span></div><div class="party-words"><p class="party-count"><b></b></p><strong>Minted.</strong><p class="party-gift"></p></div></div>`;
  const fan = root.querySelector('.party-fan'), stamp = fan.querySelector('.fan-stamp'), tally = root.querySelector('.party-count b'), text = root.querySelector('.party-words'), cards = fanCards(art).slice(0, n);
  fan.prepend(...cards); root.querySelector('.party-gift').textContent = words.gift; tally.textContent = words.count(quantity);
  host.append(root);
  // The top layer puts it over an open panel. Where that is missing, it stays inside the panel's own layer.
  if (root.showPopover) { root.popover = 'manual'; root.showPopover(); }
  let flood = null; try { flood = createFlood(root.querySelector('.party-ink')); } catch { /* The dark ground below is enough. */ }
  if (!flood) root.classList.add('is-plain');
  const hearts = createHearts(root.querySelector('.party-hearts'), Math.round(Math.min(120, 40 + quantity * 3)));
  let ratio = Math.min(devicePixelRatio || 1, innerWidth > 900 ? 1 : 1.5), last = 0, slow = 0;

  let finished, frame = 0, revealed = false, leaving = 0, hit = 0, over = false, reason = 'auto', readyAt = 0;
  const gaps = [];
  const done = new Promise(resolve => { finished = resolve; }), start = performance.now(), ease = t => t * t * (3 - 2 * t);
  const show = () => { if (!revealed) { revealed = true; reveal(); } };
  const at = (time, run) => timers.push(setTimeout(run, time * hurry));
  const move = (element, frames, time, options = {}) => element.animate(frames, { duration: time, easing: OUT, fill: 'both', ...options });

  function paint(now) {
    if (over) return;
    if (!root.isConnected) { reason = 'removed'; end(); return; }
    // A slow phone gets a softer picture, never a slower one.
    if (last) gaps.push(now - last);
    slow = last && now - last > 26 ? slow + 1 : Math.max(0, slow - 1); last = now;
    if (slow > 4 && ratio > .5) { ratio *= .7; slow = 0; }
    flood?.draw({ ratio, source: origin, time: (now - start) / 1000, fill: ease(clamp((now - start) / 600)), level: leaving ? 1 - ease(clamp((now - leaving) / DRAIN)) : 1, hit: hit ? (now - hit) / 1000 : 0 });
    hearts.draw(now);
    frame = requestAnimationFrame(paint);
  }
  function end() {
    if (over) return;
    over = true; cancelAnimationFrame(frame); timers.forEach(clearTimeout); show(); landing()?.arrive?.();
    removeEventListener('keydown', onKey, true); flood?.free(); root.remove();
    // How it went on this screen, for the logs.
    const sorted = gaps.slice().sort((x, y) => x - y), share = k => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))] ?? 0);
    finished({ reason, ms: Math.round(performance.now() - start), frames: gaps.length, median: share(.5), p95: share(.95), worst: share(1), ratio: Math.round(ratio * 100) / 100, webgl: Boolean(flood), readyMs: readyAt ? Math.round(readyAt - start) : -1, quantity });
  }
  // The ink drains and the hand of cards flies to its place in the panel.
  function leave() {
    if (leaving || over) return;
    show(); leaving = performance.now(); cue('drain');
    root.classList.add('is-leaving');
    move(text, [{ opacity: 0, transform: 'translateY(-14px)' }], 160); move(root.querySelector('.party-hearts'), [{ opacity: 0 }], 380);
    const home = landing()?.box(), here = fan.getBoundingClientRect();
    if (home?.width) move(fan, [{ transform: `translate(${home.x + home.width / 2 - here.x - here.width / 2}px, ${home.y + home.height / 2 - here.y - here.height / 2}px) scale(${home.width / here.width})` }], DRAIN, { easing: 'cubic-bezier(.5, 0, .2, 1)' });
    else move(fan, [{ opacity: 0, transform: 'translateY(8%) scale(.86)' }], 320);
    timers.push(setTimeout(end, DRAIN + 30));
  }
  function skip(how = 'tap') { if (performance.now() - start > 300 && !leaving) { reason = how; leave(); } }
  function onKey(event) {
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
    event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) skip('key');
  }
  addEventListener('keydown', onKey, true);
  root.addEventListener('click', event => { event.stopPropagation(); skip(); });

  move(stamp, [{ opacity: 0 }, { opacity: 0 }], 1); text.style.opacity = 0;
  cards.forEach((card, i) => {
    card.style.transform = place(pose(i, n));
    move(card, [{ opacity: 0, transform: `translate(0, 70%) rotate(0deg) scale(.3)`, easing: BACK }, { opacity: 1, offset: .3 }, { opacity: 1, transform: place(pose(i, n)) }], 720, { delay: (CARDS + i * EACH) * hurry });
  });
  cue('flood', n);
  let isReady = false; ready.then(() => { isReady = true; readyAt = performance.now(); }); at(COVERED, () => ready.then(() => { if (!over) show(); }));
  at(CARDS + 260, () => {
    if (leaving) return;
    text.style.opacity = 1;
    [...text.children].forEach((part, i) => move(part, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], 520, { delay: i * 80 }));
    // A large mint is counted up.
    const from = performance.now(); if (quantity > 2) (function count(now) { const k = clamp((now - from) / 620); if (over) return; tally.textContent = words.count(Math.max(1, Math.round(quantity * (1 - (1 - k) ** 3)))); if (k < 1) requestAnimationFrame(count); })(from);
  });
  at(STAMP, () => {
    if (leaving) return;
    move(stamp, [{ opacity: 0, transform: 'rotate(-34deg) scale(2.6)' }, { opacity: 1, transform: 'rotate(-12deg) scale(1)' }], 210, { easing: 'cubic-bezier(.5, 0, .9, .5)' }).finished.then(() => {
      if (over || leaving) return;
      hit = performance.now(); cue('stamp'); navigator.vibrate?.([14, 50, 22]);
      move(fan, [{ transform: 'scale(.955)' }, { transform: 'none' }], 460, { easing: BACK, fill: 'none' });
      const box = stamp.getBoundingClientRect(), side = root.getBoundingClientRect(); hearts.burst(box.x + box.width / 2 - side.x, box.y + box.height / 2 - side.y, Math.min(innerWidth, innerHeight));
    }, () => {});
  });
  at(LEAVE, () => { if (isReady) { leave(); return; } timers.push(setTimeout(leave, 6000)); ready.then(() => timers.push(setTimeout(leave, 250))); });
  frame = requestAnimationFrame(paint);
  return { done, skip, end: () => { if (!over) reason = 'closed'; end(); } };
}
