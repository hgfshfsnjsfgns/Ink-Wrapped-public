// Draws the ink behind the share cards, one per profile and format.
// Usage: node scripts/posters.mjs OUT_DIR [profile...]   (then scripts/posters.py adds the emblems)
// With ORIGIN set to a running server, the Nado and Tydro scenes are drawn too.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { PERSONAS } from '../src/persona.js';
import { LIQUID } from '../stage/ink.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...only] = process.argv.slice(2);
// The words sit inside `hold` (centre, half size), which always stays black.
export const SHAPES = {
  landscape: { size: [1200, 630], hold: [-.46, 0, .6, .62], lamp: [.5, .02], open: [.5, .02, .36] },
  square: { size: [1080, 1080], hold: [0, -.36, .7, .42], lamp: [.02, .2], open: [.02, .26, .34] },
  portrait: { size: [1080, 1920], hold: [0, -.32, .5, .365], lamp: [0, .2], open: [0, .22, .2] },
};
const SHADER = `#version 300 es
precision highp float;uniform vec2 size;uniform vec4 hold;uniform vec3 open;uniform vec2 lamp;uniform float seed,scale;out vec4 color;${LIQUID}
void main(){vec2 p=(gl_FragCoord.xy-.5*size)/size.y,q=p*scale+seed*7.3;float px=1./size.y;
  vec2 body=liquid(q,seed)*1.5;
  // Ink under the words, light around the emblem; the border between them bends like the rest of the liquid.
  vec2 bent=p+.5*vec2(noise(p*1.7+seed*3.1),noise(p*1.7+seed*5.3+4.)),d=abs(bent-hold.xy)-hold.zw;float box=length(max(d,0.))+min(max(d.x,d.y),0.);
  vec2 e=abs(p-hold.xy)-hold.zw;float safe=length(max(e,0.))+min(max(e.x,e.y),0.);
  body.x+=1.3*smoothstep(.1,-.2,box)+1.6*smoothstep(-.02,-.14,safe)-.62*smoothstep(open.z*1.5,open.z*.2,length(p-open.xy))*smoothstep(-.06,.1,safe);
  float f=body.x+body.y,w=fwidth(f)*.9+.004,ink=smoothstep(-w,w,f);
  float wide=.004+.05*noise(q*.8+seed*2.);vec2 band=ribbon(body,.56,max(.0001,wide),px);float light=band.x*smoothstep(0.,.004,wide);
  float glow=exp(-dot(p-lamp,p-lamp)*9.);
  vec3 paper=mix(paperOf(-f*.6),mix(vec3(.8,.73,1.),vec3(.95,.92,1.),smoothstep(0.,.7,band.y)),light);ink*=1.-light;
  color=vec4(mix(paper,blackOf(q,seed)+vec3(.10,.06,.22)*glow,ink),1.);}`;
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
// The mark is for the link previews of the site itself.
for (const [format, shape] of Object.entries(SHAPES)) for (const [id, { seed }] of [...Object.entries(PERSONAS), ...(format === 'landscape' ? [['mark', { seed: 4.6 }]] : [])]) {
  if (only.length && !only.includes(id)) continue;
  const url = await page.evaluate(([source, { size: [w, h], hold, open, lamp }, seed, format]) => {
    const k = 3, canvas = document.createElement('canvas'); canvas.width = w * k; canvas.height = h * k;
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true }), program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.),0.,1.);}'], [gl.FRAGMENT_SHADER, source]]) {
      const shader = gl.createShader(type); gl.shaderSource(shader, text); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program); gl.useProgram(program); gl.viewport(0, 0, canvas.width, canvas.height);
    const set = (name, ...values) => gl[`uniform${values.length}f`](gl.getUniformLocation(program, name), ...values);
    set('size', w * k, h * k); set('hold', ...hold); set('open', ...open); set('lamp', ...lamp); set('seed', seed); set('scale', format === 'portrait' ? 4 : 2.9);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas.toDataURL('image/png');
  }, [SHADER, shape, seed, format]);
  writeFileSync(`${out}/${id}-${format}.png`, Buffer.from(url.split(',')[1], 'base64'));
}
if (process.env.ORIGIN) {
  const { demoNado } = await import('../src/nado.js');
  const scene = async (name, data, width, height) => {
    const view = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 })).newPage();
    await view.goto(`${process.env.ORIGIN}/2026/donations`);
    await view.evaluate(async ([name, data]) => {
      document.documentElement.style.background = 'none'; document.body.style.background = 'none';
      document.body.innerHTML = '<canvas style="position:fixed;inset:0;width:100vw;height:100vh"></canvas>';
      const { createStage } = await import('/2026/assets/stage.js');
      createStage(document.querySelector('canvas')).show(name, data, { reduced: true });
    }, [name, data]);
    await view.waitForTimeout(1500);
    return view.screenshot({ omitBackground: true });
  };
  writeFileSync(`${out}/nado.png`, await scene('tornado', { weeks: demoNado().weeks }, 1500, 1500));
  for (const [format, w, h] of [['landscape', 1200, 630], ['square', 1080, 1080], ['portrait', 1080, 1920]]) writeFileSync(`${out}/tydro-${format}.png`, await scene('ribbons', { shares: [.46, .25, .17, .12] }, w, h));
}
await browser.close();
