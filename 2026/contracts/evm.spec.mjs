import assert from 'node:assert/strict';
import test from 'node:test';
import { Wallet, ZeroAddress } from 'ethers';
import manifest from './manifest.json' with { type: 'json' };
import { createMintService, MAX_QUANTITY, mintDomain, mintTypes, PRICE_WEI } from '../server/mint.mjs';
import { startMintFixture } from '../test-support/mint-evm.mjs';

test('Ink Wrapped 2026 on a local Ink-compatible chain', async t => {
  const fixture = await startMintFixture();
  t.after(() => fixture.close());
  const { snapshotId, cid, wallets, wallet, admin, provider, deployment, factory, contract, issuer, stored } = fixture;
  const [alice, bob, carol] = wallets, rawId = '0x' + snapshotId, price = String(PRICE_WEI);
  const service = createMintService({ ...fixture.mintOptions, now: (() => { let time = 0; return () => time += 60_000; })() });
  const balance = async address => BigInt(await provider.send('eth_getBalance', [address, 'latest']));
  const as = async address => deployment.connect(await provider.getSigner(address));
  const sign = (fields, domain = mintDomain(57073, contract), signer = issuer) => signer.signTypedData(domain, mintTypes, fields);
  const send = async tx => {
    const receipt = await provider.send('eth_getTransactionReceipt', [await provider.send('eth_sendTransaction', [tx])]);
    assert.equal(receipt.status, '0x1');
    return receipt;
  };

  await t.test('the deployed contract is the one in this repository', async () => {
    assert.deepEqual(fixture.manifest, manifest);
    assert.deepEqual(await service.config(), { enabled: true, mintAvailable: true, contract, chainId: 57073, priceWei: price, wallet, minted: 0, raisedWei: '0' });
    assert.equal(await deployment.PRICE(), PRICE_WEI);
    assert.equal(await deployment.contractURI(), fixture.collectionURI);
    for (const id of ['0x80ac58cd', '0x5b5e139f']) assert.equal(await deployment.supportsInterface(id), true);
    await assert.rejects(createMintService({ ...fixture.mintOptions, contract: bob }).config(), /could not be verified/);
    assert.deepEqual([(await deployment.donationWallet()).toLowerCase(), (await deployment.owner()).toLowerCase()], [wallet, admin]);
    await assert.rejects(factory.deploy(ZeroAddress, admin, issuer.address, ''), /revert/);
    await assert.rejects(factory.deploy(wallet, ZeroAddress, issuer.address, ''), /revert/);
    await assert.rejects(factory.deploy(wallet, admin, ZeroAddress, ''), /revert/);
  });

  await t.test('the server only approves a saved recap for its own wallet', async () => {
    for (const broken of [{ readAttestationKey: null }, { readAttestationKey: () => Wallet.createRandom().privateKey }, { pin: null }]) {
      const closed = createMintService({ ...fixture.mintOptions, ...broken });
      assert.equal((await closed.config()).mintAvailable, false);
      await assert.rejects(closed.prepare({ snapshotId, address: alice, amountWei: price }), /closed/);
    }
    const base = { snapshotId, address: alice, amountWei: price };
    await assert.rejects(service.prepare({ ...base, address: bob }), { status: 403 });
    await assert.rejects(service.prepare({ ...base, snapshotId: '13'.repeat(32) }), { status: 403 });
    for (const changed of [{ hidden: true }, { report: { demo: true, address: alice } }]) {
      const other = createMintService({ ...fixture.mintOptions, loadSnapshot: async id => ({ id, report: { demo: false, address: alice }, ...changed }) });
      await assert.rejects(other.prepare(base), { status: 403 });
    }
    await assert.rejects(service.prepare({ ...base, amountWei: String(10n ** 24n) }), /needs 1000000 ETH on Ink/);
  });

  await t.test('the contract refuses any approval that was not made for this mint', async () => {
    const fields = { minter: alice, snapshotId: rawId, cid }, domain = mintDomain(57073, contract), value = PRICE_WEI;
    for (const signature of [
      await sign(fields, domain, Wallet.createRandom()), await sign(fields, { ...domain, chainId: 1 }), await sign(fields, { ...domain, verifyingContract: bob }),
      await sign({ ...fields, minter: bob }), await sign({ ...fields, snapshotId: '0x' + '99'.repeat(32) }), await sign({ ...fields, cid: cid + 'b' }),
    ]) await assert.rejects(deployment.mint.staticCall(rawId, 1, cid, signature, { value }), /InvalidAttestation/);
    const good = await sign(fields);
    await assert.rejects((await as(bob)).mint.staticCall(rawId, 1, cid, good, { value }), /InvalidAttestation/);
    await assert.rejects(deployment.mint.staticCall(rawId, 1, cid, '0x', { value }), /ECDSAInvalidSignatureLength/);
    for (const low of [0n, value - 1n]) await assert.rejects(deployment.mint.staticCall(rawId, 1, cid, good, { value: low }), /PriceNotMet/);
    await assert.rejects(deployment.mint.staticCall('0x' + '0'.repeat(64), 1, cid, good, { value }), /InvalidSnapshot/);
  });

  await t.test('a mint sends the whole payment to the donation wallet at once', async () => {
    const before = await balance(wallet);
    const receipt = await send(await service.prepare({ snapshotId, address: alice, amountWei: price }));
    assert.deepEqual(receipt.logs.map(log => deployment.interface.parseLog(log)?.name), ['Transfer', 'DonationPaid']);
    assert.ok(BigInt(receipt.gasUsed) < 330_000n, `${BigInt(receipt.gasUsed)} gas`);
    assert.equal(await balance(wallet) - before, PRICE_WEI);
    assert.equal(await balance(contract), 0n);
    assert.deepEqual(await service.bySnapshot(snapshotId, alice), { tokenId: '1', count: 1, snapshotId, minter: alice, paidWei: price });
    assert.equal(await deployment.tokenURI(1), `ipfs://${cid}`);
  });

  await t.test('a larger gift is kept in the totals, and stays with the minter after a transfer', async () => {
    const id = '24'.repeat(32), gift = 7n * PRICE_WEI, before = await balance(wallet);
    stored.set(id, bob);
    await send(await service.prepare({ snapshotId: id, address: bob, amountWei: String(gift) }));
    assert.equal(await balance(wallet) - before, gift);
    await (await (await as(bob)).transferFrom(bob, carol, 2)).wait();
    const token = await service.bySnapshot(id, bob);
    assert.deepEqual([(await deployment.ownerOf(2)).toLowerCase(), token.minter, token.paidWei], [carol, bob, String(gift)]);
    const { minted, raisedWei } = await service.config();
    assert.deepEqual([minted, raisedWei], [2, String(8n * PRICE_WEI)]);
  });

  await t.test('one payment mints several NFTs of a recap, and the same wallet can come back for more', async () => {
    const id = '25'.repeat(32), other = 'bafkrei' + 'b'.repeat(52), before = await balance(wallet), start = Number(await deployment.totalSupply()), raised = await deployment.raisedWei();
    stored.set(id, carol);
    const ask = { snapshotId: id, address: carol };
    for (const quantity of [0, -1, MAX_QUANTITY + 1, 1.5, '3', null]) await assert.rejects(service.prepare({ ...ask, amountWei: String(200n * PRICE_WEI), quantity }), { status: 400 });
    await assert.rejects(service.prepare({ ...ask, amountWei: String(3n * PRICE_WEI - 1n), quantity: 3 }), /minimum is 0.003 ETH/);
    const signature = await sign({ minter: carol, snapshotId: '0x' + id, cid }), caller = await as(carol);
    assert.equal(await deployment.MAX_PER_MINT(), BigInt(MAX_QUANTITY));
    for (const quantity of [0, MAX_QUANTITY + 1]) await assert.rejects(caller.mint.staticCall('0x' + id, quantity, cid, signature, { value: 200n * PRICE_WEI }), /InvalidQuantity/);
    await assert.rejects(caller.mint.staticCall('0x' + id, 3, cid, signature, { value: 3n * PRICE_WEI - 1n }), /PriceNotMet/);

    const receipt = await send(await service.prepare({ ...ask, amountWei: String(3n * PRICE_WEI), quantity: 3 }));
    assert.deepEqual(receipt.logs.map(log => deployment.interface.parseLog(log)?.name), ['Transfer', 'Transfer', 'Transfer', 'DonationPaid']);
    assert.deepEqual(await service.bySnapshot(id, carol), { tokenId: String(start + 1), count: 3, snapshotId: id, minter: carol, paidWei: String(3n * PRICE_WEI) });
    // A later mint adds up, and can never change the card already minted.
    const ten = await (await caller.mint('0x' + id, 10, other, await sign({ minter: carol, snapshotId: '0x' + id, cid: other }), { value: 12n * PRICE_WEI })).wait();
    t.diagnostic(`gas: 3 NFTs ${BigInt(receipt.gasUsed)}, 10 more ${ten.gasUsed}`);
    assert.deepEqual(await service.bySnapshot(id, carol), { tokenId: String(start + 1), count: 13, snapshotId: id, minter: carol, paidWei: String(15n * PRICE_WEI) });
    for (let token = start + 1; token <= start + 13; token++) {
      assert.equal((await deployment.ownerOf(token)).toLowerCase(), carol);
      assert.equal(await deployment.tokenURI(token), `ipfs://${cid}`);
      assert.deepEqual([...await deployment.recapOf(token)].map(value => value.toLowerCase()), ['0x' + id, carol]);
    }
    await assert.rejects(deployment.tokenURI(start + 14), /ERC721NonexistentToken/);
    assert.deepEqual([await balance(wallet) - before, await balance(contract), await deployment.raisedWei() - raised, Number(await deployment.totalSupply()) - start], [15n * PRICE_WEI, 0n, 15n * PRICE_WEI, 13]);
  });

  await t.test('any number up to the limit fits in one ordinary transaction', async () => {
    const before = await balance(wallet);
    for (const [quantity, id] of [[25, '26'.repeat(32)], [MAX_QUANTITY, '27'.repeat(32)]]) {
      stored.set(id, carol);
      const start = Number(await deployment.totalSupply());
      const tx = await service.prepare({ snapshotId: id, address: carol, amountWei: String(BigInt(quantity) * PRICE_WEI), quantity });
      // A large mint names its own gas, so a wallet's margin cannot push it past the ceiling of a transaction.
      if (quantity > 100) assert.ok(BigInt(tx.gas) <= 16_700_000n, tx.gas); else assert.equal(tx.gas, undefined);
      const receipt = await send(tx);
      if (tx.gas) assert.ok(BigInt(receipt.gasUsed) < BigInt(tx.gas));
      t.diagnostic(`gas: ${quantity} NFTs ${BigInt(receipt.gasUsed)}`);
      // No Ink transaction can use more than 16.7 million gas, margin included.
      assert.ok(BigInt(receipt.gasUsed) < 15_000_000n);
      assert.equal(receipt.logs.length, quantity + 1);
      assert.deepEqual(await service.bySnapshot(id, carol), { tokenId: String(start + 1), count: quantity, snapshotId: id, minter: carol, paidWei: String(BigInt(quantity) * PRICE_WEI) });
      assert.equal(await deployment.tokenURI(start + quantity), `ipfs://${cid}`);
    }
    assert.equal(await balance(wallet) - before, BigInt(25 + MAX_QUANTITY) * PRICE_WEI);
  });

  await t.test('only the admin manages the attestor, hands over in two steps, and never touches the money', async () => {
    const id = '31'.repeat(32), next = wallets[8], owner = await as(admin);
    stored.set(id, alice);
    for (const call of [['setAttestor', alice], ['transferOwnership', alice]]) await assert.rejects(deployment[call[0]].staticCall(call[1]), /OwnableUnauthorizedAccount/);
    await assert.rejects(owner.renounceOwnership.staticCall(), /OwnerRequired/);
    await (await owner.transferOwnership(next)).wait();
    await assert.rejects(deployment.acceptOwnership.staticCall(), /OwnableUnauthorizedAccount/);
    await (await (await as(next)).acceptOwnership()).wait();
    const [old, fresh] = [await balance(wallet), await balance(next)];
    await send(await service.prepare({ snapshotId: id, address: alice, amountWei: price }));
    assert.deepEqual([await balance(wallet) - old, await balance(next) - fresh], [PRICE_WEI, 0n], 'the payment still goes to the donation wallet');
    assert.equal((await service.config()).wallet, wallet);
    await assert.rejects(owner.setAttestor.staticCall(alice), /OwnableUnauthorizedAccount/);
    // Removing the attestor closes the mint, even for approvals already signed.
    const late = '32'.repeat(32), signature = await sign({ minter: alice, snapshotId: '0x' + late, cid });
    stored.set(late, alice);
    await (await (await as(next)).setAttestor(ZeroAddress)).wait();
    assert.equal((await service.config()).mintAvailable, false);
    await assert.rejects(service.prepare({ snapshotId: late, address: alice, amountWei: price }), /closed/);
    await assert.rejects(deployment.mint.staticCall('0x' + late, 1, cid, signature, { value: PRICE_WEI }), /InvalidAttestation/);
    assert.equal(await deployment.tokenURI(1), `ipfs://${cid}`);
    await (await (await as(next)).setAttestor(issuer.address)).wait();
  });

  await t.test('when the wallet cannot be paid, nothing is minted; when it calls back, nothing is minted twice', async () => {
    const id = '0x' + 'ab'.repeat(32), next = wallet, before = await deployment.totalSupply(), funds = await balance(next);
    const signature = await sign({ minter: alice, snapshotId: id, cid });
    await provider.send('anvil_setCode', [next, '0x60006000fd']);
    await assert.rejects(deployment.mint.staticCall(id, 1, cid, signature, { value: PRICE_WEI }), /PaymentFailed/);
    const tx = await deployment.mint(id, 1, cid, signature, { value: PRICE_WEI, gasLimit: 500_000 });
    await assert.rejects(tx.wait(), /reverted/);
    assert.deepEqual([await deployment.totalSupply(), await balance(next), await balance(contract), (await deployment.giftOf(alice, id)).count], [before, funds, 0n, 0n]);
    // This wallet replays the call it just received, with the money it received.
    const replay = deployment.interface.encodeFunctionData('mint', [id, 1, cid, signature]), size = (replay.length - 2) / 2;
    const push = value => '61' + value.toString(16).padStart(4, '0'), program = start => `${push(size)}${push(start)}5f395f5f${push(size)}5f3473${contract.slice(2)}5af15000`;
    await provider.send('anvil_setCode', [next, '0x' + program(program(0).length / 2) + replay.slice(2)]);
    await (await deployment.mint(id, 1, cid, signature, { value: PRICE_WEI, gasLimit: 900_000 })).wait();
    assert.equal(await deployment.totalSupply(), before + 1n);
    assert.equal(await balance(contract), 0n);
  });
});
