import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flatScene } from '../src/flat.js';

// The page size the ball pit is laid out for; Node has no window.
function screen(t, width, height) {
  Object.assign(globalThis, { innerWidth: width, innerHeight: height });
  t.after(() => { delete globalThis.innerWidth; delete globalThis.innerHeight; });
}

test('without WebGL every 3D scene gets a flat drawing of its data', t => {
  screen(t, 390, 844);
  const daily = Array.from({ length: 346 }, (_, i) => (i % 9 ? 0 : i % 40));
  const scenes = {
    cover: {},
    opening: {},
    persona: { seed: 4.7 },
    marbles: { count: 209 },
    city: { daily, until: 346, peak: 120 },
    chain: { days: 10 },
    coins: { assets: [{ symbol: 'USDC', tone: '#7a45e6', logo: '/2026/assets/logo/usdc.png' }, { symbol: 'WETH', tone: '#1c1c20', logo: null }] },
    tornado: { weeks: [1, 4, 0, 9, 2] },
    ribbons: { shares: [.7, .2, .1] },
    podium: { places: [{ name: 'DailyGM', yours: true }, { name: 'OpenSea', yours: false }, { name: 'Relay', yours: true }] },
    summit: { share: 3 },
  };
  for (const [name, data] of Object.entries(scenes)) {
    const drawing = flatScene(name, data);
    assert.match(drawing, new RegExp(`class="flat flat-${name}"`), name);
    assert.doesNotMatch(drawing, /NaN|undefined|Infinity/, name);
    if (name !== 'cover') assert.match(drawing, /<svg [^>]*viewBox="[\d. -]+"/, name);
  }
  assert.match(flatScene('podium', scenes.podium), />DailyGM<.*>OpenSea<.*>Relay</s, 'the podium names are written, not only drawn in 3D');
  assert.equal((flatScene('podium', scenes.podium).match(/#35df8d/g) ?? []).length, 2, 'a green ball on each app this wallet used');
  assert.match(flatScene('opening', {}), />2026</);
});

test('flat drawings escape names and survive odd data', t => {
  screen(t, 320, 568);
  const podium = flatScene('podium', { places: [{ name: '<img src=x onerror=alert(1)>', yours: false }] });
  assert.doesNotMatch(podium, /<img/);
  assert.match(podium, /&lt;img src=x/);
  const coins = flatScene('coins', { assets: [{ symbol: '"><script>', tone: '#000', logo: null }] });
  assert.doesNotMatch(coins, /<script>/);
  for (const [name, data] of [['marbles', { count: 0 }], ['marbles', { count: 1e6 }], ['city', { daily: [] }], ['chain', { days: 400 }], ['coins', { assets: [] }], ['tornado', { weeks: [] }], ['ribbons', { shares: [] }], ['podium', { places: [] }], ['summit', { share: 150 }], ['persona', { seed: 'x' }]]) {
    assert.doesNotMatch(flatScene(name, data), /NaN|undefined|Infinity/, `${name} ${JSON.stringify(data)}`);
  }
  assert.ok(flatScene('marbles', { count: 1e6 }).split('<circle').length <= 241, 'at most 240 balls, even for a bot');
  assert.equal(flatScene('nope', {}), '');
});
