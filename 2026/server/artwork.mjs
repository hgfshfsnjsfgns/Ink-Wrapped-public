import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { renderAsync } from '@resvg/resvg-js';
import { artFile, cardSvg } from '../src/card.js';

// The faces ship with the renderer, so a card looks the same on any host. Satoshi's licence keeps it out of
// the public repository: without a local copy, Plus Jakarta Sans takes its place.
const fontFiles = ['Satoshi-Medium.otf', 'Satoshi-Bold.otf', 'PlusJakartaSans-Regular.ttf', 'PlusJakartaSans-ExtraBold.ttf', 'DepartureMono-Regular.ttf', 'Inter-SemiBold.ttf', 'Newsreader-Display.ttf', 'IBMPlexMono-Medium.ttf']
  .map(name => fileURLToPath(new URL(`../assets/fonts/${name}`, import.meta.url))).filter(file => existsSync(file));

let logoRequest = null;
const logo = () => (logoRequest ??= readFile(new URL('../assets/icon.png', import.meta.url)).then(bytes => `data:image/png;base64,${bytes.toString('base64')}`, () => { logoRequest = null; return null; }));

export async function renderCardPng(report, format = 'square', options = {}) {
  const moment = typeof options.moment === 'object' ? options.moment : null;
  const [picture, mark] = await Promise.all([readFile(new URL(`../assets/ink/${artFile(report, moment, format)}`, import.meta.url)), logo()]);
  const svg = cardSvg(report, format, { ...options, art: `data:image/jpeg;base64,${picture.toString('base64')}`, logo: mark });
  const rendered = await renderAsync(svg, { font: { loadSystemFonts: false, fontFiles, defaultFontFamily: 'Plus Jakarta Sans', sansSerifFamily: 'Plus Jakarta Sans' } });
  return rendered.asPng();
}
