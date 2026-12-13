// Deploys the collection: node deploy.mjs sepolia|mainnet, with WRAPPED_IPFS_API (our IPFS node) or PINATA_JWT set.
// WRAPPED_DEPLOYER_FILE holds the key that pays the gas. WRAPPED_ATTESTOR and WRAPPED_ADMIN (default: the deployer) are addresses.
// On mainnet it deploys InkDonationBridge first, then the collection that pays it, so the fees reach St. Jude without
// anyone touching them. The bridge only works on Ink mainnet: on sepolia the fees go to WRAPPED_DONATION_WALLET.
// Each step is saved in build/, so a rerun resumes. WRAPPED_DEPLOY_OUT moves build/ elsewhere (rehearsals).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Contract, ContractFactory, Interface, JsonRpcProvider, Wallet, formatEther, getAddress, namehash } from 'ethers';
import sharp from 'sharp';
import { compileBridge, compileContract } from './compile.mjs';
import { DONATION } from './donation-config.mjs';
import { upload } from '../server/pins.mjs';

const networks = { sepolia: [763373, 'https://rpc-gel-sepolia.inkonchain.com'], mainnet: [57073, 'https://rpc-gel.inkonchain.com'] };
const network = process.argv[2];
const [chainId, url] = networks[network] ?? (() => { throw new Error('Choose sepolia or mainnet.'); })();
const provider = new JsonRpcProvider(process.env.INK_DEPLOY_RPC || url, chainId, { staticNetwork: true });
if (Number(await provider.send('eth_chainId', [])) !== chainId) throw new Error('Wrong network.');
const key = /0x[\da-f]{64}/i.exec(await readFile(process.env.WRAPPED_DEPLOYER_FILE, 'utf8'))?.[0];
if (!key) throw new Error('WRAPPED_DEPLOYER_FILE holds no private key.');
const deployer = new Wallet(key, provider), attestor = getAddress(process.env.WRAPPED_ATTESTOR), admin = getAddress(process.env.WRAPPED_ADMIN || deployer.address);

const out = process.env.WRAPPED_DEPLOY_OUT ? new URL(`file://${process.env.WRAPPED_DEPLOY_OUT.replace(/\/?$/, '/')}`) : new URL('build/', import.meta.url);
const read = name => readFile(new URL(`${name}.json`, out), 'utf8').then(JSON.parse, () => null);
const save = (name, record) => writeFile(new URL(`${name}.json`, out), JSON.stringify(record, null, 2) + '\n');
const finished = await read(network);
if (finished) throw new Error(`The collection is already deployed at ${finished.address}. Move build/${network}.json away to deploy another.`);

async function verify(name, address, manifest) {
  // Public nodes can lag a few blocks behind each other.
  let code = '0x';
  for (let i = 0; i < 30 && code === '0x'; i++) { if (i) await new Promise(resolve => setTimeout(resolve, 1000)); code = await provider.getCode(address); }
  if (createHash('sha256').update(Buffer.from(code.slice(2), 'hex')).digest('hex') !== manifest.runtimeSha256) throw new Error(`${name}: the deployed code differs from this repository.`);
}
async function deploy(name, { abi, bytecode, manifest }, args = []) {
  const factory = new ContractFactory(abi, bytecode, deployer), { data } = await factory.getDeployTransaction(...args);
  const gas = await provider.estimateGas({ from: deployer.address, data }), price = (await provider.getFeeData()).maxFeePerGas;
  console.log(`${name}: ${deployer.address} has ${formatEther(await provider.getBalance(deployer.address))} ETH, at most ${formatEther(gas * price)} ETH of gas, plus the L1 fee.`);
  const contract = await factory.deploy(...args), transaction = contract.deploymentTransaction().hash;
  console.log(`${name}: transaction ${transaction}`);
  const { blockNumber } = await contract.deploymentTransaction().wait(), address = await contract.getAddress();
  await verify(name, address, manifest);
  console.log(`${name}: ${address}`);
  return { address, block: blockNumber, transaction, arguments: contract.interface.encodeDeploy(args) };
}

/** The last look before the address is final: the ENS name and stjude.org must both still say what the contract says. */
async function checkCharity() {
  const ethereum = new JsonRpcProvider(process.env.ETHEREUM_RPC || DONATION.ethereum.rpc, 1, { staticNetwork: true });
  const ens = new Interface(['function resolver(bytes32) view returns (address)', 'function addr(bytes32) view returns (address)']), node = namehash(DONATION.ens);
  const resolver = await new Contract(DONATION.ethereum.ensRegistry, ens, ethereum).resolver(node), named = await new Contract(resolver, ens, ethereum).addr(node);
  ethereum.destroy();
  const page = await fetch(DONATION.page, { headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' }, signal: AbortSignal.timeout(30_000) }).then(reply => reply.text());
  if (named !== DONATION.address || !page.includes(DONATION.address)) throw new Error('St. Jude’s address is not the same in the contract, on stjude.org and in its ENS name. Nothing was deployed.');
  console.log(`St. Jude: ${DONATION.address} in the contract, on stjude.org and as ${DONATION.ens}.`);
}

let donations;
if (network === 'mainnet') {
  const built = await compileBridge();
  // The address is a constant, so it is readable in the compiled code before anything is paid.
  if (!built.bytecode.toLowerCase().includes(DONATION.address.slice(2).toLowerCase())) throw new Error('The compiled bridge does not hold St. Jude’s address.');
  await checkCharity();
  let bridge = await read('mainnet-bridge');
  if (bridge) await verify('bridge', bridge.address, built.manifest);
  else { bridge = await deploy('bridge', built); await save('mainnet-bridge', bridge); }
  donations = bridge.address;
} else {
  donations = getAddress(process.env.WRAPPED_DONATION_WALLET);
}

// A copy of each file stays in build/ipfs: with it, any IPFS node can serve the same addresses again.
const keep = async (name, type, bytes) => { const cid = await upload(name, type, bytes); await mkdir(new URL('ipfs/', out), { recursive: true }); await writeFile(new URL(`ipfs/${cid}`, out), bytes); return cid; };
const picture = await sharp(new URL('../assets/ink/logo-square.jpg', import.meta.url).pathname).resize(1000, 1000).jpeg({ quality: 90 }).toBuffer();
const image = await keep('ink-wrapped-2026-collection.jpg', 'image/jpeg', picture);
const collection = await keep('ink-wrapped-2026-collection.json', 'application/json', Buffer.from(JSON.stringify({
  name: 'Ink Wrapped 2026', symbol: 'INKW26', image: `ipfs://${image}`, external_link: 'https://ink-wrapped.com',
  description: 'Second edition. A year on Ink, as a card. 100% of mint fees go to St. Jude Children’s Research Hospital, sent by a contract nobody controls. Proof and code: ink-wrapped.com/2026/donations',
})));
const record = await deploy('collection', await compileContract(), [donations, admin, attestor, `ipfs://${collection}`]);
await save(network, { network, chainId, donations, admin, attestor, collection, ...record });
