import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileContract } from '../contracts/compile.mjs';

const require = createRequire(new URL('../contracts/package.json', import.meta.url));
const { ContractFactory, JsonRpcProvider, Wallet } = require('ethers');

/** Starts a fresh ephemeral loopback chain; it never consults INK_RPC. */
export async function startMintFixture() {
  const launcher = fileURLToPath(new URL('../contracts/node_modules/@foundry-rs/anvil/bin.mjs', import.meta.url));
  const proc = spawn(process.execPath, [launcher, '--host', '127.0.0.1', '--port', '0',
    '--chain-id', '57073', '--color', 'never', '--mnemonic-random'], {
    stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, TARGET_TOOL: 'anvil' },
  });
  let provider;
  const cleanup = async () => {
    provider?.destroy();
    if (proc.exitCode === null && proc.signalCode === null) {
      const exited = once(proc, 'exit');
      proc.kill('SIGTERM');
      await exited;
    }
  };
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Local EVM startup timed out.')), 8000);
      let suffix = '';
      proc.stdout.on('data', chunk => {
        // Anvil also prints its generated local keys. Only retain the listening port.
        const data = suffix + chunk;
        const match = /Listening on 127\.0\.0\.1:(\d+)\s/.exec(data);
        suffix = data.slice(-47);
        if (match) { clearTimeout(timer); resolve(Number(match[1])); }
      });
      proc.once('error', () => { clearTimeout(timer); reject(new Error('Could not launch the local EVM.')); });
      proc.once('exit', () => { clearTimeout(timer); reject(new Error('Local EVM exited.')); });
    });
    const rpcUrl = `http://127.0.0.1:${port}`;
    provider = new JsonRpcProvider(rpcUrl, 57073, { staticNetwork: true, cacheTimeout: -1 });
    const wallets = (await provider.send('eth_accounts', [])).map(address => address.toLowerCase());
    const signer = await provider.getSigner(wallets[0]);
    const { abi, bytecode, manifest } = await compileContract();
    const factory = new ContractFactory(abi, bytecode, signer);
    // This local issuer is generated in RAM. It has no funds and does not sign transactions.
    const issuer = Wallet.createRandom();
    // wallet stands in for the donation bridge, admin for whoever manages the attestor.
    const wallet = wallets[7], admin = wallets[6], collectionURI = 'ipfs://collection';
    const deployment = await factory.deploy(wallet, admin, issuer.address, collectionURI);
    await deployment.waitForDeployment();
    const contract = (await deployment.getAddress()).toLowerCase();
    const snapshotId = '51'.repeat(32), cid = 'bafkrei' + 'a'.repeat(52);
    const stored = new Map([[snapshotId, wallets[0]]]);
    const mintOptions = { rpcUrl, contract, chainId: 57073, attestationKeyFile: '', readAttestationKey: () => issuer.privateKey, pin: async () => cid,
      loadSnapshot: async id => stored.has(id) ? { id, report: { demo: false, address: stored.get(id) } } : null,
    };
    return { contract, wallets, wallet, admin, snapshotId, cid, collectionURI, mintOptions, issuer, stored, manifest, provider, deployment, factory, close: cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
