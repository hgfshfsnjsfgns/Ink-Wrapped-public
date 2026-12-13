// The tester fleet: about a hundred people, each with a device, a browser, a wallet and a way of using the site, walk
// through all of it on a local copy. Each one keeps what went well, what bothered them and every bug, with screenshots;
// the report counts the same problem once, with everyone who met it. Nothing leaves this machine: the chain is a local
// Anvil, recaps are recorded ones (FLEET_DATA) or samples, and no node, explorer or IPFS service is called.
//   nice -n 15 node test-support/fleet.mjs
//   FLEET_DATA=~/.cache/ink-wrapped-fleet   recorded recaps (one JSON per wallet), optional
//   QA_OUTPUT=folder   FLEET_ONLY=regex on names   FLEET_PARALLEL=3   FLEET_SHOTS=0 to skip chapter pictures
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract } from 'ethers';
import * as playwright from 'playwright';
import sharp from 'sharp';
import { DONATION } from '../contracts/donation-config.mjs';
import { createDonations } from '../server/donations.mjs';
import { createDonorBoard } from '../server/donors.mjs';
import { IndexUnavailableError } from '../server/index.mjs';
import { getDemoComparison, getMemories } from '../src/memories.js';
import { demoReport } from '../src/season.js';
import { audit, frame, unframe } from './fleet-audit.mjs';
import { startGivingPreview } from './giving-preview.mjs';

const output = process.env.QA_OUTPUT || join(tmpdir(), `ink-fleet-${Date.now()}`);
const only = process.env.FLEET_ONLY ? new RegExp(process.env.FLEET_ONLY, 'i') : null;
const parallel = Number(process.env.FLEET_PARALLEL || 3), photos = process.env.FLEET_SHOTS !== '0';
await mkdir(join(output, 'shots'), { recursive: true }); await mkdir(join(output, 'issues'), { recursive: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fresh = () => `0x${randomBytes(20).toString('hex')}`;

// ——— The wallets the testers bring ———
const profiles = new Map();
const sample = () => ({ ...demoReport(), demo: false, source: 'mixed', asOfBlock: 63_500_000, verification: { anchor: 'rpc', transactions: 'index', contracts: 'index', transfers: 'index', fees: 'rpc' } });
profiles.set('sample', { report: sample() });
profiles.set('received', { report: { ...sample(), txCount: 0, activeDays: 0, streak: 0, streakStart: null, streakEnd: null, peakDay: null, peakMonth: null, first: null, last: null, opening: null, daily: Array(365).fill(0), hours: Array(24).fill(0), weekdays: Array(7).fill(0), months: Array(12).fill(0), apps: [], actions: [], topContracts: [], contracts: 0, stamps: [], tydro: null, incomingTransfers: 9, receivedNftTransfers: 4, receivedCollections: 2, incomingMonths: [0, 0, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0], topAssets: [{ address: `0x${'3'.repeat(40)}`, kind: 'ERC-721', symbol: 'PASS', count: 4 }], feeUsd: 0, gasWei: '0' } });
profiles.set('partial', { report: { ...sample(), txComplete: false, transfersComplete: false, feeComplete: false } });
{
  const odd = sample();
  odd.topAssets = [['𝓦𝓔𝓘𝓡𝓓', 40], ['SUPERCALIFRAGILISTICEXPIALIDOCIOUSTOKEN', 30], ['<img src=x onerror=alert(1)>', 20], ['עברית', 9], ['🍕🍕🍕🍕', 5], ['x', 1]].map(([symbol, count], i) => ({ address: `0x${String(i + 1).repeat(40).slice(0, 40)}`, kind: 'ERC-20', symbol, count }));
  odd.apps = [['A very long application name that keeps going on and on', 82], ['<b>Bold</b> & "quoted"', 54], ['العربية', 41], ['🚀 Rocket', 29], ['Z', 12]].map(([name, count], i) => ({ address: `0x${String(i + 4).repeat(40).slice(0, 40)}`, name, count }));
  odd.stamps = odd.stamps.map((stamp, i) => ({ ...stamp, name: odd.apps[i % odd.apps.length].name }));
  profiles.set('odd', { report: odd });
}
const DATA = process.env.FLEET_DATA?.replace(/^~/, process.env.HOME);
if (DATA) for (const file of (await readdir(DATA)).filter(name => name.endsWith('.json'))) {
  const value = JSON.parse(await readFile(join(DATA, file), 'utf8'));
  profiles.set(`real-${value.report.txCount}tx`, value);
}
const profileNames = [...profiles.keys()];
const assigned = new Map(), specials = new Map();
const profileOf = account => profiles.get(assigned.get(account) ?? 'sample');

// ——— The site, on a local chain ———
const images = DATA ? join(DATA, 'images') : null;
const fixture = await startGivingPreview(({ evm, dir, store }) => {
  const collection = new Contract(evm.contract, ['function totalSupply() view returns (uint256)', 'function raisedWei() view returns (uint256)'], evm.provider);
  // ENS on Ethereum, answered here: nobody has a name, except the wallets given one below.
  const ethereum = async (url, init) => {
    const { id, method } = JSON.parse(init.body);
    const result = method === 'eth_chainId' ? '0x1' : method === 'eth_call' ? `0x${'0'.repeat(64)}` : null;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  };
  return {
    readReport: async (account, { onProgress, signal }) => {
      const special = specials.get(account);
      for (const [stage, wait] of [['rpc', 120], ['index', 200], ['verify', 150]]) { onProgress?.({ stage, pages: stage === 'index' ? 3 : undefined }); await sleep(wait); signal?.throwIfAborted(); }
      if (special === 'fail') throw new IndexUnavailableError('The index is down for this tester.');
      if (special === 'slow') for (let page = 4; page < 40; page += 2) { onProgress?.({ stage: 'index', pages: page }); await sleep(600); signal?.throwIfAborted(); }
      const report = structuredClone(profileOf(account).report);
      return { ...report, demo: false, address: account };
    },
    readComparison: async report => { const value = profileOf(report.address.toLowerCase())?.comparison; return value?.comparable !== undefined && !value.status && !value.error ? value : { ...getDemoComparison({ ...report, demo: true }), demo: false }; },
    nado: async id => profileOf(id)?.nado?.nado ?? null,
    ranks: async id => profileOf(id)?.nado?.ranks ?? null,
    gallery: { remember() {}, async get(id) { return images ? readFile(join(images, `${id}.webp`)).catch(() => null) : null; } },
    donors: createDonorBoard({ contract: evm.contract, chainId: 57073, inkRpc: evm.mintOptions.rpcUrl, ethereumRpc: 'http://ethereum.fleet', start: 1, directory: join(dir, 'board'), store, maxAge: 3000, fetcher: (url, init) => String(url).startsWith('http://ethereum.fleet') ? ethereum(url, init) : fetch(url, init) }),
    donations: createDonations({ directory: join(dir, 'x') }),
    donationProof: { async view() {
      const [minted, raised, head] = await Promise.all([collection.totalSupply(), collection.raisedWei(), evm.provider.getBlockNumber()]);
      const now = Date.now(), checked = { matches: true, checkedAt: now - 60_000 };
      return {
        live: true, checkedAt: now, chainId: 57073, minted: Number(minted), raisedWei: String(raised), priceWei: '1000000000000000', holders: Math.ceil(Number(minted) / 2),
        rules: { sendAtWei: String(DONATION.rules.sendAtWei), minSendWei: String(DONATION.rules.minSendWei), feeBps: DONATION.rules.feeBps, maxFeeBps: DONATION.rules.maxFeeBps },
        collection: { address: evm.contract, verified: true }, bridge: { address: evm.wallet, verified: true },
        address: { value: DONATION.address, charity: DONATION.charity, ein: DONATION.ein, ens: { name: DONATION.ens, ...checked }, page: { url: DONATION.page, ...checked }, archive: { url: DONATION.archive, date: DONATION.archiveDate } },
        blocks: { ink: head, ethereum: 21_400_000 },
        totals: { waitingWei: String(BigInt(raised) % DONATION.rules.sendAtWei), inTransitWei: '20000000000000000', deliveredWei: '39900000000000000', feesWei: '100000000000000', deliveries: 2 },
        transfers: [
          { tx: `0x${'a1'.repeat(32)}`, time: Math.floor(now / 1000) - 1800, depositId: '7', sentWei: '20000000000000000', status: 'in-transit', deliveryTx: null, deliveredAt: null, deliveredWei: null },
          { tx: `0x${'b2'.repeat(32)}`, time: Math.floor(now / 1000) - 86400, depositId: '6', sentWei: '20000000000000000', status: 'delivered', deliveryTx: `0x${'c3'.repeat(32)}`, deliveredAt: Math.floor(now / 1000) - 86000, deliveredWei: '19950000000000000' },
          { tx: `0x${'d4'.repeat(32)}`, time: Math.floor(now / 1000) - 3 * 86400, depositId: '5', sentWei: '20000000000000000', status: 'delivered', deliveryTx: `0x${'e5'.repeat(32)}`, deliveredAt: Math.floor(now / 1000) - 3 * 86400 + 400, deliveredWei: '19950000000000000' },
        ],
      };
    } },
  };
});
const { evm, origin } = fixture;
console.log(`Site: ${origin} · profiles: ${profileNames.join(', ')} · output: ${output}`);

// A funded wallet on the local chain, its recap read from a profile.
async function wallet(profile) {
  const address = fresh();
  await evm.provider.send('anvil_setBalance', [address, '0x3635c9adc5dea00000']); // 1,000 ETH
  await evm.provider.send('anvil_impersonateAccount', [address]);
  evm.wallets.push(address); assigned.set(address, profile);
  return address;
}
// A wallet the local chain can sign messages for, for the donor board.
let signers = 1;
async function signingWallet(profile) {
  const address = evm.wallets[signers++ % 5 + 1]; assigned.set(address, profile);
  return address;
}

// ——— The browser wallet ———
async function installWallet(context, owner) {
  await context.exposeBinding('__fleetWallet', async (_, method, params = []) => {
    switch (method) {
      case 'eth_requestAccounts': case 'eth_accounts': return [owner];
      case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
      case 'eth_chainId': return '0xdef1';
      case 'wallet_switchEthereumChain': case 'wallet_addEthereumChain': return null;
      case 'eth_getTransactionReceipt': return evm.provider.send(method, params);
      case 'eth_sendTransaction': { const [tx] = params, gas = BigInt(await evm.provider.send('eth_estimateGas', [tx])); return evm.provider.send(method, [{ ...tx, gas: `0x${gas.toString(16)}` }]); }
      case 'personal_sign': return evm.provider.send('personal_sign', params);
      default: throw new Error(`Unexpected wallet request: ${method}`);
    }
  });
  await context.addInitScript(() => {
    const listeners = {};
    Object.defineProperty(window, 'ethereum', { value: { isMetaMask: true, async request({ method, params }) { return window.__fleetWallet(method, params); }, on(name, listener) { (listeners[name] ??= []).push(listener); }, removeListener() {} } });
  });
}

// ——— What each tester writes down ———
const problems = new Map(); // signature → { kind, who, detail, testers: Set, devices: Set, shot, where }
const names = ['Léa', 'Hugo', 'Inès', 'Noah', 'Chloé', 'Adam', 'Jade', 'Lucas', 'Lina', 'Nathan', 'Manon', 'Yanis', 'Zoé', 'Mehdi', 'Camille', 'Sacha', 'Emma', 'Théo', 'Sarah', 'Louis', 'Alice', 'Rayan', 'Lou', 'Malo', 'Nina', 'Eliott', 'Anaïs', 'Gabriel', 'Maya', 'Ilyes', 'Romane', 'Axel', 'Clara', 'Naël', 'Jeanne', 'Amir', 'Rose', 'Tom', 'Elsa', 'Sami', 'Agathe', 'Kenzo', 'Iris', 'Bilal', 'Margaux', 'Léon', 'Salomé', 'Victor', 'Ambre', 'Wassim'];

class Tester {
  constructor(spec, index) {
    Object.assign(this, spec);
    this.id = `${String(index + 1).padStart(3, '0')}`;
    this.name = `${names[index % names.length]} (${this.id})`;
    this.label = `${this.name} · ${this.device} · ${this.engine} · ${this.persona}`;
    this.positives = []; this.negatives = []; this.bugs = []; this.timings = {}; this.issues = 0; this.shots = [];
  }
  good(text) { this.positives.push(text); }
  bad(text) { this.negatives.push(text); }
  bug(text) { this.bugs.push(text); }
}

async function check(page, tester, where) {
  let found;
  try { found = await page.evaluate(audit, { touch: Boolean(tester.touch) }); } catch (error) { return; }
  for (const item of found) {
    if (tester.ignore?.includes(item.kind)) continue;
    const signature = `${item.kind}|${item.who}|${item.kind === 'bad-value' || item.kind === 'duplicate-id' ? item.detail : ''}`;
    let problem = problems.get(signature);
    if (!problem) {
      problem = { ...item, testers: new Set(), devices: new Set(), where: new Set(), shot: null };
      problems.set(signature, problem);
      if (item.rect && item.rect.w > 0) {
        try {
          await page.evaluate(frame, item.rect);
          problem.shot = `issues/${problems.size}.jpg`;
          await page.screenshot({ path: join(output, problem.shot), type: 'jpeg', quality: 60 });
        } catch { /* The page moved on. */ } finally { await page.evaluate(unframe).catch(() => {}); }
      }
    }
    problem.testers.add(tester.id); problem.devices.add(`${tester.device} (${tester.engine})`); problem.where.add(where);
    tester.issues += 1;
  }
}
async function shot(page, tester, name) {
  if (!photos || !tester.photographer) return;
  const file = `shots/${tester.id}-${name}.jpg`;
  try { await page.screenshot({ path: join(output, file), type: 'jpeg', quality: 55 }); tester.shots.push({ name, file }); } catch { /* Closed. */ }
}
const settle = page => page.waitForFunction(() => document.getAnimations().every(a => { const t = a.effect?.getComputedTiming?.(); return a.playState !== 'running' || !t || !Number.isFinite(t.endTime); }), null, { timeout: 4500, polling: 150 }).catch(() => {}).then(() => sleep(250));

// ——— The journeys ———
async function enter(page, tester, address, how = 'button') {
  await page.goto(`${origin}/`);
  const began = Date.now();
  await page.locator('#wallet').waitFor();
  tester.timings.landing = Date.now() - began;
  await settle(page); await check(page, tester, 'landing'); await shot(page, tester, '00-landing');
  const field = page.locator('#wallet');
  if (how === 'keyboard') { await page.keyboard.press('Tab'); for (let i = 0; i < 6 && !(await field.evaluate(el => el === document.activeElement)); i++) await page.keyboard.press('Tab'); if (!(await field.evaluate(el => el === document.activeElement))) tester.bug('Au clavier, je n’arrive pas jusqu’au champ d’adresse en 7 tabulations.'); await page.keyboard.type(address); await page.keyboard.press('Enter'); }
  else { await field.fill(address); await page.locator('#wallet-form button[type="submit"]').click(); }
  const start = Date.now();
  await page.locator('#story .story-tabs [aria-current="step"], #outcome:not([hidden])').first().waitFor({ timeout: 90_000 });
  tester.timings.recap = Date.now() - start;
  if (await page.locator('#outcome:not([hidden])').count()) {
    const said = `${await page.locator('#outcome-title').innerText()} — ${await page.locator('#outcome-message').innerText()}`.replace(/\s+/g, ' ');
    await settle(page); await check(page, tester, 'outcome'); await shot(page, tester, '01-outcome');
    tester.outcome = said;
    if (/No activity found/.test(said)) tester.good(`Wallet sans activité : le site le dit simplement (« ${said.slice(0, 110)} »).`);
    else tester.bug(`Mon récap ne s’ouvre pas : « ${said.slice(0, 140)} »`);
    return false;
  }
  return true;
}
// Where the segments are too thin for a finger, the bar opens the chapter list: the chapter is picked there.
// The bar can change mode under the finger: more chapters arrive a moment after the recap opens and thin the segments.
async function pickChapter(page, target) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await page.locator('.tabs-key').isVisible()) {
      await page.locator('.tabs-key').click();
      await page.locator(`#story-sheet[open] [data-pick-chapter="${await target.getAttribute('data-chapter')}"]`).click();
      await page.locator('#story-sheet').waitFor({ state: 'hidden' });
      return;
    }
    if (await target.click({ timeout: 3000 }).then(() => true, () => false)) return;
  }
  throw new Error('The chapter could not be reached from the bar or the list');
}
async function current(page) { return Number(await page.locator('.story-tabs [aria-current="step"]').getAttribute('data-chapter', { timeout: 5000 }).catch(() => -1)); }
async function edgePoint(page, side = 'right') {
  return page.locator('#story .scene').evaluate((surface, side) => {
    const box = surface.getBoundingClientRect(), x = box.x + box.width * (side === 'left' ? .08 : .92);
    for (const fraction of [.45, .32, .2, .64, .78]) { const y = box.y + box.height * fraction, target = document.elementFromPoint(x, y); if (surface.contains(target) && !target.closest('a,button,input,label,select,summary,[role="button"],[data-no-story-nav]')) return { x, y }; }
    return null;
  }, side);
}
async function swipe(session, start, dx) {
  const send = (type, fraction) => session.send('Input.dispatchTouchEvent', { type, touchPoints: fraction === null ? [] : [{ x: start.x + dx * fraction, y: start.y + 2 * (fraction ?? 0), id: 0 }] });
  await send('touchStart', 0); for (const fraction of [.25, .6, 1]) await send('touchMove', fraction); await send('touchEnd', null);
}
async function walkStory(page, tester, mode, context) {
  const session = mode === 'swipe' && tester.engine === 'chromium' ? await context.newCDPSession(page) : null;
  let wentBack = false;
  const total = await page.locator('.story-tabs [data-chapter]').count(), visited = new Set(), began = Date.now();
  let stuck = 0, arrived = Date.now(), last = -1;
  for (let guard = 0; guard < total * 3 && visited.size < total; guard++) {
    const index = await current(page);
    if (index !== last) { arrived = Date.now(); last = index; }
    if (index < 0) { tester.bug('L’histoire a disparu en plein milieu.'); break; }
    if (!visited.has(index)) {
      visited.add(index);
      const scene = await page.locator('#story').getAttribute('data-scene');
      await settle(page); await check(page, tester, `chapter:${scene}`); await shot(page, tester, `${String(index + 1).padStart(2, '0')}-${scene}`);
    }
    if (index === total - 1) break;
    const before = index;
    // Someone who swipes also goes back once, to see the chapter again.
    if (mode === 'swipe' && index === 3 && !wentBack) {
      wentBack = true;
      const point = await edgePoint(page, 'left');
      if (point) { if (session) await swipe(session, point, 115); else await page.touchscreen.tap(point.x, point.y); }
      const back = await page.waitForFunction(i => Number(document.querySelector('.story-tabs [aria-current="step"]')?.dataset.chapter) === i - 1, index, { timeout: 6000 }).then(() => true, () => false);
      if (back) tester.good(`${session ? 'Un balayage vers la droite' : 'Toucher le bord gauche'} me ramène au chapitre précédent.`); else tester.bug(`${session ? 'Balayer vers la droite' : 'Toucher le bord gauche'} ne revient pas au chapitre précédent.`);
      continue;
    }
    // The player ignores taps for 400 ms after a chapter opens (a double tap moves one chapter). A reader glances first.
    await sleep(Math.max(0, 600 - (Date.now() - arrived)));
    if (mode === 'tap' || mode === 'swipe') {
      const point = await edgePoint(page);
      if (!point) { tester.bad(`Chapitre ${index + 1} : aucun endroit libre pour toucher et avancer.`); await page.keyboard.press('ArrowRight'); }
      else if (session) await swipe(session, point, -115);
      else await page.touchscreen.tap(point.x, point.y);
    }
    else if (mode === 'key') { await page.locator('#chapter-title').focus().catch(() => {}); await page.keyboard.press('ArrowRight'); }
    else await page.locator('.frame-controls [data-action="next"]').click({ timeout: 5000 }).catch(error => tester.bug(`Chapitre ${index + 1} : le bouton suivant ne répond pas (${error.message.split('\n')[0]}).`));
    const moved = await page.waitForFunction(i => Number(document.querySelector('.story-tabs [aria-current="step"]')?.dataset.chapter) !== i, before, { timeout: 8000 }).then(() => true, () => false);
    if (!moved && ++stuck > 2) { tester.bug(`Bloqué au chapitre ${before + 1} : ${mode === 'tap' ? 'toucher le bord droit' : mode === 'swipe' ? 'balayer' : mode === 'key' ? 'la flèche droite' : 'le bouton suivant'} ne fait rien.`); break; }
  }
  tester.timings.story = Date.now() - began;
  tester.chapters = `${visited.size}/${total}`;
  if (visited.size === total) tester.good(`J’ai vu les ${total} chapitres ${mode === 'tap' ? 'en touchant l’écran' : mode === 'swipe' ? 'en balayant' : mode === 'key' ? 'au clavier' : 'avec les flèches'} en ${Math.round(tester.timings.story / 1000)} s.`);
  else tester.bad(`Je n’ai vu que ${visited.size} chapitres sur ${total}.`);
}
async function sheets(page, tester) {
  for (const [action, name] of [['share-options', 'share'], ['details', 'details']]) {
    const button = page.locator(`#story [data-action="${action}"]:visible`).first();
    if (!(await button.count())) continue;
    await button.click();
    const opened = await page.locator('#story-sheet[open]').waitFor({ timeout: 5000 }).then(() => true, () => false);
    if (!opened) { tester.bug(`Le panneau « ${name} » ne s’ouvre pas.`); continue; }
    await settle(page); await check(page, tester, `sheet:${name}`); await shot(page, tester, `sheet-${name}`);
    if (tester.touch) await page.locator('#story-sheet [data-action="close-sheet"]').click(); else await page.keyboard.press('Escape');
    if (!(await page.locator('#story-sheet').waitFor({ state: 'hidden', timeout: 4000 }).then(() => true, () => false))) tester.bug(`Le panneau « ${name} » ne se ferme pas.`);
  }
}

// Back home the way a person does: Cancel while it loads, "Use another address" on an error. A reload is not
// that: the address stays in the tab's history and is read again, by design.
async function home(page) {
  for (let i = 0; i < 4; i++) {
    if (await page.locator('#landing:not([hidden]) #wallet').count()) return;
    if (await page.locator('#loading:not([hidden])').count()) await page.locator('#loading [data-action="cancel"]').click().catch(() => {});
    else if (await page.locator('#outcome:not([hidden])').count()) await page.locator('#outcome [data-action="reset"]').click().catch(() => {});
    else await page.goto(`${origin}/?from=fleet`);
    await sleep(700);
  }
  await page.locator('#landing:not([hidden]) #wallet').waitFor({ timeout: 10_000 });
}
const journeys = {
  async story(page, tester, context) {
    const address = fresh(); assigned.set(address, tester.profile);
    if (!await enter(page, tester, address, tester.input === 'key' ? 'keyboard' : 'button')) return;
    if (tester.timings.recap < 4000) tester.good(`Mon récap s’est ouvert en ${(tester.timings.recap / 1000).toFixed(1)} s.`);
    // On a phone, people tap the screen: the arrows are there for screen readers.
    await walkStory(page, tester, (tester.input ?? 'button') === 'button' && tester.touch ? 'tap' : tester.input, context);
    await sheets(page, tester);
    await page.locator('#story [data-action="exit"]').click();
    if (!(await page.locator('#landing:not([hidden])').waitFor({ timeout: 5000 }).then(() => true, () => false))) tester.bug('Fermer l’histoire ne ramène pas à l’accueil.');
  },
  async mint(page, tester, context) {
    const address = await wallet(tester.profile);
    await installWallet(context, address);
    await page.goto(`${origin}/`);
    await page.locator('#connect-row [data-action="connect-wallet"]').click();
    const start = Date.now();
    await page.locator('#story .story-tabs [aria-current="step"]').waitFor({ timeout: 60_000 });
    tester.timings.recap = Date.now() - start;
    await pickChapter(page, page.locator('.story-tabs [data-target-scene="mint"]'));
    await page.locator('.scene [data-action="mint-options"]').click();
    await page.locator('#story-sheet[open]').waitFor();
    await settle(page); await check(page, tester, 'sheet:mint'); await shot(page, tester, 'mint-panel');
    const [quantity, amount] = tester.mint ?? [1, '0.001'];
    await page.locator('#mint-quantity').fill(String(quantity)); await page.locator('#mint-amount').fill(amount);
    await page.waitForFunction(value => document.getElementById('submit-mint')?.textContent.includes(`${value} ETH`), amount, { timeout: 10_000 });
    const paid = Date.now();
    await page.locator('#submit-mint:enabled').click();
    await page.waitForFunction(() => document.querySelector('.collectible-heading')?.textContent.includes('Minted. Thank you.'), null, { timeout: 120_000 });
    tester.timings.mint = Date.now() - paid;
    tester.good(`Mint de ${quantity} NFT réussi en ${(tester.timings.mint / 1000).toFixed(1)} s.`);
    await settle(page); await check(page, tester, 'sheet:minted'); await shot(page, tester, 'minted');
    return address;
  },
  async donor(page, tester, context) {
    const address = await signingWallet(tester.profile);
    await installWallet(context, address);
    await page.goto(`${origin}/`);
    await page.locator('#connect-row [data-action="connect-wallet"]').click();
    await page.locator('#story .story-tabs [aria-current="step"]').waitFor({ timeout: 60_000 });
    await pickChapter(page, page.locator('.story-tabs [data-target-scene="mint"]'));
    await page.locator('.scene [data-action="mint-options"]').click();
    await page.locator('#mint-quantity').fill('2'); await page.locator('#mint-amount').fill('0.01');
    await page.waitForFunction(() => document.getElementById('submit-mint')?.textContent.includes('0.01 ETH'), null, { timeout: 10_000 });
    await page.locator('#submit-mint:enabled').click();
    await page.waitForFunction(() => document.querySelector('.collectible-heading')?.textContent.includes('Minted. Thank you.'), null, { timeout: 120_000 });
    await evm.provider.send('anvil_mine', ['0x4']);
    await page.goto(`${origin}/donations#donors`);
    const listed = await page.waitForFunction(short => [...document.querySelectorAll('#donors-top li, #donors-latest li')].some(li => li.textContent.includes(short)), `${address.slice(0, 6)}…${address.slice(-4)}`, { timeout: 45_000 }).then(() => true, () => false);
    if (listed) tester.good('Je me retrouve dans le classement des donateurs juste après mon mint.'); else tester.bug('Mon don n’apparaît pas dans le classement des donateurs.');
    await settle(page); await check(page, tester, 'donations:board'); await shot(page, tester, 'board');
    await page.locator('#donors-hide').click();
    const hidden = await page.waitForFunction(() => document.getElementById('donors-notice').textContent.includes('is hidden from the board'), null, { timeout: 20_000 }).then(() => true, () => false);
    if (hidden) tester.good('Me retirer du classement avec une signature a marché du premier coup.'); else tester.bug(`Le retrait du classement échoue : « ${await page.locator('#donors-notice').textContent()} ».`);
    await page.locator('#donors-show').click();
    await page.waitForFunction(() => document.getElementById('donors-notice').textContent.includes('shows on the board again'), null, { timeout: 20_000 }).catch(() => tester.bug('Revenir dans le classement échoue.'));
  },
  async donations(page, tester) {
    await page.goto(`${origin}/donations`);
    await page.locator('#proof-live').waitFor({ timeout: 20_000 }).catch(() => tester.bug('La preuve des dons ne s’affiche pas.'));
    await settle(page); await check(page, tester, 'donations:top'); await shot(page, tester, 'donations-top');
    for (const id of ['address', 'proof', 'donors', 'code', 'limits']) {
      const link = page.locator(`.jump a[href="#${id}"]`);
      if (await link.count()) await link.click(); else await page.locator(`#${id}`).scrollIntoViewIfNeeded();
      await sleep(500); await check(page, tester, `donations:${id}`); await shot(page, tester, `donations-${id}`);
      // Near the foot of the page the browser cannot scroll further: the section then stays lower, in the top half of the screen.
      const { top, foot } = await page.locator(`#${id}`).evaluate(el => { const top = Math.round(el.getBoundingClientRect().top); return { top, foot: scrollY + innerHeight >= document.documentElement.scrollHeight - 2 && top < innerHeight / 2 }; });
      if (top < 40 || (top > 200 && !foot)) tester.bad(`Le lien « ${id} » me laisse à ${top}px du titre de la section.`);
    }
    await page.locator('#copy').click();
    const copied = await page.waitForFunction(() => /Copied|Selected/.test(document.getElementById('copy').textContent), null, { timeout: 4000 }).then(() => true, () => false);
    if (copied) tester.good('Copier l’adresse de St. Jude marche.'); else tester.bug('Le bouton Copy de l’adresse ne réagit pas.');
  },
  async noWallet(page, tester) {
    await page.goto(`${origin}/`);
    await page.locator('#connect-row [data-action="connect-wallet"]').click();
    const open = await page.locator('#wallet-picker[open]').waitFor({ timeout: 5000 }).then(() => true, () => false);
    if (!open) { tester.bug('Sans wallet, « Connect wallet » n’ouvre rien.'); return; }
    await settle(page); await check(page, tester, 'picker'); await shot(page, tester, 'picker');
    const text = await page.locator('#wallet-picker').innerText();
    if (tester.touch ? /MetaMask/.test(text) : /No wallet found/.test(text)) tester.good(tester.touch ? 'Sans wallet sur mon téléphone, on me propose d’ouvrir le site dans MetaMask ou Coinbase.' : 'Sans wallet, le site me dit clairement qu’il n’en trouve pas.');
    else tester.bad(`La fenêtre sans wallet dit : « ${text.replace(/\s+/g, ' ').slice(0, 120)} ».`);
    await page.keyboard.press('Escape');
  },
  async mistakes(page, tester) {
    await page.goto(`${origin}/`);
    const field = page.locator('#wallet'), submit = page.locator('#wallet-form button[type="submit"]'), error = page.locator('#wallet-error');
    for (const [input, wanted] of [['hello', 'invalid'], ['vitalik.eth', 'ens'], ['0x4200000000000000000000000000000000000006', 'system'], ['0x123', 'short']]) {
      await field.fill(input); await submit.click();
      const said = await error.waitFor({ timeout: 5000 }).then(() => error.innerText(), () => null) ?? await page.locator('#outcome:not([hidden]) #outcome-message').innerText({ timeout: 8000 }).catch(() => null);
      if (said) tester.good(`« ${input} » : le site répond « ${said.trim()} »`); else tester.bug(`« ${input} » : aucun message, rien ne se passe.`);
      await check(page, tester, `mistake:${wanted}`);
      if (await page.locator('#outcome:not([hidden])').count()) await page.locator('#outcome [data-action="reset"]').click();
    }
    // Spaces and capitals around a real address.
    const spaced = fresh(); assigned.set(spaced, tester.profile);
    await field.fill(`  ${spaced.toUpperCase().replace('0X', '0x')}  `); await submit.click();
    const ok = await page.locator('#story .story-tabs [aria-current="step"]').waitFor({ timeout: 30_000 }).then(() => true, () => false);
    if (ok) tester.good('Une adresse collée avec des espaces et des majuscules passe quand même.'); else tester.bug('Une adresse avec des espaces ou des majuscules est refusée.');
    if (ok) await page.locator('#story [data-action="exit"]').click();
    // The index is down.
    const broken = fresh(); assigned.set(broken, tester.profile); specials.set(broken, 'fail');
    await home(page); await field.fill(broken); await submit.click();
    const outcome = await page.locator('#outcome:not([hidden])').waitFor({ timeout: 30_000 }).then(() => true, () => false);
    if (outcome) { tester.good(`Quand l’historique est indisponible, on me le dit : « ${(await page.locator('#outcome-title').innerText()).trim()} ».`); await check(page, tester, 'outcome:down'); await shot(page, tester, 'outcome-down'); await page.locator('#retry').click(); await page.locator('#outcome:not([hidden]), #loading:not([hidden])').first().waitFor({ timeout: 10_000 }).catch(() => tester.bug('« Try again » ne fait rien.')); }
    else tester.bug('Index en panne : pas d’écran d’erreur au bout de 30 s.');
    // A slow recap, cancelled.
    const slow = fresh(); assigned.set(slow, tester.profile); specials.set(slow, 'slow');
    await home(page); await field.fill(slow); await submit.click();
    await page.locator('#loading:not([hidden])').waitFor({ timeout: 10_000 });
    await sleep(2500); await check(page, tester, 'loading'); await shot(page, tester, 'loading');
    const progress = await page.locator('#load-progress').innerText();
    tester.good(`Pendant le chargement je lis : « ${progress.trim()} ».`);
    await page.locator('#loading [data-action="cancel"]').click();
    if (await page.locator('#landing:not([hidden])').waitFor({ timeout: 5000 }).then(() => true, () => false)) tester.good('« Cancel » me ramène tout de suite à l’accueil.'); else tester.bug('« Cancel » pendant le chargement ne ramène pas à l’accueil.');
  },
  async friend(page, tester) {
    const address = fresh(); assigned.set(address, tester.profile);
    const report = await (await page.request.get(`${origin}/api/wrapped/2026/${address}`)).json();
    const saved = await (await page.request.post(`${origin}/api/collectibles/snapshots`, { headers: { 'content-type': 'application/json' }, data: JSON.stringify({ ticket: report.ticket, momentId: getMemories(report)[0]?.id }) })).json();
    if (!saved.id) { tester.bug(`Impossible de créer un lien partagé : ${JSON.stringify(saved).slice(0, 120)}`); return; }
    const html = await (await page.request.get(`${origin}/s/${saved.id}`)).text();
    for (const tag of ['og:image', 'og:title', 'twitter:card', 'og:description']) if (!html.includes(tag)) tester.bug(`Le lien partagé n’a pas la balise ${tag} : l’aperçu sur X sera vide.`);
    const picture = await page.request.get(`${origin}/media/2026/${saved.id}/landscape.png`);
    if (picture.status() === 200 && picture.headers()['content-type'] === 'image/png') tester.good('L’image d’aperçu du lien partagé se génère.'); else tester.bug(`L’image d’aperçu répond ${picture.status()}.`);
    const start = Date.now();
    await page.goto(`${origin}/s/${saved.id}`);
    await page.locator('#story .story-tabs [aria-current="step"], #landing:not([hidden])').first().waitFor({ timeout: 30_000 });
    tester.timings.shared = Date.now() - start;
    await settle(page); await check(page, tester, 'shared'); await shot(page, tester, 'shared');
    const words = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    if (/Get your|Unwrap|your own/i.test(words)) tester.good('Sur le lien d’un ami, on m’invite à faire le mien.'); else tester.bad('Sur le lien d’un ami, je ne vois pas comment faire le mien.');
  },
  async slowNetwork(page, tester, context) {
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    let bytes = 0; session.on('Network.loadingFinished', event => { bytes += event.encodedDataLength; });
    await journeys.story(page, tester, context);
    tester.timings.kilobytes = Math.round(bytes / 1024);
    (tester.timings.landing < 6000 ? tester.good.bind(tester) : tester.bad.bind(tester))(`En 3G lente, l’accueil est prêt en ${(tester.timings.landing / 1000).toFixed(1)} s, ${tester.timings.kilobytes} Ko téléchargés au total.`);
  },
  async robot(page, tester) {
    for (const path of ['/', '/donations']) {
      await page.goto(`${origin}${path}`);
      await check(page, tester, `nojs:${path}`); await shot(page, tester, `nojs-${path === '/' ? 'home' : 'donations'}`);
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      if (path === '/' && !/Enable JavaScript/.test(text)) tester.bug('Sans JavaScript, l’accueil ne dit pas qu’il en faut.');
      if (path === '/donations' && !/0x92EE2370b56DC32794A6CD72585dC01d4288D314/.test(text)) tester.bug('Sans JavaScript, la page des dons ne montre pas l’adresse de St. Jude.');
    }
    for (const path of ['/robots.txt', '/sitemap.xml']) { const reply = await page.request.get(`${origin}${path}`); if (reply.status() !== 200) tester.bug(`${path} répond ${reply.status()}.`); }
    const home = await (await page.request.get(`${origin}/`)).text();
    const title = /<title>([^<]+)/.exec(home)?.[1] ?? '', description = /name="description" content="([^"]+)/.exec(home)?.[1] ?? '';
    if (title.length > 65) tester.bad(`Le titre fait ${title.length} caractères : Google le coupera.`); else tester.good(`Titre de ${title.length} caractères, bien pour les moteurs de recherche.`);
    if (description.length > 160) tester.bad(`La description fait ${description.length} caractères (Google en montre ~155).`);
    for (const path of ['/s/' + 'f'.repeat(64), '/nope']) { const reply = await page.request.get(`${origin}${path}`, { headers: { accept: 'text/html' } }); if (reply.status() !== 404) tester.bug(`${path} répond ${reply.status()} au lieu de 404.`); }
  },
  async history(page, tester) {
    const address = fresh(); assigned.set(address, tester.profile);
    await page.goto(`${origin}/?address=${address}`);
    const direct = await page.locator('#story .story-tabs [aria-current="step"]').waitFor({ timeout: 30_000 }).then(() => true, () => false);
    if (direct) tester.good('Un lien avec ?address= ouvre directement le récap.'); else { tester.bug('Un lien avec ?address= n’ouvre pas le récap.'); return; }
    for (let i = 0; i < 4; i++) {
      const point = tester.touch && await edgePoint(page);
      if (point) await page.touchscreen.tap(point.x, point.y); else await page.locator('.frame-controls [data-action="next"]').click();
      await sleep(500);
    }
    await sleep(600);
    const before = await current(page);
    await page.reload();
    await page.locator('#story .story-tabs [aria-current="step"]').waitFor({ timeout: 30_000 }).catch(() => {});
    const after = await current(page);
    if (after === before) tester.good('Après un rechargement, je reprends au même chapitre.'); else tester.bad(`Après un rechargement, je repars du chapitre ${after + 1} au lieu du ${before + 1}.`);
    await page.goBack();
    await sleep(800);
    // Opened straight from a link, Back may leave the site: that is the browser's own history.
    const where = await page.evaluate(() => ({ landing: document.getElementById('landing')?.hidden === false, story: document.getElementById('story')?.hidden === false, url: location.href }));
    tester.good(`Le bouton retour m’amène ${where.landing ? 'à l’accueil' : where.story ? 'au chapitre précédent' : where.url.startsWith('about:') ? 'à la page d’avant le lien, comme attendu' : `vers ${where.url}`}.`);
    await page.goto(`${origin}/s/${'e'.repeat(64)}`);
    await check(page, tester, '404'); await shot(page, tester, '404');
    const text = await page.locator('body').innerText();
    if (/not found|introuvable|404|doesn.t exist/i.test(text)) tester.good('Un lien partagé inconnu affiche une page 404 claire.'); else tester.bad(`Lien partagé inconnu : « ${text.replace(/\s+/g, ' ').slice(0, 100)} ».`);
  },
};

// ——— Who tests ———
const device = name => ({ ...playwright.devices[name] });
const custom = (width, height, scale = 1) => ({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: false, hasTouch: false });
const PHONES = ['iPhone SE', 'iPhone 13 Mini', 'iPhone 15', 'iPhone 15 Pro Max', 'iPhone 17 Pro Max', 'iPhone 16e', 'Pixel 7', 'Pixel 9 Pro XL', 'Galaxy S5', 'Galaxy S24', 'Galaxy A55', 'Galaxy Z Fold 7 Cover', 'Galaxy Z Flip 7', 'Moto G4', 'iPhone 15 landscape', 'Pixel 7 landscape'];
const TABLETS = ['iPad Mini', 'iPad Pro 11', 'iPad (gen 11) landscape', 'Galaxy Tab S9', 'Galaxy Z Fold 7', 'Nexus 7'];
const DESKTOPS = [['Desktop Chrome', 'chromium'], ['Laptop 1366', 'chromium', custom(1366, 768)], ['Full HD', 'chromium', custom(1920, 1080)], ['QHD', 'chromium', custom(2560, 1440)], ['4K', 'chromium', custom(3840, 2160)], ['Small laptop', 'chromium', custom(1024, 640)],
  ['Desktop Firefox', 'firefox'], ['Firefox Full HD', 'firefox', custom(1920, 1080)], ['Desktop Safari', 'webkit'], ['Safari MacBook', 'webkit', custom(1440, 900, 2)], ['Desktop Edge HiDPI', 'chromium']];
const at = (name, engine, options) => ({ device: name, engine: engine ?? playwright.devices[name]?.defaultBrowserType ?? 'chromium', options: options ?? device(name), touch: Boolean((options ?? device(name)).hasTouch) });
const every = [...PHONES.map(name => at(name)), ...TABLETS.map(name => at(name)), ...DESKTOPS.map(([name, engine, options]) => at(name, engine, options))];
const touchDevices = every.filter(item => item.touch), desks = every.filter(item => !item.touch);
let rotation = 0;
const nextProfile = () => profileNames[rotation++ % profileNames.length];
// Journeys that need a story (mint, shared link, history) skip the wallet with no activity at all.
const isEmpty = name => { const r = profiles.get(name).report; return !r.txCount && !r.tokenTransfers && !r.nftTransfers; };
const fullProfile = () => { let name = nextProfile(); while (isEmpty(name)) name = nextProfile(); return name; };
const specs = [
  ...every.map(item => ({ ...item, persona: 'découverte', journey: 'story', input: 'button', photographer: true, profile: nextProfile() })),
  ...touchDevices.map(item => ({ ...item, persona: 'tactile', journey: 'story', input: 'swipe', profile: nextProfile() })),
  ...desks.filter(item => item.engine !== 'webkit' || item.device === 'Desktop Safari').map(item => ({ ...item, persona: 'clavier', journey: 'story', input: 'key', profile: nextProfile() })),
  ...[PHONES[0], PHONES[2], PHONES[6], PHONES[9], TABLETS[0]].map(name => ({ ...at(name), persona: 'mint', journey: 'mint', photographer: true, profile: fullProfile() })),
  ...[['Desktop Chrome', 'chromium'], ['Desktop Firefox', 'firefox'], ['Desktop Safari', 'webkit']].map(([name, engine]) => ({ ...at(name, engine), persona: 'mint', journey: 'mint', profile: fullProfile() })),
  { ...at('iPhone 15 Pro Max'), persona: 'baleine (300 NFT)', journey: 'mint', mint: [300, '0.3'], profile: 'sample' },
  { ...at('Desktop Chrome', 'chromium'), persona: 'baleine (300 NFT)', journey: 'mint', mint: [300, '1'], profile: profileNames.at(-1) },
  ...[PHONES[1], PHONES[7], 'Desktop Chrome', 'Desktop Firefox'].map(name => ({ ...at(name, name.startsWith('Desktop ') ? name.split(' ')[1].toLowerCase().replace('chrome', 'chromium') : undefined), persona: 'don + classement', journey: 'donor', photographer: true, profile: fullProfile() })),
  ...[PHONES[0], PHONES[3], PHONES[8], TABLETS[1], 'Desktop Chrome', 'Desktop Firefox', 'Desktop Safari'].map(name => ({ ...at(name, { 'Desktop Chrome': 'chromium', 'Desktop Firefox': 'firefox', 'Desktop Safari': 'webkit' }[name]), persona: 'page des dons', journey: 'donations', photographer: true })),
  ...[PHONES[0], PHONES[6], 'Desktop Chrome', 'Desktop Firefox', 'Desktop Safari'].map(name => ({ ...at(name, { 'Desktop Chrome': 'chromium', 'Desktop Firefox': 'firefox', 'Desktop Safari': 'webkit' }[name]), persona: 'sans wallet', journey: 'noWallet', photographer: true })),
  ...[PHONES[2], PHONES[10], 'Desktop Chrome', 'Desktop Firefox', 'Desktop Safari'].map(name => ({ ...at(name, { 'Desktop Chrome': 'chromium', 'Desktop Firefox': 'firefox', 'Desktop Safari': 'webkit' }[name]), persona: 'erreurs', journey: 'mistakes', photographer: true, profile: 'sample', expect: [400, 503] })),
  ...[PHONES[4], PHONES[11], TABLETS[3], 'Desktop Chrome', 'Desktop Safari'].map(name => ({ ...at(name, { 'Desktop Chrome': 'chromium', 'Desktop Safari': 'webkit' }[name]), persona: 'lien partagé', journey: 'friend', photographer: true, profile: fullProfile() })),
  ...[PHONES[9], PHONES[12], 'Desktop Chrome'].map(name => ({ ...at(name, name === 'Desktop Chrome' ? 'chromium' : undefined), engine: 'chromium', persona: 'réseau lent (3G)', journey: 'slowNetwork', profile: nextProfile() })),
  { ...at('Desktop Chrome', 'chromium'), persona: 'robot sans JavaScript', journey: 'robot', photographer: true, context: { javaScriptEnabled: false } },
  { ...at('iPhone 15'), persona: 'robot sans JavaScript', journey: 'robot', photographer: true, context: { javaScriptEnabled: false } },
  ...[PHONES[2], PHONES[6], 'Desktop Chrome', 'Desktop Firefox'].map(name => ({ ...at(name, name.startsWith('Desktop ') ? name.split(' ')[1].toLowerCase().replace('chrome', 'chromium') : undefined), persona: 'historique', journey: 'history', photographer: true, profile: fullProfile(), expect: [404] })),
  ...[['Zoom 200 %', custom(640, 360, 2)], ['Zoom 200 % portrait', custom(390, 640, 3)]].map(([name, options]) => ({ ...at(name, 'chromium', options), persona: 'basse vision', journey: 'story', input: 'key', photographer: true, media: { reducedMotion: 'reduce', forcedColors: 'active' }, profile: nextProfile() })),
  ...[PHONES[2], 'Desktop Chrome', 'Desktop Safari'].map(name => ({ ...at(name, { 'Desktop Chrome': 'chromium', 'Desktop Safari': 'webkit' }[name]), persona: 'mode sombre', journey: 'story', input: 'button', context: { colorScheme: 'dark' }, profile: nextProfile() })),
  ...[['fr-FR', 'Europe/Paris'], ['ja-JP', 'Asia/Tokyo'], ['ar-EG', 'Africa/Cairo'], ['en-US', 'America/Los_Angeles'], ['pt-BR', 'America/Sao_Paulo'], ['de-DE', 'Pacific/Auckland']].map(([locale, timezoneId], i) => ({ ...at([PHONES[6], PHONES[3], 'Desktop Firefox', 'Desktop Chrome', PHONES[9], 'Desktop Safari'][i], [undefined, undefined, 'firefox', 'chromium', undefined, 'webkit'][i]), persona: `voyage (${locale})`, journey: 'story', input: 'button', context: { locale, timezoneId }, profile: nextProfile() })),
  ...[PHONES[0], PHONES[6]].map(name => ({ ...at(name), persona: 'mouvements réduits', journey: 'story', input: 'button', media: { reducedMotion: 'reduce' }, profile: nextProfile() })),
];
const testers = specs.map((spec, index) => new Tester(spec, index)).filter(tester => !only || only.test(tester.label));
console.log(`${testers.length} testers`);

// ——— Running them ———
const browsers = {};
const browserFor = engine => (browsers[engine] ??= playwright[engine].launch({ headless: true }));
async function run(tester) {
  const browser = await browserFor(tester.engine);
  const options = { ...tester.options, ...tester.context, ignoreHTTPSErrors: true };
  delete options.defaultBrowserType;
  if (tester.engine === 'firefox') delete options.isMobile;
  const context = await browser.newContext(options);
  if (tester.engine === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin }).catch(() => {});
  const page = await context.newPage();
  if (tester.media) await page.emulateMedia(tester.engine === 'chromium' ? tester.media : { reducedMotion: tester.media.reducedMotion });
  const expected = new Set(tester.expect ?? []);
  page.on('pageerror', error => tester.bug(`Erreur JavaScript : ${error.message.split('\n')[0].slice(0, 200)}`));
  // WebKit reports the stylesheet Playwright adds to take screenshots, and a viewport option it does not know.
  page.on('console', message => { const text = message.text(); if (message.type() === 'error' && !/Failed to load resource|status of (40[0349]|429|503)/.test(text) && !(tester.engine === 'webkit' && /Refused to apply a stylesheet|interactive-widget/.test(text))) tester.bug(`Console : ${text.slice(0, 200)}`); });
  page.on('response', response => { const url = response.url(); if (url.startsWith(origin) && response.status() >= 400 && !expected.has(response.status()) && !(response.status() === 404 && url.includes('/api/wrapped/2026/image/'))) tester.bug(`${response.status()} sur ${url.replace(origin, '')}`); });
  page.on('requestfailed', request => { const failure = request.failure()?.errorText ?? ''; if (request.url().startsWith(origin) && !/ABORTED|NS_BINDING_ABORTED|cancelled|Load request cancelled/i.test(failure) && !(tester.journey === 'robot' && /csp|blocked/i.test(failure))) tester.bug(`Requête échouée ${request.url().replace(origin, '')} : ${failure}`); });
  page.on('request', request => { const url = request.url(); if (/^https?:/.test(url) && !url.startsWith(origin) && !url.startsWith('https://cdn.fontshare.com/')) tester.bug(`Requête vers un autre site : ${url.slice(0, 100)}`); });
  const began = Date.now();
  try {
    await Promise.race([journeys[tester.journey](page, tester, context), sleep(240_000).then(() => { throw new Error('plus de 4 minutes'); })]);
  } catch (error) {
    tester.bug(`Parcours interrompu : ${error.message.split('\n')[0].slice(0, 220)}`);
    if (process.env.FLEET_DEBUG) console.error(`${tester.name}:`, error.message.split('\n').slice(0, 14).join('\n'));
    const file = `shots/${tester.id}-failure.jpg`;
    await page.screenshot({ path: join(output, file), type: 'jpeg', quality: 60 }).then(() => tester.shots.push({ name: 'failure', file }), () => {});
  }
  tester.timings.total = Date.now() - began;
  await context.close().catch(() => {});
  if (!tester.bugs.length && !tester.issues) tester.good('Aucun bug rencontré.');
  tester.rating = Math.max(1, 5 - Math.min(4, tester.bugs.length * 1.5 + Math.ceil(tester.issues / 6) * 0.5 + tester.negatives.length * 0.5));
  console.log(`${tester.bugs.length ? '✗' : '✓'} ${tester.label} · ${(tester.timings.total / 1000).toFixed(0)} s · ${tester.chapters ?? ''} · ${tester.issues} remarques · ${tester.bugs.length} bugs${tester.bugs.length ? `\n    ${tester.bugs.slice(0, 3).join('\n    ')}` : ''}`);
}
const queue = [...testers];
await Promise.all(Array.from({ length: parallel }, async () => { for (let tester = queue.shift(); tester; tester = queue.shift()) await run(tester); }));
for (const browser of Object.values(browsers)) await (await browser).close();
await fixture.close();

// ——— The report ———
const grouped = [...problems.values()].map(({ testers: who, devices, where, ...rest }) => ({ ...rest, testers: who.size, devices: [...devices], where: [...where] })).sort((a, b) => b.testers - a.testers);
const people = testers.map(t => ({ id: t.id, name: t.name, device: t.device, engine: t.engine, persona: t.persona, profile: t.profile, rating: t.rating, chapters: t.chapters, timings: t.timings, positives: t.positives, negatives: t.negatives, bugs: t.bugs, remarks: t.issues, shots: t.shots }));
await writeFile(join(output, 'report.json'), JSON.stringify({ origin, profiles: profileNames, testers: people, problems: grouped }, null, 1));
// Contact sheets: the same chapter on every screen, side by side.
const byScene = new Map();
for (const tester of testers) for (const { name, file } of tester.shots) { const scene = name.replace(/^\d+-/, ''); if (!byScene.has(scene)) byScene.set(scene, []); byScene.get(scene).push({ file, label: `${tester.device}` }); }
await mkdir(join(output, 'contact'), { recursive: true });
for (const [scene, list] of byScene) {
  const tiles = await Promise.all(list.slice(0, 40).map(async ({ file, label }) => {
    const image = sharp(join(output, file)).resize(300, 420, { fit: 'contain', background: '#202024' });
    const caption = Buffer.from(`<svg width="300" height="26"><rect width="300" height="26" fill="#000"/><text x="6" y="18" font-family="sans-serif" font-size="14" fill="#fff">${label.replace(/[<&]/g, '')}</text></svg>`);
    return sharp({ create: { width: 300, height: 446, channels: 3, background: '#202024' } }).composite([{ input: await image.toBuffer(), top: 26, left: 0 }, { input: caption, top: 0, left: 0 }]).jpeg().toBuffer();
  })).catch(() => []);
  if (!tiles.length) continue;
  const columns = Math.min(8, tiles.length), rows = Math.ceil(tiles.length / columns);
  await sharp({ create: { width: columns * 304, height: rows * 450, channels: 3, background: '#111' } }).composite(tiles.map((input, i) => ({ input, left: (i % columns) * 304, top: Math.floor(i / columns) * 450 }))).jpeg({ quality: 70 }).toFile(join(output, 'contact', `${scene}.jpg`));
}
const average = (testers.reduce((sum, t) => sum + t.rating, 0) / testers.length).toFixed(2);
const bugCount = testers.reduce((sum, t) => sum + t.bugs.length, 0);
console.log(`\n${testers.length} testers · average ${average}/5 · ${bugCount} bugs noted · ${grouped.length} distinct remarks`);
for (const problem of grouped.slice(0, 40)) console.log(`  ${String(problem.testers).padStart(3)}× ${problem.kind} · ${problem.who} ${problem.detail ? `· ${problem.detail}` : ''}${problem.text ? ` · “${problem.text.slice(0, 50)}”` : ''} · ${problem.where.slice(0, 3).join(', ')}${problem.shot ? ` · ${problem.shot}` : ''}`);
const bugs = new Map();
for (const t of testers) for (const text of t.bugs) bugs.set(text, [...(bugs.get(text) ?? []), `${t.device} (${t.engine})`]);
console.log('\nBugs:');
for (const [text, who] of [...bugs].sort((a, b) => b[1].length - a[1].length)) console.log(`  ${who.length}× ${text} · ${[...new Set(who)].slice(0, 4).join(', ')}`);
