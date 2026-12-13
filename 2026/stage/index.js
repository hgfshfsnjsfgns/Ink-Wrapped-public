import * as THREE from 'three';
import { studio } from './kit.js';
import { SCENES, onImage } from './scenes.js';

// One renderer, one live scene. The page stays usable when WebGL is missing.
export function createStage(canvas, { beat = () => 0, hit } = {}) {
  // Asked first, so a browser without WebGL 2 falls back quietly instead of through three.js errors in the console.
  const attributes = { alpha: true, antialias: true, powerPreference: 'high-performance' };
  const context = canvas.getContext('webgl2', attributes);
  if (!context) throw new Error('WebGL 2 is not available.');
  const renderer = new THREE.WebGLRenderer({ canvas, context, ...attributes });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let environment = studio(renderer);
  const input = { x: 0, y: 0, tx: 0, ty: 0, px: null, py: null, tilt: 0, beat: 0, hit };
  const view = { w: 1, h: 1 };
  let current = null, frameId = 0, last = 0, time = 0, running = true, still = false, ratio = Math.min(devicePixelRatio || 1, 2), slow = 0, weak = false, shown = null;

  // Phones drop the GPU context in the background. The studio light lives only there, so rebuild it.
  canvas.addEventListener('webglcontextrestored', () => {
    environment = studio(renderer);
    if (current) { current.scene.environment = environment; resize(); draw(0); }
  });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    view.w = w; view.h = h; view.ratio = ratio;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    current?.resize(view); if (still) draw(0);
  }
  function draw(dt) {
    if (!current) return;
    input.x += (input.tx - input.x) * Math.min(1, dt * 5); input.y += (input.ty - input.y) * Math.min(1, dt * 5);
    input.beat = beat();
    current.update(time, dt, input);
    renderer.render(current.scene, current.camera);
  }
  onImage(() => { if (still) draw(0); });
  function loop(now) {
    frameId = requestAnimationFrame(loop);
    const raw = (now - last) / 1000; last = now;
    if (!running || !current) return;
    // Lower the resolution after most of a second under 25 fps (low-power iPhones run at 30). If that is not enough, hold a finished picture.
    if (time > .1) slow = raw > .04 ? slow + Math.min(raw, .4) : Math.max(0, slow - raw);
    if (slow > .8) {
      slow = 0;
      if (ratio > .9) { ratio = ratio > 1.5 ? 1.25 : .9; resize(); }
      else if (raw > .07) { weak = true; ratio = Math.min(devicePixelRatio || 1, 1.5); show(...shown); return; }
    }
    const dt = Math.min(raw, .05); time += dt; draw(dt);
  }
  function clear() {
    if (!current) return;
    current.scene.traverse(o => {
      o.geometry?.dispose(); o.dispose?.();
      for (const m of [o.material].flat()) { m?.map?.dispose(); m?.uniforms?.digits?.value?.dispose(); m?.matcap?.dispose(); m?.dispose(); }
    });
    current = null; renderer.clear();
  }
  function show(name, data = {}, { reduced = false } = {}) {
    clear(); cancelAnimationFrame(frameId); frameId = 0;
    if (!SCENES[name]) return;
    shown = [name, data, { reduced }]; reduced ||= weak; slow = 0;
    time = 0; still = reduced; input.px = input.py = null;
    current = SCENES[name](data);
    current.scene.environment = environment;
    renderer.shadowMap.enabled = Boolean(current.shadows);
    renderer.toneMappingExposure = current.exposure ?? 1;
    resize();
    if (reduced) { time = 12; draw(.02); return; }
    last = performance.now(); draw(0); frameId = requestAnimationFrame(loop);
  }
  new ResizeObserver(resize).observe(canvas);
  return { show, hide() { clear(); cancelAnimationFrame(frameId); frameId = 0; },
    set running(value) { running = value; },
    point(x, y) { input.px = x; input.py = y; if (x !== null) { input.tx = x / view.w * 2 - 1; input.ty = y / view.h * 2 - 1; } },
    tilt(value) { input.tilt = value; input.tx = value; } };
}
