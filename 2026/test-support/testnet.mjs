// Mints from the page on the collection that deploy.mjs published on Ink Sepolia. Every signature, transaction and IPFS file is real.
// node test-support/testnet.mjs, with WRAPPED_DEPLOYER_FILE (it lends the test ETH), WRAPPED_MINT_ATTESTOR_KEY_FILE, and WRAPPED_IPFS_API
// (deploy/ipfs/relay.mjs) or PINATA_JWT. INK_SEPOLIA_RPC picks another Ink Sepolia node, such as a local one.
// The minter is a new wallet without a year on Ink, so its recap holds the sample figures. QA_OUTPUT keeps pictures.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Contract, JsonRpcProvider, Wallet, formatEther, parseEther } from 'ethers';
import { chromium } from 'playwright';
import { compileContract } from '../contracts/compile.mjs';
import { createDonationProof } from '../server/donation-proof.mjs';
import { createWrappedServer } from '../server/http.mjs';
import { createMintService } from '../server/mint.mjs';
import { createPins } from '../server/pins.mjs';
import { createSnapshotStore } from '../server/snapshots.mjs';
import { getDemoComparison } from '../src/memories.js';
import { demoReport } from '../src/season.js';

const deployed = JSON.parse(await readFile(new URL('../contracts/build/sepolia.json', import.meta.url), 'utf8')), { chainId, address: contract } = deployed;
const rpcUrl = process.env.INK_SEPOLIA_RPC || 'https://rpc-gel-sepolia.inkonchain.com', explorer = 'https://explorer-sepolia.inkonchain.com', output = process.env.QA_OUTPUT, done = text => console.log(`✓ ${text}`);
const directory = await mkdtemp(join(tmpdir(), 'ink-testnet-')); if (output) await mkdir(output, { recursive: true });
process.env.WRAPPED_DATA_DIR = directory; // Where the server looks for its copies of the NFT files.
const provider = new JsonRpcProvider(rpcUrl, chainId, { staticNetwork: true, cacheTimeout: -1, pollingInterval: 1000 }); assert.equal(Number(await provider.send('eth_chainId', [])), 763373);
const deployer = new Wallet(/0x[\da-f]{64}/i.exec(await readFile(process.env.WRAPPED_DEPLOYER_FILE, 'utf8'))[0], provider), minter = Wallet.createRandom().connect(provider), account = minter.address.toLowerCase();
await writeFile(join(directory, 'minter'), minter.privateKey, { mode: 0o600 });
// IPFS names a file under 256 KB by its SHA-256, in base 32.
const cidOf = bytes => 'b' + [1, 0x55, 0x12, 0x20, ...createHash('sha256').update(bytes).digest()].map(n => n.toString(2).padStart(8, '0')).join('').match(/.{1,5}/g).map(bits => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(bits.padEnd(5, '0'), 2)]).join('');
const collection = new Contract(contract, (await compileContract()).abi, provider);
const lent = await (await deployer.sendTransaction({ to: minter.address, value: parseEther('0.0105') })).wait(); done(`New wallet ${minter.address} with 0.0105 test ETH`);

const store = createSnapshotStore(join(directory, 'cards')), sent = [];
const server = createWrappedServer({ store, publicOrigin: 'https://ink-wrapped.com', pins: createPins({ directory }), mintService: pin => createMintService({ contract, chainId, rpcUrl, loadSnapshot: store.get, pin }),
  donationProof: createDonationProof({ contract, chainId, inkRpc: rpcUrl, directory }),
  readReport: async (address, { onProgress }) => { assert.equal(address, account); onProgress?.({ stage: 'verify' }); return { ...demoReport(), demo: false, address, source: 'rpc', asOfBlock: 63200000, verification: { anchor: 'rpc', transactions: 'rpc', contracts: 'rpc', transfers: 'rpc', fees: 'rpc' } }; },
  readComparison: async report => ({ ...getDemoComparison({ ...report, demo: true }), demo: false }) });
server.listen(0, '127.0.0.1'); await once(server, 'listening'); const origin = `http://127.0.0.1:${server.address().port}`, get = async path => (await fetch(origin + path)).json();
let browser, began = Date.now();
try {
  const config = await get('/api/collectibles/config'), before = { minted: config.minted, raised: BigInt(config.raisedWei), charity: await provider.getBalance(deployed.donations, lent.blockNumber) }; // The lender can be the donation wallet too.
  assert.equal(config.mintAvailable, true); done('The site recognises the published contract and opens the mint');
  browser = await chromium.launch({ args: ['--use-angle=gl-egl', '--enable-gpu', '--ignore-gpu-blocklist'] }); const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }), faults = []; let chain = '0x1', known = false, refuse = true;
  await context.exposeBinding('__wallet', async (_, method, params = []) => {
    if (/^eth_(requestAccounts|accounts)$/.test(method)) return [account];
    if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
    if (method === 'eth_chainId') return chain;
    if (method === 'wallet_switchEthereumChain') return known ? (chain = params[0].chainId, null) : { code: 4902 };
    if (method === 'wallet_addEthereumChain') { known = true; assert.equal(Number(params[0].chainId), chainId); console.log(`  The wallet is offered “${params[0].chainName}”, ${params[0].rpcUrls[0]}`); chain = params[0].chainId; return null; }
    if (method === 'eth_sendTransaction') { if (refuse) { refuse = false; return { code: 4001 }; } const [{ to, data, value }] = params, asked = Date.now(), { hash } = await minter.sendTransaction({ to, data, value }); sent.push(hash); console.log(`  Wallet asked ${((asked - began) / 1000).toFixed(1)} s after the tap, transaction sent ${((Date.now() - began) / 1000).toFixed(1)} s after`); return hash; }
    return provider.send(method, params);
  });
  await context.addInitScript(() => Object.defineProperty(window, 'ethereum', { value: { async request({ method, params }) { const answer = await window.__wallet(method, params); if (answer?.code) throw Object.assign(new Error('Wallet answer'), answer); return answer; } } }));
  const page = await context.newPage(); page.on('pageerror', error => faults.push(error.message));
  const has = (selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [selector, text], { timeout: 90_000 }), shot = async name => { if (output) { await page.waitForTimeout(700); await page.screenshot({ path: join(output, `testnet-${name}.png`) }); } };
  await page.goto(origin); await page.locator('#connect-row [data-action="connect-wallet"]').click(); await page.locator('#chapter-title').waitFor({ timeout: 60_000 });
  await page.locator('.story-tabs [data-target-scene="mint"]').click(); await page.locator('#mint-card canvas').waitFor(); await page.locator('.scene [data-action="mint-options"]').click(); await page.locator('#submit-mint').waitFor();
  const choose = async (quantity, amount) => { await page.locator('#mint-quantity').fill(String(quantity)); await page.locator('#mint-amount').fill(amount); await page.locator('#submit-mint:enabled').click(); };
  await choose(7, '0.0072'); await has('.mint-feedback', 'Cancelled'); assert.equal(await collection.balanceOf(account), 0n); done('A refusal in the wallet mints nothing and says so');
  began = Date.now(); await page.locator('#submit-mint:enabled').click(); await has('.collectible-heading', 'Minting…').then(() => shot('minting')).catch(() => {}); await page.locator('.party').waitFor({ state: 'attached' }); const took = ((Date.now() - began) / 1000).toFixed(1); await page.waitForTimeout(900); await shot('ink'); await page.locator('.party').waitFor({ state: 'detached' }); await has('.collectible-heading', 'Minted. Thank you.'); await shot('minted'); done(`7 NFTs for 0.0072 ETH, the ink starts ${took} s after the tap`);
  await page.locator('#mint-more').click(); await page.locator('#submit-mint').waitFor(); began = Date.now(); await choose(2, '0.002'); await has('.collectible-heading', '9 NFTs'); done(`2 more for 0.002 ETH, after ${((Date.now() - began) / 1000).toFixed(1)} s`);
  const id = /\/s\/([a-f0-9]{64})/.exec(page.url())[1], [firstId, count, paid] = await collection.giftOf(account, '0x' + id); assert.deepEqual([count, paid], [9n, parseEther('0.0092')]);
  assert.equal(await collection.balanceOf(account), 9n); assert.equal(await collection.raisedWei() - before.raised, parseEther('0.0092')); assert.equal(await provider.getBalance(deployed.donations) - before.charity, parseEther('0.0092')); assert.equal(await provider.getBalance(contract), 0n); done('On the network: 9 NFTs, and the donation wallet received the whole 0.0092 ETH');
  await page.goto(`${origin}/s/${id}`); await has('.mint-offer', 'Mint to fight cancer'); await page.locator('#card-preview canvas').waitFor(); await shot('shared'); done('The shared link shows the card with its badge, and offers the mint');
  // The server keeps the total for ten seconds.
  await page.waitForTimeout(10_500); await page.goto(origin); await has('.mint-state', `${formatEther(await collection.raisedWei())} ETH`); await shot('home'); done('The home page shows the amount raised');
  const proof = await get('/api/donations/proof'); assert.equal(proof.mismatch, true); assert.equal(proof.live, false); done('The donations page refuses to call this test wallet St. Jude’s');

  const fails = async (name, call, reason) => { const error = await call.then(() => null, caught => caught); assert.ok(error, `${name}: accepted`); if (reason) assert.equal(error.revert?.name, reason, name); console.log(`  refused: ${name} · ${error.revert?.name ?? error.shortMessage}`); };
  const asked = await (await fetch(`${origin}/api/collectibles/${id}/prepare`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://ink-wrapped.com' }, body: JSON.stringify({ address: account, amountWei: String(parseEther('0.001')), quantity: 1 }) })).json();
  if (asked.data) { const [snapshot, , cid, signature] = collection.interface.decodeFunctionData('mint', asked.data), mint = collection.connect(minter).mint.staticCall, value = parseEther('0.001'); await mint(snapshot, 1, cid, signature, { value });
    await fails('2 NFTs for 0.0011 ETH', mint(snapshot, 2, cid, signature, { value: parseEther('0.0011') }), 'PriceNotMet'); await fails('301 NFTs', mint(snapshot, 301, cid, signature, { value }), 'InvalidQuantity'); await fails('another picture', mint(snapshot, 1, 'bafy' + 'c'.repeat(55), signature, { value })); await fails('another wallet', collection.connect(deployer).mint.staticCall(snapshot, 1, cid, signature, { value })); } else console.log('  prepare:', asked);
  assert.deepEqual(faults, []);
  // The files: ours, then IPFS, then what Ink's explorer chose to show.
  const cid = (await collection.tokenURI(firstId)).slice(7), ours = async name => { const reply = await fetch(`${origin}/ipfs/${name}`); assert.equal(reply.status, 200); assert.equal(reply.headers.get('access-control-allow-origin'), '*'); return Buffer.from(await reply.arrayBuffer()); };
  const card = await ours(cid), metadata = JSON.parse(card), image = metadata.image.slice(7); assert.equal(metadata.image_url, `https://ink-wrapped.com/ipfs/${image}`);
  // Over 256 KB IPFS cuts a file into pieces and names the tree: the node computes that name without keeping anything.
  const fingerprint = async bytes => { if (bytes.length <= 262_144) return cidOf(bytes); const form = new FormData(); form.set('file', new Blob([bytes])); return JSON.parse((await (await fetch(`${process.env.WRAPPED_IPFS_API}/api/v0/add?cid-version=1&only-hash=true&quieter=true`, { method: 'POST', body: form })).text()).trim().split('\n').at(-1)).Hash; };
  for (const name of [cid, image]) { const bytes = await ours(name), remote = await fetch(`https://ipfs.filebase.io/ipfs/${name}`, { signal: AbortSignal.timeout(60_000) }); assert.equal(remote.status, 200); assert.ok(bytes.equals(Buffer.from(await remote.arrayBuffer()))); if (bytes.length <= 262_144 || process.env.WRAPPED_IPFS_API) assert.equal(name, await fingerprint(bytes)); console.log(`  ${name}: ${bytes.length.toLocaleString('en-US')} bytes, same on a public gateway`); } done('The picture and its text are the same on our server and on IPFS, and match their fingerprint');
  let shown; for (let i = 0; i < 30 && !shown?.metadata; i++) { if (i) await new Promise(resolve => setTimeout(resolve, 3000)); shown = await (await fetch(`${explorer}/api/v2/tokens/${contract}/instances/${firstId}`)).json().catch(() => null); }
  assert.equal(shown?.image_url, metadata.image_url); done('Ink’s explorer takes the picture from ink-wrapped.com');
  const uri = await collection.tokenURI(firstId + 8n); console.log(JSON.stringify({ contract: `${explorer}/address/${contract}`, deployment: `${explorer}/tx/${deployed.transaction}`, mints: sent.map(hash => `${explorer}/tx/${hash}`), nft: `${explorer}/token/${contract}/instance/${firstId}`, tokenURI: uri }, null, 1));
} finally {
  await browser?.close(); server.close(); server.closeAllConnections();
  const left = await provider.getBalance(minter.address), keep = parseEther('0.00001'); if (left > keep) await (await minter.sendTransaction({ to: deployer.address, value: left - keep })).wait(); provider.destroy();
}
process.exit(0);
