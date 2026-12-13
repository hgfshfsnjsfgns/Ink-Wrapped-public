// Tests the donation path on local copies of Ink and Ethereum: the real Across contracts, the real ENS name and
// St. Jude's real address. Run: node --test contracts/donations.fork.mjs
// INK_FORK_RPC and ETHEREUM_FORK_RPC choose the chains copied (defaults: the local Ink node, a public Ethereum node).
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Contract, ContractFactory, Interface, JsonRpcProvider, Wallet, parseEther, zeroPadValue } from 'ethers';
import { compileBridge, compileContract } from './compile.mjs';
import { createMintService, mintDomain, mintTypes } from '../server/mint.mjs';
import { createDonationProof } from '../server/donation-proof.mjs';
import { DONATION } from './donation-config.mjs';

const INK_FORK = process.env.INK_FORK_RPC || 'http://127.0.0.1:8545';
const ETHEREUM_FORK = process.env.ETHEREUM_FORK_RPC || DONATION.ethereum.rpc;
const { ink, ethereum } = DONATION;
const lower = value => String(value).toLowerCase();
const word = address => lower(zeroPadValue(address, 32));
const SEND_AT = parseEther('0.02');
const ERC20 = ['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function deposit() payable', 'function transfer(address,uint256) returns (bool)'];
const POOL = new Interface([
  'event FundsDeposited(bytes32 inputToken, bytes32 outputToken, uint256 inputAmount, uint256 outputAmount, uint256 indexed destinationChainId, uint256 indexed depositId, uint32 quoteTimestamp, uint32 fillDeadline, uint32 exclusivityDeadline, bytes32 indexed depositor, bytes32 recipient, bytes32 exclusiveRelayer, bytes message)',
  'function wrappedNativeToken() view returns (address)', 'function fillDeadlineBuffer() view returns (uint32)',
  'function fillRelay((bytes32 depositor, bytes32 recipient, bytes32 exclusiveRelayer, bytes32 inputToken, bytes32 outputToken, uint256 inputAmount, uint256 outputAmount, uint256 originChainId, uint256 depositId, uint32 fillDeadline, uint32 exclusivityDeadline, bytes message) relayData, uint256 repaymentChainId, bytes32 repaymentAddress)',
]);

async function fork(url, chainId) {
  const launcher = fileURLToPath(new URL('./node_modules/@foundry-rs/anvil/bin.mjs', import.meta.url));
  const proc = spawn(process.execPath, [launcher, '--fork-url', url, '--chain-id', String(chainId), '--host', '127.0.0.1', '--port', '0', '--color', 'never', '--mnemonic-random', '--no-rate-limit'], {
    stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, TARGET_TOOL: 'anvil' },
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Fork startup timed out.')), 60_000);
    let seen = '';
    proc.stdout.on('data', chunk => {
      seen = (seen + chunk).slice(-200);
      const match = /Listening on 127\.0\.0\.1:(\d+)/.exec(seen);
      if (match) { clearTimeout(timer); resolve(Number(match[1])); }
    });
    proc.once('exit', () => { clearTimeout(timer); reject(new Error('Fork exited.')); });
  });
  const url_ = `http://127.0.0.1:${port}`;
  const provider = new JsonRpcProvider(url_, chainId, { staticNetwork: true, cacheTimeout: -1, pollingInterval: 50 });
  const accounts = await provider.send('eth_accounts', []);
  const close = async () => { provider.destroy(); if (proc.exitCode === null) { const done = once(proc, 'exit'); proc.kill('SIGTERM'); await done; } };
  return { provider, accounts, signer: await provider.getSigner(accounts[0]), close, url: url_ };
}
const mined = async promise => (await (await promise).wait());
const deposits = receipt => receipt.logs.filter(log => lower(log.address) === lower(ink.spokePool)).map(log => POOL.parseLog(log)).filter(event => event?.name === 'FundsDeposited');

/** The bridge, then the collection that pays it, on a copy of Ink. */
async function deploy(chain) {
  const { signer, accounts } = chain, built = await compileBridge(), nft = await compileContract(), issuer = Wallet.createRandom();
  const bridge = await new ContractFactory(built.abi, built.bytecode, signer).deploy();
  const start = (await bridge.deploymentTransaction().wait()).blockNumber, address = await bridge.getAddress();
  const collection = await new ContractFactory(nft.abi, nft.bytecode, signer).deploy(address, accounts[1], issuer.address, 'ipfs://collection');
  await collection.waitForDeployment();
  const contract = await collection.getAddress();
  let count = 0;
  const mint = async (value, quantity = 1) => {
    const snapshot = '0x' + (++count).toString(16).padStart(64, '0'), cid = 'bafkrei' + String(count).padStart(52, 'a');
    const signature = await issuer.signTypedData(mintDomain(57073, contract), mintTypes, { minter: accounts[0], snapshotId: snapshot, cid });
    return mined(collection.mint(snapshot, quantity, cid, signature, { value }));
  };
  return { bridge, address, start, collection, contract, issuer, mint };
}

test('Ink: mint fees wait in the bridge, which sends them to St. Jude on its own', { timeout: 300_000 }, async t => {
  const chain = await fork(INK_FORK, 57073);
  t.after(chain.close);
  const { provider, signer, accounts } = chain;
  const { bridge, address, collection, contract, issuer, mint } = await deploy(chain);

  await t.test('every address is written in the code and matches the live contracts', async () => {
    assert.deepEqual([await bridge.ST_JUDE(), await bridge.ETHEREUM(), await bridge.ACROSS(), await bridge.INK_WETH(), await bridge.ETHEREUM_WETH()], [DONATION.address, 1n, ink.spokePool, ink.weth, ethereum.weth]);
    assert.deepEqual([await bridge.SEND_AT(), await bridge.MIN_SEND(), await bridge.FEE_BPS(), await bridge.MAX_FEE_BPS()], [DONATION.rules.sendAtWei, DONATION.rules.minSendWei, BigInt(DONATION.rules.feeBps), BigInt(DONATION.rules.maxFeeBps)]);
    const pool = new Contract(ink.spokePool, POOL, provider);
    assert.equal(await pool.wrappedNativeToken(), ink.weth);
    assert.ok(await pool.fillDeadlineBuffer() >= 6n * 3600n, 'Across accepts a six hour delivery time');
    assert.equal(await collection.donationWallet(), address);
    assert.equal(lower(await collection.owner()), lower(accounts[1]));
    const config = await createMintService({ rpcUrl: chain.url, contract: lower(contract), chainId: 57073, attestationKeyFile: '', readAttestationKey: () => issuer.privateKey, pin: async () => '', loadSnapshot: async () => null }).config();
    assert.equal(config.wallet, lower(address));
  });

  await t.test('nothing in it can change the destination or take the money out', async () => {
    const writes = bridge.interface.fragments.filter(item => item.type === 'function' && !item.constant).map(item => item.name).sort();
    assert.deepEqual(writes, ['flush', 'flushWithFee', 'sendFromSelf']);
    await assert.rejects(bridge.sendFromSelf.staticCall(), /OnlySelf|revert/);
  });

  await t.test('below 0.02 ETH the fees wait; the mint that reaches it sends everything to St. Jude', async () => {
    for (let i = 0; i < 9; i++) assert.equal(deposits(await mint(parseEther('0.002'))).length, 0);
    assert.equal(await provider.getBalance(address), parseEther('0.018'));
    const receipt = await mint(parseEther('0.002')), [deposit] = deposits(receipt);
    assert.ok(deposit, 'the tenth mint sends');
    t.diagnostic(`the mint that sent used ${receipt.gasUsed} gas on Ink`);
    assert.deepEqual([deposit.args.inputAmount, deposit.args.outputAmount, deposit.args.destinationChainId], [SEND_AT, SEND_AT * 9_975n / 10_000n, 1n]);
    assert.deepEqual([deposit.args.recipient, deposit.args.depositor, deposit.args.outputToken, deposit.args.message], [word(DONATION.address), word(address), word(ethereum.weth), '0x']);
    assert.deepEqual([await provider.getBalance(address), await bridge.sentWei()], [0n, SEND_AT]);
  });

  await t.test('anyone can send sooner, only to St. Jude, with a fee between 0.25% and 1%', async () => {
    const anyone = bridge.connect(await provider.getSigner(accounts[2]));
    await mined(signer.sendTransaction({ to: address, value: parseEther('0.009') }));
    await assert.rejects(anyone.flush.staticCall(), /NothingToSend|revert/);
    await mined(signer.sendTransaction({ to: address, value: parseEther('0.001') }));
    // A fee nobody would deliver for would only hold the money back.
    for (const fee of [0n, 24n, 101n, 10_000n, 2n ** 255n]) await assert.rejects(anyone.flushWithFee.staticCall(fee), /FeeOutOfBounds|revert/);
    const [deposit] = deposits(await mined(anyone.flushWithFee(100n)));
    assert.deepEqual([deposit.args.recipient, deposit.args.inputAmount, deposit.args.outputAmount], [word(DONATION.address), parseEther('0.01'), parseEther('0.0099')]);
  });

  await t.test('money returned by Across waits, as ETH or WETH, and leaves with the next transfer', async () => {
    await provider.send('anvil_impersonateAccount', [ink.spokePool]);
    await provider.send('anvil_setBalance', [ink.spokePool, '0x56BC75E2D63100000']);
    assert.equal(deposits(await mined((await provider.getSigner(ink.spokePool)).sendTransaction({ to: address, value: SEND_AT }))).length, 0);
    const weth = new Contract(ink.weth, ERC20, signer);
    await mined(weth.deposit({ value: parseEther('0.003') }));
    await mined(weth.transfer(address, parseEther('0.003')));
    const [deposit] = deposits(await mined(bridge.flush()));
    assert.equal(deposit.args.inputAmount, parseEther('0.023'));
    assert.deepEqual([await weth.balanceOf(address), await provider.getBalance(address)], [0n, 0n]);
  });

  await t.test('when Across refuses, the mint still goes through and the money waits', async () => {
    const code = await provider.getCode(ink.spokePool);
    await provider.send('anvil_setCode', [ink.spokePool, '0x60006000fd']);
    const before = await collection.totalSupply();
    await mint(SEND_AT, 10);
    assert.deepEqual([await collection.totalSupply(), await provider.getBalance(address)], [before + 10n, SEND_AT]);
    await provider.send('anvil_setCode', [ink.spokePool, code]);
    assert.equal(deposits(await mint(parseEther('0.002')))[0].args.inputAmount, SEND_AT + parseEther('0.002'));
  });
});

test('End to end: mints on Ink become ETH in St. Jude’s wallet on Ethereum, and the site proves it', { timeout: 300_000 }, async t => {
  const [inkChain, ethChain] = await Promise.all([fork(INK_FORK, 57073), fork(ETHEREUM_FORK, 1)]);
  t.after(() => Promise.all([inkChain.close(), ethChain.close()]));
  const { contract, address, start, mint } = await deploy(inkChain);
  const directory = await mkdtemp(join(tmpdir(), 'proof-'));
  let clock = Date.now();
  // The official page itself is read live, over the internet.
  const service = () => createDonationProof({ contract, inkRpc: inkChain.url, ethereumRpc: ethChain.url, start, directory, maxAge: 0, now: () => clock });
  const mine = async () => { for (const chain of [inkChain, ethChain]) for (let i = 0; i < 4; i++) await chain.provider.send('evm_mine', []); };
  const proof = service();

  await mint(parseEther('0.01'));
  await mine();
  const waiting = await proof.view();
  assert.deepEqual([waiting.live, waiting.collection.verified, waiting.bridge.verified], [true, true, true]);
  assert.deepEqual([waiting.totals.waitingWei, waiting.totals.deliveredWei, waiting.transfers.length], [String(parseEther('0.01')), '0', 0]);
  assert.equal(waiting.address.ens.matches, true, 'nft.stjude.eth still holds the address written in the contract');
  assert.equal(waiting.address.page.matches, true, 'stjude.org still publishes the address written in the contract');

  const receipt = await mint(parseEther('0.01')), [deposit] = deposits(receipt);
  await mine();
  const sending = await proof.view();
  assert.deepEqual(sending.transfers.map(row => [row.tx, row.status, row.depositId]), [[receipt.hash, 'in-transit', String(deposit.args.depositId)]]);
  assert.deepEqual([sending.totals.inTransitWei, sending.totals.waitingWei, sending.raisedWei, sending.minted], [String(SEND_AT), '0', String(SEND_AT), 2]);

  // A relayer delivers that exact deposit on Ethereum.
  const relayer = ethChain.signer, weth = new Contract(ethereum.weth, ERC20, relayer), args = deposit.args;
  const before = await ethChain.provider.getBalance(DONATION.address);
  await mined(weth.deposit({ value: args.outputAmount }));
  await mined(weth.approve(ethereum.spokePool, args.outputAmount));
  const relay = {
    depositor: args.depositor, recipient: args.recipient, exclusiveRelayer: args.exclusiveRelayer, inputToken: args.inputToken, outputToken: args.outputToken, inputAmount: args.inputAmount,
    outputAmount: args.outputAmount, originChainId: 57073n, depositId: args.depositId, fillDeadline: args.fillDeadline, exclusivityDeadline: args.exclusivityDeadline, message: args.message,
  };
  const fill = await mined(new Contract(ethereum.spokePool, POOL, relayer).fillRelay(relay, 1n, word(ethChain.accounts[0]), { gasLimit: 1_000_000 }));
  const received = await ethChain.provider.getBalance(DONATION.address) - before;
  assert.equal(received, SEND_AT * 9_975n / 10_000n, 'St. Jude received plain ETH, to the wei');
  await mine();
  const done = await proof.view();
  assert.deepEqual(done.transfers.map(row => [row.status, row.deliveryTx, row.deliveredWei]), [['delivered', fill.hash, String(received)]]);
  assert.deepEqual([done.totals.deliveredWei, done.totals.feesWei, done.totals.inTransitWei], [String(received), String(SEND_AT - received), '0']);
  t.diagnostic(`${Number(SEND_AT) / 1e18} ETH minted on Ink: ${Number(received) / 1e18} ETH reached St. Jude; the delivery used ${fill.gasUsed} gas on Ethereum`);

  // After a restart, the history comes back from disk.
  assert.deepEqual((await service().view()).transfers, done.transfers);

  // A transfer nobody delivers is never shown as given.
  await mint(SEND_AT);
  await mine();
  clock += 7 * 3600_000;
  const late = await proof.view();
  assert.deepEqual([late.transfers[0].status, late.totals.inTransitWei, late.totals.deliveredWei], ['expired', '0', String(received)]);
  assert.equal(late.bridge.address, lower(address));
});
