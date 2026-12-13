// The share sheet in three phones: a wallet app's browser on an iPhone, one on Android, and an ordinary phone browser.
// Every post must end on the site; in a wallet the post is copied and the X or Telegram app is asked to open.
// Run: node test-support/share-browser.mjs   (QA_ENGINE=chromium|webkit, QA_OUTPUT=folder for screenshots)
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createWrappedServer } from '../server/http.mjs';
import { demoReport } from '../src/season.js';

const engine = process.env.QA_ENGINE || 'chromium';
const browserType = { chromium, webkit }[engine];
assert.ok(browserType, 'QA_ENGINE must be chromium or webkit');
const output = process.env.QA_OUTPUT;
if (output) await mkdir(output, { recursive: true });

const server = createWrappedServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`, site = `${origin}/`;
// Every post ends on the call and the link, on its own line.
const full = text => `${text}\n\nCheck yours 👇\n${site}`;
const address = '0x0000000000000000000000000000000000c00027';
const base = demoReport();
const report = { ...base, address, demo: false, source: 'index', asOfBlock: 123456, gasWei: String(base.gasWei) };

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const phones = {
  'metamask-iphone': { agent: `${IPHONE} MetaMaskMobile`, wallet: true },
  'rabby-android': { agent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', wallet: true },
  'safari-iphone': { agent: `${IPHONE.replace('Mobile/15E148', 'Version/18.1 Mobile/15E148')} Safari/604.1`, wallet: false },
  desktop: { agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', wallet: false, desktop: true },
};

/** A phone with the recap open on its share sheet. The clipboard, share panel and frames are recorded, not used. */
async function openSheet(browser, name, { failCopy = false } = {}) {
  const { agent, wallet, desktop } = phones[name];
  const screen = desktop ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const context = await browser.newContext({ userAgent: agent, ...screen, reducedMotion: 'reduce', bypassCSP: Boolean(output) });
  await context.addInitScript(({ wallet, failCopy }) => {
    // WebKit runs this again when a page asks for an app link, on the same page: what it recorded must stay.
    if (window.__copied) return;
    window.__copied = []; window.__frames = []; window.__shared = [];
    const write = async text => { if (failCopy) throw new Error('blocked'); window.__copied.push(text); };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write, write: async () => { throw new Error('no images'); } } });
    document.execCommand = () => false;
    navigator.canShare = () => true;
    navigator.share = async data => { window.__shared.push({ text: data.text, files: data.files?.length ?? 0 }); };
    new MutationObserver(list => { for (const change of list) for (const node of change.addedNodes) if (node.tagName === 'IFRAME') window.__frames.push(node.src); })
      .observe(document, { childList: true, subtree: true });
    if (wallet) Object.defineProperty(window, 'ethereum', { value: { async request({ method }) {
      if (method === 'eth_accounts') return [];
      if (method === 'eth_chainId') return '0xdef1';
      throw Object.assign(new Error('Not in this test'), { code: 4200 });
    }, on() {}, removeListener() {} } });
  }, { wallet, failCopy });
  // Nothing leaves the machine: the networks answer with an empty page.
  await context.route(/^https:\/\/(x\.com|t\.me|farcaster\.xyz)\//, route => route.fulfill({ contentType: 'text/html', body: '<title>stub</title>' }));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(`**/api/wrapped/2026/${address}`, route => route.fulfill({ json: report }));
  await page.goto(`${origin}/2026/?address=${address}&year=2026`);
  await page.locator('#story[data-scene="opening"]').waitFor();
  await page.locator('[data-action="share-chapter"]').click();
  await page.locator('#post-card canvas').waitFor();
  const text = (await page.locator('#post-text').innerText()).trim();
  return { context, page, errors, text, sheet: page.locator('#story-sheet') };
}
const copied = page => page.evaluate(() => window.__copied);
// A tall window shows the whole sheet in one picture.
const shot = async (page, name) => {
  if (!output) return;
  await page.setViewportSize({ width: 390, height: 1500 });
  await page.locator('#story-sheet').screenshot({ path: join(output, `share-${engine}-${name}.png`) });
  // Then the end of the sheet, where the copy buttons and the other networks are.
  await page.locator('#story-sheet').evaluate(sheet => { for (const node of [sheet, ...sheet.querySelectorAll('*')]) if (node.scrollHeight > node.clientHeight + 4) node.scrollTop = node.scrollHeight; });
  await page.locator('#story-sheet').screenshot({ path: join(output, `share-${engine}-${name}-end.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
};

// In a wallet's browser each network opens as a real link in a new tab, the way the user found works ("Or post on
// x.com"), and the post is copied as well.
async function walletPhone(browser, name, label) {
  const { context, page, errors, text, sheet } = await openSheet(browser, name);
  try {
    assert.match(await sheet.locator('.sheet-note').first().innerText(), /Post opens x\.com in a new tab/);
    assert.equal(await sheet.locator('.post-site').innerText(), `Check yours 👇 ${new URL(site).host}`);
    for (const item of ['Copy post', 'Copy link']) assert.ok(await sheet.getByRole('button', { name: item }).isVisible(), item);
    for (const item of ['Telegram', 'Farcaster']) assert.ok(await sheet.getByRole('link', { name: item }).isVisible(), item);
    assert.equal(await sheet.locator('#share-web').count(), 0);
    await shot(page, name);
    const checks = [['x', /^https:\/\/x\.com\//, url => url.pathname === '/intent/post' && url.searchParams.get('text') === full(text) && url.searchParams.get('url') === null],
      ['telegram', /^https:\/\/t\.me\//, url => url.searchParams.get('url') === site && url.searchParams.get('text') === text],
      ['farcaster', /^https:\/\/farcaster\.xyz\//, url => url.searchParams.get('text') === text && url.searchParams.get('embeds[]') === site]];
    for (const [action, host, check] of checks) {
      const link = sheet.locator(`[data-action="${action}"]`);
      assert.equal(await link.evaluate(node => node.tagName), 'A');
      // Like the link that worked in the wallet, it holds its whole address and opens a new tab before any tap.
      assert.ok(check(new URL(await link.getAttribute('href'))), `${action} before the tap: ${await link.getAttribute('href')}`);
      assert.equal(await link.getAttribute('target'), '_blank');
      const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
      await tab.waitForURL(host);
      assert.ok(check(new URL(tab.url())), `${action}: ${tab.url()}`);
      assert.equal(await link.getAttribute('target'), '_blank'); assert.equal(await link.getAttribute('rel'), 'noopener');
      await tab.close();
    }
    // The recap stays where it was, no app link was asked, and the post was copied at each tap.
    assert.ok(page.url().startsWith(origin)); assert.deepEqual(await page.evaluate(() => window.__frames), []);
    assert.deepEqual(await copied(page), [full(text), full(text), full(text)]);
    assert.match(await page.locator('#share-feedback').innerText(), /Your post is copied too/);
    // The phone's share panel gets the picture and the post with the site.
    await sheet.locator('[data-action="send"]').click();
    await page.waitForFunction(() => window.__shared.length === 1);
    const [shared] = await page.evaluate(() => window.__shared);
    assert.equal(shared.files, 1); assert.equal(shared.text, full(text));
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} wallet browser on ${label}`);
  } finally { await context.close(); }
}
const walletIphone = browser => walletPhone(browser, 'metamask-iphone', 'an iPhone');
const walletAndroid = browser => walletPhone(browser, 'rabby-android', 'Android');

async function ordinaryPhone(browser) {
  const { context, page, errors, text, sheet } = await openSheet(browser, 'safari-iphone');
  try {
    assert.equal(await sheet.locator('.sheet-note', { hasText: 'opens the X app' }).count(), 0);
    await shot(page, 'phone');
    await sheet.getByRole('button', { name: 'Copy post' }).click();
    assert.deepEqual(await copied(page), [full(text)]);
    assert.match(await page.locator('#share-feedback').innerText(), /Post copied/);
    // Post is a real link, followed in the same tab: only a tapped link lets the phone hand x.com to the X app.
    const post = sheet.locator('[data-action="x"]');
    assert.equal(await post.evaluate(link => link.tagName), 'A');
    await Promise.all([page.waitForURL(/^https:\/\/x\.com\//), post.click()]);
    const web = new URL(page.url());
    assert.equal(web.pathname, '/intent/post'); assert.equal(web.searchParams.get('text'), full(text)); assert.equal(web.searchParams.get('url'), null);
    assert.equal(context.pages().length, 1);
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} ordinary phone browser`);
  } finally { await context.close(); }
}

async function desktop(browser) {
  const { context, page, errors, text, sheet } = await openSheet(browser, 'desktop');
  try {
    // On a computer the networks open in a new tab, and the recap stays where it was.
    for (const [action, host, check] of [['x', 'x.com', url => url.searchParams.get('text') === full(text)], ['telegram', 't.me', url => url.searchParams.get('url') === site], ['farcaster', 'farcaster.xyz', url => url.searchParams.get('embeds[]') === site]]) {
      const [tab] = await Promise.all([context.waitForEvent('page'), sheet.locator(`[data-action="${action}"]`).click()]);
      await tab.waitForURL(new RegExp(`^https://${host.replace('.', '\\.')}/`));
      assert.ok(check(new URL(tab.url())), `${action}: ${tab.url()}`);
      await tab.close();
    }
    assert.ok(page.url().startsWith(origin)); assert.deepEqual(await copied(page), []);
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} desktop browser`);
  } finally { await context.close(); }
}

async function copyRefused(browser) {
  const { context, page, errors, text, sheet } = await openSheet(browser, 'metamask-iphone', { failCopy: true });
  try {
    // Without any clipboard the post is shown, selected, to copy by hand.
    await sheet.getByRole('button', { name: 'Copy post' }).click();
    await page.locator('#share-text-fallback:not([hidden])').waitFor();
    assert.equal(await page.locator('#share-text').inputValue(), full(text));
    assert.match(await page.locator('#share-feedback').innerText(), /Select and copy/);
    await shot(page, 'copy-refused');
    assert.deepEqual(errors, []);
    console.log(`Passed ${engine} copy by hand`);
  } finally { await context.close(); }
}

const browser = await browserType.launch();
try {
  await walletIphone(browser);
  await walletAndroid(browser);
  await ordinaryPhone(browser);
  await desktop(browser);
  await copyRefused(browser);
} finally { await browser.close(); server.close(); }
