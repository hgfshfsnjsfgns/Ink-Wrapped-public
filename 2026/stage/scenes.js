import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LIQUID } from './ink.js';
import { GREEN, satin, clamp, ease, frame, clay, isSide, mix, seeded, spring } from './kit.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const perspective = (fov = 32) => new THREE.PerspectiveCamera(fov, 1, .1, 200);
const dummy = new THREE.Object3D();
function place(mesh, i, p, s, rx = 0, ry = 0, rz = 0) {
  dummy.position.copy(p); dummy.rotation.set(rx, ry, rz);
  if (typeof s === 'number') dummy.scale.setScalar(Math.max(1e-5, s)); else dummy.scale.copy(s);
  dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
}

/* Digits turn inside out where the liquid passes. */
const INK = `precision highp float;varying vec2 at;uniform float time,grow,beat,seed,wide,word,zoom,wild,depth,roof;uniform vec2 look,focus;uniform vec3 hold,reach;uniform sampler2D digits;${LIQUID}
void main(){vec2 p=(at-.5)*vec2(wide,1.),q=p*zoom+seed*7.3+look*.12;float t=time*.09;
  // hold keeps ink under the words and the emblem. Its border is steeper than the open liquid, so the shapes are stronger there.
  vec2 d=(p-focus)/hold.xy,body=liquid(q,t)*wild;body.x+=hold.z*(1.-dot(d,d))+grow+beat*.05-3.*smoothstep(roof-.07,roof,p.y);float f=body.x+body.y;
  float px=fwidth(p.y),w=fwidth(f)*.9+.004,ink=smoothstep(-w,w,f);
  vec2 band=ribbon(body,depth,max(.0001,reach.x+reach.y*noise(q*reach.z+t+seed)),px);float light=band.x*smoothstep(0.,.004,reach.x+reach.y*noise(q*reach.z+t+seed));
  vec3 paper=mix(paperOf(-f/wild),mix(vec3(.8,.73,1.),vec3(.95,.92,1.),smoothstep(0.,.7,band.y)),light);ink*=1.-light;
  if(word>0.){float m=texture2D(digits,at).r*word;ink=abs(ink-m);paper=mix(paper,vec3(1.),m);}
  gl_FragColor=vec4(mix(paper,blackOf(q,t),ink),1.);}`;
function poster(text, view, centre, size) {
  const canvas = document.createElement('canvas'), k = Math.min(2, 2048 / Math.max(view.w, view.h)); canvas.width = Math.round(view.w * k); canvas.height = Math.round(view.h * k);
  const g = canvas.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height); g.scale(k, k);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${size}px Satoshi, Arial`; g.letterSpacing = `${-size * .035}px`;
  g.fillText(text, (isSide(view) ? .75 : .5) * view.w, centre * view.h);
  const map = new THREE.CanvasTexture(canvas); map.generateMipmaps = false; map.minFilter = THREE.LinearFilter; return map;
}
function liquid({ seed = 1, mood = 'cover', text = '' } = {}) {
  const open = mood === 'cover';
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const uniforms = { time: { value: 0 }, grow: { value: 0 }, beat: { value: 0 }, seed: { value: seed }, wide: { value: 1 }, word: { value: 0 }, zoom: { value: open ? 3.5 : 3.1 }, wild: { value: open ? 1 : 1.5 }, depth: { value: open ? .3 : .7 }, roof: { value: 9 }, reach: { value: open ? V(.022, .02, 1.1) : V(.006, .03, .8) }, look: { value: new THREE.Vector2() }, focus: { value: new THREE.Vector2() }, hold: { value: V(1, 1, 0) }, digits: { value: null } };
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, depthTest: false, toneMapped: false, vertexShader: 'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: INK }));
  sheet.frustumCulled = false; scene.add(sheet);
  let still = 0;
  return { scene, camera, flat: true,
    resize(view) {
      const wide = view.w / view.h, side = isSide(view), column = Math.min(wide, .54); uniforms.wide.value = wide;
      // The controls at the top are black: no ink under them.
      if (!open) uniforms.roof.value = .5 - 60 / view.h;
      if (mood === 'opening') { uniforms.focus.value.set(side ? wide / 4 : 0, .03); uniforms.hold.value.set(side ? wide * .22 : Math.max(column * .5, wide * .28), .3, 1.75); uniforms.digits.value?.dispose(); uniforms.digits.value = poster(text, view, side ? .55 : .47, (side ? view.w * .46 : Math.min(view.w, view.h * .54)) * .365); uniforms.word.value = 1; still = -.72; }
      else if (mood === 'persona') { uniforms.focus.value.set(side ? wide / 4 : 0, side ? -.04 : .03); uniforms.hold.value.set(side ? wide * .22 : Math.max(column * .56, wide * .3), side ? .46 : .33, 1.95); still = -.85; }
      else { uniforms.focus.value.set(0, 0); uniforms.hold.value.set(Math.max(.4, wide * .62), .62, .1); still = -.02; }
    },
    update(t, _, input) {
      uniforms.time.value = t + seed * 13; uniforms.beat.value = input.beat; uniforms.look.value.set(input.x, -input.y);
      uniforms.grow.value = still - (1 - ease(t / (mood === 'cover' ? 1.8 : 2.3))) * 2.6;
    } };
}
const cover = data => liquid({ seed: 3.2, ...data }), opening = data => liquid({ seed: 5.1, mood: 'opening', text: '2026', ...data }), persona = data => liquid({ mood: 'persona', ...data });

/* Transactions: every ball is a real transaction, dropped into the screen. */
function marbles({ count, ceiling = .43 }) {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(0, 1, 1, 0, -2000, 2000);
  const n = Math.min(count, 420);
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, ...(n > 150 ? [22, 14] : [36, 24])), clay(0xffffff), n);
  const tones = [0x0b0b0d, 0x6a36e0, 0xffffff, 0x0b0b0d, 0xe4d9ff, 0xffffff].map(c => new THREE.Color(c));
  const random = seeded(count + 3);
  for (let i = 0; i < n; i++) mesh.setColorAt(i, i === n - 1 ? new THREE.Color(GREEN) : tones[Math.floor(random() * tones.length)]);
  mesh.frustumCulled = false; scene.add(mesh);
  const sun = new THREE.DirectionalLight(0xfff6ee, 2.15); sun.position.set(-.5, 1, .8); scene.add(sun);
  const x = new Float32Array(n), y = new Float32Array(n), px = new Float32Array(n), py = new Float32Array(n), r = new Float32Array(n), z = new Float32Array(n);
  let W = 0, H = 0, left = 0, base = 0, acc = 0, clock = 0;
  const cells = new Map();
  function layout(view) {
    const first = !W, was = { left, W, base };
    W = view.w; H = view.h; left = isSide(view) ? W / 2 : 0;
    Object.assign(camera, { left: 0, right: W, top: H, bottom: 0 }); camera.updateProjectionMatrix();
    base = clamp(Math.sqrt((W - left) * H * (left ? .7 : ceiling) * .80 / (n * Math.PI * 1.06)), 5, Math.min(W, H * .54) * .17);
    const s = seeded(99);
    for (let i = 0; i < n; i++) {
      r[i] = base * (.76 + s() * .48);
      if (first) { x[i] = px[i] = left + r[i] + s() * (W - left - 2 * r[i]); y[i] = py[i] = H + r[i] + (i / n) * H * 1.55 + s() * 40; z[i] = 0; }
      // A turned phone or a resized window: the pile keeps its shape in the new frame (the right half on a phone
      // on its side), then settles at once. A still frame never steps again, so it would keep the stretched pile.
      else { x[i] = px[i] = left + r[i] + clamp((x[i] - was.left) / Math.max(1, was.W - was.left)) * Math.max(0, W - left - 2 * r[i]); y[i] = py[i] = y[i] * base / (was.base || base); }
    }
    if (!first && clock) for (let i = 0; i < 240; i++) step(1 / 90, { tilt: 0, px: null, py: null, hit: null });
  }
  function step(dt, input) {
    const g = -H * 2.5 * dt * dt, size = base * 2.5;
    for (let i = 0; i < n; i++) {
      let vx = (x[i] - px[i]) * .995, vy = (y[i] - py[i]) * .995;
      const limit = base * .9, v = Math.hypot(vx, vy);
      if (v > limit) { vx *= limit / v; vy *= limit / v; }
      px[i] = x[i]; py[i] = y[i];
      x[i] += vx + input.tilt * H * .9 * dt * dt; y[i] += vy + g;
      if (input.px !== null) {
        const dx = x[i] - input.px, dy = y[i] - (H - input.py), d = Math.hypot(dx, dy) || 1, reach = Math.max(58, base * 2.4) + r[i];
        if (d < reach) { x[i] += dx / d * (reach - d) * .22; y[i] += dy / d * (reach - d) * .22; }
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      cells.clear();
      for (let i = 0; i < n; i++) { const key = Math.floor(x[i] / size) * 4096 + Math.floor(y[i] / size); const c = cells.get(key); if (c) c.push(i); else cells.set(key, [i]); }
      for (let i = 0; i < n; i++) {
        const cx = Math.floor(x[i] / size), cy = Math.floor(y[i] / size);
        for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const j of cells.get((cx + a) * 4096 + cy + b) ?? []) {
          if (j <= i) continue;
          const dx = x[j] - x[i], dy = y[j] - y[i], gap = r[i] + r[j], d2 = dx * dx + dy * dy;
          if (d2 >= gap * gap || !d2) continue;
          const d = Math.sqrt(d2), push = (gap - d) / d * .5;
          if (!pass && input.hit) { const speed = ((x[i] - px[i] - x[j] + px[j]) * dx + (y[i] - py[i] - y[j] + py[j]) * dy) / d / base; if (speed > .16) input.hit(Math.min(1, speed), (x[i] / W - .5) * 1.4); }
          x[i] -= dx * push; y[i] -= dy * push; x[j] += dx * push; y[j] += dy * push;
        }
        if (x[i] < left + r[i]) x[i] = left + r[i]; else if (x[i] > W - r[i]) x[i] = W - r[i];
        if (y[i] < r[i]) { y[i] = r[i]; px[i] = mix(px[i], x[i], .08); }
      }
    }
  }
  return { scene, camera, resize: layout,
    update(t, dt, input) {
      // A still frame opens on the settled pile.
      if (!clock && t > 1) for (let i = 0; i < 420; i++) step(1 / 90, { ...input, hit: null });
      clock = t; acc = Math.min(acc + dt, .06);
      for (; acc >= 1 / 90; acc -= 1 / 90) step(1 / 90, input);
      for (let i = 0; i < n; i++) place(mesh, i, V(x[i], y[i], z[i]), r[i]);
      mesh.instanceMatrix.needsUpdate = true;
    } };
}

/* Calendar: twelve blocks, one tower per day. */
function city({ daily, until, peak }) {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 200), world = new THREE.Group();
  scene.add(world);
  const max = Math.max(1, ...daily);
  const geometry = new RoundedBoxGeometry(.86, 1, .86, 2, .12); geometry.translate(0, .5, 0);
  const mesh = new THREE.InstancedMesh(geometry, clay(0xffffff), daily.length);
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
  const low = new THREE.Color(0xd2bfff), high = new THREE.Color(0x7a42f0), idle = new THREE.Color(0xdcdce0), coming = new THREE.Color(0xf4f4f5);
  const days = daily.map((value, i) => {
    const date = new Date(Date.UTC(2026, 0, 1 + i)), month = date.getUTCMonth();
    const offset = (new Date(Date.UTC(2026, month, 1)).getUTCDay() + 6) % 7, cell = offset + date.getUTCDate() - 1;
    const x = (month % 3 - 1) * 8.5 + cell % 7 - 3, z = (Math.floor(month / 3) - 1.5) * 9.2 + Math.floor(cell / 7) - 2.5;
    mesh.setColorAt(i, i === peak ? new THREE.Color(GREEN) : value ? low.clone().lerp(high, Math.sqrt(value / max)) : i < until ? idle : coming);
    return { x, z, h: value ? .6 + 5.4 * (value / max) ** 1.15 : .16, delay: .25 + i / daily.length * 1.9 };
  });
  world.add(mesh);
  const names = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  names.forEach((name, i) => {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 72;
    const ctx = canvas.getContext('2d'); ctx.font = '55px "Departure Mono", monospace'; ctx.fillStyle = '#000'; ctx.fillText(name, 4, 56);
    const map = new THREE.CanvasTexture(canvas); map.anisotropy = 8; map.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.24), new THREE.MeshBasicMaterial({ map, transparent: true }));
    label.rotation.x = -Math.PI / 2; label.position.set((i % 3 - 1) * 8.5 - 1.2, .02, (Math.floor(i / 3) - 1.5) * 9.2 + 3.95); world.add(label);
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.ShadowMaterial({ opacity: .17, color: 0x1b1030 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; world.add(floor);
  const sun = new THREE.DirectionalLight(0xfff6ee, 2.65); sun.position.set(-16, 24, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -.0006; sun.shadow.normalBias = .04;
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, far: 80 }); scene.add(sun);
  let view;
  return { scene, camera, shadows: true, exposure: .92,
    resize(next) { view = next; },
    update(t, _, input) {
      for (const [i, d] of days.entries()) place(mesh, i, V(d.x, 0, d.z), new THREE.Vector3(1, Math.max(.01, d.h * spring((t - d.delay) / 1.1)), 1));
      mesh.instanceMatrix.needsUpdate = true;
      world.rotation.y = -.2 + Math.sin(t * .22) * .05 + input.x * .12 + (1 - ease(t / 3)) * .9;
      const column = Math.min(view.w, view.h * .54), zoom = mix(.62, 1, ease(t / 3));
      const side = isSide(view);
      const width = side ? 62 * zoom * view.w / view.h * .72 : Math.max(33.5 * view.w / column, 58 * view.w / view.h) * zoom, height = width * view.h / view.w;
      const shift = side ? width / 4 : 0, lift = height * (side ? .05 : .085);
      Object.assign(camera, { left: -width / 2 - shift, right: width / 2 - shift, top: height / 2 + lift, bottom: -height / 2 + lift });
      camera.position.set(0, 30, 20); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
    } };
}

/* Streak: one link per consecutive day. */
function chain({ days }) {
  const scene = new THREE.Scene(), camera = perspective(30), group = new THREE.Group(); scene.add(group);
  const n = clamp(days, 2, 48);
  class Link extends THREE.Curve { getPoint(t, out = V()) { const a = t * Math.PI * 2, c = Math.cos(a); return out.set(c * .36 + Math.sign(c) * Math.min(1, Math.abs(c) * 3) * .27, Math.sin(a) * .4, 0); } }
  const geometry = new THREE.TubeGeometry(new Link(), 72, .135, 18, true);
  const a = new THREE.InstancedMesh(geometry, satin(0xffffff), Math.ceil(n / 2)), b = new THREE.InstancedMesh(geometry, clay(0x8a55ff), Math.floor(n / 2));
  for (const m of [a, b]) { m.frustumCulled = false; group.add(m); }
  // Short streaks hang as one line; longer ones wind into a coil. The pitch keeps links touching.
  const pitch = .86, turns = Math.max(0, n * pitch / 11.5), radius = n < 8 ? 0 : 1.75, length = n * pitch;
  const circle = radius ? Math.sqrt((length / Math.max(.6, turns)) ** 2) / (2 * Math.PI) : 0;
  const rise = n < 8 ? length : Math.min(4.6, Math.max(2.2, turns * 1.12));
  const at = s => { const t = s - .5, w = t * turns * 2 * Math.PI; return radius ? V(Math.sin(w) * circle, -t * rise, Math.cos(w) * circle) : V(t * length * .86, -t * length * .5, 0); };
  const links = Array.from({ length: n }, (_, i) => {
    const s = (i + .5) / n, p = at(s), dir = at(s + .004).sub(at(s - .004)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(V(1), dir).multiply(new THREE.Quaternion().setFromAxisAngle(V(1), i % 2 ? Math.PI / 2 + .25 : .25));
    return { p, q, delay: .25 + i / n * 1.7 };
  });
  return { scene, camera,
    resize(view) { camera.position.set(0, 1.7, frame(camera, view, radius ? circle * 2 + 1.5 : Math.max(4.2, length * .86 + 1.2), radius ? rise + 1.6 : Math.max(3.4, length * .5 + 1.4), radius ? .705 : .66, radius ? .385 : .46)); camera.lookAt(0, 0, 0); },
    update(t, _, input) {
      for (const [i, link] of links.entries()) {
        const k = spring((t - link.delay) / .7);
        dummy.position.copy(link.p).multiplyScalar(1 + (1 - clamp(k)) * 1.4); dummy.quaternion.copy(link.q); dummy.scale.setScalar(Math.max(.001, k)); dummy.updateMatrix();
        (i % 2 ? b : a).setMatrixAt(i >> 1, dummy.matrix);
      }
      a.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = true;
      group.rotation.set(.1 + input.y * .2, radius ? t * .32 + input.x * .6 : Math.sin(t * .6) * .38 + input.x * .3, radius ? .16 : 0);
    } };
}

/* Tokens: the most moved assets, minted as coins. */
// Logos load after the first draw, so a still scene must be drawn again.
let redraw = () => {};
export const onImage = handler => { redraw = handler; };
function coinFace(asset) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d'), map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  ctx.fillStyle = asset.tone; ctx.fillRect(0, 0, 512, 512);
  const label = [...asset.symbol].slice(0, 6).join('');
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${label.length < 4 ? 190 : label.length < 5 ? 150 : 112}px Satoshi, Arial`; ctx.fillText(label, 256, 268);
  if (asset.logo) {
    const image = new Image();
    image.onload = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 512, 512); ctx.drawImage(image, 0, 0, 512, 512); map.needsUpdate = true; redraw(); };
    image.src = asset.logo;
  }
  return map;
}
function coins({ assets }) {
  const scene = new THREE.Scene(), camera = perspective(), group = new THREE.Group(); scene.add(group);
  const rim = new THREE.LatheGeometry([[.93, -.1], [.96, -.15], [1.03, -.15], [1.07, -.1], [1.07, .1], [1.03, .15], [.96, .15], [.93, .1]].map(p => new THREE.Vector2(...p)), 96);
  const face = new THREE.CircleGeometry(.95, 96);
  const items = assets.map((asset, i) => {
    const coin = new THREE.Group(), map = coinFace(asset), skin = new THREE.MeshPhysicalMaterial({ map, roughness: .78, envMapIntensity: .6 });
    const edge = new THREE.Mesh(rim, satin(i ? 0xf6f2ff : 0x9e70ff)); edge.rotation.x = Math.PI / 2; coin.add(edge);
    for (const side of [1, -1]) { const disc = new THREE.Mesh(face, skin); disc.position.z = .1 * side; if (side < 0) disc.rotation.y = Math.PI; coin.add(disc); }
    group.add(coin); return coin;
  });
  const light = new THREE.DirectionalLight(0xfff6ee, 1.85); light.position.set(-2, 4, 6); scene.add(light);
  return { scene, camera,
    resize(view) { camera.position.set(0, .7, frame(camera, view, 4.9, 4.9, .575, .5)); camera.lookAt(0, 0, 0); },
    update(t, _, input) {
      items.forEach((coin, i) => {
        const k = spring((t - .15 - i * .14) / 1.3), drop = (1 - ease((t - .15 - i * .14) / .9)) * 7;
        if (!i) { coin.position.set(0, drop + .06 * Math.sin(t * 1.4), 0); coin.rotation.set(input.y * .35, (1 - ease(t / 2.4)) * 14 + Math.sin(t * .7) * .55 + input.x * .6, -.08); coin.scale.setScalar(Math.max(.001, k * 1.22)); return; }
        const a = (i - 1) / (items.length - 1) * 6.283 + t * .36 + .6, depth = Math.sin(a);
        coin.position.set(Math.cos(a) * 1.72, drop + Math.cos(a) * .5 - depth * 1.75, depth * 1.2 + .1);
        coin.rotation.set(0, Math.sin(t * .9 + i * 1.7) * .8, .12 * Math.sin(t + i)); coin.scale.setScalar(Math.max(.001, k * (.6 - i * .035)));
      });
    } };
}

/* Rank: a mountain of wallets, ordered by activity, with yours lit. */
function summit({ share }) {
  const scene = new THREE.Scene(), camera = perspective(34), group = new THREE.Group(); scene.add(group);
  const n = 1400, height = 5.6, mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), clay(0xffffff), n);
  const tones = [0x2c2a33, 0x4a3d75, 0x7650d8, 0x9e70ff, 0xf4efff].map(c => new THREE.Color(c)), random = seeded(5);
  const spots = Array.from({ length: n }, (_, i) => {
    const q = (i + .5) / n, r = 2.9 * Math.sqrt(q) ** 1.12, a = i * 2.39996;
    const y = height * (1 - Math.sqrt(q)) ** 1.35 + (random() - .5) * .07;
    mesh.setColorAt(i, tones[clamp(Math.floor((1 - Math.sqrt(q)) * 5.2), 0, 4)]);
    return { p: V(Math.cos(a) * r, y, Math.sin(a) * r), s: .096 + random() * .03, delay: .2 + (1 - y / height) * -.9 + .9 + random() * .25 };
  });
  mesh.frustumCulled = false; group.add(mesh);
  const q = clamp(share / 100, .0005, 1), own = V(0, height * (1 - Math.sqrt(q)) ** 1.35, 2.9 * Math.sqrt(q) ** 1.12);
  const you = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), clay(GREEN, { emissive: GREEN, emissiveIntensity: .3 })); scene.add(you);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, .035, 12, 80), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true })); scene.add(ring);
  const sun = new THREE.DirectionalLight(0xfff6ee, 2.35); sun.position.set(-4, 8, 5); scene.add(sun);
  const target = V(); let distance = 16;
  return { scene, camera,
    // Short phones keep the header and title at their size, so the peak sits a little lower and smaller.
    resize(view) { const short = view.h < 700; distance = frame(camera, view, 6.5, 6.7, short ? .7 : .665, short ? .42 : .47); },
    update(t, _, input) {
      spots.forEach((d, i) => { const k = ease((t - d.delay) / .7); place(mesh, i, V(d.p.x, d.p.y - (1 - k) * 2.2, d.p.z), d.s * k); });
      mesh.instanceMatrix.needsUpdate = true; group.rotation.y = t * .1;
      const climb = ease((t - 1.5) / 1.7), s = climb;
      you.position.set(own.x, mix(0, own.y, s) + .2 + Math.sin(t * 2.4) * .04, mix(3.3, own.z + .16, s));
      const size = .23 * spring((t - 1.2) / .8) * (1 + input.beat * .12); you.scale.setScalar(Math.max(.001, size));
      const wave = (t * .6) % 1; ring.position.copy(you.position); ring.scale.setScalar(Math.max(.001, size * (1.1 + wave * 2.2))); ring.material.opacity = t > 3 ? (1 - wave) * .9 : 0;
      target.set(0, height * .46, 0); camera.position.set(Math.sin(input.x * .25) * distance, height * .46 + 3.4 + input.y, distance * .97); camera.lookAt(target); ring.quaternion.copy(camera.quaternion);
    } };
}

/* All of Ink: the three apps most wallets used. Green balls mark the ones this wallet used too. */
function podium({ places }) {
  const scene = new THREE.Scene(), camera = perspective(28), world = new THREE.Group(); scene.add(world);
  const steps = [[0, 3.5, 0x8d5bfb, '#fff'], [-1.78, 2.55, 0x0b0b0d, '#fff'], [1.78, 1.8, 0xffffff, '#000']].slice(0, places.length).map(([x, h, color, ink], i) => {
    const group = new THREE.Group(); group.position.x = x; world.add(group);
    const box = new THREE.Mesh(new RoundedBoxGeometry(1.7, h, 1.7, 5, .16), clay(color)); box.position.y = h / 2; box.castShadow = box.receiveShadow = true; group.add(box);
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = ink; ctx.textAlign = 'center';
    ctx.font = '700 330px Satoshi, Arial'; ctx.fillText(String(i + 1), 256, 270);
    let size = 112; do ctx.font = `700 ${size -= 4}px Satoshi, Arial`; while (ctx.measureText(places[i].name).width > 450);
    ctx.fillText(places[i].name, 256, 400);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false })); label.position.set(0, h - .9, .856); group.add(label);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(.42, 40, 28), places[i].yours ? clay(GREEN) : satin()); ball.castShadow = true; group.add(ball);
    return { group, ball, h, delay: .35 + (2 - i) * .4 };
  });
  const count = 150, random = seeded(21), colors = [0x9e70ff, 0x35df8d, 0x0b0b0d, 0xffffff, 0xcdb8ff].map(c => new THREE.Color(c));
  const paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(.13, .2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), count); paper.frustumCulled = false; scene.add(paper);
  const bits = Array.from({ length: count }, (_, i) => { paper.setColorAt(i, colors[i % 5]); return { x: (random() - .5) * 10, y: random() * 11, z: -3 + random() * 2.2, v: .7 + random() * .8, a: random() * 6.3 }; });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .2, color: 0x1b1030 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; world.add(floor);
  const sun = new THREE.DirectionalLight(0xfff6ee, 2.45); sun.position.set(-4, 9, 7); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 6; sun.shadow.normalBias = .03;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 7, bottom: -5, far: 30 }); scene.add(sun);
  let distance = 16;
  return { scene, camera, shadows: true,
    resize(view) { distance = frame(camera, view, 6, 5.6, .58, .5); },
    update(t, _, input) {
      for (const [i, { group, ball, h, delay }] of steps.entries()) {
        group.position.y = -(h + .3) * (1 - spring((t - delay) / 1.2));
        const bounce = Math.abs(Math.sin(t * 2.6 + i * .9)), land = ease((t - delay - .55) / .6);
        ball.position.y = h + .42 + bounce * (.32 + input.beat * .25) + (1 - land) * 7; ball.visible = t > delay + .5;
        ball.scale.set(1 + (1 - bounce) * .05, 1 - (1 - bounce) * .07, 1 + (1 - bounce) * .05);
      }
      const shown = clamp((t - 1.7) / .5);
      bits.forEach((b, i) => { const y = 8 - ((b.y + Math.max(0, t - 1.7) * b.v) % 9); place(paper, i, V(b.x + Math.sin(t + b.a) * .3, y, b.z), shown * clamp(y + 1) * clamp(5.9 - y), t * b.v * 2 + b.a, t + b.a, b.a); });
      paper.instanceMatrix.needsUpdate = true;
      world.rotation.y = Math.sin(t * .5) * .16 + input.x * .25 - (1 - ease(t / 2.2)) * .9;
      camera.position.set(0, 4.4 + input.y * .5, distance); camera.lookAt(0, 2.1, 0);
    } };
}

/* Nado: a stippled storm with one ring per week, over a halftone floor. Busier weeks are denser; the best one is green. */
const DOT = 'gl_PointSize=max(1.4,size*scale/-view.z);gl_Position=projectionMatrix*view;';
function tornado({ weeks }) {
  const scene = new THREE.Scene(), camera = perspective(30), max = Math.max(1, ...weeks), peak = weeks.indexOf(max), random = seeded(17), home = [], look = [];
  weeks.forEach((value, week) => {
    const q = week / (weeks.length - 1), share = Math.sqrt(value / max), best = value > 0 && week === peak;
    const n = Math.round((60 + 260 * share) * (.4 + q) * (best ? 1.5 : 1));
    for (let i = 0; i < n; i++) {
      const loose = random() ** 5, spot = clamp(q + (random() - .5) * (best ? .05 : .022));
      home.push(spot, random() * 6.283, 1 + (random() - .5) * .16 + loose * .5);
      look.push((best ? .03 : .026) + random() * (best ? .045 : .02) + share * .012, best ? 1 : 0, random());
    }
  });
  const storm = new THREE.BufferGeometry();
  storm.setAttribute('position', new THREE.Float32BufferAttribute(home, 3)); storm.setAttribute('look', new THREE.Float32BufferAttribute(look, 3));
  const uniforms = { time: { value: 0 }, beat: { value: 0 }, lean: { value: 0 }, scale: { value: 900 } };
  const bend = 'float bend(float q){return sin(time*.9+q*4.2)*.42*(1.1-q*.75)+lean*.7*q;}';
  const cloud = new THREE.Points(storm, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false,
    vertexShader: `uniform float time,beat,lean,scale;attribute vec3 look;varying vec4 tone;${bend}
      void main(){float q=position.x,k=1.-pow(1.-clamp((time-.1-q*1.4)/1.1,0.,1.),4.);float a=position.y+time*(2.7-1.6*q)+q*7.+(1.-k)*4.;
      float r=(.14+.5*q+1.7*pow(q,2.6))*position.z*(1.+(1.-k)*2.2+beat*.07);vec3 p=vec3(cos(a)*r+bend(q),q*5.8-(1.-k)*1.2,sin(a)*r);
      vec4 view=modelViewMatrix*vec4(p,1.);float size=look.x*k;float back=smoothstep(-1.,1.,-sin(a));
      tone=vec4(mix(vec3(mix(.05,.5,look.z*look.z)+back*.22),vec3(.07,.68,.3),look.y),k*(1.-back*.35*(1.-look.y)));${DOT}}`,
    fragmentShader: 'varying vec4 tone;void main(){gl_FragColor=tone;}' }));
  cloud.frustumCulled = false; scene.add(cloud);
  const floor = [];
  for (let x = -30; x <= 30; x++) for (let z = -30; z <= 30; z++) if (Math.hypot(x, z) < 30.5) floor.push(x * .125, -.12, z * .125);
  const plate = new THREE.BufferGeometry(); plate.setAttribute('position', new THREE.Float32BufferAttribute(floor, 3));
  const ground = new THREE.Points(plate, new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false,
    vertexShader: `uniform float time,beat,lean,scale;varying float ink;${bend}
      void main(){vec3 p=position;float d=length(p.xz-vec2(bend(0.),0.)),w=.5+.5*sin(d*5.-time*4.2);float k=smoothstep(d*.28,d*.28+.7,time);p.y+=w*.05*exp(-d*.5);
      vec4 view=modelViewMatrix*vec4(p,1.);float size=(.016+.05*w*exp(-d*.55)+beat*.012)*k;ink=k*(1.-smoothstep(2.2,3.7,d));${DOT}}`,
    fragmentShader: 'varying float ink;void main(){gl_FragColor=vec4(vec3(.16),ink*.75);}' }));
  ground.frustumCulled = false; scene.add(ground);
  let distance = 16;
  return { scene, camera,
    resize(view) { const short = view.w / view.h > .52; distance = frame(camera, view, 5.5, 6.4, short ? .6 : .56, short ? .4 : .47); uniforms.scale.value = view.h * view.ratio / (2 * Math.tan(Math.PI / 12)); },
    update(t, _, input) {
      uniforms.time.value = t; uniforms.beat.value = input.beat; uniforms.lean.value = input.x;
      camera.position.set(0, 4.9 + input.y * .6, distance); camera.lookAt(0, 2.9, 0);
    } };
}

// A soft, satin room in Tydro's greens, painted once and worn by the water.
function pool() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d'), sky = g.createLinearGradient(40, 0, 190, 256);
  [[0, '#f7f9f3'], [.2, '#dfe8e0'], [.36, '#9dbcc2'], [.5, '#4f665f'], [.6, '#39463b'], [.72, '#a8c6ca'], [.84, '#57695c'], [1, '#1d2119']].forEach(([at, tone]) => sky.addColorStop(at, tone));
  g.fillStyle = sky; g.fillRect(0, 0, 256, 256);
  const lamp = g.createRadialGradient(86, 66, 4, 86, 66, 90); lamp.addColorStop(0, '#fffffbcc'); lamp.addColorStop(1, '#fffffb00'); g.fillStyle = lamp; g.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/* Tydro: one stream per asset, as wide as its share of the deposits. */
function ribbons({ shares }) {
  const scene = new THREE.Scene(), camera = perspective(30), LONG = 110, ROUND = 14, matcap = pool();
  const widths = shares.map(share => .3 + .86 * Math.sqrt(share)), total = widths.reduce((a, b) => a + b, 0) + (widths.length - 1) * .1;
  let edge = -total / 2;
  const streams = widths.map((wide, n) => {
    const lane = edge + wide / 2; edge += wide + .1;
    const geometry = new THREE.BufferGeometry(), position = new Float32Array((LONG + 1) * (ROUND + 1) * 3), normal = new Float32Array(position.length), faces = [];
    for (let i = 0; i < LONG; i++) for (let j = 0; j < ROUND; j++) { const a = i * (ROUND + 1) + j, b = a + ROUND + 1; faces.push(a, b, a + 1, b, b + 1, a + 1); }
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); geometry.setIndex(faces);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshMatcapMaterial({ matcap, side: THREE.DoubleSide })); mesh.frustumCulled = false; scene.add(mesh);
    return { mesh, geometry, position, normal, lane, wide, n };
  });
  let distance = 16, reach = 5;
  const spine = (u, lane, n, t, out) => {
    const swell = Math.sin(u * 5.2 - t * .75 + n * .16), x = (u - .5) * 2 * reach;
    return out.set(x - lane * .34, (u - .5) * 3.3 + swell * .72 + lane * (.82 + .3 * Math.sin(u * 4 + t * .4)), Math.cos(u * 4.4 - t * .6 + n * .5) * .5);
  };
  const P = V(0, 0, 0), Q = V(0, 0, 0), T = V(0, 0, 0), N = V(0, 0, 0), B = V(0, 0, 0), face = V(0, 0, 1);
  return { scene, camera,
    resize(view) { const short = view.w / view.h > .52; distance = frame(camera, view, 4.6, 4.6, short ? .63 : .57, short ? .38 : .44); reach = Math.max(4.4, distance * Math.tan(Math.PI / 12) * view.w / view.h * (view.h <= 540 && view.w > view.h ? .62 : 1.25)); },
    update(t, _, input) {
      for (const { geometry, position, normal, lane, wide, n } of streams) {
        let k = 0; const grown = ease((t + .12 - n * .14) / 2.1) * 1.12;
        for (let i = 0; i <= LONG; i++) {
          const u = i / LONG; spine(u, lane, n, t, P); spine(u + .004, lane, n, t, Q);
          T.subVectors(Q, P).normalize();
          const twist = Math.sin(u * 6 - t * .7 + n * .7) * .75 + input.x * .4; N.copy(face).applyAxisAngle(T, twist); B.crossVectors(T, N).normalize(); N.crossVectors(B, T);
          const tip = Math.sqrt(clamp((grown - u) * 9) * clamp(u * 9)) + .001, a = wide * .5 * (1 + input.beat * .12) * tip, b = (wide * .17 + .03) * tip;
          for (let j = 0; j <= ROUND; j++) {
            const c = Math.cos(j / ROUND * 6.2832), d = Math.sin(j / ROUND * 6.2832), m = Math.hypot(c / a, d / b);
            for (const axis of ['x', 'y', 'z']) { position[k] = P[axis] + B[axis] * c * a + N[axis] * d * b; normal[k++] = (B[axis] * c / a + N[axis] * d / b) / m; }
          }
        }
        geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
      }
      camera.position.set(input.x * .5, input.y * .4, distance); camera.lookAt(0, 0, 0);
    } };
}

export const SCENES = { cover, opening, persona, marbles, city, chain, coins, tornado, ribbons, podium, summit };
