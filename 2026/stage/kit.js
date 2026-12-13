import * as THREE from 'three';

export const GREEN = 0x35df8d;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = t => 1 - (1 - clamp(t)) ** 4;
export const spring = t => t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-6.5 * t) * Math.cos(11 * t) * (1 - t);
export const mix = (a, b, t) => a + (b - a) * t;
export function seeded(seed = 7) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// A hand-built studio: an even, overcast room. Matte surfaces read its broad gradient, never a hard reflection.
export function studio(renderer) {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 32), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p;void main(){float h=p.y*.5+.5;vec3 c=mix(vec3(.36,.31,.52),vec3(.66,.62,.82),smoothstep(0.,.5,h));c=mix(c,vec3(1.12,1.1,1.14),smoothstep(.45,1.,h));gl_FragColor=vec4(c,1.);}` }));
  scene.add(dome);
  for (const [x, y, z, w, h, power] of [[-7, 7, 6, 9, 9, 2.4], [8, 2, 4, 6, 8, 1.3]]) {
    const light = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power), side: THREE.DoubleSide }));
    light.position.set(x, y, z); light.lookAt(0, 0, 0); scene.add(light);
  }
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, .035).texture;
  scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  generator.dispose();
  return texture;
}

export const clay = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .84, envMapIntensity: .5, ...options });
export const satin = (color = 0xc9b0ff, options = {}) => new THREE.MeshStandardMaterial({ color, metalness: .12, roughness: .66, envMapIntensity: .56, ...options });

export const isSide = view => view.h <= 540 && view.w > view.h;

// Keeps a w × h box inside the story column and centres it on a height fraction of the screen.
export function frame(camera, view, w, h, centre = .5, share = .5) {
  // A phone on its side shows the scene in the right half.
  const side = isSide(view);
  if (side) { centre = .56; share = .74; }
  const column = side ? view.w * .46 : Math.min(view.w, view.h * .54);
  const tan = Math.tan(camera.fov * Math.PI / 360);
  const distance = Math.max(h / share / 2 / tan, w / (column / view.h) / 2 / tan);
  camera.aspect = view.w / view.h;
  camera.setViewOffset(view.w, view.h, side ? -view.w / 4 : 0, (.5 - centre) * view.h, view.w, view.h);
  camera.updateProjectionMatrix();
  return distance;
}
