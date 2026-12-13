// Draws the link previews of the cover and the donations page. Usage: node scripts/og.mjs   (after logo.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const at = path => fileURLToPath(new URL(`../assets/${path}`, import.meta.url));
const picture = `data:image/jpeg;base64,${readFileSync(at('ink/logo-wide.jpg')).toString('base64')}`, mark = `data:image/png;base64,${readFileSync(at('icon.png')).toString('base64')}`;
const heart = 'M24 43C19 39 4 29 4 16.500C4 9.500 9 5 15 5c4 0 7 2 9 5.500C26 7 29 5 33 5c6 0 11 4.500 11 11.500C44 29 29 39 24 43Z';
// The green band says the cause first: a fight against childhood cancer is what people understand and share.
// X lays the page title over the lower left corner of the picture, so the band keeps clear of it.
const draw = (file, [one, two], line, size = 104) => writeFileSync(at(file), new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><image href="${picture}" width="1200" height="630"/>
  <image href="${mark}" x="40" y="30" width="84" height="84"/><g font-family="Satoshi" font-weight="700" letter-spacing="${-size / 26}"><text x="46" y="214" font-size="${size}" fill="#fff">${one}</text><text x="46" y="322" font-size="${size}" fill="#9e70ff">${two}</text></g><text x="50" y="388" font-family="Satoshi" font-weight="500" font-size="34" fill="#bcaeea">${line}</text>
  <rect x="50" y="426" width="540" height="112" rx="24" fill="#35df8d"/><g transform="translate(74 456) scale(1.05)"><path d="${heart}"/></g><text x="140" y="476" font-family="Satoshi" font-weight="700" font-size="34" letter-spacing="-.6">Fights childhood cancer</text><text x="140" y="514" font-family="Satoshi" font-weight="500" font-size="22" letter-spacing="-.2">100% of mint fees go to St. Jude</text></svg>`,
  { font: { loadSystemFonts: false, fontFiles: ['Satoshi-Bold.otf', 'Satoshi-Medium.otf'].map(name => at(`fonts/${name}`)), defaultFontFamily: 'Satoshi' } }).render().asPng());
draw('og.png', ['Ink Wrapped', '2026'], 'Your year on Ink. Mint it for a cause.');
draw('og-donations.png', ['For St. Jude,', 'against cancer'], 'Every mint fee. The proof inside.', 86);
