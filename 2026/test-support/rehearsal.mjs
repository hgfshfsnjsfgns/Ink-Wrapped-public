// The whole opening day on a local copy of the real network: node test-support/rehearsal.mjs sepolia|mainnet [wallet]
// deploy.mjs publishes the contracts, the server starts with the settings of production, and a browser reads a real
// recap then mints from the page. Nothing leaves this machine: the keys are new, and the files go to a folder instead of IPFS.
// INK_FORK_RPC chooses the copied node (defaults: the local Ink node, the public Ink Sepolia node). QA_OUTPUT keeps pictures.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Contract, JsonRpcProvider, Wallet, formatEther, parseEther } from 'ethers';
import { chromium } from 'playwright';
import sharp from 'sharp';

const network = process.argv[2], wallet = (process.argv[3] ?? '0x07022938e17988d2df8fac3bc3bb44422a8afafe').toLowerCase();
const chainId = { sepolia: 763373, mainnet: 57073 }[network]; assert.ok(chainId, 'Choose sepolia or mainnet.');
const source = process.env.INK_FORK_RPC || { sepolia: 'https://rpc-gel-sepolia.inkonchain.com', mainnet: 'http://127.0.0.1:8545' }[network];
const root = fileURLToPath(new URL('..', import.meta.url)), dir = await mkdtemp(join(tmpdir(), 'ink-rehearsal-')), output = process.env.QA_OUTPUT;
const running = [], done = text => console.log(`✓ ${text}`);
await mkdir(join(dir, 'build')); await mkdir(join(dir, 'ipfs')); await mkdir(join(dir, 'data')); if (output) await mkdir(output, { recursive: true });
// The answer of our own IPFS node, as Kubo gives it, from this machine.
await writeFile(join(dir, 'pins.mjs'), `import { createHash } from 'node:crypto'; import { writeFileSync } from 'node:fs';
const real = globalThis.fetch; globalThis.fetch = async (url, options) => { if (!String(url).startsWith('http://ipfs.rehearsal/api/v0/add?')) return real(url, options);
  const bytes = Buffer.from(await options.body.get('file').arrayBuffer()), bits = [...createHash('sha256').update(bytes).digest()].map(n => n.toString(2).padStart(8, '0')).join('');
  const cid = 'bafy' + bits.match(/.{1,5}/g).map(b => 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(b.padEnd(5, '0'), 2)]).join(''); writeFileSync(${JSON.stringify(join(dir, 'ipfs'))} + '/' + cid, bytes);
  return new Response(JSON.stringify({ Name: options.body.get('file').name, Hash: cid, Size: String(bytes.length) }) + '\\n'); };`);

async function start(args, ready, env = {}) {
  const proc = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ...env } }); running.push(proc);
  let seen = ''; return new Promise((resolve, reject) => { proc.once('exit', code => reject(new Error(`Stopped (${code}): ${seen.slice(-300)}`))); proc.stdout.on('data', chunk => { const match = ready.exec(seen += chunk); if (match) resolve(match); }); });
}
const freePort = async () => { const probe = createServer().listen(0, '127.0.0.1'); await once(probe, 'listening'); const { port } = probe.address(); probe.close(); await once(probe, 'close'); return port; };

let browser, provider;
try {
  const [, port] = await start([join(root, 'contracts/node_modules/@foundry-rs/anvil/bin.mjs'), '--fork-url', source, '--chain-id', String(chainId), '--host', '127.0.0.1', '--port', '0', '--color', 'never', '--mnemonic-random', '--no-rate-limit'], /Listening on 127\.0\.0\.1:(\d+)/, { TARGET_TOOL: 'anvil' });
  const rpc = `http://127.0.0.1:${port}`; provider = new JsonRpcProvider(rpc, chainId, { staticNetwork: true, cacheTimeout: -1, pollingInterval: 50 });
  done(`Copy of ${network}, block ${await provider.getBlockNumber()}`);

  const deployer = Wallet.createRandom(), attestor = Wallet.createRandom(), charity = Wallet.createRandom().address, budget = parseEther('0.003');
  await provider.send('anvil_setBalance', [deployer.address, '0x' + budget.toString(16)]);
  for (const [name, { privateKey }] of Object.entries({ deployer, attestor })) await writeFile(join(dir, name), privateKey, { mode: 0o600 });
  const deploy = () => promisify(execFile)(process.execPath, ['--import', join(dir, 'pins.mjs'), 'contracts/deploy.mjs', network], { cwd: root, env: { ...process.env, WRAPPED_IPFS_API: 'http://ipfs.rehearsal', PINATA_JWT: '', INK_DEPLOY_RPC: rpc, WRAPPED_DEPLOYER_FILE: join(dir, 'deployer'), WRAPPED_ATTESTOR: attestor.address, WRAPPED_DONATION_WALLET: charity, WRAPPED_DEPLOY_OUT: join(dir, 'build') } });
  console.log((await deploy()).stdout.trim().replace(/^/gm, '  '));
  const built = JSON.parse(await readFile(join(dir, `build/${network}.json`), 'utf8')), spent = budget - await provider.getBalance(deployer.address);
  await assert.rejects(deploy(), /already deployed/); done(`Deployed with ${formatEther(spent)} ETH of gas, and a second run refuses to deploy again`);
  const { abi } = await (await import('../contracts/compile.mjs')).compileContract(), collection = new Contract(built.address, abi, provider);

  const origin = `http://127.0.0.1:${await freePort()}`, get = async path => { const reply = await fetch(origin + path); assert.equal(reply.status, 200, path); return reply.json(); };
  const common = { WRAPPED_PORT: new URL(origin).port, WRAPPED_DATA_DIR: join(dir, 'data'), WRAPPED_PUBLIC_ORIGIN: 'https://ink-wrapped.com', WRAPPED_IPFS_API: 'http://ipfs.rehearsal', PINATA_JWT: '', WRAPPED_MINT_CONTRACT: built.address, WRAPPED_MINT_ATTESTOR_KEY_FILE: join(dir, 'attestor') };
  if (network === 'mainnet') await start(['--import', join(dir, 'pins.mjs'), 'server/http.mjs'], /(http:\/\/\S+)/, { ...common, INK_RPC: rpc, WRAPPED_BRIDGE_BLOCK: String(JSON.parse(await readFile(join(dir, 'build/mainnet-bridge.json'), 'utf8')).block), WRAPPED_COLLECTION_BLOCK: String(built.block) });
  else {
    // Recaps are read on Ink itself: only the mint is on the test network.
    await writeFile(join(dir, 'server.mjs'), `const { createWrappedServer } = await import(${JSON.stringify(join(root, 'server/http.mjs'))}), { createMintService } = await import(${JSON.stringify(join(root, 'server/mint.mjs'))}), { createSnapshotStore } = await import(${JSON.stringify(join(root, 'server/snapshots.mjs'))}), { createPins } = await import(${JSON.stringify(join(root, 'server/pins.mjs'))}); const store = createSnapshotStore();
createWrappedServer({ store, pins: createPins(), mintService: pin => createMintService({ chainId: ${chainId}, rpcUrl: ${JSON.stringify(rpc)}, loadSnapshot: store.get, pin }) }).listen(process.env.WRAPPED_PORT, '127.0.0.1', () => console.log('http://ready'));`);
    await start(['--import', join(dir, 'pins.mjs'), join(dir, 'server.mjs')], /(http:\/\/\S+)/, common);
  }
  const config = await get('/api/collectibles/config'); assert.equal(config.mintAvailable, true); assert.equal(config.chainId, chainId); done('The site opens the mint by itself');

  await provider.send('anvil_impersonateAccount', [wallet]); await provider.send('anvil_setBalance', [wallet, '0x' + parseEther('1').toString(16)]);
  browser = await chromium.launch(); const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }), faults = [], outside = [];
  let chain = '0x1', known = false;
  await context.exposeBinding('__wallet', async (_, method, params = []) => {
    if (/^eth_(requestAccounts|accounts)$/.test(method)) return [wallet];
    if (method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
    if (method === 'eth_chainId') return chain;
    if (method === 'wallet_switchEthereumChain') return known ? (chain = params[0].chainId, null) : { unknown: true };
    if (method === 'wallet_addEthereumChain') { known = true; assert.equal(Number(params[0].chainId), chainId); chain = params[0].chainId; return null; }
    if (method === 'eth_sendTransaction') { const [tx] = params, gas = await provider.send('eth_estimateGas', [tx]); return provider.send(method, [{ ...tx, gas }]); }
    if (method === 'eth_getTransactionReceipt') return provider.send(method, params);
    throw new Error(`Unexpected wallet request: ${method}`);
  });
  await context.addInitScript(() => Object.defineProperty(window, 'ethereum', { value: { async request({ method, params }) { const answer = await window.__wallet(method, params); if (answer?.unknown) throw Object.assign(new Error('Unknown network'), { code: 4902 }); return answer; } } }));
  const page = await context.newPage(); page.on('pageerror', error => faults.push(error.message)); page.on('request', request => { if (!request.url().startsWith(origin) && /^http/.test(request.url())) outside.push(request.url()); });
  const shot = async name => { if (output) { await page.waitForTimeout(600); await page.screenshot({ path: join(output, `${network}-${name}.png`) }); } };
  const has = (selector, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [selector, text], { timeout: 60_000 });

  await page.goto(origin); const began = Date.now(); await page.locator('#connect-row [data-action="connect-wallet"]').click(); await page.locator('#chapter-title').waitFor({ timeout: 120_000 });
  done(`Real recap of ${wallet} read in ${((Date.now() - began) / 1000).toFixed(1)} s: ${await page.locator('.story-tabs [data-chapter]').count()} screens`);
  async function mint(quantity, amount, total, button) {
    if (button) await page.locator(button).click(); await page.locator('#submit-mint').waitFor();
    await page.locator('#mint-quantity').fill(String(quantity)); await page.locator('#mint-amount').fill(amount); await has('#submit-mint', `${amount} ETH`); await page.locator('#submit-mint:enabled').click();
    await has('.collectible-heading', 'Minted. Thank you.'); await has('.collectible-heading', total); assert.equal(await collection.balanceOf(wallet), BigInt(parseInt(total) || 1));
  }
  await page.locator('.story-tabs [data-target-scene="mint"]').click(); await page.locator('#mint-card canvas').waitFor(); await shot('mint');
  // The page shows the NFT drawn by the browser from the same design as the minted picture.
  const preview = await page.locator('#mint-card canvas').evaluate(el => [el.width, el.height, el.getAttribute('aria-label'), el.toDataURL('image/png').split(',')[1]]);
  assert.deepEqual(preview.slice(0, 2), [1080, 1080]); assert.match(preview[2], /^Your NFT: The /); if (output) await writeFile(join(output, `${network}-preview.png`), Buffer.from(preview[3], 'base64'));
  await page.locator('.scene [data-action="mint-options"]').click(); await page.locator('#story-sheet[open]').waitFor(); await shot('panel');
  await mint(7, '0.015', '7 NFTs'); await shot('minted'); done('7 NFTs minted from the page for 0.015 ETH, which waits under 0.02 ETH');
  await mint(18, '0.04', '25 NFTs', '#mint-more'); done('18 more for 0.04 ETH, with the same recap');
  const id = /\/s\/([a-f0-9]{64})/.exec(page.url())[1], uri = await collection.tokenURI(25), metadata = JSON.parse(await readFile(join(dir, 'ipfs', uri.slice(7)), 'utf8')), picture = await readFile(join(dir, 'ipfs', metadata.image.slice(7)));
  assert.deepEqual([...await collection.recapOf(25)], ['0x' + id, (await collection.ownerOf(25))]); const size = await sharp(picture).metadata(); if (output) await writeFile(join(output, `${network}-nft.jpg`), picture);
  done(`Every NFT shows the recap: “${metadata.name}”, ${size.width}×${size.height}, ${metadata.attributes.length} attributes, ${(await readdir(join(dir, 'ipfs'))).length - 2} files for 25 NFTs`);
  // The picture is the wallet's own year, sharp when zoomed, and our server hands out the very bytes that went to IPFS.
  assert.deepEqual([size.width, size.height, size.format], [2160, 2160, 'jpeg']); assert.ok(metadata.attributes.length >= 10); assert.match(metadata.description, /active days? on Ink in 2026/);
  const image = metadata.image.slice(7); assert.equal(metadata.image_url, `https://ink-wrapped.com/ipfs/${image}`);
  for (const [cid, bytes, kind] of [[uri.slice(7), await readFile(join(dir, 'ipfs', uri.slice(7))), 'application/json'], [image, picture, 'image/jpeg']]) {
    const reply = await fetch(`${origin}/ipfs/${cid}`); assert.equal(reply.status, 200); assert.equal(reply.headers.get('content-type'), kind);
    assert.equal(reply.headers.get('access-control-allow-origin'), '*'); assert.ok(Buffer.from(await reply.arrayBuffer()).equals(bytes), `${cid} served as pinned`);
  }
  done(`The picture and its metadata are served from ink-wrapped.com/ipfs/…, byte for byte (${Math.round(picture.length / 1024)} KB)`);
  assert.equal(await collection.raisedWei(), parseEther('0.055')); assert.equal(await provider.getBalance(built.address), 0n);

  if (network === 'sepolia') { assert.equal(await provider.getBalance(charity), parseEther('0.055')); done('The donation wallet holds the 0.055 ETH'); }
  else {
    assert.equal(await provider.getBalance(built.donations), 0n);
    // The site waits for three more blocks. They come every second on Ink, but this copy only makes one per transaction.
    await provider.send('anvil_mine', ['0x5']);
    let proof; for (let i = 0; i < 30 && !proof?.transfers.length; i++) { if (i) await new Promise(resolve => setTimeout(resolve, 2000)); proof = await get('/api/donations/proof'); }
    assert.deepEqual([proof.transfers.length, proof.transfers[0]?.sentWei, proof.totals.waitingWei], [1, String(parseEther('0.055')), '0']);
    if (output) await writeFile(join(output, 'proof.json'), JSON.stringify(proof, null, 1)); done('The bridge sent the 0.055 ETH towards St. Jude by itself, in the mint that reached 0.02 ETH');
    await page.goto(`${origin}/donations`); await has('#raised', '0.055'); await page.locator('#proof-live').waitFor(); await shot('donations'); await page.locator('#proof').scrollIntoViewIfNeeded(); await shot('money');
    done(`The donations page shows it: ${(await page.locator('#proof-ledger').innerText()).replace(/\s+/g, ' ').slice(0, 220)}`);
    // The donor board reads the same events: one wallet, two gifts, 25 NFTs, and the recap they came from.
    const board = await get('/api/donors'), top = board.top[0];
    assert.deepEqual([board.donors, board.gifts, board.nfts, board.raisedWei], [1, 2, 25, String(parseEther('0.055'))]);
    assert.deepEqual([top.rank, top.address, top.totalWei, top.gifts, top.nfts, top.recap, top.persona?.title], [1, wallet, String(parseEther('0.055')), 2, 25, id, metadata.name.split(' · ')[1]]);
    await page.locator('#donors-top li').first().waitFor(); await page.locator('#donors').scrollIntoViewIfNeeded(); await shot('donors');
    done(`The donor board reads the same events: ${(await page.locator('#donors-top li').first().innerText()).replace(/\s+/g, ' ')}`);
  }
  // The server keeps the total for ten seconds.
  await page.waitForTimeout(10_500); await page.goto(origin); await has('.mint-state', '0.055 ETH'); await shot('home'); done('The home page shows the amount raised');
  assert.deepEqual(faults, []); assert.deepEqual(outside.filter(url => !url.startsWith('https://cdn.fontshare.com/')), []); done('No error in the page, no request to another site');
  if (network === 'mainnet') {
    // The production server kept its own account of the day, the page's included, without a single wallet address.
    await page.evaluate(() => dispatchEvent(new Event('pagehide'))); await page.waitForTimeout(1000);
    const folder = join(dir, 'data', 'logs'), lines = (await Promise.all((await readdir(folder)).filter(name => name.endsWith('.jsonl')).map(name => readFile(join(folder, name), 'utf8')))).join('').trim().split('\n').map(line => JSON.parse(line));
    assert.doesNotMatch(JSON.stringify(lines), /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
    assert.ok(lines.some(line => line.kind === 'ipfs.pinned' && line.via === 'node'), 'pinned on our own node');
    for (const kind of ['server.start', 'mint.config', 'recap.done', 'mint.prepared', 'ipfs.pinned', 'client.visit', 'client.recap.ready', 'client.mint.submit', 'client.mint.sent', 'client.mint.settled']) assert.ok(lines.some(line => line.kind === kind), `log: ${kind}`);
    const problems = lines.filter(line => line.level === 'error' || line.level === 'warn').map(line => `${line.kind} ${line.status ?? ''} ${line.path ?? line.error?.message ?? line.message ?? ''}`.trim());
    if (output) await writeFile(join(output, 'server-log.jsonl'), lines.map(line => JSON.stringify(line)).join('\n') + '\n');
    done(`The server log has ${lines.length} lines, from server.start to client.mint.settled, no address${problems.length ? `; warnings: ${[...new Set(problems)].join(' · ')}` : ', no warning'}`);
  }
} finally {
  await browser?.close(); provider?.destroy(); for (const proc of running) { proc.removeAllListeners('exit'); proc.kill('SIGTERM'); }
}
