// Puts the mainnet collection on ink-wrapped.com, once `node contracts/deploy.mjs mainnet` has run.
//   node deploy/connect-mainnet.mjs --check   every check, nothing is changed
//   node deploy/connect-mainnet.mjs           the checks, then the changes
// Checks: build/mainnet.json and mainnet-bridge.json agree with each other and with Ink. Both addresses hold the code
// of this repository, the collection pays the bridge, costs 0.001 ETH and trusts the attestor key kept here. The IPFS
// node of the VPS holds the collection files, and the site still has the mint off.
// Changes on the VPS: the attestor key (sent through ssh, never printed) and the collection files go into the state
// directory, owned like the files already there. /etc/ink-wrapped.env gets the contract variables; the old file stays
// as /etc/ink-wrapped.env.<time>. The service restarts. If the site then does not show the mint open and the proof
// live, the old file comes back and the service restarts again.
// Defaults: WRAPPED_BUILD=contracts/build, INK_CHECK_RPC=http://127.0.0.1:8545, WRAPPED_HOST=vps-ovh,
// WRAPPED_SITE=https://ink-wrapped.com, WRAPPED_ATTESTOR_KEY_FILE=~/.config/ink-wrapped/mint-attestor.key.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, JsonRpcProvider, Wallet, getAddress } from 'ethers';
import collectionCode from '../contracts/manifest.json' with { type: 'json' };
import bridgeCode from '../contracts/bridge-manifest.json' with { type: 'json' };
import { PRICE_WEI } from '../server/mint.mjs';

const CHAIN = 57073, ENV = '/etc/ink-wrapped.env', STATE = '/var/lib/ink-wrapped', KUBO = 'http://127.0.0.1:5101';
const CID = /^baf[a-z2-7]{50,60}$/, NAMES = ['WRAPPED_MINT_CONTRACT', 'WRAPPED_MINT_ATTESTOR_KEY_FILE', 'WRAPPED_COLLECTION_BLOCK', 'WRAPPED_BRIDGE_BLOCK'];
const checkOnly = process.argv.includes('--check');
const build = resolve(process.env.WRAPPED_BUILD || fileURLToPath(new URL('../contracts/build', import.meta.url)));
const host = process.env.WRAPPED_HOST || 'vps-ovh', site = (process.env.WRAPPED_SITE || 'https://ink-wrapped.com').replace(/\/$/, '');
const keyFile = process.env.WRAPPED_ATTESTOR_KEY_FILE || join(homedir(), '.config/ink-wrapped/mint-attestor.key');
const ok = text => console.log(`✓ ${text}`), step = text => console.log(`· ${text}`);
const fail = text => { console.error(`✗ ${text}`); process.exit(1); };
const lower = value => String(value).toLowerCase();
const sha = hex => createHash('sha256').update(Buffer.from(String(hex).slice(2), 'hex')).digest('hex');
const wait = ms => new Promise(done => setTimeout(done, ms));

/** One command on the VPS. Input goes through stdin, so a key never sits in a command line or a log. */
function ssh(command, input) {
  const run = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', host, command], { input, encoding: 'utf8', maxBuffer: 1 << 24, timeout: 120_000 });
  if (run.status !== 0) throw new Error(`ssh ${host}: ${(run.stderr || run.error?.message || `exit ${run.status}`).trim().split("\n").at(-1)}`);
  return run.stdout;
}
async function json(path) {
  const reply = await fetch(site + path, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(30_000) });
  if (!reply.ok) throw new Error(`${path} answers ${reply.status}`);
  return reply.json();
}
const page = path => fetch(site + path, { signal: AbortSignal.timeout(20_000) }).then(reply => reply.status, () => 0);

// 1. What deploy.mjs wrote, and the key that signs the mints.
const read = name => readFile(join(build, `${name}.json`), 'utf8').then(JSON.parse, () => null);
const record = await read('mainnet'), bridge = await read('mainnet-bridge');
if (!record || !bridge) fail(`${build} has no mainnet.json or mainnet-bridge.json: run node contracts/deploy.mjs mainnet first.`);
const collection = getAddress(record.address), bridgeAddress = getAddress(bridge.address), attestor = getAddress(record.attestor);
if (record.network !== 'mainnet' || record.chainId !== CHAIN) fail('mainnet.json does not describe Ink mainnet.');
if (getAddress(record.donations) !== bridgeAddress) fail('mainnet.json pays another address than mainnet-bridge.json.');
for (const block of [record.block, bridge.block]) if (!Number.isSafeInteger(block) || block < 1) fail('a deployment block is missing.');
if (!CID.test(record.collection)) fail('mainnet.json has no collection file address.');
const key = /0x[\da-f]{64}/i.exec(await readFile(keyFile, 'utf8').catch(() => ''))?.[0];
if (!key) fail(`${keyFile} holds no private key.`);
if (new Wallet(key).address !== attestor) fail(`the key in ${keyFile} is not the collection's attestor (${attestor}).`);
ok(`build files: collection ${collection} (block ${record.block}), bridge ${bridgeAddress} (block ${bridge.block}), attestor key matches`);

// 2. The same on Ink.
const provider = new JsonRpcProvider(process.env.INK_CHECK_RPC || 'http://127.0.0.1:8545', CHAIN, { staticNetwork: true });
if (Number(await provider.send('eth_chainId', [])) !== CHAIN) fail('INK_CHECK_RPC is not Ink mainnet.');
const head = await provider.getBlock('latest');
if (Date.now() / 1000 - head.timestamp > 300) fail(`the Ink node is ${Math.round(Date.now() / 1000 - head.timestamp)} s behind: use INK_CHECK_RPC.`);
for (const [name, address, entry, code] of [['collection', collection, record, collectionCode], ['bridge', bridgeAddress, bridge, bridgeCode]]) {
  if (sha(await provider.getCode(address)) !== code.runtimeSha256) fail(`${name}: the code at ${address} is not this repository's.`);
  const receipt = await provider.getTransactionReceipt(entry.transaction);
  if (!receipt || receipt.status !== 1 || getAddress(receipt.contractAddress ?? '0x' + '0'.repeat(40)) !== address || receipt.blockNumber !== entry.block) fail(`${name}: transaction ${entry.transaction} did not create ${address} in block ${entry.block}.`);
}
const nft = new Contract(collection, ['function donationWallet() view returns (address)', 'function attestor() view returns (address)', 'function PRICE() view returns (uint256)', 'function contractURI() view returns (string)', 'function totalSupply() view returns (uint256)'], provider);
const [wallet, signer, price, uri, minted] = await Promise.all([nft.donationWallet(), nft.attestor(), nft.PRICE(), nft.contractURI(), nft.totalSupply()]);
if (getAddress(wallet) !== bridgeAddress) fail(`the collection pays ${wallet}, not the bridge.`);
if (getAddress(signer) !== attestor) fail(`the collection's attestor is ${signer}.`);
if (price !== PRICE_WEI) fail(`the collection costs ${price} wei, the site says ${PRICE_WEI}.`);
if (uri !== `ipfs://${record.collection}`) fail(`the collection points to ${uri}.`);
provider.destroy();
ok(`on Ink: both codes match the repository, the collection pays the bridge, ${price} wei per NFT, ${minted} minted`);

// 3. The collection files: kept here, readable, on the VPS node.
const files = [];
const kept = async cid => { const bytes = await readFile(join(build, 'ipfs', cid)).catch(() => null); if (!bytes) fail(`build/ipfs/${cid} is missing.`); files.push({ cid, bytes }); return bytes; };
const card = JSON.parse(await kept(record.collection));
const image = /^ipfs:\/\/(baf[a-z2-7]{50,60})$/.exec(card.image ?? '')?.[1];
if (!image) fail('the collection file has no ipfs:// image.');
await kept(image);

// 4. The VPS, read only.
const probe = ssh([
  'set -e', 'sudo -n true', `d=$(sudo readlink -f ${STATE})`, 'sudo test -d "$d"',
  'echo "dir $d"', 'echo "owner $(sudo stat -c %u:%g "$d")"', `echo "names $(sudo sed -nE 's/^([A-Z_]+)=.*/\\1/p' ${ENV} | tr '\\n' ' ')"`,
  ...files.map(({ cid }) => `echo "pin ${cid} $(curl -s -m 20 -X POST '${KUBO}/api/v0/pin/ls?arg=${cid}&type=recursive' | grep -c '"Keys":{"${cid}"' || true)"`),
  ...files.map(({ cid }) => `echo "copy ${cid} $(sudo test -s "$d/ipfs/${cid}" && echo 1 || echo 0)"`),
  'echo "active $(systemctl is-active ink-wrapped || true)"',
].join('\n'));
const field = name => [...probe.matchAll(new RegExp(`^${name} (.*)$`, 'gm'))].map(match => match[1].trim());
const [dir] = field('dir'), [owner] = field('owner'), names = (field('names')[0] ?? '').split(' ').filter(Boolean);
if (!/^\/var\/lib\/[\w/.-]+$/.test(dir ?? '') || !/^\d+:\d+$/.test(owner ?? '')) fail(`unexpected state directory on ${host}: ${dir} ${owner}`);
if (field('active')[0] !== 'active') fail(`${host}: ink-wrapped is not running.`);
// The server puts each card on IPFS, with its https address, before it signs: without both the mint stays closed.
if (!names.includes('WRAPPED_IPFS_API') && !names.includes('PINATA_JWT')) fail(`${ENV} names no IPFS node (WRAPPED_IPFS_API): the mint would stay closed.`);
if (!names.includes('WRAPPED_PUBLIC_ORIGIN')) fail(`${ENV} has no WRAPPED_PUBLIC_ORIGIN: the mint would stay closed.`);
const unpinned = field('pin').filter(line => line.endsWith(' 0')).map(line => line.split(' ')[0]);
const missing = field('copy').filter(line => line.endsWith(' 0')).map(line => line.split(' ')[0]);
ok(`${host}: sudo works, state directory ${dir} (${owner}), env file has ${names.join(', ') || 'nothing'}`);
console.log(unpinned.length ? `· the VPS IPFS node does not hold ${unpinned.join(', ')} yet: it will be added` : '✓ the VPS IPFS node holds the collection files');

// 5. The site, before.
const before = await json('/api/collectibles/config');
if (before.enabled && lower(before.contract) === lower(collection) && before.mintAvailable) { ok(`${site} already mints from ${collection}: nothing to do`); process.exit(0); }
if (before.enabled) fail(`${site} already mints from ${before.contract}: change /etc/ink-wrapped.env by hand.`);
ok(`${site}: mint off, as expected`);

const values = { WRAPPED_MINT_CONTRACT: collection, WRAPPED_MINT_ATTESTOR_KEY_FILE: `${STATE}/mint-attestor.key`, WRAPPED_COLLECTION_BLOCK: record.block, WRAPPED_BRIDGE_BLOCK: bridge.block };
const lines = NAMES.map(name => `${name}=${values[name]}`);
if (checkOnly) {
  console.log(`\nEverything is ready. Without --check this would:\n  - copy the attestor key to ${dir}/mint-attestor.key (600, ${owner})\n  - copy ${missing.length} collection file(s) to ${dir}/ipfs/${unpinned.length ? `, and add ${unpinned.length} to the IPFS node` : ''}\n  - add to ${ENV}: ${lines.join(' ')}\n  - restart ink-wrapped and wait for the mint to open and the proof to go live, or put the old ${ENV} back`);
  process.exit(0);
}

// 6. The changes.
const time = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
const put = (path, mode) => `sudo sh -c 'umask 077; cat > "${path}.new" && chown ${owner} "${path}.new" && chmod ${mode} "${path}.new" && mv "${path}.new" "${path}"'`;
step('attestor key');
ssh(put(`${dir}/mint-attestor.key`, 600), key + '\n');
step('collection files');
ssh(`sudo install -d -m 700 -o ${owner.split(':')[0]} -g ${owner.split(':')[1]} "${dir}/ipfs"`);
for (const { cid, bytes } of files) {
  if (missing.includes(cid)) ssh(put(`${dir}/ipfs/${cid}`, 600), bytes);
  if (!unpinned.includes(cid)) continue;
  const answer = ssh(`curl -s -m 60 -X POST -F file=@- '${KUBO}/api/v0/add?cid-version=1&pin=true&quieter=true'`, bytes);
  if (!answer.includes(`"Hash":"${cid}"`)) fail(`the IPFS node gave another address for ${cid}: nothing else was changed.`);
}
step(`${ENV} (old copy: ${ENV}.${time})`);
const pattern = `^(${NAMES.join('|')})=`;
ssh(`sudo sh -c 'cp -p ${ENV} ${ENV}.${time} && { grep -vE "${pattern}" ${ENV} || true; printf "%s\\n" ${lines.join(' ')}; } > ${ENV}.new && chown --reference=${ENV} ${ENV}.new && chmod --reference=${ENV} ${ENV}.new && mv ${ENV}.new ${ENV}'`);

const restart = () => ssh('sudo systemctl restart ink-wrapped && sleep 4 && systemctl is-active --quiet ink-wrapped');
async function undo(reason) {
  console.error(`✗ ${reason}: putting the old ${ENV} back`);
  try { ssh(`sudo cp -p ${ENV}.${time} ${ENV}`); restart(); console.error(`  the site runs without the contract again; the key and the files stay in ${dir}`); }
  catch (error) { console.error(`  ✗ ${error.message}: restore ${ENV}.${time} by hand`); }
  process.exit(1);
}
step('restart');
try { restart(); } catch (error) { await undo(error.message); }

// 7. The site, after: the mint open on this contract, then the proof reading both contracts.
let config, proof;
for (let i = 0; i < 30 && !(config?.enabled && config.mintAvailable); i++) { await wait(3000); config = await json('/api/collectibles/config').catch(() => null); }
if (!config?.mintAvailable || lower(config.contract) !== lower(collection) || config.priceWei !== String(PRICE_WEI)) await undo(`the mint did not open (${JSON.stringify(config)})`);
ok(`mint open: ${config.contract}, ${config.minted} minted, ${config.priceWei} wei`);
for (let i = 0; i < 40 && !proof?.live; i++) { await wait(3000); proof = await json('/api/donations/proof').catch(() => null); }
if (!proof?.live || !proof.collection?.verified || !proof.bridge?.verified || lower(proof.bridge.address) !== lower(bridgeAddress)) await undo(`the proof is not live (${JSON.stringify(proof)?.slice(0, 300)})`);
ok(`proof live: both codes verified, ${proof.holders} holders`);
for (const path of ['/', '/2026/', '/donations', '/api/health']) if (await page(path) !== 200) await undo(`${path} does not answer`);
ok('pages answer');
console.log(ssh(`sudo node /opt/ink-wrapped/current/2026/scripts/logs.mjs --dir ${STATE}/logs --since 10m --level warn --tail 20 || true`).trim() || '(no warnings in the logs)');
console.log(`\n✓ ${site} mints from ${collection}. To undo: ssh ${host} 'sudo cp -p ${ENV}.${time} ${ENV} && sudo systemctl restart ink-wrapped'`);
