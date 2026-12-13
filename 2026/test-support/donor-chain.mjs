// Ink and Ethereum as far as the donor board reads them, for the unit tests and the browser test.
import { Interface, namehash } from 'ethers';
import { DONATION } from '../contracts/donation-config.mjs';

const NFT = new Interface([
  'event DonationPaid(uint256 indexed firstTokenId, uint256 quantity, address indexed minter, address indexed wallet, uint256 amountWei)',
  'function recapOf(uint256 tokenId) view returns (bytes32 snapshot, address minter)',
]);
const ENS = new Interface(['function resolver(bytes32) view returns (address)', 'function addr(bytes32) view returns (address)', 'function name(bytes32) view returns (string)']);
const SIGNER = new Interface(['function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)']);
export const COLLECTION = '0x' + 'c'.repeat(40);
const BRIDGE = '0x' + 'b'.repeat(40), RESOLVER = '0x' + 'e'.repeat(40);
export const INK = 'http://ink.test', ETH = 'http://eth.test';
const ZERO = '0x' + '0'.repeat(40);
export const milli = value => BigInt(value) * 10n ** 15n; // 0.001 ETH
const hex = value => '0x' + BigInt(value).toString(16);
const lower = value => value.toLowerCase();

/** Ink and Ethereum as far as the board reads them: blocks, DonationPaid logs, recapOf, contract wallets and ENS. */
export function fakeChains() {
  const chain = { head: 1_000, logs: [], recaps: new Map(), contracts: new Map(), reverse: new Map(), forward: new Map(), calls: [] };
  let tokenId = 1, logIndex = 0;
  chain.give = (minter, wei, quantity = 1, block = chain.head - 10) => {
    const { data, topics } = NFT.encodeEventLog('DonationPaid', [tokenId, quantity, minter, BRIDGE, wei]);
    chain.logs.push({ address: COLLECTION, data, topics, blockNumber: hex(block), transactionHash: '0x' + (chain.logs.length + 1).toString(16).padStart(64, '0'), logIndex: hex(logIndex++), removed: false });
    chain.recaps.set(tokenId, '0x' + (chain.logs.length).toString(16).padStart(64, 'a'));
    tokenId += quantity;
  };
  const answer = (id, result) => new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  const refuse = id => new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted' } }), { headers: { 'content-type': 'application/json' } });
  chain.fetcher = async (url, { body }) => {
    const { id, method, params } = JSON.parse(body);
    chain.calls.push(method);
    if (method === 'eth_chainId') return answer(id, url === ETH ? '0x1' : hex(57073));
    if (url === INK) {
      if (method === 'eth_getBlockByNumber') { const number = params[0] === 'latest' ? chain.head : Number(params[0]); return answer(id, { number: hex(number), timestamp: hex(1_765_000_000 + number) }); }
      if (method === 'eth_getLogs') {
        const [{ address, topics, fromBlock, toBlock }] = params;
        return answer(id, chain.logs.filter(log => lower(log.address) === lower(address) && log.topics[0] === topics[0] && Number(log.blockNumber) >= Number(fromBlock) && Number(log.blockNumber) <= Number(toBlock)));
      }
      if (method === 'eth_getCode') return answer(id, chain.contracts.has(lower(params[0])) ? '0x6080' : '0x');
      if (method === 'eth_call') {
        const { to, data } = params[0];
        if (lower(to) === COLLECTION) { const [token] = NFT.decodeFunctionData('recapOf', data); return answer(id, NFT.encodeFunctionResult('recapOf', [chain.recaps.get(Number(token)) ?? '0x' + '0'.repeat(64), ZERO])); }
        const check = chain.contracts.get(lower(to));
        if (check) { const [hash, signature] = SIGNER.decodeFunctionData('isValidSignature', data); return check(hash, signature) ? answer(id, SIGNER.encodeFunctionResult('isValidSignature', ['0x1626ba7e'])) : refuse(id); }
      }
    }
    if (url === ETH && method === 'eth_call') {
      const { to, data } = params[0], call = ENS.parseTransaction({ data });
      const node = call.args[0];
      if (lower(to) === lower(DONATION.ethereum.ensRegistry)) {
        const known = [...chain.reverse.keys()].some(address => namehash(`${address.slice(2)}.addr.reverse`) === node) || [...chain.forward.keys()].some(name => namehash(name) === node);
        return answer(id, ENS.encodeFunctionResult('resolver', [known ? RESOLVER : ZERO]));
      }
      if (call.name === 'name') { const address = [...chain.reverse.keys()].find(item => namehash(`${item.slice(2)}.addr.reverse`) === node); return answer(id, ENS.encodeFunctionResult('name', [chain.reverse.get(address) ?? ''])); }
      if (call.name === 'addr') { const name = [...chain.forward.keys()].find(item => namehash(item) === node); return answer(id, ENS.encodeFunctionResult('addr', [chain.forward.get(name) ?? ZERO])); }
    }
    return refuse(id);
  };
  return chain;
}

