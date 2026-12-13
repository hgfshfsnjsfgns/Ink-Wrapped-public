// Makes the site's icons, and the picture behind the link previews, from the render of the Ink Wrapped mark.
// Usage: node scripts/logo.mjs RENDER.png [INK_DIR]
//   RENDER.png   blender -b -P scripts/emblems.py -- OUT_DIR 1600 320 logo   (src/logo.js holds its outline, from logo-trace.py)
//   INK_DIR      from posters.mjs, for assets/ink/logo-wide.jpg; then og.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import { logoSvg } from '../src/logo.js';

const at = path => fileURLToPath(new URL(`../assets/${path}`, import.meta.url));
const png = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();
const [render, ink] = process.argv.slice(2);
if (!render) throw new Error('Usage: node scripts/logo.mjs RENDER.png [INK_DIR]');

writeFileSync(at('logo.svg'), logoSvg({ size: 512 }));
// The render cut to the mark, centred in a square with the same margins as the outline.
const cut = await sharp(render).trim().toBuffer({ resolveWithObject: true });
const side = Math.round(Math.max(cut.info.width, cut.info.height) / 472 * 512);
const mark = await sharp({ create: { width: side, height: side, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: cut.data, gravity: 'centre' }]).png().toBuffer();
const sized = size => sharp(mark).resize(size, size, { kernel: 'lanczos3' });
await sized(192).webp({ quality: 92, alphaQuality: 100 }).toFile(at('logo.webp'));
await sized(192).png().toFile(at('icon.png'));
// Home screens crop their own corners, so the touch icon fills its square.
const tile = png('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><defs><radialGradient id="g" cx=".28" cy=".12" r="1.2"><stop offset="0" stop-color="#4421a8"/><stop offset=".52" stop-color="#1a0c40"/><stop offset="1" stop-color="#0b0716"/></radialGradient></defs><rect width="180" height="180" fill="url(#g)"/></svg>', 180);
await sharp(tile).composite([{ input: await sized(150).png().toBuffer(), gravity: 'centre' }]).png().toFile(at('apple-touch-icon.png'));
// Installed on a phone, the site shows the mark on its own ground.
const ground = (size, mark) => png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><defs><radialGradient id="g" cx=".5" cy=".46" r=".72"><stop offset="0" stop-color="#2b1470"/><stop offset=".5" stop-color="#130a2e"/><stop offset="1" stop-color="#09080b"/></radialGradient>
  <filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="${size * .045}" stdDeviation="${size * .05}" flood-color="#5c28e6" flood-opacity=".55"/><feDropShadow dx="0" dy="${size * .01}" stdDeviation="${size * .014}" flood-color="#08031c" flood-opacity=".5"/></filter></defs>
  <rect width="${size}" height="${size}" fill="url(#g)"/><image filter="url(#s)" href="${mark}" x="${size * (1 - .76) / 2}" y="${size * (1 - .76) / 2}" width="${size * .76}" height="${size * .76}"/></svg>`, size);
const inline = async size => `data:image/png;base64,${(await sized(size).png().toBuffer()).toString('base64')}`;
await sharp(ground(512, await inline(400))).png().toFile(at('icon-512.png'));
// The collection's picture on marketplaces (contracts/deploy.mjs).
await sharp(ground(1000, await inline(760))).jpeg({ quality: 90 }).toFile(at('ink/logo-square.jpg'));

if (ink) {
  // The mark sits where the profile emblems sit on wide cards, over two soft shadows in ink colours.
  const data = (buffer, type = 'png') => `data:image/${type};base64,${buffer.toString('base64')}`;
  const size = 520, x = 908 - size / 2, y = 318 - size / 2;
  const shadow = (id, blur, drop, color, opacity) => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="${drop}" stdDeviation="${blur}" flood-color="${color}" flood-opacity="${opacity}"/></filter>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><defs>${shadow('far', 38, 34, '#4a1fd0', .5)}${shadow('near', 9, 8, '#0c0428', .5)}</defs>
    <image href="${data(readFileSync(`${ink}/mark-landscape.png`))}" width="1200" height="630"/>
    <g filter="url(#far)"><g filter="url(#near)"><image href="${data(await sized(size * 2).png().toBuffer())}" x="${x}" y="${y}" width="${size}" height="${size}"/></g></g></svg>`;
  await sharp(png(svg, 1200)).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toFile(at('ink/logo-wide.jpg'));
}
