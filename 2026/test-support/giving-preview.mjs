// Local browser QA only. The chain, keys, TLS certificate and snapshot store are ephemeral.
import { createServer } from 'node:https';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { demoReport } from '../src/season.js';
import { getDemoComparison } from '../src/memories.js';
import { createMintService } from '../server/mint.mjs';
import { createWrappedServer } from '../server/http.mjs';
import { createSnapshotStore } from '../server/snapshots.mjs';
import { startMintFixture } from './mint-evm.mjs';

const run = promisify(execFile);

/** The site on a local chain. `options` replaces the recap reader and the other services, for the tester fleet. */
export async function startGivingPreview(options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'ink-giving-qa-'));
  let server, evm;
  async function close() {
    if (server?.listening) {
      const stopped = once(server, 'close'); server.close(); server.closeAllConnections(); await stopped;
    }
    await evm?.close();
    await rm(dir, { recursive: true, force: true });
  }
  try {
    const keyFile = join(dir, 'localhost-key.pem');
    const certFile = join(dir, 'localhost-cert.pem');
    await run('openssl', ['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=127.0.0.1',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',keyFile,'-out',certFile]);
    server = createServer({ key: await readFile(keyFile), cert: await readFile(certFile) });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const origin = `https://127.0.0.1:${server.address().port}`;
    evm = await startMintFixture();
    const store = createSnapshotStore(join(dir, 'cards')), pins = new Map();
    // Pins stay in memory: nothing from this local chain reaches IPFS.
    const app = createWrappedServer({ store, publicOrigin: origin, mintService: pin => createMintService({ ...evm.mintOptions, loadSnapshot: store.get, pin }),
      pins: async (id, make) => { if (!pins.has(id)) pins.set(id, await make()); return evm.cid; },
      readReport: async (account, { onProgress }) => {
        if (!evm.wallets.includes(account)) throw new Error('Expected a local test account');
        onProgress?.({ stage: 'verify' });
        return { ...demoReport(), demo: false, address: account, source: 'rpc', asOfBlock: 63200000,
          verification: { anchor: 'rpc', transactions: 'rpc', contracts: 'rpc', transfers: 'rpc', fees: 'rpc' } };
      },
      readComparison: async report => {
        const sample = getDemoComparison({ ...report, demo: true });
        return { ...sample, demo: false };
      },
      ...(typeof options === 'function' ? options({ evm, store, origin, dir }) : options),
    });
    for (const listener of app.listeners('request')) server.on('request', listener);
    return { origin, evm, pins, close };
  } catch (error) { await close(); throw error; }
}
