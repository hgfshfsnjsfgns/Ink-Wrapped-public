import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import manifest from '../contracts/manifest.json' with { type: 'json' };
import { addressHash } from '../src/season.js';
import { createNodes, nodeList } from './nodes.mjs';
import { DEFAULT_RPC } from './rpc.mjs';
import { ORACLE } from './tydro.mjs';
import { error as logError, info, warn } from './log.mjs';

export const MAINNET = 57073;
export const PRICE_WEI = 10n ** 15n;
export const MAX_QUANTITY = 300;
const ZERO = '0x' + '0'.repeat(40), WETH = '0x4200000000000000000000000000000000000006';
const word = value => BigInt(value).toString(16).padStart(64, '0');
export const mintTypes = { MintApproval: [{ name: 'minter', type: 'address' }, { name: 'snapshotId', type: 'bytes32' }, { name: 'cid', type: 'string' }] };
export const mintDomain = (chainId, verifyingContract) => ({ name: 'Ink Wrapped 2026', version: '1', chainId, verifyingContract });

export class MintError extends Error {
  constructor(message, status = 503) { super(message); this.status = status; }
}

function account(value) {
  const parsed = addressHash(value);
  if (!parsed || parsed === ZERO) throw new MintError('Invalid account.', 400);
  return parsed;
}
function snapshot(value) {
  if (typeof value !== 'string' || !/^[\da-f]{64}$/.test(value) || /^0+$/.test(value)) throw new MintError('Invalid snapshot ID.', 400);
  return value;
}
function words(value, length) {
  if (typeof value !== 'string' || value.length !== 2 + 64 * length || !/^0x[\da-f]+$/i.test(value)) throw new MintError('Invalid response from the collection.');
  return value.slice(2).toLowerCase().match(/.{64}/g);
}
const readAddress = value => '0x' + value.slice(24);
const eth = wei => `${Number(wei) / 1e18} ETH`;

export function createMintService({
  contract = process.env.WRAPPED_MINT_CONTRACT, chainId = Number(process.env.WRAPPED_CHAIN_ID || MAINNET),
  rpcUrl = process.env.INK_RPC || DEFAULT_RPC, attestationKeyFile = process.env.WRAPPED_MINT_ATTESTOR_KEY_FILE,
  readAttestationKey, loadSnapshot, pin, fetcher = fetch, now = Date.now,
} = {}) {
  const target = contract ? account(contract) : null;
  const nodes = createNodes(nodeList(rpcUrl, chainId), { fetcher, chainId });
  let proven, summary, dollars = { time: -Infinity }, keyNote = '';
  const note = text => { if (text !== keyNote) { keyNote = text; if (text) warn('mint.key', { problem: text }); else info('mint.key', { problem: 'none' }); } };

  async function rpc(method, params) {
    try { return await nodes.rpc(method, params); }
    catch (error) { throw new MintError(error.reason === 'network' ? 'The node is on another network.' : 'The Ink node is temporarily unavailable.'); }
  }
  // The address must hold exactly the contract of this repository. Deployed code never changes, so one proof is enough.
  function prove() {
    proven ||= (async () => {
      const [chain, code] = await Promise.all([rpc('eth_chainId', []), rpc('eth_getCode', [target, 'latest'])]);
      if (Number(chain) !== chainId) throw new MintError('The node is on another network.');
      if (createHash('sha256').update(Buffer.from(String(code).slice(2), 'hex')).digest('hex') !== manifest.runtimeSha256) { logError('mint.contract', { contract: target, chainId, codeBytes: (String(code).length - 2) / 2 }); throw new MintError('The collection contract could not be verified.'); }
    })().catch(error => { proven = undefined; throw error; });
    return proven;
  }
  async function call(signature, ...args) {
    await prove();
    return rpc('eth_call', [{ to: target, data: '0x' + manifest.selectors[signature] + args.join('') }, 'latest']);
  }

  // The price of ETH, from the oracle Tydro uses on Ink, to show a gift in dollars. Minting never waits on it or fails with it.
  async function ethUsd() {
    if (chainId !== MAINNET) return null;
    if (now() - dollars.time >= 600_000) {
      dollars = { time: now(), value: dollars.value ?? null };
      try { const answer = await rpc('eth_call', [{ to: ORACLE, data: '0xb3596f07' + word(WETH) }, 'latest']), price = /^0x[0-9a-f]{1,64}$/i.test(answer) ? Number(BigInt(answer)) / 1e8 : 0; if (price > 1) dollars.value = price; else warn('mint.price', { price, answer: String(answer).slice(0, 80) }); } catch (error) { warn('mint.price', { error }); }
    }
    return dollars.value;
  }

  async function signingKey() {
    if (!loadSnapshot || !pin || (!attestationKeyFile && !readAttestationKey)) return null;
    const { computeAddress, SigningKey } = await import('ethers');
    let key;
    try {
      const text = String(readAttestationKey ? await readAttestationKey() : await readFile(attestationKeyFile, 'utf8')).trim();
      key = new SigningKey('0x' + text.replace(/^0x/i, ''));
    } catch (error) { note(error.code === 'ENOENT' ? 'missing attestation key file' : 'unreadable attestation key'); return null; }
    const attestor = readAddress(words(await call('attestor()'), 1)[0]), mine = computeAddress(key.publicKey).toLowerCase();
    note(attestor === mine ? '' : /^0x0{40}$/.test(attestor) ? 'the contract has no attestor: mint closed on chain' : 'the key is not the attestor of the contract');
    return attestor === mine ? key : null;
  }

  async function existing(digest, minter) {
    const [id, count, paidWei] = words(await call('giftOf(address,bytes32)', word(minter), digest), 3).map(value => BigInt('0x' + value));
    if (count === 0n) return null;
    if (id === 0n || paidWei < PRICE_WEI * count) throw new MintError('The mint record is inconsistent.');
    return { tokenId: String(id), count: Number(count), snapshotId: digest, minter, paidWei: String(paidWei) };
  }

  return {
    async config() {
      const base = { enabled: !!target, mintAvailable: false, contract: target, chainId, priceWei: String(PRICE_WEI) };
      if (!target) return base;
      if (summary && now() - summary.time < 10_000) return summary.value;
      const [key, usd, wallet, minted, raised] = await Promise.all([signingKey(), ethUsd(), call('donationWallet()'), call('totalSupply()'), call('raisedWei()')]);
      const value = { ...base, mintAvailable: !!key, wallet: readAddress(words(wallet, 1)[0]), minted: Number(BigInt(minted)), raisedWei: String(BigInt(raised)), ...(usd ? { ethUsd: usd } : {}) };
      if (summary?.value.mintAvailable !== value.mintAvailable || summary?.value.wallet !== value.wallet) info('mint.config', { contract: target, chainId, mintAvailable: value.mintAvailable, wallet: value.wallet, minted: value.minted, raisedWei: value.raisedWei, ethUsd: usd });
      summary = { time: now(), value };
      return value;
    },
    async bySnapshot(snapshotId, address) {
      const digest = snapshot(snapshotId), minter = account(address);
      return target ? existing(digest, minter) : null;
    },
    /** The transaction the wallet will sign. The picture and its metadata are on IPFS before anyone pays. */
    async prepare({ snapshotId, address, amountWei, quantity = 1 }) {
      if (!target) throw new MintError('Minting has not been activated.', 409);
      const digest = snapshot(snapshotId), from = account(address);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new MintError(`Choose 1 to ${MAX_QUANTITY} NFTs.`, 400);
      const minimum = PRICE_WEI * BigInt(quantity);
      if (typeof amountWei !== 'string' || !/^[1-9]\d{0,26}$/.test(amountWei) || BigInt(amountWei) < minimum) throw new MintError(`The minimum is ${eth(minimum)}.`, 400);
      const [key, stored, balance] = await Promise.all([signingKey(), loadSnapshot?.(digest), rpc('eth_getBalance', [from, 'latest'])]);
      if (!key) throw new MintError('Minting is closed for now.', 409);
      if (stored?.id !== digest || stored.hidden || stored.report?.demo !== false || addressHash(stored.report.address) !== from) throw new MintError('This recap belongs to another wallet.', 403);
      if (BigInt(balance) <= BigInt(amountWei)) throw new MintError(`This wallet needs ${eth(amountWei)} on Ink, plus gas.`, 409);
      const cid = await pin(stored);
      const { Interface, TypedDataEncoder } = await import('ethers');
      const fields = { minter: from, snapshotId: '0x' + digest, cid };
      const signature = key.sign(TypedDataEncoder.hash(mintDomain(chainId, target), mintTypes, fields)).serialized;
      const data = new Interface(['function mint(bytes32,uint256,string,bytes) payable']).encodeFunctionData('mint', [fields.snapshotId, quantity, cid, signature]);
      const tx = { from, to: target, data, chainId: '0x' + chainId.toString(16), value: '0x' + BigInt(amountWei).toString(16) };
      // A wallet adds up to half again to its own estimate: past about 200 NFTs, that would ask for more than the
      // 16.7 million gas an Ink transaction may use. Large mints carry their own margin, under that ceiling.
      if (quantity > 100) {
        const estimate = await nodes.rpc('eth_estimateGas', [{ from, to: target, data, value: tx.value }]).then(BigInt, () => 0n);
        if (estimate) tx.gas = '0x' + [estimate * 6n / 5n, 16_700_000n].reduce((a, b) => a < b ? a : b).toString(16);
      }
      return tx;
    },
  };
}
