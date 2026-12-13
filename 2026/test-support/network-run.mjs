// Runs the deployment and the mints on a live Ink node, without sending them: node test-support/network-run.mjs sepolia|mainnet
// The node executes every transaction in order on the current state of its network (eth_simulateV1), so this needs no ETH and leaves
// no trace. It also gives the real price of the deployment. INK_RUN_RPC chooses the node.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AbiCoder, Contract, ContractFactory, Interface, JsonRpcProvider, Transaction, Wallet, formatEther, getCreateAddress, parseEther } from 'ethers';
import { compileBridge, compileContract } from '../contracts/compile.mjs';
import { mintDomain, mintTypes } from '../server/mint.mjs';

const network = process.argv[2], [chainId, url] = { sepolia: [763373, 'https://rpc-gel-sepolia.inkonchain.com'], mainnet: [57073, 'http://127.0.0.1:8545'] }[network];
const provider = new JsonRpcProvider(process.env.INK_RUN_RPC || url, chainId, { staticNetwork: true });
assert.equal(Number(await provider.send('eth_chainId', [])), chainId);
const [version, number] = await Promise.all([provider.send('web3_clientVersion', []), provider.getBlockNumber()]);
console.log(`Ink ${network}, block ${number}, ${version.split('-')[0]}`);

const deployer = Wallet.createRandom().address, minter = Wallet.createRandom().address, other = Wallet.createRandom().address, attestor = Wallet.createRandom(), charity = Wallet.createRandom().address;
const nft = await compileContract(), bridge = await compileBridge(), withBridge = network === 'mainnet';
const bridgeAddress = getCreateAddress({ from: deployer, nonce: 0 }), collection = getCreateAddress({ from: deployer, nonce: withBridge ? 1 : 0 }), wallet = withBridge ? bridgeAddress : charity;
const data = { bridge: bridge.bytecode, collection: (await new ContractFactory(nft.abi, nft.bytecode).getDeployTransaction(wallet, deployer, attestor.address, `ipfs://bafy${'a'.repeat(55)}`)).data };
const api = new Interface(nft.abi), snapshot = '0x' + 'ab'.repeat(32), cid = `bafy${'b'.repeat(55)}`, signature = await attestor.signTypedData(mintDomain(chainId, collection), mintTypes, { minter, snapshotId: snapshot, cid });
const mint = (quantity, value, from = minter, text = cid) => ({ from, to: collection, value: '0x' + parseEther(value).toString(16), data: api.encodeFunctionData('mint(bytes32,uint256,string,bytes)', [snapshot, quantity, text, signature]) });
const read = (name, args = []) => ({ from: other, to: collection, data: api.encodeFunctionData(name, args) });

const steps = [
  ...(withBridge ? [['deploy the bridge', { from: deployer, data: data.bridge }, true]] : []), ['deploy the collection', { from: deployer, data: data.collection }, true],
  ['mint 3 for 0.01 ETH', mint(3, '0.01'), true], ['mint 97 more for 0.2 ETH, which reaches 0.02', mint(97, '0.2'), true],
  ['refuse 2 NFTs for 0.0015 ETH', mint(2, '0.0015'), false], ['refuse 301 NFTs at once', mint(301, '1'), false], ['refuse 0 NFT', mint(0, '0.002'), false],
  ['refuse another wallet with this recap', mint(1, '0.002', other), false], ['refuse another picture', mint(1, '0.002', minter, `bafy${'c'.repeat(55)}`), false],
];
const views = [['balanceOf', [minter]], ['ownerOf', [100]], ['tokenURI', [100]], ['raisedWei', []], ['totalSupply', []], ['giftOf', [minter, snapshot]]];
const funds = { balance: '0x' + parseEther('2').toString(16) };
const [block] = await provider.send('eth_simulateV1', [{ blockStateCalls: [{ stateOverrides: { [deployer]: funds, [minter]: funds, [other]: funds }, calls: [...steps.map(([, call]) => call), ...views.map(([name, args]) => read(name, args)),
  { from: other, to: collection, data: '0x' }] }] }, 'latest']);
const gas = {};
steps.forEach(([name, , ok], i) => { const reply = block.calls[i]; assert.equal(Number(reply.status) === 1, ok, `${name}: ${reply.error?.message ?? 'accepted'}`); gas[name] = BigInt(reply.gasUsed); const why = ok ? null : api.parseError(reply.error.data ?? reply.returnData)?.name; assert.ok(ok || why, `${name}: refused for an unknown reason`); console.log(`✓ ${name} · ${ok ? `${Number(reply.gasUsed).toLocaleString('en')} gas` : why}`); });
const hash = reply => createHash('sha256').update(Buffer.from(reply.returnData.slice(2), 'hex')).digest('hex'), codes = steps.map(([name], i) => [name, block.calls[i]]).filter(([name]) => name.startsWith('deploy')).map(([, reply]) => reply);
if (codes.at(-1).returnData !== '0x') { assert.equal(hash(codes.at(-1)), nft.manifest.runtimeSha256); console.log('✓ the code on the network is the code of this repository'); }
const [owned, owner, uri, raised, supply, gift] = views.map(([name], i) => api.decodeFunctionResult(name, block.calls[steps.length + i].returnData));
assert.deepEqual([owned[0], owner[0], uri[0], raised[0], supply[0], ...gift], [100n, minter, `ipfs://${cid}`, parseEther('0.21'), 100n, 1n, 100n, parseEther('0.21')]);
console.log('✓ 100 NFTs held by the minter, 0.21 ETH raised, one picture');
const last = block.calls[withBridge ? 3 : 2];
if (withBridge) {
  const sent = last.logs.find(log => log.address.toLowerCase() === '0xef684c38f94f48775959ecf2012d7e864ffb9dd4'); assert.ok(sent, 'Across received nothing'); assert.ok(sent.data.toLowerCase().includes('92ee2370b56dc32794a6cd72585dc01d4288d314'));
  console.log('✓ the real Across contract took the 0.21 ETH, with St. Jude as the receiver');
}
// The price: the gas of the network, plus what Ink pays to write on Ethereum.
const oracle = new Contract('0x420000000000000000000000000000000000000F', ['function getL1Fee(bytes) view returns (uint256)'], provider), price = (await provider.getFeeData()).maxFeePerGas;
let total = 0n;
for (const [name, code] of Object.entries(withBridge ? data : { collection: data.collection })) { const used = gas[`deploy the ${name}`], l1 = await oracle.getL1Fee(Transaction.from({ type: 2, chainId, nonce: 1, gasLimit: used, maxFeePerGas: price, maxPriorityFeePerGas: price, data: code, value: 0 }).unsignedSerialized); total += used * price + l1; }
console.log(`Deployment: at most ${formatEther(total)} ETH in all`); provider.destroy();
